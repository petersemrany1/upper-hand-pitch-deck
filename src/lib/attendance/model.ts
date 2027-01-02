// Attendance Manager rules (Peter, 2026-12-28). Pure: shared by server, page and tests.
import { localInstant } from "@/legal/lib/appointment-reminders";

export type Biz = "hair" | "legal";
export const GOAL = 90;
/** Earliest normal call window. Urgent also requires an unanswered, delivered YES request. */
export const DAYS_AHEAD = 2;
export const TRIES_PER_DAY = 2;
/** Gap between two tries on the same day, so both don't land in one minute. */
export const TRY_GAP_MS = 2 * 3600_000;

export type State = "upcoming" | "unmarked" | "showed" | "noshow" | "cancelled" | "excluded";
export type Said = "yes_text" | "yes_phone" | "answered_no_yes" | "text_only" | "nothing";
/** Where a yes came from, so nobody has to take it on trust. */
export type Yes = { how: "text" | "ruby" | "marked"; who: string | null; at: number | null };
export type Visit = {
  yes?: Yes | null;
  /** They chose this time when moving, but haven't since said they're coming. */
  picked?: boolean;
  key: string;
  business: Biz;
  appointmentId: string;
  leadId: string | null;
  name: string;
  phone: string | null;
  place: string;
  rep: string | null;
  date: string;
  time: string;
  zone: string;
  /** Epoch ms of the appointment, null when the saved time can't be read. */
  at: number | null;
  state: State;
  said: Said;
  /** They replied to a text with something other than a clear yes. */
  lastReply: string | null;
};
export type Try = { at: number; answered: boolean };

