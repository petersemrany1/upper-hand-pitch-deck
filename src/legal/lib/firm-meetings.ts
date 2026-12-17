// Portal-owned (not from the Legal app). Firm Google Meet meetings: the reminder
// schedule and wording. Pure, so it can be tested without a database.
import { localClock } from "../../../supabase/functions/_shared/appointment-confirmation";
import { localInstant } from "./appointment-reminders";
import { CRM_ZONES } from "./firm-deal";

/** Sent now: booked, three_days, day_before, morning (Sam's rule, 2026-12-17).
 *  nudge/hour/ten are kept only so older rows still show and are never sent. */
export type FirmMeetingReminderKind = "booked" | "three_days" | "day_before" | "nudge" | "morning" | "hour" | "ten";
export const RETIRED_REMINDER_KINDS: readonly FirmMeetingReminderKind[] = ["nudge", "hour", "ten"];
export type FirmMeetingStatus = "scheduled" | "cancelled" | "completed";
/** How the meeting happens: a Google Meet video call, or Peter rings their mobile. */
export type FirmCallType = "meet" | "phone";

export const REMINDER_LABELS: Record<FirmMeetingReminderKind, string> = {
  booked: "Booking text",
  three_days: "3 days before",
  day_before: "Day before",
  nudge: "Follow-up (no longer sent)",
  morning: "Morning of",
  hour: "1 hour before (no longer sent)",
  ten: "10 minutes before (no longer sent)",
};

/** Texts are only sent between these local times (minutes after midnight). */
const QUIET_START = 7 * 60 + 30;
const QUIET_END = 20 * 60 + 30;
const MIN = 60_000;

export type PlannedFirmReminder = { kind: FirmMeetingReminderKind; due_at: string };

function localDay(at: number, zone: string) {
  return localClock(new Date(at), zone);
}

