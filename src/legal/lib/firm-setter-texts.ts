// Portal-owned (not from the Legal app). Setter (discovery) calls booked on
// Calendly: the reminder schedule and wording, plus the "book a time" message
// sent 5 minutes after a firm enquires and hasn't booked. Pure, so it is tested
// without a database. The closer call (Google Meet) has its own run in firm-meetings.ts.
import { localClock } from "../../../supabase/functions/_shared/appointment-confirmation";
import { isPublicHoliday } from "@/legal/data/au-public-holidays";
import { localInstant } from "./appointment-reminders";
import { BOOKING_URL } from "./firm-booking-follow-up";
import { NO_SHOW_LINE, dayBefore, firstName, onWhen, signed, whenPhrase } from "./firm-meetings";

export { signed };

export type SetterReminderKind = "three_days" | "day_before" | "nudge" | "morning" | "thirty";
export type SetterTextKind = SetterReminderKind | "enquiry_text" | "enquiry_email";

/** Run keys: the 5-minute enquiry message, and the last message 2 business days later. */
export const ENQUIRY_KEY = "enquiry";
export const LAST_KEY = "enquiry_last";
export const isEnquiryKey = (key: string) => key === ENQUIRY_KEY || key === LAST_KEY;

export const SETTER_TEXT_LABELS: Record<SetterTextKind, string> = {
  enquiry_text: "5 min after enquiry: book here (text)",
  enquiry_email: "5 min after enquiry: book here (email)",
  three_days: "3 days before",
  day_before: "Day before",
  nudge: "Follow-up (no longer sent)",
  morning: "Morning of",
  thirty: "30 minutes before (no longer sent)",
};

/** The label shown on the firm card for one automatic message. */
export function setterTextLabel(kind: SetterTextKind, eventKey: string) {
  if (eventKey === LAST_KEY) return kind === "enquiry_email" ? "Last message (email)" : "Last message (text)";
  return SETTER_TEXT_LABELS[kind];
}

/** How the setter call happens, from the Calendly event's location. */
export type SetterCallHow =
  | { type: "we_call" }
  | { type: "they_call"; number: string }
  | { type: "link"; url: string }
  | { type: "unknown" };

const MIN = 60_000;
const SYDNEY_ZONE = "Australia/Sydney";
/** The enquiry message goes this long after the form comes in. */
export const ENQUIRY_DELAY_MIN = 5;
/** Past this, a missed enquiry message is stale and never sent (e.g. after an outage). */
export const ENQUIRY_STALE_MIN = 60;

