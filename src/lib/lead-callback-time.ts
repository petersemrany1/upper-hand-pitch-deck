// "Call me Friday at 2" → a callback time (pure rules, unit tested).
//
// When a lead answers an automatic text with a time to call, the reply is
// read (AI first, these keyword rules as the fallback) into a rough `When`,
// then turned into a real time in the lead's own time zone:
//   day only            → 10am that day
//   "morning"           → 10am, "lunch" 12pm, "arvo" 2pm, "after work"/"tonight" 5:30pm
//   "next week"         → Monday 10am
//   a time that's gone  → the same time tomorrow (or next week for "Friday")
//   no day or time      → about 3 hours from now, else 10am the next day
// Callbacks always land between 8am and 7:45pm their time.

export type DayPart = "morning" | "midday" | "afternoon" | "evening";
export type When = {
  /** today | tomorrow | monday…sunday | next_week | YYYY-MM-DD */
  day: string | null;
  /** "HH:MM", 24 hour */
  time: string | null;
  part: DayPart | null;
};

export const NO_WHEN: When = { day: null, time: null, part: null };

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const PARTS: readonly DayPart[] = ["morning", "midday", "afternoon", "evening"];
const PART_MINUTES: Record<DayPart, number> = { morning: 600, midday: 720, afternoon: 840, evening: 1050 };

export const EARLIEST_MIN = 8 * 60;
export const LATEST_MIN = 19 * 60 + 45;
const DEFAULT_MIN = 10 * 60;
const MIN = 60_000;

// ───────────────────────── Time zones ─────────────────────────

/** Best guess at the lead's time zone from a city/state; Sydney when unsure. */
export function zoneForPlace(...places: (string | null | undefined)[]): string {
  const p = places.filter(Boolean).join(" ").toLowerCase();
  if (/\b(wa|western australia|perth|fremantle|mandurah|joondalup|bunbury|rockingham)\b/.test(p)) return "Australia/Perth";
  if (/\b(sa|south australia|adelaide)\b/.test(p)) return "Australia/Adelaide";
  if (/\b(nt|northern territory|darwin|alice springs)\b/.test(p)) return "Australia/Darwin";
  if (/\b(qld|queensland|brisbane|gold coast|sunshine coast|cairns|townsville|toowoomba|mackay|rockhampton|ipswich)\b/.test(p)) return "Australia/Brisbane";
  if (/\b(tas|tasmania|hobart|launceston)\b/.test(p)) return "Australia/Hobart";
  if (/\b(vic|victoria|melbourne|geelong|ballarat|bendigo)\b/.test(p)) return "Australia/Melbourne";
  return "Australia/Sydney";
}

type Local = { y: number; m: number; d: number; mins: number; weekday: number };

function local(at: Date, tz: string): Local {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "long",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = WEEKDAYS.indexOf(get("weekday").toLowerCase() as (typeof WEEKDAYS)[number]);
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), mins: (Number(get("hour")) % 24) * 60 + Number(get("minute")), weekday };
}

/** The instant that reads y-m-d hh:mm on a clock in `tz`. */
function zoned(y: number, m: number, d: number, mins: number, tz: string): Date {
  const wanted = Date.UTC(y, m - 1, d, Math.floor(mins / 60), mins % 60);
  let t = wanted;
  for (let i = 0; i < 3; i++) {
    const l = local(new Date(t), tz);
    const seen = Date.UTC(l.y, l.m - 1, l.d, Math.floor(l.mins / 60), l.mins % 60);
    if (seen === wanted) break;
    t += wanted - seen;
  }
  return new Date(t);
}

/** Calendar date `days` after y-m-d. */
function addDays(y: number, m: number, d: number, days: number) {
  const x = new Date(Date.UTC(y, m - 1, d + days));
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
}

const clamp = (mins: number) => Math.min(LATEST_MIN, Math.max(EARLIEST_MIN, mins));
const roundUpQuarter = (mins: number) => Math.ceil(mins / 15) * 15;

