// Portal-owned (not from the Legal app). Setter (discovery) calls booked on
// Calendly: the reminder schedule and wording, plus the "book a time" message
// sent 5 minutes after a firm enquires and hasn't booked. Pure, so it is tested
// without a database. The closer call (Google Meet) has its own run in firm-meetings.ts.
import { localClock } from "../../../supabase/functions/_shared/appointment-confirmation";
import { localInstant } from "./appointment-reminders";
import { BOOKING_URL } from "./firm-booking-follow-up";
import { dayBefore, firstName, whenPhrase } from "./firm-meetings";

export type SetterReminderKind = "three_days" | "day_before" | "nudge" | "morning" | "thirty";
export type SetterTextKind = SetterReminderKind | "enquiry_text" | "enquiry_email";

export const SETTER_TEXT_LABELS: Record<SetterTextKind, string> = {
  enquiry_text: "5 min after enquiry: book here (text)",
  enquiry_email: "5 min after enquiry: book here (email)",
  three_days: "3 days before",
  day_before: "Day before (reply YES)",
  nudge: "Follow-up if no YES",
  morning: "Morning of",
  thirty: "30 minutes before",
};

/** How the setter call happens, from the Calendly event's location. */
export type SetterCallHow =
  | { type: "we_call" }
  | { type: "they_call"; number: string }
  | { type: "link"; url: string }
  | { type: "unknown" };

const MIN = 60_000;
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
 * before with "reply YES", a 3pm follow-up if they don't reply, 8:30am on the day
 * (for calls from 11am) and 30 minutes before. A reminder that would land on top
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
  if (dayBeforeAt >= booked + 3 * 60 * MIN && dayBeforeAt < start) {
    push("day_before", dayBeforeAt);
    const nudgeAt = at(before, "15:00");
    if (nudgeAt < start - 3 * 60 * MIN) push("nudge", nudgeAt);
  }

  if (day.minute >= 11 * 60) {
    const morningAt = at(day.date, "08:30");
    if (morningAt >= booked + 3 * 60 * MIN) push("morning", morningAt);
  }

  const thirtyAt = start - 30 * MIN;
  if (thirtyAt >= booked + 15 * MIN) push("thirty", thirtyAt);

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

/**
 * Sent from the setter line under the setter's name (not Peter's, 2026-12-15),
 * so it talks about the call with "us" rather than naming who rings.
 */
export function setterReminderText(
  kind: SetterReminderKind,
  input: { contactName: string | null; senderName: string; startsAt: string; zone: string; how: SetterCallHow; now: number },
): string {
  const hi = firstName(input.contactName);
  const me = firstName(input.senderName);
  const when = whenPhrase(input.startsAt, input.zone, input.now);
  const how = howLine(input.how);
  switch (kind) {
    case "three_days":
      return `Hi ${hi}, ${me} from Bold here. Just a heads-up that your discovery call with us is booked for ${when}. ${how} Looking forward to it.`;
    case "day_before":
      return `Hi ${hi}, ${me} from Bold. Looking forward to your discovery call ${when}. ${how} Reply YES to confirm, or let me know if another time suits better.`;
    case "nudge":
      return `Hi ${hi}, just checking you're still good for your call with us ${when}? A quick YES is all I need. - ${me}`;
    case "morning":
      return `Morning ${hi}, just a reminder your discovery call with Bold is ${when}. ${how} - ${me}`;
    case "thirty":
      return `Hi ${hi}, your discovery call with Bold starts in 30 minutes (${clock(input.startsAt, input.zone)}). ${how} - ${me}`;
  }
}

/** The Calendly link, with their name and email filled in so the booking matches their card. */
export function bookingLink(input: { firstName?: string | null; lastName?: string | null; email?: string | null }) {
  const url = new URL(BOOKING_URL);
  const name = [input.firstName, input.lastName].map((p) => p?.trim()).filter(Boolean).join(" ");
  if (name) url.searchParams.set("name", name);
  if (input.email?.trim()) url.searchParams.set("email", input.email.trim().toLowerCase());
  return url.toString();
}

/**
 * Sent 5 minutes after an enquiry with no Calendly booking. Friendly, and makes
 * the Calendly link the way in ("by appointment only") without saying we won't call.
 */
export function enquiryText(input: { firstName: string | null; senderName: string; link: string }) {
  const hi = firstName(input.firstName);
  const me = firstName(input.senderName);
  return `Hi ${hi}, ${me} from Bold here. Thanks for your enquiry about pay-per-show for your firm. Our discovery calls are by appointment only, so the next step is to pick a time that suits you here: ${input.link}`;
}

export function enquiryEmail(input: {
  firstName: string | null;
  firmName: string | null;
  senderName: string;
  link: string;
}) {
  const hi = input.firstName?.trim().split(/\s+/)[0];
  // No setter line yet: signed by the team rather than a person.
  const sign = input.senderName.trim() ? [firstName(input.senderName), "Bold"] : ["The Bold team"];
  const firm = input.firmName?.trim();
  const subject = "Next step: book your discovery call with Bold";
  const lines = [
    hi ? `Hi ${hi},` : "Hi,",
    `Thanks for your enquiry about pay-per-show marketing${firm ? ` for ${firm}` : " for your firm"}.`,
    "The next step is a short discovery call with our team, where we'll look at your practice and whether pay-per-show is a good fit. Our discovery calls are by appointment only, so we can give each firm our full attention.",
    "Choose a time that suits you here:",
    input.link,
    "It takes less than a minute to book, and you'll get a reminder before we speak.",
    "Kind regards,",
    sign.join("\n"),
  ];
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">
<p>${esc(lines[0])}</p>
<p>${esc(lines[1])}</p>
<p>${esc(lines[2])}</p>
<p style="margin:24px 0"><a href="${esc(input.link)}" style="background:#111;color:#fff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;display:inline-block">Book my discovery call</a></p>
<p style="font-size:13px;color:#555">Or copy this link: <a href="${esc(input.link)}">${esc(input.link)}</a></p>
<p>${esc(lines[5])}</p>
<p>${esc(lines[6])}<br>${sign.map(esc).join("<br>")}</p>
</div>`;
  return { subject, text: lines.join("\n\n"), html };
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

/** The enquiry message is due 5 minutes after the form and stale after an hour. */
export function enquiryDue(createdAt: string, now: number) {
  const age = now - Date.parse(createdAt);
  return age >= ENQUIRY_DELAY_MIN * MIN && age < ENQUIRY_STALE_MIN * MIN;
}
