import { expect, test } from "bun:test";
import { toDeskRow, type DeskRow, type Loaded } from "@/lib/attendance/desk.server";
import { cancelMessages, dayWords, missedTexts, quickTexts, timeWords } from "@/lib/attendance/messages";
import { isAttendanceOnly, resolveAllowedTabs, tabForPath } from "@/lib/tab-access";
import { whenWords } from "./bits";
import { groupRows } from "./CallsTab";
import { byDay } from "./Chat";
import { roomWords } from "./ResultsTab";

const now = Date.parse("2027-03-02T00:00:00Z"); // Tue 11am Sydney
const at = (iso: string) => ({ created_at: iso });
const visit = (over: Partial<Loaded> = {}): Loaded => ({
  key: "hair:1", business: "hair", appointmentId: "1", leadId: "l", name: "Sam Lee", phone: "0411111111", placeId: "c", place: "Clinic", rep: "Nina",
  date: "2027-03-03", time: "10:00:00", zone: "Australia/Sydney", at: Date.parse("2027-03-02T23:00:00Z"), state: "upcoming", said: "nothing", lastReply: null,
  bookedAt: Date.parse("2027-02-20T00:00:00Z"), events: [], repliedAt: null, missedAt: null, refunded: false, superseded: false, cancelledAt: null, ...over,
});
const row = (over: Partial<Loaded> = {}) => toDeskRow(visit(over), now);

test("someone who hasn't said yes is on the call list; a yes is not", () => {
  expect(row()).toMatchObject({ list: "call", call: { callNow: true } });
  expect(row({ said: "yes_text" })).toMatchObject({ list: "coming" });
});
test("a yes who then writes something else comes back for a look", () => {
  expect(row({ said: "yes_text", lastReply: "Actually I'm sick", repliedAt: now - 1000 })).toMatchObject({ list: "call", call: { reason: "replied" } });
  expect(row({ said: "yes_text", lastReply: "Yes thanks", repliedAt: now - 1000 })).toMatchObject({ list: "coming" });
});
test("a yes texted to the attendance number waits for one click", () => {
  expect(row({ lastReply: "yes", repliedAt: now - 1000 })).toMatchObject({ textedYes: true, list: "call" });
});
test("a ring-back goes first until it's dealt with", () => {
  expect(row({ missedAt: now - 60_000 })).toMatchObject({ call: { reason: "rang_back" } });
  const handled = [{ kind: "called", ...at(new Date(now - 30_000).toISOString()) }];
  expect(row({ missedAt: now - 60_000, events: handled })!.call.reason).not.toBe("rang_back");
});
test("tries before a move don't count against the new time", () => {
  const events = [{ kind: "called", ...at("2027-03-01T22:00:00Z") }, { kind: "called", ...at("2027-03-01T23:00:00Z") }, { kind: "moved", ...at("2027-03-01T23:30:00Z") }];
  expect(row({ events })).toMatchObject({ tries: 0, call: { callNow: true } });
});
test("a wrong number stops the calls until the number changes", () => {
  const events = [{ kind: "wrong_number", phone: "0411111111", ...at("2027-03-01T22:00:00Z") }];
  expect(row({ events })).toMatchObject({ wrongNumber: true, call: { callNow: false } });
  expect(row({ events, phone: "0422222222" })).toMatchObject({ wrongNumber: false, call: { callNow: true } });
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
  const rows = [row(), row({ said: "yes_text" }), row({ state: "unmarked" }), row({ state: "noshow", at: now - 86400_000 }), row({ events: [{ kind: "wrong_number", phone: "0411111111", ...at("2027-03-01T22:00:00Z") }] })] as DeskRow[];
  expect(groupRows(rows).map((g) => g.rows.length)).toEqual([2, 0, 1, 1]);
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
test("goal wording", () => {
  const t = { booked: 0, showed: 0, noshow: 0, cancelled: 0, unmarked: 0, upcoming: 0 };
  expect(roomWords({ ...t, showed: 18, upcoming: 2 })).toBe("2 still to come. You can lose 2 and still reach 90%.");
  expect(roomWords({ ...t, showed: 5, noshow: 5, upcoming: 2 })).toMatch(/out of reach/);
});

test("the page is only for people it is ticked for", () => {
  expect(tabForPath("/attendance-manager")).toBe("attendance_manager");
  expect(resolveAllowedTabs("rep", null)).not.toContain("attendance_manager");
  expect(resolveAllowedTabs("rep", ["attendance_manager"])).toEqual(["attendance_manager"]);
  expect(isAttendanceOnly("rep", ["attendance_manager"])).toBe(true);
  expect(isAttendanceOnly("rep", ["attendance_manager", "phone"])).toBe(false);
  expect(isAttendanceOnly("admin", ["attendance_manager"])).toBe(false);
});
