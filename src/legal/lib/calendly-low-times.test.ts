import { describe, expect, test } from "bun:test";
import { buildLowTimesEmail, isLow, openTimes, sydneyDate, sydneyHour, sydneyLabel } from "./calendly-low-times";

const days = [
  { date: "2026-12-21", spots: [{ status: "available", start_time: "2026-12-21T10:30:00+11:00" }, { status: "available", start_time: "2026-12-21T16:00:00+11:00" }] },
  { date: "2026-12-22", spots: [{ status: "available", start_time: "2026-12-22T10:30:00+11:00" }, { status: "unavailable", start_time: "2026-12-22T13:00:00+11:00" }] },
  { date: "2026-12-24", spots: [{ status: "available", start_time: "2026-12-24T10:30:00+11:00" }] },
  { date: "2026-12-29", spots: [] },
];

describe("calendly low times", () => {
  test("counts only open, future times, sorted", () => {
    const now = new Date("2026-12-21T12:00:00+11:00");
    expect(openTimes(days, now)).toEqual([
      "2026-12-21T16:00:00+11:00",
      "2026-12-22T10:30:00+11:00",
      "2026-12-24T10:30:00+11:00",
    ]);
  });

  test("low means fewer than 4", () => {
    expect(isLow(["a", "b", "c"])).toBe(true);
    expect(isLow(["a", "b", "c", "d"])).toBe(false);
  });

  test("Sydney labels, dates and hours", () => {
    expect(sydneyLabel("2026-12-24T10:30:00+11:00")).toContain("24 Dec");
    expect(sydneyLabel("2026-12-24T10:30:00+11:00")).toContain("10:30");
    expect(sydneyDate(new Date("2026-12-21T14:00:00Z"))).toBe("2026-12-22");
    expect(sydneyHour(new Date("2026-12-21T20:00:00Z"))).toBe(7);
  });

  test("email lists times and the availability link", () => {
    const m = buildLowTimesEmail(["2026-12-24T10:30:00+11:00"]);
    expect(m.subject).toBe("Calendly: only 1 Discovery Call time left");
    expect(m.text).toContain("24 Dec");
    expect(m.text).toContain("event_types/203673449");
    expect(buildLowTimesEmail([]).subject).toContain("no Discovery Call times");
  });
});
