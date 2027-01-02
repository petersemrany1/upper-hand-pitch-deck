import { ageGroup, type Sample } from "./diagnosis";
import { stages, type Stage } from "./model";

// Compare distinct enquiries, not multiple votes for the same person. Only
// the first full sales conversation in the period supplies the behaviour.
// Later follow-ups determine the outcome, never extra opportunities for a hit.
export function matchedLearning(
  rows: Sample[],
  sources: Map<string, { key: string }> | null,
) {
  const byLead = new Map<string, Sample[]>();
  for (const row of rows) {
    if (!row.call.answered) continue;
    const group = byLead.get(row.leadId) ?? [];
    group.push(row);
    byLead.set(row.leadId, group);
  }
  const groups = new Map<string, { paid: Sample[]; open: Sample[] }>();
  for (const journey of byLead.values()) {
    const sample = journey.find((s) => s.call.held);
    if (
      !sample ||
      !sample.canStudy ||
      !sample.call.rep ||
      !sample.call.readable ||
      sample.call.fallback ||
      ageGroup(sample.age) === 3
    )
      continue;
    const win = journey.some((x) => x.call.won);
    if (!win && sample.paid) continue;
    const key = JSON.stringify([
      sample.call.rep,
      ageGroup(sample.age),
      sample.previousDials === 0 ? 0 : sample.previousDials <= 2 ? 1 : 3,
      sources?.get(sample.leadId)?.key ?? null,
    ]);
    const pair = groups.get(key) ?? { paid: [], open: [] };
    (win ? pair.paid : pair.open).push(sample);
    groups.set(key, pair);
  }
  const pairs: { win: Sample; loss: Sample }[] = [];
  for (const { paid, open } of groups.values()) {
    for (const win of paid) {
      if (!open.length) break;
      const best = open.reduce((a, b) =>
        Math.abs(b.call.ts - win.call.ts) < Math.abs(a.call.ts - win.call.ts)
          ? b
          : a,
      );
      open.splice(open.indexOf(best), 1);
      pairs.push({ win, loss: best });
    }
  }
  const sameAd = pairs.filter((p) => sources?.has(p.win.leadId)).length;
  const count = pairs.length;
  const topics = (Object.keys(stages) as Stage[]).filter(
    (k) => !["booking", "funding", "callback", "consult"].includes(k),
  );
  const results = topics
    .map((stage) => {
      const mentions = (s: Sample) => s.call.stages.includes(stage);
      const spoke = (s: Sample) =>
        s.call.turns?.some((t) => t.who === "rep" && t.stage === stage);
      const paid = pairs.filter((p) => mentions(p.win)).length,
        unpaid = pairs.filter((p) => mentions(p.loss)).length;
      return {
        stage,
        paid,
        unpaid,
        verifiedRepOnPaid: pairs.filter((p) => spoke(p.win)).length,
        verifiedRepOnUnpaid: pairs.filter((p) => spoke(p.loss)).length,
      };
    })
    .filter((t) => Math.max(t.paid, t.unpaid) >= 3 && t.paid !== t.unpaid)
    .sort((a, b) => Math.abs(b.paid - b.unpaid) - Math.abs(a.paid - a.unpaid));
  return {
    pairs: count,
    sameAd,
    unverifiedSource: count - sameAd,
    exploratoryTopics: count >= 5 ? results.slice(0, 3) : [],
  };
}
