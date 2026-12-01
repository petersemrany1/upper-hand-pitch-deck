// Automatic lead texts (pure rules — no Supabase, no Twilio — unit tested).
//
// Two texts per Hair lead, both sent from the number that will call them:
//   intro  — "expect our call", within a minute of the enquiry arriving
//   nudge  — "a consultant is free right now", after N unanswered calls
// plus one "thanks, we'll call you" reply when a lead answers a text while
// no rep is free. The worker (lead-auto-texts.server.ts) re-checks every rule
// here at send time; the database only decides who is due.

import { callbackWindow, isExcluded, type QueueLead } from "@/components/sales-call/queue";
import { normaliseStatus } from "@/components/sales-call/status";
import { SHORT_CALL_SECONDS } from "@/components/sales-call/abandoned";

export { isAutoTextOptOut, normaliseReply } from "../../supabase/functions/_shared/auto-text-replies";

export type AutoTextKind = "intro" | "nudge" | "reply_ack";
export type AutoTextBusiness = "hair" | "legal";

export type AutoTextSettings = {
  business: AutoTextBusiness;
  enabled: boolean;
  intro_enabled: boolean;
  nudge_enabled: boolean;
  nudge_after_missed: number;
  intro_body: string;
  nudge_body: string;
  no_rep_reply_body: string;
  vcard_enabled: boolean;
  send_from_hour: number;
  send_until_hour: number;
  timezone: string;
};

export const DEFAULT_INTRO_BODY =
  "Hi {first_name}, it's Hair Transplant Group. Thanks for your enquiry! A consultant will call you shortly from this number - save it so you know it's us.";
export const DEFAULT_NUDGE_BODY =
  "Hey {first_name}, it's Hair Transplant Group. A consultant is free right now - want them to give you a quick call? Not keen? Just reply NO.";
export const DEFAULT_NO_REP_REPLY_BODY =
  "No worries {first_name}, I'll get one of the team to give you a call shortly.";

export const DEFAULT_SETTINGS: AutoTextSettings = {
  business: "hair",
  enabled: false,
  intro_enabled: true,
  nudge_enabled: true,
  nudge_after_missed: 4,
  intro_body: DEFAULT_INTRO_BODY,
  nudge_body: DEFAULT_NUDGE_BODY,
  no_rep_reply_body: DEFAULT_NO_REP_REPLY_BODY,
  vcard_enabled: false,
  send_from_hour: 8,
  send_until_hour: 20,
  timezone: "Australia/Sydney",
};

/** Legal's wording never names family law: the text may be seen by an ex-partner. */
export const LEGAL_INTRO_BODY =
  "Hi {first_name}, it's Legal Group. Thanks for your enquiry! One of our team will call you shortly from this number - save it so you know it's us.";
export const LEGAL_NUDGE_BODY =
  "Hi {first_name}, it's Legal Group. One of our team is free right now - want a quick call? Not keen? Just reply NO.";
export const LEGAL_NO_REP_REPLY_BODY =
  "No worries {first_name}, I'll get one of the team to give you a call shortly.";

export function defaultSettingsFor(business: AutoTextBusiness): AutoTextSettings {
  if (business === "hair") return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    business,
    intro_body: LEGAL_INTRO_BODY,
    nudge_body: LEGAL_NUDGE_BODY,
    no_rep_reply_body: LEGAL_NO_REP_REPLY_BODY,
  };
}

export const CONTACT_CARD_NAME = "Hair Transplant Group";
/** A repeat enquiry from the same phone inside this window gets no second intro. */
export const INTRO_REPEAT_DAYS = 30;
/** An intro that could not go out within this long after it was due is dropped. */
export const INTRO_STALE_MS = 3 * 60 * 60 * 1000;
/** A nudge waiting for a free rep gives up after this long. */
export const NUDGE_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;
/** How soon to look again when a nudge is waiting for a free rep. */
export const WAIT_FOR_REP_MS = 60 * 1000;
/** How soon to look again when the lead is on a call right now. */
export const WAIT_FOR_CALL_MS = 5 * 60 * 1000;
/** A call still marked live after this long is treated as finished. */
export const LIVE_CALL_STALE_MS = 2 * 60 * 60 * 1000;

