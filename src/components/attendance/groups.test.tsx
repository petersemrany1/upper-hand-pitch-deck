import { expect, test } from "bun:test";
import { toDeskRow, type DeskRow, type Loaded } from "@/lib/attendance/desk.server";
import { cancelMessages, dayWords, missedTexts, quickTexts, timeWords } from "@/lib/attendance/messages";
import { isAttendanceOnly, resolveAllowedTabs, tabForPath } from "@/lib/tab-access";
import { whenWords } from "./bits";
import { calendarDays, exactYes, readiness, REPLY_WINDOW, request, REVIEW_GREEN, REVIEW_CLEAR } from "@/lib/attendance/readiness";
import { latestRequest } from "@/lib/attendance/requests.server";
import { groupRows, nextUp } from "./CallsTab";
import { byDay } from "./Chat";

const now = Date.parse("2027-03-02T00:00:00Z"); // Tue 11am Sydney
const at = (iso: string) => ({ created_at: iso });
const visit = (over: Partial<Loaded> = {}): Loaded => ({
  key: "hair:1", business: "hair", appointmentId: "1", leadId: "l", name: "Sam Lee", phone: "0411111111", placeId: "c", place: "Clinic", rep: "Nina",
  date: "2027-03-03", time: "10:00:00", zone: "Australia/Sydney", at: Date.parse("2027-03-02T23:00:00Z"), state: "upcoming", said: "nothing", lastReply: null,
  bookedAt: Date.parse("2027-02-20T00:00:00Z"), events: [], repliedAt: null, missedAt: null, refunded: false, superseded: false, cancelledAt: null, ...over,
});
const row = (over: Partial<Loaded> = {}) => toDeskRow(visit(over), now);

