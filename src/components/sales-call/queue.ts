import { type StatusKey, isRetiredRawStatus, isReturningLead, normaliseStatus } from "./status";
import { retryAssignment, type RetryProgress } from "./retry-assignments";

// ---------------------------------------------------------------------------
// Session queue rules (pure — no React, no Supabase — so they can be tested).
//
// Order: REPLIED (answered an automatic text since their last dial, first
//        reply first — "Replied to text — call now", ahead of everything)
//      → MISSED CALLBACKS (a callback whose day passed with no dial at or
//        after its time; missed in the last MISSED_CALLBACK_PRIORITY_DAYS,
//        longest-waiting first — the next call for whoever is online)
//      → NEW (never called, newest first)
//      → NEW LEADS' NEXT ROUNDS (first YOUNG_LEAD_DAYS = 3 days) fewest rounds
//        today first, then newest enquiry — every 2 hours, ahead of no-answers
//      → OLDER MISSED CALLBACKS (missed longer ago; most recent first)
//      → NO-ANSWERS (older leads; newest enquiry first, down the list)
//
// Older leads get one round a day. New leads get up to ROUNDS_PER_DAY
// rounds, each at least ROUND_GAP_MS (2 h) after the last dial (Peter, 2026-12-10:
// pickups are 15–23% a dial in a lead's first 3 days, 3–11% after). A round is a
// double dial (call, no answer, call straight back). Reps share one pool,
// so the best lead goes to whichever rep is free next. Scheduled callbacks are NOT part of this queue: they surface at
// their time via dueCallbackIds() and stay live until they're dialled or the
// day ends (at least CALLBACK_WINDOW_MS), so a promised call is never dropped.
// ---------------------------------------------------------------------------

export type QueueLead = {
  id: string;
  status: string | null;
  created_at: string;
  callback_scheduled_at: string | null;
  booking_date?: string | null;
  lead_class?: string | null;
  raw_payload?: unknown;
  /** Set when a newer enquiry from the same person replaced this record. */
  superseded_by_lead_id?: string | null;
  /** Latest reply to an automatic text, or a ring-back that rang nobody (meta_leads.auto_text_replied_at). */
  auto_text_replied_at?: string | null;
};

export type CallHistory = {
  /** All-time dial attempts. */
  attempts: number;
  firstCallAt: string | null;
  lastAttemptAt: string | null;
  /** Attempts so far today (local time). */
  todayAttempts: number;
  todayFirstAttemptAt: string | null;
  todayLastAttemptAt: string | null;
  /** Rounds started today (dials more than ROUND_SPLIT_MS apart start a new one). */
  todayRounds?: number;
  retry?: RetryProgress;
};

export type HistoryMap = Record<string, CallHistory | undefined>;

/** New leads: their first 3 days (from the first dial). After that they are no-answers. */
export const YOUNG_LEAD_DAYS = 3;
export const NOON_HOUR = 12;
export const CALLBACK_WINDOW_MS = 60 * 60 * 1000;

const EMPTY: CallHistory = { attempts: 0, firstCallAt: null, lastAttemptAt: null, todayAttempts: 0, todayFirstAttemptAt: null, todayLastAttemptAt: null };
/** A sitting is up to two dials (call, no answer, call straight back). */
export const DIALS_PER_SITTING = 2;
/** Young leads: up to five double-dial rounds a day. */
export const ROUNDS_PER_DAY = 5;
/** New leads come back every 2 hours. */
export const ROUND_GAP_MS = 2 * 60 * 60 * 1000;
/** Dials closer than this belong to the same round. */
export const ROUND_SPLIT_MS = 15 * 60 * 1000;

/** Rounds started today; older history objects only carry a dial count. */
export const roundsToday = (h: CallHistory): number =>
  h.todayRounds ?? Math.ceil(h.todayAttempts / DIALS_PER_SITTING);

export const historyFor = (h: HistoryMap, id: string): CallHistory => h[id] ?? EMPTY;

const ms = (iso: string | null | undefined): number => {
  if (!iso) return NaN;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : NaN;
};


/** Statuses that never enter the queue. */
const NEVER_CALLED: ReadonlySet<StatusKey> = new Set<StatusKey>([
  "on_hold",
  "not_interested",
  "booked_deposit_paid",
  "booked_no_deposit",
  "already_booked",
  "had_convo_no_sale",
  "dropped",
]);

