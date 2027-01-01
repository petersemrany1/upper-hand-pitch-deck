import { expect, test } from "bun:test";
import { ageEffect, ageGroup, diagnose, questionScope } from "./diagnosis";
import { selectCalls, example } from "./analyst.server";
import type { Card, BusinessHistory, Scored, Lead } from "./model";
const date = "2027-01-02";
const sample = (
  fresh: number,
  old: number,
  freshWins: number,
  oldWins: number,
) => {
  const rows: Scored[] = [],
    leads: Lead[] = [];
  for (let i = 0; i < fresh + old; i++) {
    const ts = Date.parse("2027-01-02T00:00:00Z") + i;
    const won = i < fresh ? i < freshWins : i - fresh < oldWins;
    rows.push({
      id: "id" + i,
      lead: i,
      ts,
      stages: [],
      rep: "Nina",
      out: true,
      won,
      held: true,
      answered: true,
      seconds: 188,
    } as unknown as Scored);
    leads.push({
      key: i,
      created: ts - (i < fresh ? 500 : 8 * 86400000),
      id: "lead" + i,
      paid: won ? ts : null,
      name: "Testclient",
    } as Lead);
  }
  const card = {
    from: date,
    through: date,
    reps: [
      {
        rep: "Nina",
        answers: rows.length,
        dials: rows.length,
        held: rows.length,
        won: freshWins + oldWins,
      },
    ],
  } as Card;
  return diagnose(card, "Nina", { rows, leads } as BusinessHistory);
};
test("Compare like periods in Sydney and preserve follow-up context", () => {
  const scope = (q: string, previous = "") =>
    questionScope(
      q,
      previous ? [{ text: previous, answer: "", refs: [] }] : [],
      { from: date, through: date } as Card,
      date,
      ["Bec", "Nina"],
    );
  const q =
    "wtf why is Nina not converting compared to last week or last month? Old leads?";
  const current = scope(q);
  expect(current.reps).toEqual(["Nina"]);
  expect(current.periods).toEqual([
    { from: "2026-12-28", through: date },
    { from: "2026-12-21", through: "2026-12-27" },
    { from: "2027-01-01", through: date },
    { from: "2026-12-01", through: "2026-12-31" },
  ]);
  expect(scope("show me those calls", q)).toEqual(current);
  expect(scope("what about Beck?", q).reps).toEqual(["Bec"]);
  expect(
    scope("last month compared with the month before").periods[1].from,
  ).toBe("2026-11-01");
});
test("lead age at the call, zero volume and minimum common support", () => {
  expect([-1, 0, 23.9, 24, 167.99, 168].map(ageGroup)).toEqual([
    3, 0, 0, 1, 1, 2,
  ]);
  const prior = sample(15, 5, 12, 1),
    current = sample(5, 15, 4, 3);
  expect(ageEffect(current.facts, prior.facts)).toMatchObject({
    changePoints: -30,
    mixPoints: -30,
    withinBandPoints: 0,
  });
  expect(ageEffect(sample(5, 15, 2, 3).facts, current.facts)).toMatchObject({
    changePoints: -10,
    mixPoints: 0,
    withinBandPoints: -10,
  });
  expect(ageEffect(sample(0, 0, 0, 0).facts, prior.facts).reason).toContain(
    "No conversion comparison",
  );
  expect(
    ageEffect(sample(2, 4, 0, 1).facts, prior.facts).mixPoints,
  ).toBeUndefined();
});
test("retrieve the same calls in order, redact extracts and exclude unverified references", () => {
  const group = sample(12, 8, 5, 2);
  const calls = selectCalls([group], "show Nina's wins and losses", []);
  expect(calls).toHaveLength(6);
  expect(calls.filter((s) => s.call.won)).toHaveLength(3);
  const refs = calls.map((s) => s.call.id),
    thread = [{ text: "compare", answer: "prior", refs }];
  expect(selectCalls([group], "show me those calls", thread)).toEqual(calls);
  expect(selectCalls([group], "call 2", thread)).toEqual([calls[1]]);
  expect(
    selectCalls([group], "call 2", [
      { ...thread[0], refs: ["invalid", "other"] },
    ]),
  ).toEqual([]);
  const clip = example(
    calls[0],
    "My name is Testclient. What would you like to know about the consultation? 0412345678. test@example.com",
    "why",
  );
  expect(clip.excerpt).toContain("consultation");
  expect(clip.excerpt).not.toMatch(/testclient|0412345678|@/i);
});

test("Nina follow-ups only retrieve calls in the requested age group, with no backfill", () => {
  const groups = [sample(12, 3, 6, 1)];
  const q =
    "Only show me Nina’s calls from last month where the leads were at least 7 days old. How many answered and booked?";
  const matches = selectCalls(groups, q, []);
  expect(matches.length).toBe(3);
  expect(matches.every((m) => m.age >= 168)).toBe(true);
  expect(matches.filter((m) => m.call.won).length).toBe(1);
  const follow = [{ text: q, answer: "", refs: matches.map((m) => m.call.id) }];
  expect(
    selectCalls(
      groups,
      "Show me those calls. Compare wins and losses.",
      follow,
    ),
  ).toEqual(matches);
  expect(
    selectCalls(groups, "Show me leads older than 30 days", follow),
  ).toEqual([]);
  expect(
    selectCalls(groups, "What about fresh leads?", follow).every(
      (m) => m.age < 24,
    ),
  ).toBe(true);
  expect(
    selectCalls(
      groups,
      "Why is Nina not converting compared to last week or last month? Was she calling old leads?",
      [],
    ),
  ).toEqual(matches);
});
