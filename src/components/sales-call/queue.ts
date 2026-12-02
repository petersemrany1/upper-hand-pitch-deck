import { type StatusKey, isRetiredRawStatus, isReturningLead, normaliseStatus } from "./status";
import { retryAssignment, type RetryProgress } from "./retry-assignments";

// ---------------------------------------------------------------------------
// Session queue rules (pure — no React, no Supabase — so they can be tested).
//
// Order: REPLIED (answered an automatic text since their last dial, first
//        reply first — "Replied to text — call now", ahead of everything)
//      → NEW (never called, newest first)
//      → NO ANSWER (newest enquiry first)
//      → THE REST (chase-ups, expired callbacks, anything else; newest first)
// Finish this first pass before serving any afternoon second turns.
//
// Every lead is served at most once per day, except leads in their first
// YOUNG_LEAD_DAYS since first call, which get one turn before noon and one
// after. Scheduled callbacks are NOT part of this queue: they surface at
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
  /** Latest reply to an automatic text (meta_leads.auto_text_replied_at). */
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
  retry?: RetryProgress;
};

export type HistoryMap = Record<string, CallHistory | undefined>;

export const YOUNG_LEAD_DAYS = 14;
export const NOON_HOUR = 12;
export const CALLBACK_WINDOW_MS = 60 * 60 * 1000;

const EMPTY: CallHistory = { attempts: 0, firstCallAt: null, lastAttemptAt: null, todayAttempts: 0, todayFirstAttemptAt: null, todayLastAttemptAt: null };
/** A sitting is up to two dials (call, no answer, call straight back). */
export const DIALS_PER_SITTING = 2;

export const historyFor = (h: HistoryMap, id: string): CallHistory => h[id] ?? EMPTY;

const ms = (iso: string | null | undefined): number => {
  if (!iso) return NaN;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : NaN;
};

const isAfternoon = (d: Date) => d.getHours() >= NOON_HOUR;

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
 * Has this lead had its turn(s) for today? One sitting a day for everyone;
 * a young lead whose sitting was before noon gets a second sitting after
 * noon. A sitting is up to DIALS_PER_SITTING dials, so the morning's
 * call-and-call-back doesn't use up the afternoon.
 */
export function isDueToday(h: CallHistory, now: Date): boolean {
  if (h.todayAttempts === 0) return true;
  if (h.todayAttempts > DIALS_PER_SITTING) return false;
  if (!isYoungLead(h, now)) return false;
  const last = ms(h.todayLastAttemptAt ?? h.todayFirstAttemptAt);
  if (!Number.isFinite(last)) return false;
  return !isAfternoon(new Date(last)) && isAfternoon(now);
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

export type QueueGroup = "replied" | "new" | "retry" | "no_answer" | "rest";

/**
 * The lead replied to an automatic text and nobody has dialled them since.
 * Unknown history counts as "not dialled since" only when the caller says so.
 */
const DO_NOT_CONTACT = new Set(["blacklisted", "do_not_call", "do_not_contact", "wrong_number"]);

export function hasUnansweredTextReply(l: QueueLead, h: CallHistory): boolean {
  if (DO_NOT_CONTACT.has((l.status ?? "").trim().toLowerCase())) return false;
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
    if (hasUnansweredTextReply(l, historyFor(history, l.id))) return true;
    // A scheduled callback that hasn't expired is served by dueCallbackIds().
    const w = callbackWindow(l, now);
    if (w === "future" || w === "live") return false;
    return hasPendingRetry(l, historyFor(history, l.id), input.repId) || isDueToday(historyFor(history, l.id), now);
  });

  const created = (l: L) => ms(l.created_at) || 0;
  // Recency wins over city priority; priority only breaks identical timestamps.
  const newest = (a: L, b: L) => created(b) - created(a)
    || Number(isPriority(b)) - Number(isPriority(a)) || a.id.localeCompare(b.id);

  const groups: Record<QueueGroup, L[]> = { replied: [], new: [], retry: [], no_answer: [], rest: [] };
  const group: Record<string, QueueGroup> = {};
  for (const l of eligible) {
    const h = historyFor(history, l.id);
    const g = hasUnansweredTextReply(l, h) ? "replied" : hasPendingRetry(l, h, input.repId) ? "retry" : groupFor(l, h);
    groups[g].push(l);
    group[l.id] = g;
  }

  // Whoever has waited longest since replying goes first.
  groups.replied.sort((a, b) => ms(a.auto_text_replied_at) - ms(b.auto_text_replied_at) || a.id.localeCompare(b.id));
  groups.new.sort(newest);
  groups.retry.sort(newest);
  groups.no_answer.sort(newest);
  groups.rest.sort(newest);

  const ordered = [...groups.new, ...groups.retry, ...groups.no_answer, ...groups.rest];
  const firstTurn = (l: L) => group[l.id] === "retry" || historyFor(history, l.id).todayAttempts === 0;
  const order = [...groups.replied, ...ordered.filter(firstTurn), ...ordered.filter(l => !firstTurn(l))].map(l => l.id);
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
      if (isDial) h.todayAttempts += 1;
      if (!h.todayFirstAttemptAt || t < ms(h.todayFirstAttemptAt)) h.todayFirstAttemptAt = row.called_at;
      if (isDial && (!h.todayLastAttemptAt || t > ms(h.todayLastAttemptAt))) h.todayLastAttemptAt = row.called_at;
    }
    out[row.lead_id] = h;
  }
  return out;
}
