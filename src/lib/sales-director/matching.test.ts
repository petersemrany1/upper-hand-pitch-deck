import { expect, test } from "bun:test";
import {
  bestExample,
  returnDial,
  eligible,
  enquiryAge,
  extract,
  timedMarks,
  type Ref,
} from "./matching";
import { cues, type Lead, type Call } from "./evidence";
const day = 86400000;
const c: Call = {
  id: "sample",
  rep: "N",
  lead: "won",
  at: day * 4,
  secs: 450,
  outbound: true,
  recorded: true,
  status: "completed",
  outcome: "connected",
};
const l: Lead = {
  id: "won",
  created: day * 2,
  status: "booked_deposit_paid",
  assigned: "N",
  bookedBy: "N",
  booked: c.at + 4300000,
  paid: c.at + 4200000,
  attendance: "show",
  due: null,
  qualified: "unknown",
  source: null,
};
const transcript =
  "Do you want me to call you back in an hour? Would you prefer the morning or the afternoon? " +
  "We can confirm the next step together. ".repeat(4);
const ref: Ref = {
  call: { ...c, id: "input", lead: "lost", rep: "B" },
  age: enquiryAge(c, l),
  passages: cues("Morning or afternoon?", 180),
  missingTime: true,
  overdue: false,
  state: "Open",
  focus: null,
};
const a = { l, c, transcript, retry: c.at + 4000000 };
test("auto-matches a callback while allowing a topic override with an actual excerpt", () => {
  const pair = bestExample(ref, [a], "N");
  expect(pair?.topic).toBe("Callback");
  expect(pair?.excerpt).toBe("Do you want me to call you back in an hour");
  expect(pair?.passage.start).toBeNull();
  expect(pair?.attended).toBe(true);
  expect(bestExample(ref, [a], "N", "Timing")?.topic).toBe("Timing");
  expect(bestExample(ref, [a], "N", "Funding")).toBeNull();
  expect(
    bestExample({ ...ref, passages: [], missingTime: false }, [a], "N"),
  ).toBeNull();
});
test("exclude same lead, other credit, wrong age, same rep, service, no-shows, disqualifications and later deposits", () => {
  for (const mod of [
    { paid: null },
    { bookedBy: "P" },
    { created: day * 3 },
    { paid: c.at + 7 * day + 1 },
    { paid: c.at - 1 },
    { attendance: "disqualified" },
    { status: "blacklisted" },
    { attendance: "noshow" },
    { attendance: "no_show" },
    { attendance: "cancelled" },
  ])
    expect(eligible(ref, c, { ...l, ...mod }, "N")).toBe(false);
  for (const mod of [
    { outbound: false },
    { recorded: false },
    { secs: 119 },
    { rep: "B" },
    { rep: "P" },
  ])
    expect(eligible(ref, { ...c, ...mod }, l, "N")).toBe(false);
  expect(
    eligible({ ...ref, call: { ...ref.call, lead: "won" } }, c, l, "N"),
  ).toBe(false);
  expect(eligible({ ...ref, age: null }, c, l, "N")).toBe(false);
});
test("confirmed attendance ranks above pending, later conversions are labelled", () => {
  const pending = {
    ...a,
    l: { ...l, attendance: null },
    c: { ...c, id: "pending" },
  };
  const later = { ...a, l: { ...l, booked: c.at + day } };
  const win = bestExample(ref, [pending, later], "N");
  expect(win?.callId).toBe("sample");
  expect(win?.later).toBe(true);
});
test("only genuine timecodes survive and unsafe data is not excerpted", () => {
  const text = "What time works?";
  expect(timedMarks([{ text, start: 12.5, end: 16.2 }], 34)[0]?.start).toBe(
    12.5,
  );
  expect(
    timedMarks(
      [
        { text, start: -2, end: 5 },
        { text, start: 1, end: 99 },
        { text: "Credit card " + text, start: 22, end: 31 },
      ],
      34,
    ),
  ).toHaveLength(0);
  expect(
    extract("My card number and call you back", cues(transcript, 450)[0]),
  ).toBe("call you back in an hour");
});
test("hair loss and opening urgency are not callback offers", () => {
  for (const phrase of [
    "What do you think's actually driving the hair loss?",
    "What's driving it?",
    "I won’t be able to call you back later.",
    "I'm sorry I didn't exactly call you back in two minutes.",
  ])
    expect(cues(phrase, 120).some((x) => x.topic === "Callback")).toBe(false);
  expect(cues("I'm driving right now.", 120)[0].topic).toBe("Callback");
  const offered = cues(
    "I'm driving. I won't be able to call you back later. I can try call you back in an hour from now. Would that work for you?",
    420,
  );
  expect(offered.find((x) => x.topic === "Callback")?.quote).toBe(
    "call you back in an hour",
  );
});
test("callback example requires an explicit time and outbound redial by the same rep on the same enquiry before payment", () => {
  const retry = { ...c, id: "r", at: c.at + 4000000 };
  expect(returnDial(c, l, [c, retry])).toBe(retry.at);
  for (const mod of [
    { rep: "B" },
    { lead: "other" },
    { status: "failed" },
    { at: l.paid! + 1000 },
    { outbound: false },
    { at: c.at + 100 },
  ]) {
    expect(returnDial(c, l, [c, { ...retry, ...mod }])).toBeNull();
  }
  expect(bestExample(ref, [{ ...a, retry: null }], "N", "Callback")).toBeNull();
  expect(
    bestExample(
      ref,
      [{ ...a, transcript: "Call you back later. ".repeat(12) }],
      "N",
      "Callback",
    ),
  ).toBeNull();
  const match = bestExample(ref, [a], "N", "Callback");
  expect(match?.retry).toBe(retry.at);
  expect(match?.paidAt).toBe(l.paid);
});
test("prefer an offer to call back over a request to be called on a named day", () => {
  const request = {
    ...a,
    c: { ...c, id: "request" },
    transcript: transcript.replace(
      "call you back in an hour",
      "call me back on Thursday",
    ),
  };
  expect(bestExample(ref, [request, a], "N", "Callback")?.callId).toBe(
    "sample",
  );
});