const delivered = request(now - REPLY_WINDOW, "delivered");
test("urgent starts one hour after a confirmed delivery and stops on any reply", () => {
  for (const q of [undefined, request(now - REPLY_WINDOW, "queued"), request(now - REPLY_WINDOW, "accepted"),
    request(now - REPLY_WINDOW, "failed"), request(now - REPLY_WINDOW, "undelivered"), request(now - REPLY_WINDOW, "sent"),
    request(now - REPLY_WINDOW, "delivered", now - REPLY_WINDOW + 1)]) {
    const r = row({ request: q })!;
    expect(groupRows([r])[0]!.rows).toHaveLength(0);
    expect(nextUp([r], {}, now)).toHaveLength(0);
  }
  const due = row({ request: delivered })!;
  expect(REPLY_WINDOW).toBe(3_600_000);
  expect(due).toMatchObject({ list: "call", call: { callNow: false, reason: "waiting" }, urgent: true });
  expect(nextUp([due], {}, now)).toHaveLength(0);
  const afternoon = now + 3 * 3600_000;
  for (const business of ["hair", "legal"] as const) {
    const atTwo = (extra: Partial<Loaded>) => toDeskRow(visit({ business, request: delivered, ...extra }), afternoon)!;
    expect(atTwo({}).call.callNow).toBe(true);
    expect(atTwo({ said: "yes_phone" }).call.callNow).toBe(false);
    expect(atTwo({ events: [{ kind: "called", ...at(new Date(afternoon - 1).toISOString()) }] }).call.callNow).toBe(false);
    expect(toDeskRow(visit({ business, request: delivered, date: "2027-03-05" }), afternoon + 86400_000)?.urgent).toBeFalsy();
  }
  expect(groupRows([due])[0]!.rows).toHaveLength(1);
  for (const text of ["No", "Who is this?", "YES", "👍", "move please", "STOP", ""]) {
    const r = row({ request: delivered, lastReply: text, repliedAt: now - 1 })!;
    expect(groupRows([r])[0]!.rows).toHaveLength(0);
  }
  expect(row({ request: delivered, said: "yes_phone" })!.list).toBe("coming");
  expect(row({ request: delivered, issue: "Wants to cancel" })!.list).toBe("coming");
});
test("green needs a clear yes or a human phone mark, not a loose confirmation tag", () => {
  for (const text of ["YES", "YeS", " yes ", "Yes!", "yes."]) {
    expect(exactYes(text)).toBe(true);
    expect(readiness(row({ lastReply: text, repliedAt: now - 1000 })!).tone).toBe("good");
  }
  for (const text of ["y", "yes?", "yes but can I move it?", "👍", "confirmed", "yep", "Yes thanks", null]) {
    expect(readiness(row({ said: "yes_text", lastReply: text, repliedAt: now - 1000 })!).tone).not.toBe("good");
  }
  expect(readiness(row({ said: "yes_phone", yes: { how: "ruby", at: now - 10, who: null } })!).tone).not.toBe("good");
  expect(readiness(row({ lastReply: "YES", repliedAt: now - 1, replyLinked: false })!).tone).not.toBe("good");
  expect(row({ said: "yes_text", lastReply: "Actually I'm sick", repliedAt: now - 1000 })).toMatchObject({ list: "call", call: { reason: "replied" } });
});
test("phone review is shared, reversible, and old evidence never follows a move or a new message", () => {
  const green = { kind: "outcome", appointment_date: "2027-03-03", appointment_time: "10:00am", phone: "0411111111", detail: REVIEW_GREEN, actor_name: "Mia", ...at(new Date(now - 5000).toISOString()) };
  const undo = { ...green, detail: REVIEW_CLEAR, ...at(new Date(now - 2000).toISOString()) };
  const r = row({ request: delivered, events: [green] })!;
  expect(r.confidence?.who).toBe("Mia");
  expect(readiness(r).tone).toBe("good");
  expect(r.said).toBe("nothing");
  expect(row({ request: delivered, events: [green, undo] })!.urgent).toBe(true);
  for (const change of [{ time: "13:00" }, { date: "2027-03-04" }, { start: now - 100 }, { phone: "0433333333" }, { repliedAt: now - 10, lastReply: "I can't go" }])
    expect(row({ events: [green], ...change })!.confidence).toBeUndefined();
});
test("only a YES request for this booking, current version and number counts in either business", () => {
  const stamp = new Date(delivered.at).toISOString();
  const h = { id: "r", booking_date: "2027-03-03", booking_time: "10:00am", confirmation_revision: "v" };
  const d = { kind: "request", reminder_id: "r", revision: "v", destination: "+61411111111", created_at: stamp, status: "delivered" };
  const hair = (over = {}) => latestRequest(visit(), h, 0, now, [{ ...d, ...over }], [], [], []);
  expect(hair()).toEqual(delivered);
  for (const change of [{ kind: "3day" }, { kind: "24h" }, { kind: "ack" }, { revision: "old" }, { destination: "+61499999999" }]) expect(hair(change)).toBeUndefined();
  const j = { kind: "followup", appointment_id: "1", booking_version: "v", to_phone: d.destination, sent_at: stamp, state: "sent", delivery_status: "delivered" };
  const legal = (over = {}) => latestRequest(visit({ business: "legal" }), { booking_version: "v" }, 0, now, [], [{ ...j, ...over }], [], []);
  expect(legal()).toEqual(delivered);
  for (const change of [{ kind: "1d" }, { kind: "3d" }, { kind: "ack" }, { state: "pending" }, { state: "cancelled" }, { booking_version: "old" }]) expect(legal(change)).toBeUndefined();
  const manual = { appointment_id: "1", sms_phone: d.destination, sms_body: "Please reply YES to confirm", sms_status: "delivered", created_at: stamp };
  expect(latestRequest(visit(), h, 0, now, [], [], [manual], [])).toEqual(delivered);
  expect(latestRequest(visit(), h, 0, now, [], [], [{ ...manual, sms_body: "Your appointment is booked" }], [])).toBeUndefined();
});
test("calendar covers today through day 14 and counts by business, actual time and readiness", () => {
  const visits = [row({ request: delivered }), row({ at: now + 3000, name: "First", business: "legal", lastReply: "YES", repliedAt: now - 100 }), row({ state: "unmarked" })] as DeskRow[];
  const days = calendarDays(visits, "2027-03-02", "all");
  expect(days.at(-1)?.date).toBe("2027-03-16");
  expect(days[1]).toMatchObject({ green: 1, calls: 0 });
  expect(days[1]!.visits.map(v => v.name)).toEqual(["First", "Sam Lee"]);
  expect(calendarDays(visits, "2027-03-02", "hair")[1]!.green).toBe(0);
  expect(calendarDays(visits, "2027-03-02", "legal")[1]!.calls).toBe(0);
});
test("a ring-back goes first until it's dealt with", () => {
  expect(row({ missedAt: now - 60_000 })).toMatchObject({ call: { reason: "rang_back" } });
  const handled = [{ kind: "called", ...at(new Date(now - 30_000).toISOString()) }];
  expect(row({ missedAt: now - 60_000, events: handled })!.call.reason).not.toBe("rang_back");
});
test("tries before a move don't count against the new time", () => {
  const events = [{ kind: "called", ...at("2027-03-01T22:00:00Z") }, { kind: "called", ...at("2027-03-01T23:00:00Z") }, { kind: "moved", ...at("2027-03-01T23:30:00Z") }];
  expect(row({ events, request: delivered })).toMatchObject({ tries: 0, call: { callNow: false } });
});
test("a wrong number stops the calls until the number changes", () => {
  const events = [{ kind: "wrong_number", phone: "0411111111", ...at("2027-03-01T22:00:00Z") }];
  expect(row({ events })).toMatchObject({ wrongNumber: true, call: { callNow: false } });
  expect(row({ events, request: delivered, phone: "0422222222" })).toMatchObject({ wrongNumber: false, urgent: true, call: { callNow: false } });
});
test("no-shows stay in their folder four weeks, not if refunded, rebooked or declined", () => {
  const missed = { state: "noshow" as const, date: "2027-03-01", at: Date.parse("2027-02-28T23:00:00Z") };
  expect(row(missed)).toMatchObject({ list: "noshow", call: { callNow: true } });
  expect(row({ ...missed, refunded: true })).toBeNull();
  expect(row({ ...missed, superseded: true })).toBeNull();
  expect(row({ ...missed, events: [{ kind: "declined", ...at("2027-03-01T05:00:00Z") }] })).toBeNull();
  expect(row({ ...missed, at: now - 21 * 86400_000 })).toMatchObject({ list: "noshow" });
  expect(row({ ...missed, at: now - 29 * 86400_000 })).toBeNull();
});
test("a no-show marked before the day says so", () => {
  expect(row({ state: "noshow" })!.call).toMatchObject({ callNow: true, note: "Marked a no-show before the day. Ring and check" });
  expect(row({ state: "noshow", at: now - 86400_000 })!.call.note).not.toContain("before the day");
});
test("a cancelled person only shows if they get in touch afterwards", () => {
  const gone = { state: "cancelled" as const, cancelledAt: now - 3600_000 };
  expect(row(gone)).toBeNull();
  expect(row({ ...gone, repliedAt: now - 7200_000 })).toBeNull();
  expect(row({ ...gone, repliedAt: now - 1000 })).toMatchObject({ list: "wrote_back" });
});
test("every person lands in one folder, and unmarked visits are left out", () => {
  const rows = [row({ request: delivered }), row({ said: "yes_text", lastReply: "YES", repliedAt: now - 1 }), row({ state: "unmarked" }), row({ state: "noshow", at: now - 86400_000 }), row({ events: [{ kind: "wrong_number", phone: "0411111111", ...at("2027-03-01T22:00:00Z") }] })] as DeskRow[];
  expect(groupRows(rows).map((g) => g.rows.length)).toEqual([1, 0, 1, 1, 1]);
});
test("a promised call carries its time until it is made", () => {
  const promised = { kind: "callback", callback_at: new Date(now + 3600_000).toISOString(), created_at: new Date(now - 3600_000).toISOString() };
  const r = row({ events: [promised] as Loaded["events"] })!;
  expect(r).toMatchObject({ callbackAt: now + 3600_000, call: { reason: "callback", callNow: false } });
  expect(groupRows([r])[1]!.rows).toHaveLength(1);
  expect(row({ events: [promised, { kind: "called", created_at: new Date(now - 60_000).toISOString() }] as Loaded["events"] })!.callbackAt).toBeNull();
});

