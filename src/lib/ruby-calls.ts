// Ruby: the AI assistant that rings Hair patients who haven't replied YES.
// Pure scheduling + wording, shared by the worker, the Retell tool endpoint and tests.
import { isPublicHoliday } from "@/data/au-public-holidays";
import { aiConfirmationDay, localClock, shiftDate, minutes, type ConfirmationFields } from "../../supabase/functions/_shared/appointment-confirmation";

/** Two tries, on two different days: more than that annoys people who simply missed the texts. */
export const RUBY_MAX_ATTEMPTS = 2;
/** A patient-requested callback can add calls beyond the usual two, up to this many in total. */
export const RUBY_MAX_WITH_CALLBACKS = 4;
/** Minimum gap between two calls to the same patient. */
export const RUBY_GAP_MINUTES = 90;
/** A fresh booking (or one just moved) is left alone this long. */
export const RUBY_SETTLE_MINUTES = 120;
/** Across all clinics, at most this many Ruby calls a day from one number (keeps it off spam lists). */
export const RUBY_DAILY_CAP = 60;
/** Below this answer rate (over enough calls) the number may be getting labelled as spam. */
export const RUBY_LOW_ANSWER_RATE = 0.35;

export type RubyCallRow = { attempt: number; status: string; created_at: string; callback_at?: string | null };
export type RubyBooking = ConfirmationFields & {
  booking_date: string | null; booking_time: string | null; status: string;
  schedule_changed_at: string | null; created_at?: string;
};

const dow = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/**
 * Australian calling hours we keep to (the telemarketing standard, followed
 * even though these are service calls): weekdays 9am-8pm, Saturday 9am-5pm,
 * never Sunday or a public holiday in the clinic's state.
 */
export function rubyMayCallNow(date: string, minute: number, state: string | null): boolean {
  const day = dow(date);
  if (day === 0 || isPublicHoliday(date, state)) return false;
  if (minute < 9 * 60) return false;
  return day === 6 ? minute < 16 * 60 + 45 : minute < 19 * 60 + 45;
}

/**
 * Up to two slots: 3pm on the confirmation day, then 10am on the next calling
 * day before the booking. Slots on days we never call are dropped. Attempt n
 * waits for slot n.
 */
export function rubySlots(bookingDate: string, state: string | null): Array<{ date: string; minute: number }> {
  const first = aiConfirmationDay(bookingDate);
  const slots: Array<{ date: string; minute: number }> = [];
  for (let date = first; date < bookingDate; date = shiftDate(date, 1)) {
    const times = date === first ? [15 * 60] : [10 * 60];
    for (const minute of times) if (rubyMayCallNow(date, minute, state)) slots.push({ date, minute });
  }
  return slots.slice(0, RUBY_MAX_ATTEMPTS);
}

const REASONS_THAT_ALLOW_CALLS = new Set([null, "no_reply", "short_notice", "delivery_failed", "opt_out"]);

/** Which attempt (1-2) is due right now, or null. The database claim re-checks all of this. */
export function nextRubyAttempt(row: RubyBooking, calls: RubyCallRow[], timezone: string, state: string | null, now: Date): number | null {
  if (row.status !== "confirmed" || !row.booking_date || !row.booking_time) return null;
  if (row.confirmation_state === "confirmed" || !REASONS_THAT_ALLOW_CALLS.has(row.confirmation_reason)) return null;
  const local = localClock(now, timezone);
  // Calls happen only on days before the consultation.
  if (local.date >= row.booking_date) return null;
  if (!rubyMayCallNow(local.date, local.minute, state)) return null;
  const changed = row.schedule_changed_at || row.created_at;
  if (changed && now.getTime() - Date.parse(changed) < RUBY_SETTLE_MINUTES * 60_000) return null;
  if (calls.some(c => c.status === "dialing" || c.status === "ongoing")) return null;
  const latest = [...calls].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).at(-1);
  // "Call me at 5": that time wins over the usual slots and gap.
  if (latest?.callback_at) {
    if (now.getTime() < Date.parse(latest.callback_at) || calls.length >= RUBY_MAX_WITH_CALLBACKS) return null;
    return calls.length + 1;
  }
  const last = calls.reduce((t, c) => Math.max(t, Date.parse(c.created_at)), 0);
  if (last && now.getTime() - last < RUBY_GAP_MINUTES * 60_000) return null;
  const attempt = calls.length + 1;
  // Slots on earlier days that were missed (Ruby just switched on, worker down)
  // are dropped, never made up: no stacking several calls into one day.
  if (calls.length >= RUBY_MAX_ATTEMPTS) return null;
  const today = rubySlots(row.booking_date, state).filter(s => s.date === local.date);
  const callsToday = calls.filter(c => localClock(new Date(c.created_at), timezone).date === local.date).length;
  const slot = today[callsToday];
  if (!slot) return null;
  return local.date === slot.date && local.minute >= slot.minute ? attempt : null;
}

/** A text from the patient that reads as a yes ("Yes", "yep see you then", "confirmed"), not a no or a question. */
export function looksLikeYes(body: string | null | undefined): boolean {
  const text = (body ?? "").toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text || text.length > 160) return false;
  if (/\b(no|nope|not|can't|cant|cannot|won't|wont|unable|cancel|reschedule|change|move|sorry|stop)\b/.test(text)) return false;
  return /^(yes|yep|yeah|yea|ya|yup|y|ok|okay|sure|confirm|confirmed|absolutely|definitely|of course)\b/.test(text)
    || /\b(see you (then|there|tomorrow|soon)|i'?ll be there|will be there|i'?m coming|still coming|all good|confirmed)\b/.test(text);
}