// ───────────────────────── Templates ─────────────────────────

/** A usable first name, or null for blanks, initials-only junk, emails, digits. */
export function cleanFirstName(raw: string | null | undefined): string | null {
  const first = (raw ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || first.length < 2 || first.length > 30) return null;
  if (!/^[\p{L}][\p{L}'-]*$/u.test(first)) return null;
  const lower = first.toLowerCase();
  if (lower === "test" || lower === "unknown" || lower === "na" || lower === "n/a") return null;
  // Fix ALL CAPS / all lower, keep deliberate mixed case (McKenzie).
  if (first === first.toUpperCase() || first === lower) return lower.charAt(0).toUpperCase() + lower.slice(1);
  return first;
}

/** Fill {first_name}; a missing name reads "Hi there" / "Thanks there!" → "Thanks!". */
export function fillTemplate(body: string, firstName: string | null | undefined): string {
  const name = cleanFirstName(firstName);
  let out = body;
  if (!name) {
    // "Thanks {first_name}!" reads badly as "Thanks there!"; drop the name instead.
    out = out.replace(/\b(thanks|thank you|cheers|no worries)\s+\{first_name\}/gi, "$1");
  }
  out = out.replace(/\{\s*first_name\s*\}/gi, name ?? "there");
  return out.replace(/[ \t]{2,}/g, " ").trim();
}

// ───────────────────────── Sending hours ─────────────────────────

type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function zonedParts(at: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") % 24, minute: get("minute"), second: get("second") };
}

/** UTC instant of a wall-clock time in `timeZone` (DST-correct). */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, timeZone: string): Date {
  const wanted = Date.UTC(year, month - 1, day, hour);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(guess), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = wanted - shown;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

export function isWithinSendingHours(now: Date, s: Pick<AutoTextSettings, "send_from_hour" | "send_until_hour" | "timezone">): boolean {
  const { hour } = zonedParts(now, s.timezone);
  return hour >= s.send_from_hour && hour < s.send_until_hour;
}

/** `now` if texts may go out now, otherwise the next opening (e.g. 8:00 Sydney). */
export function nextSendingTime(now: Date, s: Pick<AutoTextSettings, "send_from_hour" | "send_until_hour" | "timezone">): Date {
  if (isWithinSendingHours(now, s)) return now;
  const p = zonedParts(now, s.timezone);
  const today = zonedTimeToUtc(p.year, p.month, p.day, s.send_from_hour, s.timezone);
  if (p.hour < s.send_from_hour) return today;
  // After closing: same wall-clock opening tomorrow (calendar day + 1, DST-safe).
  const tomorrow = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  return zonedTimeToUtc(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate(), s.send_from_hour, s.timezone);
}

/** Start of the current day in `timeZone`, as a UTC instant. */
export function zonedDayStart(now: Date, timeZone: string): Date {
  const p = zonedParts(now, timeZone);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, timeZone);
}

// ───────────────────────── Calls ─────────────────────────

export type AutoTextCall = {
  direction: string | null;
  status: string | null;
  called_at: string | null;
  duration: number | null;
};

const LIVE_STATUSES = new Set(["initiated", "queued", "ringing", "in-progress", "answered"]);
const ms = (iso: string | null | undefined) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) ? t : NaN;
};

export function isLiveCall(c: AutoTextCall, now: Date): boolean {
  const t = ms(c.called_at);
  return LIVE_STATUSES.has((c.status ?? "").toLowerCase()) && Number.isFinite(t) && now.getTime() - t < LIVE_CALL_STALE_MS;
}

/** Someone actually spoke: same "over SHORT_CALL_SECONDS" rule as the dialler's sweep. */
export function isConnectedCall(c: AutoTextCall): boolean {
  if ((c.status ?? "").toLowerCase() === "blocked") return false;
  return (c.duration ?? 0) > SHORT_CALL_SECONDS;
}

