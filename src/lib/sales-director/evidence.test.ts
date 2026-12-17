import { expect, test } from "bun:test";
import {
  canReview,
  OWNER,
  story,
  overview,
  cues,
  implementation,
  reviewedOutcome,
  clean,
  type Call,
  type Lead,
  type FollowCheck,
} from "./evidence";
const now = 10000000;
const l: Lead = {
  id: "lead",
  created: 1,
  assigned: "A",
  booked: null,
  paid: null,
  bookedBy: null,
  attendance: null,
  qualified: "unknown",
  status: "had_convo_chase_up",
  due: null,
  source: null,
};
const c: Call = {
  id: "a",
  lead: l.id,
  rep: "A",
  at: 1000,
  secs: 123,
  outcome: "connected",
  status: "completed",
  outbound: true,
  recorded: true,
};
const row = (lead: Partial<Lead> = {}, calls = [c]) =>
  story({ ...l, ...lead }, calls, "A", now);
const sale = { booked: 600000, paid: 590000, bookedBy: "A" };
test("only owner as active admin sees the page", () => {
  expect(canReview(OWNER, "admin")).toBe(true);
  expect(canReview(OWNER, "rep")).toBe(false);
  expect(canReview("another", "admin")).toBe(false);
  expect(canReview(undefined, "admin")).toBe(false);
});
test("120s counts on leaderboard without a coaching trigger", () => {
  const x = row({}, [{ ...c, secs: 120 }]);
  expect(x.missed || x.missingTime).toBe(false);
  expect(x.conversations.length).toBe(1);
  expect(row().missed && row().missingTime).toBe(true);
});
test("voicemail, failed and live calls cannot be long conversations", () => {
  for (const status of [
    "busy",
    "failed",
    "no-answer",
    "in-progress",
    "voicemail",
  ])
    expect(row({}, [{ ...c, status }]).conversations).toHaveLength(0);
});
test("duplicate attempts, separate attribution and post-sale calls", () => {
  const r = row(sale, [
    c,
    { ...c, at: 200000, id: "b" },
    { ...c, at: 700000, id: "c" },
  ]);
  expect(r.conversations.length).toBe(2);
  expect(overview([r], "paid").all).toEqual({ n: 1, d: 1, value: 1 });
  expect(row({ ...sale, bookedBy: "B" }).paid).toBe(false);
  expect(row({ ...sale, bookedBy: null }).paid).toBe(false);
});
test("unknown qualification does not deflate the qualified rate", () => {
  const view = overview(
    [row(sale), row({ qualified: "yes" }), row({ qualified: "no" })],
    "paid",
  );
  expect(view.all).toEqual({ n: 1, d: 3, value: 1 / 3 });
  expect(view.qualified).toEqual({ n: 0, d: 1, value: 0 });
  expect(view.unknown).toBe(1);
  expect(overview([row()], "paid").qualified.value).toBe(null);
});
test("unpaid bookings and no shows are distinct", () => {
  expect(overview([row({ ...sale, paid: null })], "booked").all.n).toBe(1);
  expect(overview([row({ ...sale, paid: null })], "paid").all.n).toBe(0);
  expect(
    overview([row({ ...sale, attendance: "noshow" })], "attended").all.n,
  ).toBe(0);
  expect(
    overview([row({ ...sale, attendance: "showed" })], "attended").all.n,
  ).toBe(1);
});
test("a payment after the initial call closes the recovery queue", () => {
  expect(reviewedOutcome({ ...l, ...sale }, c, now)).toBe("Converted later");
  expect(row(sale).missed).toBe(false);
});
test("respect callback times, teammate retries and changes of ownership", () => {
  expect(row({ due: now + 1 }).missed).toBe(false);
  expect(row({ due: 500000 }).overdue).toBe(true);
  const later = {
    ...c,
    rep: "B",
    at: 500001,
    id: "b",
    status: "no-answer",
    secs: 0,
  };
  expect(row({ due: 500000 }, [c, later]).overdue).toBe(false);
  expect(row({}, [c, later]).missingTime).toBe(false);
  expect(row({ assigned: "B" }).missed).toBe(false);
  for (const status of [
    "not_interested",
    "do_not_call",
    "unsubscribed",
    "disqualified",
  ])
    expect(row({ status }).missed).toBe(false);
});
test("real timing only, no guesses from word position", () => {
  expect(
    cues("[36.4–40.2] Speaker Channel1: Can I call you back?", 100)[0].start,
  ).toBe(36.4);
  expect(
    cues("[36.4–40.2] Speaker Channel1: Can I call you back?", 10)[0].start,
  ).toBe(null);
  expect(cues("Can I call you back?", 100)[0].start).toBe(null);
});
test("property deposits are not treated as consult fees", () => {
  expect(cues("The property deposit was a $75075 deposit", 100)).toEqual([]);
  expect(cues("It is a $75 deposit", 100)[0].topic).toBe("Deposit");
});
test("avoid payment information in cues", () => {
  expect(cues("The $75 deposit, can you read the card number?", 100)).toEqual(
    [],
  );
  expect(
    clean("Email me at borrower@example.com or five four three two 1234"),
  ).not.toMatch(/borrower|five|1234/);
});
test("review after real coaching only, just the relevant skill and rep", () => {
  const focus = { at: 100, rep: "A", biz: "hair" as const, skill: "Callback" };
  const check: FollowCheck = { ...focus, id: "1", at: 110, result: "missed" };
  const list: FollowCheck[] = [
    check,
    { ...check, result: "applied" },
    { ...check, id: "2", result: "no_opportunity" },
    { ...check, id: "3", rep: "B" },
    { ...check, id: "4", biz: "legal" },
    { ...check, id: "5", skill: "Funding" },
    { ...check, id: "6", at: 99 },
  ];
  expect(implementation(null, list)).toBeNull();
  expect(implementation(focus, list)).toEqual({
    n: 1,
    d: 1,
    value: 1,
    excluded: 1,
    repeated: false,
  });
  expect(
    implementation(focus, [
      ...list,
      { ...check, id: "7", at: 111 },
      { ...check, id: "8", at: 112 },
    ])?.repeated,
  ).toBe(true);
});

import { matureCases, compareWindows } from "./evidence";
test("script test uses one mature enquiry per rep, separates ages and never treats missing text as absence", () => {
  const week = 7 * 86400000;
  expect(matureCases([row(sale)], week)).toHaveLength(0);
  const [x] = matureCases(
    [row(sale, [c, { ...c, at: 200000, id: "new" }])],
    week + c.at,
  );
  expect(x).toEqual({ age: "Within 24 hours", callId: "a", paid: true });
  const [result] = compareWindows(
    [x, { ...x, callId: "b", paid: false }, { ...x, callId: "c" }],
    new Map([
      ["a", "morning or the afternoon? " + "a".repeat(200)],
      ["b", "other ".repeat(50)],
    ]),
  );
  expect(result.all.d).toBe(3);
  expect(result.withPhrase.value).toBe(1);
  expect(result.withoutPhrase.value).toBe(0);
  expect(result.missing).toBe(1);
});