function shiftDay(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
function weekday(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export type PlannedSetterReminder = { kind: SetterReminderKind; due_at: string };

/**
 * Reminders for one Calendly setter call, in the firm's own time zone:
 * 10am three days before (a weekend moves to the Friday), 10am the working day
 * before and 8:30am on the day (calls from 11am only; earlier calls get no
 * morning text). Nothing else (Sam, 2026-12-17). A reminder that would land on top
 * of the booking or the one before it is dropped.
 */
export function planSetterReminders(input: { startsAt: string; zone: string; bookedAt: string }): PlannedSetterReminder[] {
  const start = Date.parse(input.startsAt);
  const booked = Date.parse(input.bookedAt);
  if (!(start > booked)) return [];
  const zone = input.zone;
  const day = localClock(new Date(start), zone);
  const plan: PlannedSetterReminder[] = [];
  const push = (kind: SetterReminderKind, at: number) => plan.push({ kind, due_at: new Date(at).toISOString() });
  const at = (date: string, time: string) => localInstant(date, time, zone).getTime();

  const before = dayBefore(day.date);
  let three = shiftDay(day.date, -3);
  if (weekday(three) === 6) three = shiftDay(three, -1);
  if (weekday(three) === 0) three = shiftDay(three, -2);
  const threeAt = at(three, "10:00");
  if (three < before && threeAt >= booked + 3 * 60 * MIN) push("three_days", threeAt);

  const dayBeforeAt = at(before, "10:00");
  // No "reply YES" and no follow-up for setter calls (Peter, 2026-12-15): closer call only.
  if (dayBeforeAt >= booked + 3 * 60 * MIN && dayBeforeAt < start) push("day_before", dayBeforeAt);

  if (day.minute >= 11 * 60) {
    const morningAt = at(day.date, "08:30");
    if (morningAt >= booked + 3 * 60 * MIN) push("morning", morningAt);
  }

  // No 30-minute text: three reminders only (Sam, 2026-12-17).
  return plan.sort((a, b) => a.due_at.localeCompare(b.due_at));
}

/** Whether a due reminder is still worth sending now (a late run must not send stale texts). */
export function setterReminderStillUseful(kind: SetterReminderKind, dueAt: string, startsAt: string, now: number) {
  const start = Date.parse(startsAt);
  if (kind === "thirty") return now < start;
  if (now >= start - 20 * MIN) return false;
  return now - Date.parse(dueAt) < 90 * MIN;
}

function clock(at: string, zone: string) {
  return new Intl.DateTimeFormat("en-AU", { timeZone: zone, hour: "numeric", minute: "2-digit" })
    .format(new Date(at))
    .replace(/\s+/g, "")
    .toLowerCase()
    .replace(":00", "");
}

function howLine(how: SetterCallHow) {
  switch (how.type) {
    case "we_call":
      return "We'll call you on this number.";
    case "they_call":
      return `Call us on ${how.number}.`;
    case "link":
      return `Join here: ${how.url}`;
    case "unknown":
      return "The details are in your Calendly confirmation email.";
  }
}

export function setterReminderText(
  kind: SetterReminderKind,
  input: { contactName: string | null; senderName: string; startsAt: string; zone: string; how: SetterCallHow; now: number },
): string {
  const how = howLine(input.how);
  if (kind === "nudge" || kind === "thirty") {
    // Retired kinds (never sent now); kept so an old row still renders.
    return signed(input.contactName, `Your discovery call starts at ${clock(input.startsAt, input.zone)}. ${how}`, input.senderName);
  }
  // The same short confirmation every time (Sam, 2026-12-17).
  const when = onWhen(whenPhrase(input.startsAt, input.zone, input.now));
  const message = `Just confirming your discovery call with us ${when}. ${how} ${NO_SHOW_LINE}`;
  return signed(input.contactName, message, input.senderName);
}

/**
 * The Calendly link. Only their email is filled in (so the booking matches their
 * card and stops the follow-ups) — never their name or firm in the link (Peter, 2026-12-20).
 */
export function bookingLink(input: { email?: string | null }) {
  const url = new URL(BOOKING_URL);
  if (input.email?.trim()) url.searchParams.set("email", input.email.trim().toLowerCase());
  return url.toString();
}

/**
 * Sent 5 minutes after an enquiry with no Calendly booking. Sam's wording (2026-12-17).
 */
export const ENQUIRY_MESSAGE =
  "Thank you for your enquiry about our pay-per-show model for vetted family law clients. Please book a time here that suits:";

export function enquiryText(input: { firstName: string | null; senderName: string; link: string }) {
  return signed(input.firstName, `${ENQUIRY_MESSAGE} ${input.link}`, input.senderName);
}

/** The same message by email, same shape: Hi / message + booking button / name / BOLD. */
export function enquiryEmail(input: {
  firstName: string | null;
  firmName: string | null;
  senderName: string;
  link: string;
}) {
  return messageEmail({ ...input, subject: "Next step: book your discovery call", message: ENQUIRY_MESSAGE });
}

/** Hi / message + booking button / name / BOLD — the shape of both automatic emails. */
function messageEmail(input: { firstName: string | null; senderName: string; link: string; subject: string; message: string }) {
  const hi = input.firstName?.trim().split(/\s+/)[0];
  const me = input.senderName.trim() ? firstName(input.senderName) : "The team";
  const { subject, message } = input;
  const greeting = hi ? `Hi ${hi},` : "Hi,";
  const text = [greeting, message, input.link, `${me}\nBOLD`].join("\n\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">
<p>${esc(greeting)}</p>
<p>${esc(message)}</p>
<p style="margin:20px 0"><a href="${esc(input.link)}" style="background:#111;color:#fff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;display:inline-block">Book my discovery call</a></p>
<p style="font-size:13px;color:#555">Or copy this link: <a href="${esc(input.link)}">${esc(input.link)}</a></p>
<p>${esc(me)}<br>BOLD</p>
</div>`;
  return { subject, text, html };
}

/** Calendly's event location → how the call happens. */
export function callHowFromCalendly(location: unknown): SetterCallHow {
  if (!location || typeof location !== "object") return { type: "unknown" };
  const l = location as { type?: unknown; location?: unknown; join_url?: unknown };
  const type = typeof l.type === "string" ? l.type : "";
  const where = typeof l.location === "string" ? l.location.trim() : "";
  const join = typeof l.join_url === "string" ? l.join_url.trim() : "";
  if (type === "outbound_call") return { type: "we_call" };
  if (type === "inbound_call" && where) return { type: "they_call", number: where };
  const url = join || (/^https:\/\//.test(where) ? where : "");
  if (url && /^https:\/\//.test(url)) return { type: "link", url };
  return { type: "unknown" };
}

/**
 * The last message, for firms that still haven't booked or replied: 4:30pm Sydney
 * (best time for lawyers), 2 business days after they enquired (Peter, 2026-12-20).
 */
export const LAST_MESSAGE =
  "Last message from us, we won't be calling. If our pay-per-show model is something you'd like to look at, book a time here:";
/** Past this, a missed last message is stale and never sent (e.g. after an outage). */
export const LAST_STALE_MIN = 90;

export function lastText(input: { firstName: string | null; senderName: string; link: string }) {
  return signed(input.firstName, `${LAST_MESSAGE} ${input.link}`, input.senderName);
}

export function lastEmail(input: { firstName: string | null; senderName: string; link: string }) {
  return messageEmail({ ...input, subject: "Last message from us", message: LAST_MESSAGE });
}

function businessDay(date: string) {
  const w = weekday(date);
  return w !== 0 && w !== 6 && !isPublicHoliday(date, "NSW");
}

/** 4:30pm Sydney on the 2nd business day after the enquiry (weekends and NSW holidays skipped). */
export function lastMessageDueAt(createdAt: string): string {
  let date = localClock(new Date(createdAt), SYDNEY_ZONE).date;
  let count = 0;
  while (count < 2) {
    date = shiftDay(date, 1);
    if (businessDay(date)) count++;
  }
  return localInstant(date, "16:30", SYDNEY_ZONE).toISOString();
}

export function lastMessageStillUseful(dueAt: string, now: number) {
  const late = now - Date.parse(dueAt);
  return late >= 0 && late < LAST_STALE_MIN * MIN;
}

/** The enquiry message is due 5 minutes after the form and stale after an hour. */
export function enquiryDue(createdAt: string, now: number) {
  const age = now - Date.parse(createdAt);
  return age >= ENQUIRY_DELAY_MIN * MIN && age < ENQUIRY_STALE_MIN * MIN;
}