test("texts read naturally and Legal never names the kind of law", () => {
  expect(dayWords("2027-03-03")).toBe("Wednesday 3 March");
  expect([timeWords("14:30:00"), timeWords("2:30pm"), timeWords("12:00:00")]).toEqual(["2:30pm", "2:30pm", "12:00pm"]);
  const about = { business: "legal" as const, name: "Kim Ho", place: "Smith Lawyers", date: "2027-03-03", time: "2:30pm" };
  const all = [...quickTexts(about), ...missedTexts(about)].map((t) => t.text).concat(cancelMessages(about).text);
  for (const t of all) { expect(t).not.toMatch(/family|divorce|hair|undefined/i); expect(t.length).toBeLessThan(320); }
  expect(cancelMessages({ ...about, business: "hair", place: "Clinic" }).text).toBe("Hi Kim, your hair transplant consultation on Wednesday 3 March at 2:30pm with Clinic has been cancelled. If you'd like to book a new time, just reply to this text.");
});
test("the city is only named when its clock differs from Sydney's", () => {
  const words = (zone: string, date = "2027-03-03") => whenWords({ date, time: "14:30:00", zone }, "2027-03-02");
  expect(words("Australia/Melbourne")).toBe("Tomorrow 2:30pm");
  expect(words("Australia/Perth")).toBe("Tomorrow 2:30pm Perth time");
  // Queensland only differs while Sydney is on daylight saving.
  expect(words("Australia/Brisbane")).toBe("Tomorrow 2:30pm Brisbane time");
  expect(words("Australia/Brisbane", "2027-06-02")).not.toContain("Brisbane");
});
test("the chat runs oldest to newest, split by day", () => {
  const item = (id: string, at: string) => ({ id, at, type: "text" as const, out: false, title: "", body: id, recording: null, seconds: null });
  const days = byDay([item("new", "2027-03-02T01:00:00Z"), item("old", "2027-02-20T01:00:00Z"), item("mid", "2027-03-01T01:00:00Z"), item("mid2", "2027-03-01T02:00:00Z")], "2027-03-02");
  expect(days.map((d) => [d.day, d.items.map((i) => i.id)])).toEqual([["Saturday 20 February", ["old"]], ["Yesterday", ["mid", "mid2"]], ["Today", ["new"]]]);
});
test("the page is only for people it is ticked for", () => {
  expect(tabForPath("/attendance-manager")).toBe("attendance_manager");
  expect(resolveAllowedTabs("rep", null)).not.toContain("attendance_manager");
  expect(resolveAllowedTabs("rep", ["attendance_manager"])).toEqual(["attendance_manager"]);
  expect(isAttendanceOnly("rep", ["attendance_manager"])).toBe(true);
  expect(isAttendanceOnly("rep", ["attendance_manager", "phone"])).toBe(false);
  expect(isAttendanceOnly("admin", ["attendance_manager"])).toBe(false);
});