function shiftDay(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The working day before the meeting (a Monday meeting is reminded on Friday). */
export function dayBefore(date: string) {
  let day = shiftDay(date, -1);
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (weekday === 1) day = shiftDay(date, -3);
  return day;
}

/** Next moment texts are allowed, at or after `at`. */
export function nextSendable(at: number, zone: string): number {
  const local = localDay(at, zone);
  if (local.minute >= QUIET_START && local.minute < QUIET_END) return at;
  const date = local.minute < QUIET_START ? local.date : shiftDay(local.date, 1);
  return localInstant(date, "08:00", zone).getTime();
}

/**
 * The full reminder schedule for one meeting. `bookedAt` is when the portal first
 * saw it (booked here or found in the calendar). A reminder that would land too
 * close to the one before it is dropped, so firms are chased hard but not spammed.
 */
export function planFirmMeetingReminders(input: {
  startsAt: string;
  zone: string;
  bookedAt: string;
}): PlannedFirmReminder[] {
  const start = Date.parse(input.startsAt);
  const booked = Date.parse(input.bookedAt);
  const zone = input.zone;
  if (!(start > booked)) return [];
  const startLocal = localDay(start, zone);
  const plan: PlannedFirmReminder[] = [];
  const push = (kind: FirmMeetingReminderKind, at: number) =>
    plan.push({ kind, due_at: new Date(at).toISOString() });

  const bookedDue = nextSendable(booked, zone);
  const sendsBooked = bookedDue < start - 70 * MIN;
  if (sendsBooked) push("booked", bookedDue);
  const after = sendsBooked ? bookedDue : booked;

  // Three texts after the booking one: 10am 3 days before (a weekend moves to the
  // Friday), 10am the working day before, 8:30am on the day for calls from 11am.
  // Nothing else: no YES, no follow-up, no 1-hour or 10-minute texts (Sam, 2026-12-17).
  const before = dayBefore(startLocal.date);
  let three = shiftDay(startLocal.date, -3);
  const threeDow = new Date(`${three}T12:00:00Z`).getUTCDay();
  if (threeDow === 6) three = shiftDay(three, -1);
  if (threeDow === 0) three = shiftDay(three, -2);
  const threeAt = localInstant(three, "10:00", zone).getTime();
  if (three < before && threeAt >= after + 3 * 60 * MIN) push("three_days", threeAt);

  const dayBeforeAt = localInstant(before, "10:00", zone).getTime();
  if (dayBeforeAt >= after + 3 * 60 * MIN && dayBeforeAt < start) push("day_before", dayBeforeAt);

  if (startLocal.minute >= 11 * 60) {
    const morningAt = localInstant(startLocal.date, "08:30", zone).getTime();
    if (morningAt >= after + 3 * 60 * MIN) push("morning", morningAt);
  }

  return plan.sort((a, b) => a.due_at.localeCompare(b.due_at));
}

/** Whether a due reminder is still worth sending now (or has gone stale). */
export function reminderStillUseful(kind: FirmMeetingReminderKind, dueAt: string, startsAt: string, now: number) {
  const start = Date.parse(startsAt);
  if (kind === "ten") return now < start + 2 * MIN;
  if (now >= start - 15 * MIN) return false;
  // A late cron or late sync: don't send a "tomorrow" text the next afternoon.
  return now - Date.parse(dueAt) < (kind === "booked" ? 12 * 60 * MIN : 90 * MIN);
}

export function firstName(name: string | null | undefined) {
  return (name ?? "").trim().split(/\s+/)[0] || "there";
}

/** Plain-English name of a meeting's time zone ("Queensland time"). Firm-facing
 *  wording does NOT use it: Peter wants just their own local time. */
export function zoneLabel(zone: string) {
  if (zone === "Australia/Brisbane") return "Queensland time";
  const city = CRM_ZONES[zone];
  return city ? `${city} time` : zone;
}

function clock(at: string, zone: string) {
  return new Intl.DateTimeFormat("en-AU", { timeZone: zone, hour: "numeric", minute: "2-digit" })
    .format(new Date(at))
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** "today at 2pm", "tomorrow at 2pm", "Mon 8 Dec at 2pm" in the meeting's zone. */
export function whenPhrase(startsAt: string, zone: string, now: number) {
  const start = localDay(Date.parse(startsAt), zone).date;
  const today = localDay(now, zone).date;
  const time = clock(startsAt, zone).replace(":00", "");
  if (start === today) return `today at ${time}`;
  if (start === shiftDay(today, 1)) return `tomorrow at ${time}`;
  const day = new Intl.DateTimeFormat("en-AU", { timeZone: zone, weekday: "short", day: "numeric", month: "short" })
    .format(new Date(startsAt));
  return `${day} at ${time}`;
}

/** Every firm reminder ends with this: a no-show is a big deal, said calmly. */
export const NO_SHOW_LINE = "If you can't make it, please let me know as soon as you can, as no-shows heavily impact our schedule.";

/** "today at 2pm" / "tomorrow at 2pm" / "on Thu 18 Dec at 2pm". */
export function onWhen(when: string) {
  return /^(today|tomorrow) /.test(when) ? when : `on ${when}`;
}

/**
 * Sophie's format (Peter, 2026-12-17), same as the setter-call texts:
 * "Hi <name>," / the message / sender's first name / BOLD.
 */
export function signed(contactName: string | null, message: string, senderName: string) {
  const me = senderName.trim() ? firstName(senderName) : "The team";
  return `Hi ${firstName(contactName)},\n${message}\n${me}\nBOLD`;
}

/**
 * Closer-call reminder texts. Sent from the setter line under the setter's name
 * (Peter, 2026-12-17), so they talk about the call "with us". No video link.
 */
export function firmMeetingText(
  kind: FirmMeetingReminderKind,
  input: {
    contactName: string | null;
    senderName: string;
    startsAt: string;
    zone: string;
    pageUrl: string;
    meetUrl: string | null;
    now: number;
    callType?: FirmCallType;
  },
): string {
  const when = onWhen(whenPhrase(input.startsAt, input.zone, input.now));
  const phone = input.callType === "phone";
  const what = phone ? "call" : "Google Meet";
  const how = phone ? "We'll call you on this number." : `Join here: ${input.meetUrl ?? input.pageUrl}`;
  // The same short confirmation every time (Sam, 2026-12-17): never "locked in", no YES.
  void kind;
  const message = `Just confirming your ${what} with us ${when}. ${how} ${NO_SHOW_LINE}`;
  return signed(input.contactName, message, input.senderName);
}

/** A reply that confirms the meeting ("Yes", "yep see you then", "👍"). */
export function isConfirmation(body: string) {
  const t = body.trim().toLowerCase();
  if (/\b(no|nope|not|who)\b/.test(t)) return false;
  if (/\b(can'?t|cannot|unable|won'?t|sorry|cancel|resched|move|moving|change|another|instead|postpone|delay|later)/.test(t)) return false;
  return /^(y|yes|yep|yeah|yup|ya|sure|confirmed?|definitely|absolutely|of course|all good|sounds good|see you|perfect|great|will do|ok(ay)?|👍|✅)\b/.test(t) ||
    /^(👍|✅|👌)/u.test(t) || /\byes\b/.test(t);
}

export function defaultMeetingTitle(firmName: string | null | undefined, hostName: string, callType: FirmCallType = "meet") {
  const firm = (firmName ?? "").trim();
  const how = callType === "phone" ? "Phone call" : "Google Meet";
  return firm ? `${firm} × Bold — ${firstName(hostName)} (${how})` : `Bold — ${firstName(hostName)} (${how})`;
}

/** Where the calendar invite says the call happens. */
export function phoneCallLocation(hostName: string, phone: string | null | undefined) {
  const number = (phone ?? "").trim();
  return number ? `Phone call: ${firstName(hostName)} will call you on ${number}` : `Phone call: ${firstName(hostName)} will call you`;
}

export const MEETING_LENGTHS = [15, 20, 30, 45, 60] as const;

/** How the meeting page plays a video link: hosted players are embedded, files play natively at full quality. */
export function videoEmbed(url: string): { kind: "iframe" | "file"; src: string; portrait?: boolean } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "");
  if (host === "loom.com") {
    const id = /^\/(?:share|embed)\/([0-9a-f]{20,})/i.exec(u.pathname)?.[1];
    return id ? { kind: "iframe", src: `https://www.loom.com/embed/${id}?hideEmbedTopBar=true&hide_owner=true&hide_share=true` } : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    const shorts = /^\/shorts\/([\w-]{6,})/.exec(u.pathname)?.[1];
    const id = host === "youtu.be" ? u.pathname.slice(1) : shorts ?? u.searchParams.get("v");
    return id && /^[\w-]{6,}$/.test(id)
      ? { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`, portrait: !!shorts }
      : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = /\/(\d{5,})/.exec(u.pathname)?.[1];
    return id ? { kind: "iframe", src: `https://player.vimeo.com/video/${id}?title=0&byline=0&portrait=0` } : null;
  }
  return { kind: "file", src: url };
}

// ---------- matching a calendar event to a firm ----------

/** Our own domains: meetings with only these people are internal (e.g. the team huddle). */
export const INTERNAL_DOMAINS = ["gobold.com.au", "bold-marketing.com.au", "bold-patients.com", "boldfamilylaw.com.au", "theboldportal.com"];
const FREE_MAIL = /^(gmail|googlemail|yahoo|myyahoo|ymail|rocketmail|hotmail|outlook|live|msn|icloud|me|mac|bigpond|bigpond\.net|optusnet|iinet|tpg|aol|proton|protonmail|gmx|zoho)\./i;
const FIRM_WORDS = /\b(lawyers?|legal|law|family|solicitors?|associates|partners|group|firm|pty|ltd|limited|the|and|&|co)\b/g;

export type MatchableFirm = { id: string; firm_name: string | null; first_name: string | null; last_name: string | null; email: string | null };
export type EventGuest = { email: string; name?: string | null };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9@.\s]/g, " ").replace(/\s+/g, " ").trim();
const domainOf = (email: string) => email.toLowerCase().split("@")[1] ?? "";

