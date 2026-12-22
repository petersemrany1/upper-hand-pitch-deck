import { expect, test } from "bun:test";
import { coachingDays, type Practice, type Bucket } from "./daily";
import { paidQuestions, matchQuestion } from "./example.server";
import { combine } from "./script-coach.server";
import { safeLines } from "./channel.server";
import type { Readout } from "./script";
const price =
  "And what's got you sort of looking into it now, like apart from the payment plan thing?";
const read: Readout = {
  decision: "The customer was comparing.",
  focus: "Price",
  anchor: 2,
  why: "They asked about cost.",
  next: "Explore the result.",
  say: "What matters most?",
  draft: "Old message",
};
const example = {
  rep: "Nina" as const,
  lead: "second",
  at: 1,
  words: price,
  skill: "priceWhy",
  id: "win",
  age: null,
  outbound: true,
};
function call(i: number, bucket: Bucket = "timing", full = true) {
  const practice: Practice = {
    stage: "Discovery",
    bucket,
    marks: {
      intro: 1,
      enquiry: 2,
      timing: 3,
      invite: 4,
      why: full ? 5 : -1,
      impact: full ? 6 : -1,
      reflect: full ? 0 : -1,
      future: full ? 0 : -1,
    },
    early: 6,
    observation: "You moved on when they mentioned photos.",
    question: "What would you like to see in your next photo?",
  };
  return {
    id: String(i),
    at: Date.parse("2026-12-20T23:00Z") + 10000 * i,
    lead: "l" + i,
    rep: "Bec",
    script: {
      state: "ready",
      read: { ...read, practice },
      model: matchQuestion(practice, "Bec", "l" + i, [example]),
    },
    won: false,
    paid: false,
  };
}
test("each enquiry has one disposition, repeats keep their original opener and 50% rounds up", () => {
  const calls = (
    [
      "price",
      "price",
      "comparing",
      "comparing",
      "outcome",
      "fit",
      "fit",
      "timing",
      "timing",
      "timing",
      "timing",
      "funding",
    ] as Bucket[]
  ).map((b, i) => call(i, b, i < 5));
  const again = { ...call(14, "price"), lead: "l0" };
  Object.assign(again.script.read.practice.marks, {
    intro: -1,
    enquiry: -1,
    invite: -1,
    timing: -1,
  });
  const [d] = coachingDays([...calls, again]);
  expect(d.message).toContain("13 calls with 12 people. 0/12");
  expect(d.groups.map((g) => g.people.length)).toEqual([2, 2, 1, 4, 1, 2]);
  expect(d.goal).toBe(6);
  expect(d.opportunities.length).toBe(5);
  expect(d.scores[0].done.length).toBe(12);
  expect(d.scores[4].total).toBe(5);
  expect(d.message).toContain(price);
  expect(d.message).not.toContain("Old message");
  expect(coachingDays(calls.slice(0, 3))[0].goal).toBe(2);
});
test("paid only days and other rep credit never become missed sales", () => {
  const [d] = coachingDays([
    { ...call(0), paid: true, won: true },
    { ...call(1), paid: true },
  ]);
  expect(d.message).toContain("1/2");
  expect(d.other).toBe(1);
  expect(d.groups).toHaveLength(0);
  expect(d.message).not.toContain("to learn from");
});
test("paid examples only use intact, relevant questions, never contact details, a different lead's name or own call", () => {
  expect(paidQuestions(price, [])[0].words).toBe(price);
  expect(
    paidQuestions("What's got you looking into this now, Alex?", ["Alex"]),
  ).toEqual([]);
  expect(
    paidQuestions(
      "What's got you looking into this now, card number please?",
      [],
    ),
  ).toEqual([]);
  const p = call(1, "price").script.read.practice;
  expect(matchQuestion(p, "Bec", "second", [example])).toBeUndefined();
  expect(matchQuestion(p, "Nina", "new", [example])).toBeUndefined();
  expect(
    matchQuestion({ ...p, bucket: "fit" }, "Bec", "new", [example]),
  ).toBeUndefined();
});
test("review verifies early words separately, discards unsupported marks and keeps the decision", () => {
  const text = [
    "How can I help you today?",
    "This is about photos.",
    "I am still comparing.",
  ];
  const lines = safeLines(text.join(" "));
  lines[1] = { ...lines[1], source: "channel", who: "caller" };
  const raw = {
    ...read,
    ...call(1, "comparing").script.read.practice,
    anchor: 3,
    early: 1,
    earlyEvidence: text[1],
    why: read.why,
    invite: 1,
    impact: 2,
    future: 18,
  };
  const result = combine(lines, raw, text);
  expect(result.read.practice).toMatchObject({
    early: 2,
    marks: { invite: 1, impact: -1, future: -1 },
  });
  expect(result.read.anchor).toBe(2);
  expect(
    combine(lines, { ...raw, earlyEvidence: "a different call" }, text).read
      .practice,
  ).toBeUndefined();
});
import { withProcess } from "./process.server";
test("older reviews keep their decision and show the verified earlier cue without making up a missing step", () => {
  const lines = safeLines(
    "Hi from Hair Transplant Group. I saw your Facebook enquiry. How can I help? What's got you looking into it now? I miss how I used to look. Which areas? That is outside my budget.",
  );
  lines[4] = { ...lines[4], source: "channel", who: "caller" };
  const r = {
    ...read,
    anchor: 6,
    decision: "The caller said it was outside their budget.",
  };
  const result = withProcess(r, lines);
  expect(result.anchor).toBe(6);
  expect(result.practice).toMatchObject({
    early: 5,
    wording: true,
    bucket: "price",
    marks: { why: 4, future: -1 },
  });
  expect(withProcess(result, lines)).toBe(result);
  expect(withProcess(r, [])).toBe(r);
  expect(
    withProcess(
      { ...r, decision: "The caller was driving and had to go." },
      lines,
    ).practice?.bucket,
  ).toBe("timing");
});
test("earlier coach accepts a unique intact clause, rejects made-up script lines", () => {
  const text = [
    "Can I ask what made you look into it today?",
    "I only want to see whether it is worthwhile.",
    "I am still comparing.",
  ];
  const raw = {
    ...read,
    ...call(1, "comparing").script.read.practice,
    anchor: 3,
    early: 1,
    earlyEvidence: "want to see whether it is worthwhile",
    invite: 1,
    impact: 2,
    future: 18,
  };
  expect(
    combine(safeLines(text.join(" ")), raw, text).read.practice?.early,
  ).toBe(2);
  expect(
    combine(
      safeLines(text.join(" ")),
      { ...raw, earlyEvidence: "I was comparing with another company" },
      text,
    ).read.practice,
  ).toBeUndefined();
});

test("generic result claims are never recommended as consult or price examples", () => {
  const words =
    "Yeah, so the, I mean, the back and sides are what your results come down to, right?";
  expect(paidQuestions(words, [])).toEqual([]);
  expect(
    matchQuestion(call(1, "value").script.read.practice, "Bec", "a", [
      { ...example, skill: "choice" },
    ]),
  ).toBeUndefined();
});