/**
 * Unanswered outbound dials since the last time we actually spoke to them.
 * A dial counts once it has settled (not still ringing / on the line) and
 * lasted SHORT_CALL_SECONDS or less — the dialler's own "nobody answered".
 * Blocked reservations and the lead ringing us are not dials.
 */
/**
 * The "consultant free" text only counts calls from the day it was switched on
 * (29 Nov 2026, Sydney): leads with a long history of missed calls before then
 * are never texted in a backfill.
 */
export const NUDGE_COUNT_CALLS_FROM = new Date("2026-11-28T13:00:00Z");
/** Legal switched on a day later: only calls from 30 Nov 2026 (Sydney) count. */
export const LEGAL_NUDGE_COUNT_CALLS_FROM = new Date("2026-11-29T13:00:00Z");

export function nudgeCountFrom(business: AutoTextBusiness): Date {
  return business === "legal" ? LEGAL_NUDGE_COUNT_CALLS_FROM : NUDGE_COUNT_CALLS_FROM;
}

export function countMissedCalls(calls: AutoTextCall[], now: Date, since: Date = NUDGE_COUNT_CALLS_FROM): number {
  const sorted = calls.filter((c) => Number.isFinite(ms(c.called_at)) && ms(c.called_at) >= since.getTime())
    .sort((a, b) => ms(a.called_at) - ms(b.called_at));
  let missed = 0;
  for (const c of sorted) {
    if (isConnectedCall(c)) { missed = 0; continue; }
    if ((c.direction ?? "outbound") === "inbound") continue;
    if ((c.status ?? "").toLowerCase() === "blocked") continue;
    if (isLiveCall(c, now)) continue;
    missed += 1;
  }
  return missed;
}

// ───────────────────────── Skip rules ─────────────────────────

export type AutoTextLead = QueueLead & {
  first_name: string | null;
  last_name?: string | null;
  phone: string | null;
};

export type AutoTextContext = {
  kind: AutoTextKind;
  now: Date;
  dueAt: Date;
  settings: AutoTextSettings;
  lead: AutoTextLead | null;
  isTestLead: boolean;
  /** Blacklist / do-not-call / do-not-contact / wrong number (claim_outbound_call's check). */
  doNotContact: boolean;
  /** Replied NO/STOP to an automatic text. */
  autoTextOptedOut: boolean;
  /** Opted out of patient SMS (reminder STOP). */
  smsOptedOut: boolean;
  /** Another intro reached this phone in the last INTRO_REPEAT_DAYS. */
  recentIntroToPhone: boolean;
  /** Intro/nudge texts already sent to this lead (or phone) today. */
  autoTextsSentToday: number;
  calls: AutoTextCall[];
  /** A rep is in a live Sales Call session and not on a call. */
  repFree: boolean;
  /**
   * Legal leads: the queue's own view of the lead, worked out by the database
   * (Hair's status names and queue rules don't apply to Legal clients).
   */
  leadState?: { status: string | null; excluded: boolean; callbackBooked: boolean } | null;
  /**
   * Legal nudges: a firm serving the client's city still has shows left.
   * false = every firm is out of shows, so "free now" would invite a call
   * that can't end in a booking.
   */
  showsAvailable?: boolean;
};

export type AutoTextDecision =
  | { action: "send" }
  | { action: "skip"; reason: string }
  | { action: "defer"; until: Date; reason: string };

const SENDABLE_INTRO = new Set(["new", "no_answer"]);

export function isAustralianMobile(phone: string | null | undefined): boolean {
  const digits = (phone ?? "").replace(/[^0-9]/g, "");
  return /^614\d{8}$/.test(digits) || /^04\d{8}$/.test(digits) || /^4\d{8}$/.test(digits);
}