// ───────────────────────── Reading the reply ─────────────────────────

/** Clean up what the AI gave back; anything unusable becomes null. */
export function cleanWhen(v: unknown): When {
  if (!v || typeof v !== "object") return NO_WHEN;
  const w = v as Record<string, unknown>;
  const day = typeof w.day === "string" ? normaliseDay(w.day) : null;
  const clock = typeof w.time === "string" ? parseClock(w.time) : null;
  const part = typeof w.part === "string" && (PARTS as readonly string[]).includes(w.part) ? (w.part as DayPart) : null;
  return { day, time: clock === null ? null : toClock(clock), part };
}

export const hasWhen = (w: When) => Boolean(w.day || w.time || w.part);

function normaliseDay(s: string): string | null {
  const v = s.trim().toLowerCase().replace(/\s+/g, "_");
  if (!v || v === "null") return null;
  if (v === "today" || v === "tomorrow" || v === "next_week") return v;
  if ((WEEKDAYS as readonly string[]).includes(v)) return v;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`))) return v;
  return null;
}

function parseClock(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

const toClock = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** Hour said without am/pm: 1–7 is the afternoon, 8–11 the morning. */
function guessHour(h: number): number {
  if (h >= 1 && h <= 7) return h + 12;
  return h;
}

/** Keyword fallback for when the AI can't be reached. */
export function ruleWhen(body: string | null | undefined): When {
  const t = ` ${(body ?? "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ")} `;
  let day: string | null = null;
  if (/\b(tomorrow|tomoz|tmrw|tmr|tomorow|2moro|2morrow)\b/.test(t)) day = "tomorrow";
  else if (/\bnext week\b/.test(t)) day = "next_week";
  else {
    const wd = /\b(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sunday)\b/.exec(t);
    if (wd) {
      const k = wd[1];
      day = WEEKDAYS.find((w) => w.startsWith(k.slice(0, 3))) ?? null;
    } else if (/\b(today|tonight|this (morning|arvo|afternoon|evening)|later today|later on today)\b/.test(t)) day = "today";
  }

  let part: DayPart | null = null;
  if (/\b(tonight|evening|after work|after dinner|after hours)\b/.test(t)) part = "evening";
  else if (/\b(arvo|afternoon)\b/.test(t)) part = "afternoon";
  else if (/\b(lunch|lunchtime|midday|noon)\b/.test(t)) part = "midday";
  else if (/\bmorning\b/.test(t)) part = "morning";

  let mins: number | null = null;
  const ampm = /\b(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)\b/.exec(t);
  const said = /(?:\b(?:at|after|around|about|by|from|bout|abt)\s|@\s?)(\d{1,2})(?:[:.](\d{2}))?\b/.exec(t);
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (ampm[3] === "pm") h += 12;
    mins = h * 60 + Number(ampm[2] ?? 0);
  } else if (said && Number(said[1]) >= 1 && Number(said[1]) <= 12) {
    mins = guessHour(Number(said[1])) * 60 + Number(said[2] ?? 0);
  }
  if (mins !== null && (mins >= 24 * 60 || mins % 60 >= 60)) mins = null;
  return { day, time: mins === null ? null : toClock(mins), part };
}

// ───────────────────────── Turning it into a time ─────────────────────────

export type ResolvedCallback = {
  at: Date;
  /** They named a day or time, so we text back to confirm it. */
  asked: boolean;
};

export function resolveCallback(when: When, now: Date, tz: string): ResolvedCallback {
  const L = local(now, tz);
  const nowMins = L.mins;

  if (!hasWhen(when)) {
    // "Busy, call me later": about 3 hours from now, inside calling hours.
    const later = roundUpQuarter(nowMins + 180);
    if (later < 9 * 60) return { at: zoned(L.y, L.m, L.d, DEFAULT_MIN, tz), asked: false };
    if (later <= 19 * 60) return { at: zoned(L.y, L.m, L.d, later, tz), asked: false };
    const n = addDays(L.y, L.m, L.d, 1);
    return { at: zoned(n.y, n.m, n.d, DEFAULT_MIN, tz), asked: false };
  }

  let offset = 0;
  let sameWeekday = false;
  let explicitToday = false;
  let date: { y: number; m: number; d: number } | null = null;
  const day = when.day;
  if (day === "today") explicitToday = true;
  else if (day === "tomorrow") offset = 1;
  else if (day === "next_week") offset = ((1 - L.weekday + 7) % 7) || 7;
  else if (day && (WEEKDAYS as readonly string[]).includes(day)) {
    offset = (WEEKDAYS.indexOf(day as (typeof WEEKDAYS)[number]) - L.weekday + 7) % 7;
    sameWeekday = offset === 0;
  } else if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const [y, m, d] = day.split("-").map(Number);
    const todayUtc = Date.UTC(L.y, L.m - 1, L.d);
    const diff = Math.round((Date.UTC(y, m - 1, d) - todayUtc) / 86400000);
    if (diff >= 0 && diff <= 60) date = { y, m, d };
  }
  if (!date) date = addDays(L.y, L.m, L.d, offset);

  const clock = when.time ? parseClock(when.time) : null;
  let mins: number;
  if (clock !== null) mins = clock;
  else if (when.part) mins = PART_MINUTES[when.part];
  else if (explicitToday) mins = roundUpQuarter(nowMins + 120); // "later today"
  else mins = DEFAULT_MIN;
  mins = clamp(mins);

  let at = zoned(date.y, date.m, date.d, mins, tz);
  if (at.getTime() <= now.getTime() + 10 * MIN) {
    if (explicitToday || (!day && clock === null)) {
      // "This arvo" said at 3pm: soon, or first thing tomorrow if it's too late.
      const soon = roundUpQuarter(nowMins + 30);
      if (soon >= EARLIEST_MIN && soon <= LATEST_MIN) return { at: zoned(L.y, L.m, L.d, soon, tz), asked: true };
      const n = addDays(L.y, L.m, L.d, 1);
      return { at: zoned(n.y, n.m, n.d, nowMins + 30 > LATEST_MIN ? DEFAULT_MIN : mins, tz), asked: true };
    }
    const n = addDays(date.y, date.m, date.d, sameWeekday ? 7 : 1);
    at = zoned(n.y, n.m, n.d, mins, tz);
  }
  return { at, asked: true };
}

// ───────────────────────── Saying it back ─────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "today around 2pm", "tomorrow around 10am", "Friday around 5:30pm", "Monday 14 December around 10am". */
export function whenLabel(at: Date, now: Date, tz: string): string {
  const a = local(at, tz);
  const n = local(now, tz);
  const days = Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(n.y, n.m - 1, n.d)) / 86400000);
  const name = WEEKDAYS[a.weekday];
  const cap = name.charAt(0).toUpperCase() + name.slice(1);
  const dayWord = days === 0 ? "today" : days === 1 ? "tomorrow" : days <= 6 ? cap : `${cap} ${a.d} ${MONTHS[a.m - 1]}`;
  const h = Math.floor(a.mins / 60), mi = a.mins % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const time = `${h12}${mi ? `:${String(mi).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
  return `${dayWord} around ${time}`;
}

/** Same wording for Hair and Legal: it names no business, so it stays discreet. */
export const CALLBACK_CONFIRM_TEMPLATE = "No worries {first_name}, we'll give you a call {when}.";

/** Words the AI needs to read "Friday" and "tomorrow" against: their own clock. */
export function nowForPrompt(now: Date, tz: string): string {
  const l = local(now, tz);
  const name = WEEKDAYS[l.weekday];
  return `${name.charAt(0).toUpperCase() + name.slice(1)} ${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")} ${toClock(l.mins)}`;
}