export function isExcluded(l: QueueLead, now: Date = new Date()): boolean {
  if (isRetiredRawStatus(l.status)) return true;
  if (isReturningLead(l.lead_class)) return true;
  // A newer enquiry replaced this record: that one is the live lead (and holds
  // any booking/deposit). Dialling this one shows reps "no booking, no deposit"
  // for someone already booked (Shannon Gilson, 2026-12-09).
  if (l.superseded_by_lead_id && l.superseded_by_lead_id !== l.id) return true;
  // A booking in the diary locks the lead out, whatever its status says.
  if (l.booking_date) {
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const b = new Date(`${String(l.booking_date).slice(0, 10)}T00:00:00`);
    if (Number.isFinite(b.getTime()) && b.getTime() >= today.getTime()) return true;
  }
  return NEVER_CALLED.has(normaliseStatus(l.status, l));
}

/** Within the first YOUNG_LEAD_DAYS of being called (or never called yet). */
export function isYoungLead(h: CallHistory, now: Date): boolean {
  const first = ms(h.firstCallAt);
  if (!Number.isFinite(first)) return true;
  const a = new Date(first); a.setHours(0, 0, 0, 0);
  const b = new Date(now); b.setHours(0, 0, 0, 0);
  const days = Math.floor((b.getTime() - a.getTime()) / 86400000) + 1;
  return days <= YOUNG_LEAD_DAYS;
}

/**
 * Is this lead due a round now? Everyone gets one round a day. A young lead
 * gets up to ROUNDS_PER_DAY, each ROUND_GAP_MS after its last dial — so a
 * lead Bec tried at 9am comes back to whoever is free from 11am.
 */
export function isDueToday(h: CallHistory, now: Date): boolean {
  if (h.todayAttempts === 0) return true;
  if (!isYoungLead(h, now)) return false;
  if (roundsToday(h) >= ROUNDS_PER_DAY) return false;
  const last = ms(h.todayLastAttemptAt ?? h.todayFirstAttemptAt);
  if (!Number.isFinite(last)) return false;
  return now.getTime() - last >= ROUND_GAP_MS;
}

/** When a callback due at `t` stops being live: the end of that day, or an hour on if later. */
export function callbackLiveUntil(t: number): number {
  const endOfDay = new Date(t);
  endOfDay.setHours(23, 59, 59, 999);
  return Math.max(t + CALLBACK_WINDOW_MS, endOfDay.getTime());
}

/** A scheduled callback that is live right now: from its time until the end of that day. */
export function callbackWindow(l: QueueLead, now: Date): "future" | "live" | "expired" | "none" {
  const t = ms(l.callback_scheduled_at);
  if (!Number.isFinite(t)) return "none";
  const n = now.getTime();
  if (n < t) return "future";
  if (n <= callbackLiveUntil(t)) return "live";
  return "expired";
}

/**
 * Callbacks that should be put in front of the rep right now, earliest
 * first. A callback already actioned (a dial at or after its time) is done.
 */
export function dueCallbackIds<L extends QueueLead>(leads: L[], history: HistoryMap, now: Date, isPaused: (l: L) => boolean = () => false): string[] {
  return leads
    .filter((l) => !isExcluded(l, now) && !isPaused(l))
    .filter((l) => callbackWindow(l, now) === "live")
    .filter((l) => {
      const last = ms(historyFor(history, l.id).lastAttemptAt);
      const t = ms(l.callback_scheduled_at);
      return !(Number.isFinite(last) && last >= t);
    })
    .sort((a, b) => ms(a.callback_scheduled_at) - ms(b.callback_scheduled_at))
    .map((l) => l.id);
}

export type QueueGroup = "replied" | "callback" | "new" | "retry" | "no_answer" | "rest";

/** A dial this soon before the callback time counts as making the callback. */
export const CALLBACK_EARLY_MS = 15 * 60 * 1000;
/** Missed callbacks this recent go straight to the top; older ones after new leads' rounds. */
export const MISSED_CALLBACK_PRIORITY_DAYS = 14;

/**
 * A callback nobody made: its live window (the rest of its day) is over and
 * there has been no dial at or after its time. Before this rule such a lead
 * fell to the very bottom of the queue, behind every old no-answer, and was
 * never called (Peter, 2026-12-13: callbacks made on time book 23%, missed 4%).
 */
