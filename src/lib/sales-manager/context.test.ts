import { hairAffordabilityFlag } from "./process.server";
import { expect, test } from "bun:test";
import { handbook } from "./knowledge.server";
import {
  correcting,
  bothTeams,
  relevantNotes,
  recallRequest,
  ownerText,
  type Note,
} from "./memory";
import { matchedLearning } from "./matched";
import { diagnose, type Sample } from "./diagnosis";
import type { Card, Lead, Scored, BusinessHistory } from "./model";
import { sydneyMidnight } from "../reporting-period";

test("separate training sources, held Legal wording and exact objections", () => {
  const hair = handbook("hair", "Call me back");
  const legal = handbook(
    "legal",
    "What if they're scared their ex finds out? objection",
  );
  expect(hair.objections[0].title).toBe("Call me back");
  expect(hair.sectionCount).toBe(17);
  expect(legal.sectionCount).toBeGreaterThan(10);
  expect(legal.steps.length).toBeGreaterThan(7);
  expect(legal.safeguards.join(" ")).toContain("$750,000");
  expect(legal.safeguards.join(" ")).toContain("$50,000");
  expect(JSON.stringify(legal.objections)).not.toContain(
    "This call and the consult are completely private and confidential.",
  );
  expect(JSON.stringify(hair)).not.toContain("family law specialist");
  expect(JSON.stringify(legal)).not.toContain("hair transplant");
});
test("explicit owner notes are durable and retrieval isolates business, rep and corrections", () => {
  const item = (
    text: string,
    rep?: string,
    biz: "hair" | "legal" = "hair",
    at = 123,
  ): Note => ({
    decision: { biz, at, focus: "hold", target: null, scope: "case", rep },
    message: { text, answer: "", at, focus: "hold" },
  });
  const notes = [
    item("Return after holiday on 11 January 2027", "A"),
    item("other", "B"),
    item("other business", "A", "legal"),
    ...Array.from({ length: 125 }, (_, i) =>
      item("number " + i, undefined, "hair", i + 222),
    ),
  ];
  const result = relevantNotes(notes, "hair", ["A"], "holiday");
  expect(result.some((n) => n.feedback.includes("11 January 2027"))).toBe(true);
  expect(result.some((n) => n.feedback.includes("other"))).toBe(false);
  expect(correcting("No because she didn't dig deeper")).toBe(true);
  expect(correcting("Remember for both teams that working days change")).toBe(
    true,
  );
  expect(bothTeams("Remember for both Hair and Legal")).toBe(true);
  expect(bothTeams("Remember this for Hair")).toBe(false);
  expect(correcting("No calls today why")).toBe(false);
  expect(correcting("Why is she down because she called older leads?")).toBe(
    false,
  );
  expect(recallRequest("What do you remember about Nina?")).toBe(true);
  expect(ownerText("11 January 2027, 0412 345 678, a@b.co")).toBe(
    "11 January 2027, [private] , [private]",
  );
});
function entry(i: number, win: boolean): Sample {
  return {
    age: 34,
    previousDials: 1,
    previousAnswers: 0,
    returning: false,
    canStudy: true,
    paid: win,
    leadId: String(i),
    name: "",
    call: {
      id: String(i),
      rep: "Test",
      ts: i,
      answered: true,
      held: true,
      won: win,
      readable: true,
      stages: win ? ["depth"] : [],
      turns: [],
    } as unknown as Scored,
  };
}
test("compare one full call per mature journey in the same rep, ad, age and attempt groups", () => {
  const rows = Array.from({ length: 12 }, (_, i) => entry(i, i % 2 === 0));
  const ads = new Map(rows.map((x) => [x.leadId, { key: "A" }]));
  const pairs = matchedLearning([...rows, ...rows], ads);
  expect(pairs).toMatchObject({
    pairs: 6,
    sameAd: 6,
    exploratoryTopics: [
      { stage: "depth", paid: 6, unpaid: 0, verifiedRepOnPaid: 0 },
    ],
  });
  ads.set("0", { key: "B" });
  rows[2].age = 300;
  rows[4].previousDials = 7;
  rows[6].call.rep = "Different";
  rows[8].canStudy = false;
  expect(matchedLearning(rows, ads)).toMatchObject({
    pairs: 1,
    exploratoryTopics: [],
  });
  expect(matchedLearning(rows, null).sameAd).toBe(0);
});
test("prior attempts use all reps, omit future calls and never alter a rep's conversion", () => {
  const date = "2026-12-16",
    ts = Date.parse(sydneyMidnight(date)) + 60000;
  const calls = [-31 * 86400000, -86400000, 0, 60000].map((off, i) => ({
    ...entry(i, i === 2).call,
    key: i,
    rep: i < 2 ? "A" : "B",
    lead: 4,
    ts: ts + off,
    out: true,
  }));
  const d = diagnose(
    {
      from: date,
      through: date,
      reps: [{ rep: "B", dials: 2, answers: 2, held: 2, won: 1 }],
    } as Card,
    "B",
    {
      rows: calls,
      leads: [{ key: 4, id: "lead", created: ts - 35 * 86400000 } as Lead],
    } as BusinessHistory,
  );
  expect(d.rows.map((x) => x.previousDials)).toEqual([1, 2]);
  expect(d.rows[0].canStudy).toBe(false);
  expect(d.facts.conversion).toBe("50%");
});

test("only a failed finance screen AND explicit uncontested savings evidence trigger private review", () => {
  expect(hairAffordabilityFlag(true, "Savings: insufficient")).toBe(true);
  expect(hairAffordabilityFlag(true, "Patient has no savings.")).toBe(true);
  expect(hairAffordabilityFlag(null, "Savings: none")).toBe(false);
  expect(hairAffordabilityFlag(false, "No savings")).toBe(false);
  for (const notes of [
    "",
    "Concerned about price",
    "Savings unknown",
    "Savings: none\nSavings now available",
    "No savings needed",
    "No savings?",
  ])
    expect(hairAffordabilityFlag(true, notes)).toBe(false);
});
