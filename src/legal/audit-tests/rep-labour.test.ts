import { expect, test } from "bun:test";
import { repCallDays, type LabourCall } from "../lib/rep-labour";
const call = (id: string, at: string, seconds = 60): LabourCall => ({
  id,
  rep_id: "rep",
  lead_id: id,
  created_at: at,
  duration_seconds: seconds,
  call_status: "completed",
  twilio_call_sid: id,
});
test("matches source: running call end, 45-minute break threshold and five-minute minimum", () => {
  const days = repCallDays([
    call("a", "2026-10-26T00:00:00Z", 600),
    call("b", "2026-10-26T00:55:00Z", 300),
    call("c", "2026-10-26T02:00:00Z"),
  ]);
  expect(days[0]!.calculated_hours).toBe(1.08);
});
test("overlapping calls use running maximum end and do not split the session", () => {
  const days = repCallDays([
    call("a", "2026-10-26T00:00:00Z", 3600),
    call("b", "2026-10-26T00:01:00Z"),
    call("c", "2026-10-26T01:30:00Z", 600),
  ]);
  expect(days[0]!.calculated_hours).toBe(1.67);
});
test("Sydney day boundaries split days; duplicates and pending/skipped calls are excluded", () => {
  const a = call("a", "2026-10-26T12:58:00Z");
  const days = repCallDays([
    a,
    a,
    call("b", "2026-10-26T13:02:00Z"),
    { ...call("c", "2026-10-26T14:00:00Z"), call_status: "skipped" },
    { ...call("d", "2026-10-26T15:00:00Z"), call_status: "pending" },
  ]);
  expect(days.map((d) => [d.work_date, d.calls.length, d.hours])).toEqual([
    ["2026-10-27", 1, 0.08],
    ["2026-10-26", 1, 0.08],
  ]);
});
test("reviewed hours replace estimates, including a day without calls", () => {
  const days = repCallDays(
    [call("a", "2026-10-26T00:00:00Z")],
    [
      { rep_id: "rep", work_date: "2026-10-26", hours: 2.5, note: "Reviewed shift" },
      { rep_id: "rep", work_date: "2026-10-25", hours: 1, note: "Training" },
    ],
  );
  expect(days.map((d) => d.hours)).toEqual([2.5, 1]);
  expect(days[0]!.calculated_hours).toBe(0.08);
});