/** "10 am", "2:30 pm" — how a person says it. */
export function spokenTime(time: string): string {
  const hour = Number(time.slice(0, 2));
  const minute = time.slice(3, 5);
  const suffix = hour >= 12 ? "pm" : "am";
  return minute === "00" ? `${hour % 12 || 12} ${suffix}` : `${hour % 12 || 12}:${minute} ${suffix}`;
}
const ORDINAL = (n: number) => n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "Thursday", "tomorrow", or "Thursday the 17th of December" when it is more than a week out. */
export function spokenDay(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  const d = new Date(`${date}T12:00:00Z`);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1 && days < 7) return WEEKDAYS[d.getUTCDay()];
  return `${WEEKDAYS[d.getUTCDay()]} the ${ORDINAL(d.getUTCDate())} of ${MONTHS[d.getUTCMonth()]}`;
}
export function spokenFullDate(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} the ${ORDINAL(d.getUTCDate())} of ${MONTHS[d.getUTCMonth()]}`;
}

const NOT_A_NAME = new Set(["mr", "mrs", "ms", "miss", "dr", "mister", "sir", "test", "testing", "unknown", "none", "na", "client", "patient", "customer", "user", "lead", "hair", "facebook", "fb"]);
/**
 * The first name, tidied ("MIKE" -> "Mike"), or "" when Ruby might mangle it
 * (digits, initials, titles, non-Latin script, unpronounceable clusters).
 * Peter (2026-12-06): if she can't say it properly, she skips the name.
 */
export function speakableFirstName(raw: string | null | undefined): string {
  const word = (raw ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^[\p{Script=Latin}][\p{Script=Latin}'-]{1,14}$/u.test(word)) return "";
  if (NOT_A_NAME.has(word.toLowerCase().replace(/\.$/, ""))) return "";
  if (!/[aeiouyàáâäèéêëìíîïòóôöùúûü]/i.test(word)) return "";
  if (/[bcdfghjklmnpqrstvwxz]{4,}/i.test(word)) return "";
  return word.split("-").map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join("-");
}

/** "the doctor" only when the booked consultant really is one; otherwise "the specialist". */
export function consultantTitle(name: string): string {
  return /^\s*(dr\.?|doctor)\s/i.test(name) || /\b(dr\.?|doctor|surgeon)\b/i.test(name.split(/[—–-]/).slice(1).join(" ")) ? "the doctor" : "the specialist";
}

/** A wall-clock time in a time zone ("2026-12-08", "17:00", "Australia/Perth") as a UTC Date. */
export function zonedTime(date: string, time: string, timeZone: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(guess);
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  const asLocal = Date.parse(`${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:00Z`);
  return new Date(guess.getTime() - (asLocal - guess.getTime()));
}

export type RubyCallDetails = {
  firstName: string; bookingDate: string; bookingTime: string; today: string;
  clinicName: string; clinicAddress: string; clinicPhone: string; consultantName: string; parking?: string | null;
};
/** Peter (2026-12-06): parking is out the front at the Hair clinics unless the clinic notes say otherwise. */
export const DEFAULT_PARKING = "Yes, there's parking out the front.";
/** Retell dynamic variables (strings only). */
export function rubyVariables(d: RubyCallDetails): Record<string, string> {
  return {
    // "NONE" tells Ruby not to use a name at all (Retell leaves blank variables unreplaced).
    first_name: speakableFirstName(d.firstName) || "NONE",
    appointment_day: spokenDay(d.bookingDate, d.today),
    appointment_full_date: spokenFullDate(d.bookingDate),
    appointment_time: spokenTime(d.bookingTime),
    appointment_date_iso: d.bookingDate,
    today_iso: d.today,
    today_weekday: WEEKDAYS[new Date(`${d.today}T12:00:00Z`).getUTCDay()],
    clinic_name: d.clinicName,
    clinic_address: d.clinicAddress,
    clinic_phone: d.clinicPhone,
    consultant_name: d.consultantName,
    consultant_title: consultantTitle(d.consultantName),
    parking: d.parking?.trim() || DEFAULT_PARKING,
  };
}

/** Slots Ruby may offer: compact, speakable, never more than the agent needs. */
export function offerableTimes(slotsByDate: Array<{ date: string; times: string[] }>, today: string, limitDays = 4, perDay = 4) {
  return slotsByDate.filter(d => d.times.length).slice(0, limitDays).map(d => ({
    date: d.date,
    day: spokenDay(d.date, today),
    full_date: spokenFullDate(d.date),
    times: spreadTimes(d.times, perDay).map(time => ({ time, spoken: spokenTime(time) })),
  }));
}
/** Morning, middle and late options rather than four back-to-back slots. */
export function spreadTimes(times: string[], count: number): string[] {
  if (times.length <= count) return times;
  const picked = new Set<string>();
  for (let i = 0; i < count; i++) picked.add(times[Math.round((i * (times.length - 1)) / (count - 1))]);
  return [...picked].sort((a, b) => minutes(a) - minutes(b));
}
