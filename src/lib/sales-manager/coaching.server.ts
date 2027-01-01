import { implementation, type FollowCheck } from "../sales-director/evidence";
import { sydneyTodayISO } from "../timezone";
import {
  stages,
  type Scored,
  type Stage,
  type BusinessHistory,
  type Totals,
  type Reason,
  type Checkpoint,
} from "./model";

const next: Record<string, string> = {
  Cost: "Ask which cost is holding them back before discussing options.",
  Comparing:
    "Ask what they are comparing and what would make the choice easier.",
  Timing: "If they can’t talk safely, agree a specific time to reconnect.",
  Deposit: "Check what is unclear about the deposit and refund.",
  "Another decision maker": "Ask what they need to discuss before deciding.",
};
// One enquiry per topic denominator. Do not treat an absent match as a skipped step.
export function processSignals(rows: Scored[]) {
  const cases = new Map<number, Set<Stage>>();
  for (const c of rows) {
    if (!c.answered || !c.held || c.fallback || !c.readable) continue;
    const found = cases.get(c.lead) ?? new Set<Stage>();
    for (const k of c.stages) found.add(k);
    cases.set(c.lead, found);
  }
  return (Object.keys(stages) as Stage[])
    .map((stage) => ({
      stage,
      observed: [...cases.values()].filter((a) => a.has(stage)).length,
      reviewed: cases.size,
    }))
    .filter((s) => s.reviewed > 0);
}
export function obstacles(
  journeys: { live: Scored[]; last: Scored }[],
  rep?: string,
): Reason[] {
  const counts = new Map<string, number>();
  for (const { live, last } of journeys) {
    if (rep && last.rep !== rep) continue;
    const label = live
      .slice()
      .reverse()
      .find((c) => c.obstacle && !c.fallback)?.obstacle;
    if (label && next[label]) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => ({ label, count, next: next[label] }))
    .sort((a, b) => b.count - a.count);
}
const skillMap: Record<string, Stage[]> = {
  Discovery: ["discovery", "depth"],
  Callback: ["callback"],
  Commitment: ["commitment"],
  Deposit: ["booking"],
  Funding: ["funding"],
  Timing: ["opening"],
  "Decision maker": ["commitment"],
};
export function followThrough(
  h: BusinessHistory,
  rep: string,
  now: number,
  totals: (rows: Scored[], paid: number) => Totals,
): Checkpoint | undefined {
  const own = h.rows.filter(
    (c) => c.rep === rep && c.repId && c.answered && c.ts <= now,
  );
  const ids = new Set(own.map((c) => c.repId));
  if (ids.size !== 1) return;
  const journal = (h.reviews ?? [])
    .filter((r) => ids.has(r.repId) && r.at <= now)
    .sort((a, b) => a.at - b.at);
  const last = journal
    .slice()
    .reverse()
    .find((n) => n.action === "coached");
  if (!last) return;
  const until = Math.min(14 * 86400000, now - last.at);
  const since = last.at - until;
  const before = own.filter((c) => c.ts >= since && c.ts < last.at);
  const after = own.filter((c) => c.ts > last.at && c.ts <= last.at + until);
  const checks: FollowCheck[] = [];
  for (const n of journal) {
    if (n.action === "coached" || n.at <= last.at) continue;
    const c = own.find((c) => c.id === n.callId && c.ts <= n.at);
    if (c)
      checks.push({
        id: c.id,
        at: c.ts,
        biz: h.biz,
        skill: n.skill,
        result: n.action,
        rep: n.repId,
      });
  }
  const reviewed = implementation(
    { biz: h.biz, rep: last.repId, skill: last.skill, at: last.at },
    checks,
  );
  if (!reviewed) return;
  const readable = after.filter((c) => c.readable && !c.fallback && c.held);
  const topics = skillMap[last.skill] ?? [];
  const count = (a: number, b: number) =>
    h.leads.filter(
      (l) =>
        l.owner === rep &&
        l.booked != null &&
        l.paid != null &&
        l.paid >= a &&
        l.paid < b,
    ).length;
  return {
    skill: last.skill,
    since: sydneyTodayISO(new Date(last.at)),
    verified: reviewed.d,
    applied: reviewed.n,
    missed: reviewed.d - reviewed.n,
    repeated: reviewed.repeated,
    observed: readable.filter((c) => topics.some((k) => c.stages.includes(k)))
      .length,
    readable: topics.length ? readable.length : 0,
    before: totals(before, count(since, last.at)),
    after: totals(after, count(last.at, last.at + until)),
  };
}
export function checkProcessQuality(h: BusinessHistory) {
  const byId = new Map<number, Scored[]>();
  for (const c of h.rows)
    if (c.answered) {
      const a = byId.get(c.lead) ?? [];
      a.push(c);
      byId.set(c.lead, a);
    }
  for (const l of h.leads) {
    const calls = byId.get(l.key) ?? [];
    if (calls.some((c) => c.requestStop)) l.noContact = true;
    if (l.test || l.blocked) continue;
    const rejected =
      /^(did_not_qualify|disqualified|not_qualified|knocked_back)$/.test(
        l.status,
      );
    const paid = l.booked != null && l.paid != null;
    if (paid && rejected && l.fit !== "failed") {
      l.qualityNote = "Payment and disqualification are both recorded.";
      continue;
    }
    if (rejected && !paid && l.fit !== "passed" && l.fit !== "failed") {
      const intent = calls.some(
        (c) =>
          c.held &&
          !c.fallback &&
          c.stages.includes("commitment") &&
          (c.stages.includes("booking") || c.stages.includes("funding")),
      );
      if (intent && !l.noContact)
        l.qualityNote =
          "Readiness and booking or funding came up before disqualification. Check whether a valid reason was recorded.";
    }
  }
}
