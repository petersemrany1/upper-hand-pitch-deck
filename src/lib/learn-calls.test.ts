import { describe, expect, test } from "bun:test";
import { MODEL_REP_ID, isListened, listenedCount, pickModelCalls, type BookedLead, type RecordedCall } from "./learn-calls";

const OTHER = "df390992-0000-0000-0000-000000000000";
const call = (o: Partial<RecordedCall> & { id: string; lead_id: string }): RecordedCall => ({
  rep_id: MODEL_REP_ID, called_at: "2026-12-07T03:00:00Z", duration_seconds: 1200, recording_url: "https://api.twilio.com/r/" + o.id, ...o,
});
const lead = (id: string, paid: string | null = "2026-12-07T05:00:00Z"): BookedLead => ({ id, first_name: id, deposit_paid_at: paid });

describe("pickModelCalls", () => {
  test("takes the longest recorded call up to the deposit", () => {
    const calls = [
      call({ id: "short", lead_id: "a", duration_seconds: 300 }),
      call({ id: "booking", lead_id: "a", duration_seconds: 1500 }),
      call({ id: "after", lead_id: "a", duration_seconds: 2000, called_at: "2026-12-08T03:00:00Z" }),
    ];
    expect(pickModelCalls([lead("a")], calls).map((c) => c.id)).toEqual(["booking"]);
  });
  test("skips bookings another rep made, calls under 2 minutes and calls without a recording", () => {
    const calls = [
      call({ id: "bec", lead_id: "a", rep_id: OTHER }),
      call({ id: "tiny", lead_id: "b", duration_seconds: 90 }),
      call({ id: "norec", lead_id: "c", recording_url: null }),
      call({ id: "ok", lead_id: "d" }),
    ];
    expect(pickModelCalls([lead("a"), lead("b"), lead("c"), lead("d")], calls).map((c) => c.id)).toEqual(["ok"]);
  });
  test("keeps the newest bookings first and stops at the count", () => {
    const leads = ["l1", "l2", "l3"].map((id) => lead(id));
    const calls = leads.map((l) => call({ id: "c-" + l.id, lead_id: l.id }));
    expect(pickModelCalls(leads, calls, MODEL_REP_ID, 2).map((c) => c.id)).toEqual(["c-l1", "c-l2"]);
  });
});

describe("listening", () => {
  test("90% actually played counts; less does not", () => {
    expect(isListened(540, 600)).toBe(true);
    expect(isListened(539, 600)).toBe(false);
    expect(isListened(10, 0)).toBe(false);
  });
  test("only today's calls count toward progress", () => {
    expect(listenedCount(["a", "b", "c"], ["a", "old", "c"])).toBe(2);
    expect(listenedCount(["a"], null)).toBe(0);
  });
});
