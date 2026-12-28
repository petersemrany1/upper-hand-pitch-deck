import { expect, test } from "bun:test";
import { byUrgency, callStatus, listOpens, looksYes, maybeYes, pickCounts, score, split, tally, visitInstant, visitState, weekOf, type Visit } from "./model";

const zone = "Australia/Sydney";
const at = (day: string, time: string) => visitInstant(day, time, zone)!;
const none = { callbackAt: null, rangBackAt: null, repliedAt: null };
const visit = (over: Partial<Visit> = {}): Visit => ({ key: "k", business: "hair", appointmentId: "a", leadId: null, name: "A", phone: null, place: "P", rep: null, date: "2027-01-14", time: "10:00", zone, at: at("2027-01-14", "10:00"), state: "upcoming", said: "nothing", lastReply: null, ...over });

test("both saved time formats become the same instant", () => {
  expect(visitInstant("2027-01-14", "2:30pm", zone)).toBe(visitInstant("2027-01-14", "14:30:00", zone));
  expect(visitInstant("2027-01-14", "soon", zone)).toBeNull();
});
test("the list opens two working days before, so Monday is worked from Thursday", () => {
  expect(listOpens("2027-01-14")).toBe("2027-01-12"); // Thu <- Tue
  expect(listOpens("2027-01-18")).toBe("2027-01-14"); // Mon <- Thu
  expect(listOpens("2027-01-16")).toBe("2027-01-14"); // Sat <- Thu
});
test("two tries a day with a gap, then rest until tomorrow", () => {
  const v = visit();
  expect(callStatus(v, [], none, at("2027-01-11", "9:30"))).toBeNull();
  expect(callStatus(v, [], none, at("2027-01-12", "9:30"))?.callNow).toBe(true);
  const first = { at: at("2027-01-12", "9:30"), answered: false };
  expect(callStatus(v, [first], none, at("2027-01-12", "10:00"))?.reason).toBe("waiting");
  expect(callStatus(v, [first], none, at("2027-01-12", "14:00"))?.callNow).toBe(true);
  const second = { at: at("2027-01-12", "14:00"), answered: false };
  expect(callStatus(v, [first, second], none, at("2027-01-12", "16:30"))?.reason).toBe("done_today");
  expect(callStatus(v, [first, second], none, at("2027-01-13", "9:00"))?.callNow).toBe(true);
});
test("one last call on the morning, and a yes takes them off the list", () => {
  const now = at("2027-01-14", "9:00");
  expect(callStatus(visit(), [], none, now)?.reason).toBe("today");
  expect(callStatus(visit(), [{ at: now - 60_000, answered: false }], none, now)?.callNow).toBe(false);
  expect(callStatus(visit({ said: "yes_text" }), [], none, now)).toBeNull();
  expect(callStatus(visit({ said: "yes_phone" }), [], none, now)).toBeNull();
});
test("ringing back or asking for a time beats the timetable", () => {
  const now = at("2027-01-12", "12:00");
  const tried = [{ at: at("2027-01-12", "11:30"), answered: false }];
  expect(callStatus(visit(), tried, { ...none, rangBackAt: now - 1000 }, now)).toMatchObject({ reason: "rang_back", callNow: true });
  expect(callStatus(visit(), tried, { ...none, callbackAt: now + 3600_000 }, now)).toMatchObject({ reason: "callback", callNow: false });
  const back = { call: callStatus(visit(), tried, { ...none, rangBackAt: now - 1 }, now)!, at: 9 };
  const due = { call: callStatus(visit(), [], none, now)!, at: 1 };
  expect([due, back].sort(byUrgency)[0]).toBe(back);
});
test("states: signed and proceeded are shows, old legal no_show counts, disqualified is left out", () => {
  const s = (o: string | null, status: string | null = null, dq: string | null = null) => visitState({ outcome: o, status, disqualified_at: dq }, 10, "2027-01-01", "2027-01-02", 20);
  expect([s("show"), s("proceeded"), s("signed")]).toEqual(["showed", "showed", "showed"]);
  expect(s(null, "no_show")).toBe("noshow");
  expect(s(null)).toBe("unmarked");
  expect(s("show", null, "2027-01-01")).toBe("excluded");
  expect(s(null, "cancelled")).toBe("cancelled");
});
test("cancelled counts against, not marked yet and excluded don't count", () => {
  const rows = (["showed", "showed", "showed", "noshow", "cancelled", "unmarked", "upcoming", "excluded"] as const).map((state) => ({ state }));
  const t = tally(rows);
  expect(t.booked).toBe(7);
  expect(score(t)).toBe(60);
  expect(score(tally([{ state: "unmarked" }]))).toBeNull();
});
test("rates are worked out per group, and weeks start on Monday", () => {
  expect(["2027-03-01", "2027-03-07", "2027-03-08"].map(weekOf)).toEqual(["2027-03-01", "2027-03-01", "2027-03-08"]);
  const rows = [["a", "showed"], ["a", "noshow"], ["b", "showed"], ["b", "upcoming"]].map(([place, state]) => ({ place: place!, state: state as "showed" }));
  expect(split(rows, (r) => r.place).map((g) => [g.name, score(g.t)])).toEqual([["a", 50], ["b", 100]]);
});
test("only a clear yes is a yes", () => {
  expect(["Yes", "yes thanks", "Y", "Confirmed!"].every(looksYes)).toBe(true);
  expect(["yes but can we move it", "yes?? who is this", "no", "yesterday"].some(looksYes)).toBe(false);
});
test("picking a new time is only a yes close to the visit", () => {
  // Wednesday's visit joins the call list on Monday.
  expect(pickCounts("2027-03-10", "2027-03-06")).toBe(false);
  expect(pickCounts("2027-03-10", "2027-03-08")).toBe(true);
});
test("a thumbs up is a maybe, never a yes by itself", () => {
  for (const t of ["👍", "👍🏽", "Liked “Hi, please reply YES”", "Reacted 👍 to “Hi”", " \u200b👍\u200b to ' Hi Marko, your consultation is on Thursday'", "👍👍"]) { expect(maybeYes(t)).toBe(true); expect(looksYes(t)).toBe(false); }
  expect(["can I move it", "👍 to move it", "👎 to 'Hi'"].some(maybeYes)).toBe(false);
});
