// "Learn from Nina" (Peter, 2026-12-13): every rep listens to Nina's latest
// booking calls. Pure rules here (tested); data access in learn-calls.functions.ts.

/** Nina Sinclair — books about half the people she reaches. */
export const MODEL_REP_ID = "b66abb26-82cf-4399-94b0-f0514ccb78c3";
export const MODEL_REP_NAME = "Nina";
export const MODEL_CALL_COUNT = 15;
/** Progress row in rep_module_progress; seen_beats holds the listened call ids. */
export const LISTEN_MODULE_SLUG = "listen-nina-calls";
/** A call counts as listened once this share of it has actually played. */
export const LISTENED_SHARE = 0.9;
/** The booking conversation is a real talk, not a quick confirm. */
export const MIN_BOOKING_CALL_SECONDS = 120;

export type BookedLead = { id: string; first_name: string | null; deposit_paid_at: string | null };
export type RecordedCall = {
  id: string;
  lead_id: string | null;
  rep_id: string | null;
  called_at: string;
  duration_seconds: number | null;
  recording_url: string | null;
};
export type ModelCall = {
  id: string;
  firstName: string;
  bookedAt: string | null;
  calledAt: string;
  seconds: number;
  recordingUrl: string;
};

/**
 * The call that made each booking: the longest recorded call (2 min+) up to
 * the deposit. Kept only when the model rep made it. Leads come newest
 * booking first; returns at most `count`.
 */
export function pickModelCalls(
  leads: BookedLead[],
  calls: RecordedCall[],
  repId: string = MODEL_REP_ID,
  count: number = MODEL_CALL_COUNT,
): ModelCall[] {
  const byLead = new Map<string, RecordedCall[]>();
  for (const c of calls) {
    if (!c.lead_id || !c.recording_url || (c.duration_seconds ?? 0) < MIN_BOOKING_CALL_SECONDS) continue;
    const list = byLead.get(c.lead_id) ?? [];
    list.push(c);
    byLead.set(c.lead_id, list);
  }
  const out: ModelCall[] = [];
  for (const l of leads) {
    const recorded = byLead.get(l.id);
    if (!recorded?.length) continue;
    const paid = l.deposit_paid_at ? new Date(l.deposit_paid_at).getTime() : Infinity;
    const before = recorded.filter((c) => new Date(c.called_at).getTime() <= paid);
    const pool = before.length ? before : recorded;
    const best = [...pool].sort((a, b) => (b.duration_seconds ?? 0) - (a.duration_seconds ?? 0))[0];
    if (best.rep_id !== repId) continue;
    out.push({
      id: best.id,
      firstName: (l.first_name ?? "").trim() || "Patient",
      bookedAt: l.deposit_paid_at,
      calledAt: best.called_at,
      seconds: best.duration_seconds ?? 0,
      recordingUrl: best.recording_url as string,
    });
    if (out.length >= count) break;
  }
  return out;
}

/** Listened = enough of the call actually played (skipping ahead doesn't count). */
export function isListened(playedSeconds: number, totalSeconds: number): boolean {
  if (!(totalSeconds > 0)) return false;
  return playedSeconds >= totalSeconds * LISTENED_SHARE;
}

/** How many of the current calls this person has finished. */
export function listenedCount(currentIds: string[], listenedIds: unknown): number {
  const done = new Set(Array.isArray(listenedIds) ? listenedIds.filter((x): x is string => typeof x === "string") : []);
  return currentIds.filter((id) => done.has(id)).length;
}
