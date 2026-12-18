import { test, expect } from "bun:test";
import {
  conversation,
  quotes,
  smsHistory,
  delivery,
  type TextItem,
} from "./visit-history";
import { checkVisit, coachFacts } from "./attendance";
const call = {
  seconds: 99,
  status: "completed",
  text: "Rep: Are you coming tomorrow?\nClient: I have to work until six, so I can't make it.",
};
test("A recording or completed dial alone cannot prove contact", () => {
  for (const status of [
    "missed",
    "no-answer",
    "no_answer",
    "busy",
    "failed",
    "voicemail",
    "canceled",
    "in-progress",
  ])
    expect(conversation({ ...call, status })).toBe(false);
  expect(conversation({ ...call, disposition: "No Answer" })).toBe(false);
  expect(
    conversation({
      ...call,
      text: "Please leave a message after the tone. " + call.text,
    }),
  ).toBe(false);
  expect(
    conversation({
      ...call,
      text: "Please ring me when you can. ".repeat(100),
    }),
  ).toBe(false);
  expect(conversation({ ...call, text: "", outcome: "connected" })).toBe(false);
  expect(
    conversation({ ...call, text: "Rep: Hello?\nRep: Are you there?" }),
  ).toBe(false);
  expect(conversation(call)).toBe(true);
  expect(
    conversation({
      ...call,
      text: "How are you going? Yeah excellent. Can I check your appointment? Yes, sure.",
    }),
  ).toBe(true);
});
test("A scheduling clue links back to the exact sentence, skipping the rep's standard warning", () => {
  const words =
    "If you can't make it, give us a call. Can you do Friday? I have to work the whole day on Friday. Let's change it.";
  expect(quotes(words)).toEqual([
    { topic: "schedule", quote: "I have to work the whole day on Friday." },
  ]);
  expect(quotes("Rep: You can't make it?\nPatient: That's right.")).toEqual([]);
  expect(quotes("If you can't make it, give us a call.")).toEqual([]);
  expect(quotes(call.text)[0]?.quote).toBe(
    "Client: I have to work until six, so I can't make it.",
  );
});
const reminder: TextItem = {
  kind: "reminder",
  body: "Can you confirm?",
  at: "2026-12-10T02:15:00Z",
};
const reply: TextItem = {
  kind: "reply",
  body: "YES",
  at: "2026-12-10T03:15:00Z",
};
const later: TextItem = {
  kind: "inbound",
  body: "I'm stuck at work so I can't make it.",
  at: "2026-12-11T00:15:00Z",
};
test("Failed delivery, no record, no reply, matched reply and later texts are different", () => {
  expect(smsHistory([]).label).toBe("No sent reminder found");
  expect(smsHistory([reminder]).label).toBe("No reply found after reminder");
  expect(
    smsHistory([{ ...reminder, kind: delivery("undelivered", true) }]).label,
  ).toBe("Reminder failed");
  expect(
    smsHistory([{ ...reminder, kind: delivery("queued", true) }]).label,
  ).toBe("Reminder delivery unverified");
  expect(smsHistory([later, reminder]).label).toBe("Texted after reminder");
  expect(smsHistory([later, reminder, reply], true)).toMatchObject({
    label: "Confirmed · replied to reminder",
    highlight: later,
    items: [reminder, reply, later],
  });
});
test("Results after the visit do not become sales process evidence and quotes stay private", () => {
  const c = {
    date: "2026-12-11",
    seconds: 240,
    recorded: true,
    text: call.text.repeat(4),
  };
  expect(checkVisit(c.date, [{ ...c, before: false }], null).reviewed).toBe(0);
  const result = checkVisit(c.date, [{ ...c, before: true }], null);
  expect(result.reviewed).toBe(1);
  expect(JSON.stringify(coachFacts(result))).not.toContain("work until");
});