export function visitInstant(date: string | null, time: string | null, zone: string): number | null {
  if (!date || !time) return null;
  try { return localInstant(date, time, zone).getTime(); } catch { return null; }
}
export function dayIn(zone: string, at: number): string {
  return new Date(at).toLocaleDateString("en-CA", { timeZone: zone });
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400_000);
}
export function addDay(date: string, days: number): string {
  return new Date(Date.parse(date + "T12:00:00Z") + days * 86400_000).toISOString().slice(0, 10);
}
/** The desk works Monday to Friday, so weekend and Monday visits come forward to Thursday/Friday. */
export function listOpens(date: string): string {
  let day = date;
  for (let left = DAYS_AHEAD; left > 0; ) {
    day = addDay(day, -1);
    const dow = new Date(day + "T12:00:00Z").getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return day;
}

export function visitState(row: { outcome: string | null; status?: string | null; disqualified_at: string | null }, at: number | null, date: string, today: string, now: number): State {
  if (row.disqualified_at || row.outcome === "disqualified") return "excluded";
  if (row.status === "cancelled") return "cancelled";
  if (row.outcome === "noshow" || (row.status === "no_show" && !row.outcome)) return "noshow";
  if (row.outcome === "show" || row.outcome === "proceeded" || row.outcome === "signed") return "showed";
  return (at === null ? date < today : at <= now) ? "unmarked" : "upcoming";
}

export type CallReason = "callback" | "rang_back" | "replied" | "today" | "due" | "waiting" | "done_today";
export type CallStatus = { reason: CallReason; callNow: boolean; triesToday: number; note: string };

/** Where an unconfirmed upcoming visit sits on the call list, or null when it isn't on it yet. */
export function callStatus(v: Pick<Visit, "date" | "zone" | "at" | "state" | "said" | "lastReply">, tries: Try[], extra: { callbackAt: number | null; rangBackAt: number | null; repliedAt: number | null }, now: number, requestDue = false): CallStatus | null {
  if (v.state !== "upcoming" || v.said === "yes_text" || v.said === "yes_phone") return null;
  const today = dayIn(v.zone, now);
  const lastTry = tries.reduce((t, c) => Math.max(t, c.at), 0);
  const triesToday = tries.filter((t) => dayIn(v.zone, t.at) === today).length;
  const base = { triesToday };
  // They asked for a time, or came back to us: that beats the usual timetable.
  if (extra.rangBackAt && extra.rangBackAt > lastTry) return { ...base, reason: "rang_back", callNow: true, note: "Rang you back" };
  if (extra.callbackAt && extra.callbackAt > lastTry)
    return extra.callbackAt <= now
      ? { ...base, reason: "callback", callNow: true, note: "Asked to be called now" }
      : { ...base, reason: "callback", callNow: false, note: "Asked for a call later" };
  if (extra.repliedAt && extra.repliedAt > lastTry) return { ...base, reason: "replied", callNow: true, note: "Texted back, read it first" };
  if (!requestDue && today < listOpens(v.date)) return null;
  if (requestDue) {
    if (today >= v.date || triesToday || tries.length >= 2)
      return { ...base, reason: "done_today", callNow: false, note: "No further confirmation calls today" };
    const open = localInstant(today, "14:00", v.zone).getTime();
    if (now < open) return { ...base, reason: "waiting", callNow: false, note: "Call at 2pm local time if still unconfirmed" };
    if (now >= localInstant(today, "18:00", v.zone).getTime())
      return { ...base, reason: "done_today", callNow: false, note: "Afternoon call window closed" };
    return { ...base, reason: "due", callNow: true, note: "No reply to the YES request" };
  }
  // Morning of the visit: one last call.
  if (today === v.date)
    return triesToday >= 1
      ? { ...base, reason: "done_today", callNow: false, note: "Last call made" }
      : { ...base, reason: "today", callNow: true, note: "Last call, they're due today" };
  if (triesToday >= TRIES_PER_DAY) return { ...base, reason: "done_today", callNow: false, note: "Tried twice today" };
  if (lastTry && now - lastTry < TRY_GAP_MS) return { ...base, reason: "waiting", callNow: false, note: "Try again this afternoon" };
  return { ...base, reason: "due", callNow: true, note: triesToday ? "Second try today" : tries.length ? "No answer yet" : "Hasn't said yes" };
}

/** No-shows to ring and re-book: two tries a day, up to six in all. */
export const WIN_BACK_TRIES = 6;
export function chaseStatus(zone: string, tries: Try[], extra: { callbackAt: number | null; rangBackAt: number | null; repliedAt: number | null }, now: number): CallStatus {
  const lastTry = tries.reduce((t, c) => Math.max(t, c.at), 0);
  const triesToday = tries.filter((t) => dayIn(zone, t.at) === dayIn(zone, now)).length;
  if (extra.rangBackAt) return { triesToday, reason: "rang_back", callNow: true, note: "Rang you back" };
  if (extra.callbackAt && extra.callbackAt > lastTry)
    return { triesToday, reason: "callback", callNow: extra.callbackAt <= now, note: extra.callbackAt <= now ? "Asked to be called now" : "Asked for a call later" };
  if (extra.repliedAt) return { triesToday, reason: "replied", callNow: true, note: "Texted back, read it first" };
  if (tries.length >= WIN_BACK_TRIES) return { triesToday, reason: "done_today", callNow: false, note: `Tried ${tries.length} times` };
  if (triesToday >= TRIES_PER_DAY) return { triesToday, reason: "done_today", callNow: false, note: "Tried twice today" };
  if (lastTry && now - lastTry < TRY_GAP_MS) return { triesToday, reason: "waiting", callNow: false, note: "Try again this afternoon" };
  return { triesToday, reason: "due", callNow: true, note: tries.length ? "Missed their visit, no answer yet" : "Missed their visit" };
}

export function byUrgency(a: { call: CallStatus; at: number | null }, b: { call: CallStatus; at: number | null }): number {
  if (a.call.callNow !== b.call.callNow) return a.call.callNow ? -1 : 1;
  const back = (c: CallStatus) => (c.reason === "rang_back" ? 0 : 1);
  if (a.call.callNow && back(a.call) !== back(b.call)) return back(a.call) - back(b.call);
  return (a.at ?? 0) - (b.at ?? 0);
}

export type Tally = { booked: number; showed: number; noshow: number; cancelled: number; unmarked: number; upcoming: number };
export function tally(rows: readonly Pick<Visit, "state">[]): Tally {
  const t: Tally = { booked: 0, showed: 0, noshow: 0, cancelled: 0, unmarked: 0, upcoming: 0 };
  for (const r of rows) {
    if (r.state === "excluded") continue;
    t.booked++;
    t[r.state]++;
  }
  return t;
}
/** Showed out of everyone with a result. Cancelled counts against; not marked yet doesn't count. */
export function score(t: Tally): number | null {
  const known = t.showed + t.noshow + t.cancelled;
  return known ? (t.showed / known) * 100 : null;
}
/** The Monday of that date's week. */
export function weekOf(date: string): string {
  return addDay(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}
/** The same count, once per group. */
export function split<T extends Pick<Visit, "state">>(rows: readonly T[], of: (r: T) => string): { name: string; t: Tally }[] {
  const by = new Map<string, T[]>();
  for (const r of rows) by.set(of(r), [...(by.get(of(r)) ?? []), r]);
  return [...by].map(([name, list]) => ({ name, t: tally(list) }));
}

export const SAID_LABEL: Record<Said, string> = {
  yes_text: "Said yes by text",
  yes_phone: "Said yes on the phone",
  answered_no_yes: "Answered the phone, no clear yes",
  text_only: "Replied to a text, no clear yes",
  nothing: "Never answered a text or a call",
};
export const SAID_ORDER: Said[] = ["yes_text", "yes_phone", "answered_no_yes", "text_only", "nothing"];

/** Choosing a new time is only a yes when the visit is already close enough to be on the call list. */
export function pickCounts(date: string, pickedOn: string): boolean {
  return listOpens(date) <= pickedOn;
}
/** A thumbs up is probably a yes, but a person should read it and decide. */
export function maybeYes(body: string | null | undefined): boolean {
  // Phones send a reaction as "👍 to 'our text'", sometimes with invisible spaces around it.
  const text = (body ?? "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
  return looksYes(text) || /^(👍|👌|✅)\p{EMod}?\s*($|(👍|👌|✅|\p{EMod}|\s)+$|to\s*['‘“"])|^(liked|loved)\s*[“"]|^reacted 👍/iu.test(text);
}
export function looksYes(body: string | null | undefined): boolean {
  return /^(yes|y|yep|yeah|confirmed?|yes[ ,!.]*(thanks|thank you|please|confirmed?|i.?ll be there|see you.*))[ !.👍]*$/iu.test((body ?? "").trim());
}