export function decideAutoText(c: AutoTextContext): AutoTextDecision {
  const { kind, now, settings: s, lead } = c;
  if (!s.enabled) return { action: "skip", reason: "switched_off" };
  if (kind === "intro" && !s.intro_enabled) return { action: "skip", reason: "switched_off" };
  if (kind === "nudge" && !s.nudge_enabled) return { action: "skip", reason: "switched_off" };
  if (!lead) return { action: "skip", reason: "lead_missing" };
  if (c.isTestLead) return { action: "skip", reason: "test_lead" };
  if (!isAustralianMobile(lead.phone)) return { action: "skip", reason: "not_a_mobile" };
  if (c.doNotContact) return { action: "skip", reason: "do_not_contact" };
  if (c.autoTextOptedOut) return { action: "skip", reason: "opted_out" };
  if (c.smsOptedOut) return { action: "skip", reason: "sms_opted_out" };

  // The "thanks, we'll call you" answer to their own message: no hours/day cap.
  if (kind === "reply_ack") return { action: "send" };

  const state = c.leadState;
  if (state ? state.excluded : isExcluded(lead, now)) return { action: "skip", reason: "not_in_queue" };
  if (state ? state.callbackBooked : callbackWindow(lead, now) === "future") return { action: "skip", reason: "callback_booked" };
  const status = state ? (state.status ?? "") : normaliseStatus(lead.status, lead);
  if (kind === "intro") {
    if (!SENDABLE_INTRO.has(status)) return { action: "skip", reason: "status_changed" };
    // Only a conversation about THIS enquiry counts: someone we spoke to
    // months ago who enquires again still gets the "expect our call" text.
    const since = ms(lead.created_at) || 0;
    if (c.calls.some((x) => isConnectedCall(x) && ms(x.called_at) >= since)) return { action: "skip", reason: "already_spoke" };
    if (c.recentIntroToPhone) return { action: "skip", reason: "repeat_enquiry" };
    if (now.getTime() - c.dueAt.getTime() > INTRO_STALE_MS) return { action: "skip", reason: "too_late" };
  } else {
    // Only leads the team has marked "no answer".
    if (status !== "no_answer") return { action: "skip", reason: "status_changed" };
    if (countMissedCalls(c.calls, now, nudgeCountFrom(s.business)) < s.nudge_after_missed) return { action: "skip", reason: "answered_since" };
    if (c.showsAvailable === false) return { action: "skip", reason: "no_shows_left" };
    if (now.getTime() - c.dueAt.getTime() > NUDGE_EXPIRY_MS) return { action: "skip", reason: "no_rep_free_in_time" };
  }

  if (!isWithinSendingHours(now, s)) return { action: "defer", until: nextSendingTime(now, s), reason: "outside_hours" };
  if (c.autoTextsSentToday >= 1) {
    const tomorrow = nextSendingTime(new Date(zonedDayStart(now, s.timezone).getTime() + 26 * 3600_000), s);
    return { action: "defer", until: tomorrow, reason: "daily_cap" };
  }
  if (c.calls.some((x) => isLiveCall(x, now))) {
    return { action: "defer", until: new Date(now.getTime() + WAIT_FOR_CALL_MS), reason: "on_a_call" };
  }
  if (kind === "nudge" && !c.repFree) {
    return { action: "defer", until: new Date(now.getTime() + WAIT_FOR_REP_MS), reason: "no_rep_free" };
  }
  return { action: "send" };
}

export function bodyFor(kind: AutoTextKind, s: AutoTextSettings): string {
  return kind === "intro" ? s.intro_body : kind === "nudge" ? s.nudge_body : s.no_rep_reply_body;
}

/** vCard 3.0 for the number the lead will be called from. */
export function contactCard(number: string, name: string = CONTACT_CARD_NAME): string {
  const tel = `+${number.replace(/[^0-9]/g, "")}`;
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:;${name};;;`,
    `FN:${name}`,
    `ORG:${name}`,
    `TEL;TYPE=CELL,VOICE:${tel}`,
    "END:VCARD",
    "",
  ].join("\r\n");
}

/** Path of the public contact-card route for a sending number. */
export function contactCardPath(number: string): string {
  return `/api/public/contact-card/${number.replace(/[^0-9]/g, "")}.vcf`;
}
