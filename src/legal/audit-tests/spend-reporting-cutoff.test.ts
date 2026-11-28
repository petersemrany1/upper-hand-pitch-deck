import { expect, test } from "bun:test";
import { spendReportingCutoff } from "@/legal/lib/spend-reporting-cutoff";
const today = "2026-10-30",
  now = Date.parse("2026-10-29T18:00:00Z"),
  synced = "2026-10-29T06:25:49Z";
test("before the daily refresh all inputs stop at the last completed imported day", () => {
  expect(spendReportingCutoff(today, today, new Set(["2026-10-29"]), synced, now)).toBe(
    "2026-10-29",
  );
});
test("a fresh current-day import restores the provisional day", () => {
  expect(spendReportingCutoff(today, today, new Set([today, "2026-10-29"]), synced, now)).toBe(
    today,
  );
});
test("missing older days, stale imports and explicit historic periods are not disguised", () => {
  expect(spendReportingCutoff(today, today, new Set(["2026-10-28"]), synced, now)).toBe(today);
  expect(
    spendReportingCutoff(today, today, new Set(["2026-10-29"]), "2026-10-28T00:00:00Z", now),
  ).toBe(today);
  expect(spendReportingCutoff("2026-10-25", today, new Set(["2026-10-29"]), synced, now)).toBe(
    "2026-10-25",
  );
});
