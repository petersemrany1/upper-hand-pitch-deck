import { expect, test } from "bun:test";
import type { DeskRow } from "./desk.server";
import { answers, brief, callbackChoices, script } from "./flow";
import { nextUp } from "@/components/attendance/CallsTab";

const today = "2027-03-02";
const row = (o: Partial<DeskRow> = {}) => ({
  key: "hair:1", business: "hair", appointmentId: "1", leadId: "l", name: "Sam Lee", phone: "0411111111", place: "Clinic", rep: "Nina", date: "2027-03-03", time: "10:00:00", zone: "Australia/Sydney",
  at: Date.parse("2027-03-02T23:00:00Z"), state: "upcoming", said: "nothing", lastReply: null, list: "call", tries: 0, wrongNumber: false, textedYes: false,
  call: { reason: "due", callNow: true, triesToday: 0, note: "Hasn't said yes" }, ...o,
}) as DeskRow;
const because = (reason: string, callNow = true) => ({ reason, callNow, triesToday: 0, note: "" }) as DeskRow["call"];

test("each person comes with one task and a plain reason", () => {
  expect(brief(row(), today)).toEqual({ kind: "call", title: "Call Sam Lee", why: "Their visit is tomorrow at 10:00am and they haven't said yes.", quote: null });
  expect(brief(row({ textedYes: true, lastReply: "yes thanks", call: because("replied") }), today)).toMatchObject({ kind: "yes", title: "Did Sam say yes?", quote: "yes thanks" });
  expect(brief(row({ lastReply: "what time?", call: because("replied") }), today)).toMatchObject({ kind: "call", quote: "what time?" });
  expect(brief(row({ call: because("rang_back") }), today).why).toBe("Sam rang you and you missed it.");
  expect(brief(row({ list: "noshow", state: "noshow", date: "2027-03-01" }), today).why).toBe("Sam missed their visit yesterday at 10:00am. See if they want a new time.");
  expect(brief(row({ list: "unmarked", state: "unmarked", date: "2027-03-01" }), today)).toMatchObject({ kind: "unmarked", title: "Did Sam show up?" });
  expect(brief(row({ list: "coming", said: "yes_text" }), today)).toMatchObject({ kind: "idle", title: "Sam is coming" });
  expect(brief(row({ wrongNumber: true, call: because("due", false) }), today).why).toContain("Nina");
  expect(brief(row({ call: because("waiting", false) }), today).kind).toBe("idle");
});
test("the script is word for word and never says what kind of law", () => {
  expect(script(row(), "Mia Cruz")).toEqual(["Hi, is that Sam?", "It's Mia. I'm calling about your hair transplant consultation with Clinic on Wednesday 3 March at 10:00am. Are you still right to come?"]);
  for (const r of [row({ business: "legal" }), row({ business: "legal", state: "noshow", list: "noshow" }), row({ business: "legal", state: "cancelled", list: "wrote_back" })]) expect(script(r, "Mia").join(" ")).not.toMatch(/hair|family|divorce|undefined/i);
});
test("only answers that fit are offered", () => {
  expect(answers(row()).map((a) => a.id)).toEqual(["confirmed", "move", "cancel", "callback", "no_answer"]);
  expect(answers(row({ state: "noshow" })).map((a) => a.id)).toEqual(["move", "declined", "callback", "no_answer"]);
  expect(answers(row({ state: "cancelled", list: "wrote_back" })).map((a) => a.id)).toEqual(["again", "declined", "callback", "no_answer"]);
});
test("call back times stay in work hours and before the visit", () => {
  const tuesday11 = Date.parse("2027-03-02T00:00:00Z"), friday430 = Date.parse("2027-03-05T05:30:00Z");
  expect(callbackChoices(tuesday11, null).map((c) => c.label)).toEqual(["In one hour", "This afternoon at 3:00pm", "Tomorrow at 9:30am", "Tomorrow at 3:00pm"]);
  expect(callbackChoices(friday430, null)).toEqual([{ label: "Monday at 9:30am", at: "2027-03-07T22:30:00.000Z" }, { label: "Monday at 3:00pm", at: "2027-03-08T04:00:00.000Z" }]);
  expect(callbackChoices(tuesday11, Date.parse("2027-03-02T23:00:00Z")).map((c) => c.label)).toEqual(["In one hour", "This afternoon at 3:00pm", "Tomorrow at 9:30am"]);
});
test("done and skipped people don't come straight back", () => {
  const rows = [row({ key: "a" }), row({ key: "b" }), row({ key: "c", state: "noshow", list: "noshow" })];
  expect(nextUp(rows, {}, [], 100).map((r) => r.key)).toEqual(["a", "b", "c"]);
  expect(nextUp(rows, { a: 150 }, ["b"], 100).map((r) => r.key)).toEqual(["c"]);
  // They rang back later: a fresh list brings them up again.
  expect(nextUp(rows, { a: 150 }, [], 200).map((r) => r.key)).toContain("a");
});