export function isMissedCallback(l: QueueLead, h: CallHistory, now: Date): boolean {
  const t = ms(l.callback_scheduled_at);
  if (!Number.isFinite(t)) return false;
  if (callbackWindow(l, now) !== "expired") return false;
  const s = normaliseStatus(l.status, l);
  if (s !== "callback_scheduled" && s !== "had_convo_chase_up") return false;
  const last = ms(h.lastAttemptAt);
  return !(Number.isFinite(last) && last >= t - CALLBACK_EARLY_MS);
}

/**
 * The lead replied to an automatic text and nobody has dialled them since.
 * Unknown history counts as "not dialled since" only when the caller says so.
 */
const DO_NOT_CONTACT = new Set(["blacklisted", "do_not_call", "do_not_contact", "wrong_number"]);

export function hasUnansweredTextReply(l: QueueLead, h: CallHistory, now: Date = new Date()): boolean {
  if (DO_NOT_CONTACT.has((l.status ?? "").trim().toLowerCase())) return false;
  // A callback booked for a later DAY: an "ok thanks" after it must not drag
  // the lead back to the top (Nicholas Davos, callback 31 Jan, 2026-12-10).
  // The callback brings them back on the day; texts still show in the Inbox.
  // A callback later today still loses to a fresh reply (call them now).
  const cb = ms(l.callback_scheduled_at);
  if (Number.isFinite(cb)) {
    const endOfToday = new Date(now); endOfToday.setHours(23, 59, 59, 999);
    if (cb > endOfToday.getTime()) return false;
  }
  const replied = ms(l.auto_text_replied_at);
  if (!Number.isFinite(replied)) return false;
  const last = ms(h.lastAttemptAt);
  return !Number.isFinite(last) || replied > last;
}

export type BuiltQueue = {
  /** Ordered lead ids to serve. */
  order: string[];
  group: Record<string, QueueGroup>;
};

export function groupFor(l: QueueLead, h: CallHistory): QueueGroup {
  const s = normaliseStatus(l.status, l);
  if (s === "new" && h.attempts === 0) return "new";
  if (s === "no_answer" || (s === "new" && h.attempts > 0)) return "no_answer";
  return "rest";
}

export function hasPendingRetry(l: QueueLead, h: CallHistory, repId?: string | null): boolean {
  const r = retryAssignment(l);
  const s = normaliseStatus(l.status, l);
  return Boolean(r && r.repId === repId && (s === "new" || s === "no_answer")
    && h.retry?.batchId === r.batchId && h.retry.repId === repId
    && h.retry.requestedAt === r.requestedAt && h.retry.calledAt === null);
}

