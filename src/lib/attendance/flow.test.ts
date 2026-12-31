import { expect, test } from "bun:test";
import type { DeskRow } from "./desk.server";
import { answers, brief, callbackChoices, callTime, script, yesWords } from "./flow";
import { callFacts } from "./actions.server";
import { groupRows, nextUp } from "@/components/attendance/CallsTab";

const row = (o: Partial<DeskRow> = {}) => ({
  key: "hair:1", business: "hair", appointmentId: "1", leadId: "l", name: "Sam Lee", phone: "0411111111", place: "Clinic", rep: "Nina", date: "2027-03-03", time: "10:00:00", zone: "Australia/Sydney",
  at: Date.parse("2027-03-02T23:00:00Z"), state: "upcoming", said: "nothing", lastReply: null, list: "call", tries: 0, wrongNumber: false, textedYes: false, callbackAt: null,
  call: { reason: "due", callNow: true, triesToday: 0, note: "Hasn't said yes" }, ...o,
}) as DeskRow;
const because = (reason: string, callNow = true) => ({ reason, callNow, triesToday: 0, note: "" }) as DeskRow["call"];

test("each person comes with one task and a plain reason", () => {
  expect(brief(row())).toEqual({ kind: "call", title: "Call Sam Lee", why: "They haven't said yes yet. Check they're coming.", quote: null });
  expect(brief(row({ textedYes: true, lastReply: "yes thanks", call: because("replied") }))).toMatchObject({ kind: "yes", title: "Did Sam say yes?", quote: "yes thanks" });
  expect(brief(row({ lastReply: "what time?", call: because("replied") }))).toMatchObject({ kind: "call", quote: "what time?" });
  expect(brief(row({ call: because("rang_back") })).why).toBe("Sam rang you and you missed it.");
  expect(brief(row({ list: "noshow", state: "noshow", date: "2027-03-01" })).why).toBe("Sam missed their visit. See if they want a new time.");
  expect(brief(row({ list: "unmarked", state: "unmarked", date: "2027-03-01" }))).toMatchObject({ kind: "unmarked", title: "Did Sam show up?" });
  expect(brief(row({ list: "coming", said: "yes_text", clearReply: true }))).toMatchObject({ kind: "idle", title: "Texted YES" });
  expect(brief(row({ wrongNumber: true, call: because("due", false) })).why).toContain("Nina");
  expect(brief(row({ call: because("waiting", false) })).kind).toBe("idle");
});
test("booking pass script personalises each business and keeps sensitive details out of recovery calls", () => {
  const hair = script(row(), "Mia Cruz", { depositPaid: true, provider: "doctor" }).join(" ");
  expect(hair).toContain("Hi Sam, it’s Mia calling in connection with your hair transplant consultation. How are you?");
  for (const phrase of ["booking pass", "$75 deposit", "consultation is free", "top senior doctor", "Wednesday 3 March at 10:00am"]) expect(hair).toContain(phrase);
  expect(hair).not.toMatch(/\$395|\$695/);
  const law = script(row({ business: "legal" }), "Mia Cruz", { depositPaid: true, provider: "lawyer" }).join(" ");
  for (const phrase of ["family law consultation", "$75 deposit", "consultation is free", "top senior lawyer"]) expect(law).toContain(phrase);
  expect(law).not.toMatch(/\$395|\$695/);
  expect(script(row(), "Mia").join(" ")).not.toMatch(/\$75|senior doctor|undefined/);
  for (const r of [row({ business: "legal", state: "noshow", list: "noshow" }), row({ business: "legal", state: "cancelled", list: "wrote_back" })])
    expect(script(r, "Mia").join(" ")).not.toMatch(/family|divorce|hair|undefined|booking pass|\$/i);
});
test("only a recorded and unrefunded $75 payment is described as paid", () => {
  const paid = { deposit_amount: 75, square_payment_id: "example", doctor_name: "Dr Example" };
  expect(callFacts("hair", paid, {})).toEqual({ depositPaid: true, provider: "doctor" });
  for (const change of [{ square_payment_id: null }, { refund_processed_at: "2027-03-02" }, { deposit_amount: 25 }, { refund_status: "pending" }])
    expect(callFacts("hair", { ...paid, ...change }, {}).depositPaid).toBe(false);
  const lead = { deposit_amount: 75, deposit_paid_at: "2027-03-02" };
  expect(callFacts("legal", { lawyer_id: "1" }, lead)).toEqual({ depositPaid: true, provider: "lawyer" });
  expect(callFacts("legal", { rebooked_from: "old" }, lead).depositPaid).toBe(false);
  expect(callFacts("legal", {}, {})).toEqual({ depositPaid: false, provider: null });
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
test("the list is about people coming up; missed visits wait at the bottom", () => {
  const soon = Date.parse("2027-03-02T04:00:00Z");
  const rows = [
    row({ key: "due", urgent: true }), row({ key: "tried", call: because("done_today", false) }), row({ key: "yes", list: "coming", said: "yes_text", clearReply: true }),
    row({ key: "later", callbackAt: soon + 1, call: because("callback", false) }), row({ key: "now", callbackAt: soon, call: because("callback") }),
    row({ key: "missed", state: "noshow", list: "noshow" }), row({ key: "missed-rang", state: "noshow", list: "noshow", call: because("rang_back") }),
    row({ key: "unmarked", state: "unmarked", list: "unmarked" }),
  ];
  expect(groupRows(rows).map((g) => [g.title, g.rows.map((r) => r.key)])).toEqual([
    ["Urgent", ["due"]], ["Scheduled calls", ["now", "later"]], ["Needs review", ["tried"]], ["Coming up", ["yes"]], ["Missed their visit", ["missed-rang", "missed"]],
  ]);
  expect(nextUp(rows, {}, 100).map((r) => r.key)).toEqual(["now", "due"]);
  expect(callTime(soon, soon - 3600_000)).toBe("Today 3:00pm");
  expect(brief(row({ callbackAt: soon, call: because("callback", false) }), soon - 3600_000).why).toBe("Sam asked for a call today 3:00pm.");
});
test("done people don't come straight back", () => {
  const rows = [row({ key: "a" }), row({ key: "b" })];
  expect(nextUp(rows, { a: 150 }, 100).map((r) => r.key)).toEqual(["b"]);
  // They rang back later: a fresh list brings them up again.
  expect(nextUp(rows, { a: 150 }, 200).map((r) => r.key)).toContain("a");
});
test("a yes always says where it came from, and a new time isn't one", () => {
  const now = Date.parse("2027-03-09T02:00:00Z"), at = Date.parse("2027-03-06T04:00:00Z");
  expect(yesWords(row({ yes: { how: "text", who: null, at: now } }), now)).toBe("Sam texted yes, today.");
  expect(yesWords(row({ yes: { how: "ruby", who: null, at } }), now)).toBe("Sam told Ruby yes on the phone, Saturday 6 March.");
  expect(yesWords(row({ yes: { how: "marked", who: "Bec", at } }), now)).toBe("Marked as a yes by Bec, Saturday 6 March.");
  expect(brief(row({ picked: true, said: "answered_no_yes" })).why).toContain("picked this time when they moved, but hasn't said yes yet");
});
