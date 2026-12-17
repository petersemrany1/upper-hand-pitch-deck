import { expect, test } from "bun:test";
import {
  bestExample,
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
  booked: c.at + 420000,
  paid: c.at + 400000,
  attendance: "show",
  due: null,
  qualified: "unknown",
  source: null,
};
const transcript =
  "Do you want me to call you back later? Would you prefer the morning or the afternoon? " +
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
const a = { l, c, transcript };
test("auto-matches a callback while allowing a topic override with an actual excerpt", () => {
  const pair = bestExample(ref, [a], "N");
  expect(pair?.topic).toBe("Callback");
  expect(pair?.excerpt).toBe("Do you want me to call you back later");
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
  ).toBe("call you back");
});