export function buildQueue<L extends QueueLead>(input: {
  leads: L[];
  history: HistoryMap;
  now: Date;
  isPaused?: (l: L) => boolean;
  isPriority?: (l: L) => boolean;
  /** Unknown history is not evidence that a lead has never been called. */
  requireHistory?: boolean;
  repId?: string | null;
}): BuiltQueue {
  const { leads, history, now } = input;
  const isPaused: (l: L) => boolean = input.isPaused ?? (() => false);
  const isPriority: (l: L) => boolean = input.isPriority ?? (() => false);

  const eligible = leads.filter((l) => {
    if (input.requireHistory && history[l.id] === undefined) return false;
    if (isPaused(l) || isExcluded(l, now)) return false;
    // They texted back: call now, whatever today's turns or callbacks say.
    if (hasUnansweredTextReply(l, historyFor(history, l.id), now)) return true;
    // A scheduled callback that hasn't expired is served by dueCallbackIds().
    const w = callbackWindow(l, now);
    if (w === "future" || w === "live") return false;
    // A missed callback is owed a call: it never waits for its daily turn.
    if (isMissedCallback(l, historyFor(history, l.id), now)) return true;
    return hasPendingRetry(l, historyFor(history, l.id), input.repId) || isDueToday(historyFor(history, l.id), now);
  });

  const created = (l: L) => ms(l.created_at) || 0;
  // Recency wins over city priority; priority only breaks identical timestamps.
  const newest = (a: L, b: L) => created(b) - created(a)
    || Number(isPriority(b)) - Number(isPriority(a)) || a.id.localeCompare(b.id);

  const groups: Record<QueueGroup, L[]> = { replied: [], callback: [], new: [], retry: [], no_answer: [], rest: [] };
  const group: Record<string, QueueGroup> = {};
  for (const l of eligible) {
    const h = historyFor(history, l.id);
    const g = hasUnansweredTextReply(l, h, now) ? "replied"
      : isMissedCallback(l, h, now) ? "callback"
      : hasPendingRetry(l, h, input.repId) ? "retry" : groupFor(l, h);
    groups[g].push(l);
    group[l.id] = g;
  }

  // Whoever has waited longest since replying goes first.
  groups.replied.sort((a, b) => ms(a.auto_text_replied_at) - ms(b.auto_text_replied_at) || a.id.localeCompare(b.id));
  groups.new.sort(newest);
  groups.retry.sort(newest);
  groups.no_answer.sort(newest);
  groups.rest.sort(newest);

  // Fresh leads before old ones, whatever round they're on: an old lead's
  // first round must not push a fresh lead's later rounds off the day.
  const followUps = [...groups.no_answer, ...groups.rest];
  const young = followUps.filter((l) => isYoungLead(historyFor(history, l.id), now))
    .sort((a, b) => roundsToday(historyFor(history, a.id)) - roundsToday(historyFor(history, b.id))
      || Number(group[a.id] === "rest") - Number(group[b.id] === "rest") || newest(a, b));
  const old = followUps.filter((l) => !isYoungLead(historyFor(history, l.id), now));
  // Missed callbacks: recent ones longest-waiting first at the top; older
  // ones (the backlog) most recent first, after the new leads' rounds.
  const cbAt = (l: L) => ms(l.callback_scheduled_at);
  const recentCutoff = now.getTime() - MISSED_CALLBACK_PRIORITY_DAYS * 86400000;
  const recentMissed = groups.callback.filter((l) => cbAt(l) >= recentCutoff)
    .sort((a, b) => cbAt(a) - cbAt(b) || a.id.localeCompare(b.id));
  const olderMissed = groups.callback.filter((l) => cbAt(l) < recentCutoff)
    .sort((a, b) => cbAt(b) - cbAt(a) || a.id.localeCompare(b.id));
  const order = [...groups.replied, ...recentMissed, ...groups.new, ...groups.retry, ...young, ...olderMissed, ...old].map(l => l.id);
  return { order, group };
}

/**
 * Builds the per-lead history the queue needs from raw call rows.
 * `allCalls` is every call for the loaded leads (oldest first is fine);
 * `now` decides what "today" means (local time).
 */
export function buildHistory(
  allCalls: { lead_id: string | null; called_at: string | null; direction?: string | null }[],
  now: Date,
): HistoryMap {
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const out: Record<string, CallHistory> = {};
  const todayDials: Record<string, number[]> = {};
  for (const row of allCalls) {
    if (!row.lead_id || !row.called_at) continue;
    const t = ms(row.called_at);
    if (!Number.isFinite(t)) continue;
    const h = out[row.lead_id] ?? { ...EMPTY };
    // An INBOUND call is the lead ringing US. It belongs on the timeline (so
    // "Day N" and first-contact still work) but it is NOT one of our dial
    // attempts: counting it made the 10-minute double-dial guard cancel the
    // very ring-back we want to serve next.
    const isDial = (row.direction ?? "outbound") !== "inbound";
    if (isDial) h.attempts += 1;
    if (!h.firstCallAt || t < ms(h.firstCallAt)) h.firstCallAt = row.called_at;
    if (isDial && (!h.lastAttemptAt || t > ms(h.lastAttemptAt))) h.lastAttemptAt = row.called_at;
    if (t >= dayStart.getTime()) {
      if (isDial) {
        h.todayAttempts += 1;
        (todayDials[row.lead_id] ??= []).push(t);
      }
      if (!h.todayFirstAttemptAt || t < ms(h.todayFirstAttemptAt)) h.todayFirstAttemptAt = row.called_at;
      if (isDial && (!h.todayLastAttemptAt || t > ms(h.todayLastAttemptAt))) h.todayLastAttemptAt = row.called_at;
    }
    out[row.lead_id] = h;
  }
  for (const [id, times] of Object.entries(todayDials)) {
    times.sort((a, b) => a - b);
    out[id].todayRounds = times.filter((t, i) => i === 0 || t - times[i - 1] > ROUND_SPLIT_MS).length;
  }
  return out;
}