/** Guests who aren't us (not the calendar owner, not our own domains, not rooms/bots). */
export function externalGuests(guests: EventGuest[], ownerEmail: string): EventGuest[] {
  const own = domainOf(ownerEmail);
  return guests.filter((g) => {
    const e = g.email.toLowerCase();
    const d = domainOf(e);
    if (!d || e === ownerEmail.toLowerCase()) return false;
    if (/(calendar\.google\.com|resource\.calendar|noreply|no-reply|notifications?@)/.test(e)) return false;
    if (INTERNAL_DOMAINS.includes(d)) return false;
    if (!FREE_MAIL.test(d) && d === own) return false;
    return true;
  });
}

/**
 * Which firm a meeting is with: the guest's email, then their work email domain,
 * then the firm's name or the contact's full name in the meeting title or guest names.
 * Null means it isn't a firm meeting and is ignored.
 */
export function matchFirm(title: string, guests: EventGuest[], firms: MatchableFirm[]): MatchableFirm | null {
  const emails = guests.map((g) => g.email.toLowerCase());
  const byEmail = firms.find((f) => f.email && emails.includes(f.email.trim().toLowerCase()));
  if (byEmail) return byEmail;
  const workDomains = emails.map(domainOf).filter((d) => d && !FREE_MAIL.test(d));
  if (workDomains.length) {
    const byDomain = firms.find((f) => f.email && workDomains.includes(domainOf(f.email.trim())));
    if (byDomain) return byDomain;
  }
  const text = ` ${norm([title, ...guests.map((g) => g.name ?? ""), ...emails.map((e) => e.split("@")[0].replace(/[._-]+/g, " "))].join(" "))} `;
  const byFirmName = firms.find((f) => {
    if (!f.firm_name) return false;
    const full = norm(f.firm_name);
    if (full.length >= 5 && text.includes(` ${full} `)) return true;
    const core = norm(full.replace(FIRM_WORDS, " "));
    return core.length >= 5 && text.includes(` ${core} `);
  });
  if (byFirmName) return byFirmName;
  return (
    firms.find((f) => {
      const first = norm(f.first_name ?? "");
      const last = norm(f.last_name ?? "");
      return first.length >= 2 && last.length >= 2 && text.includes(` ${first} ${last} `);
    }) ?? null
  );
}
