import { describe, expect, it } from "bun:test";
import { buildHeadline, monthsInPeriod, periodLabel } from "./headline-strip";

const base = { from: "2026-11-01", to: "2026-11-29", leads: 96, leadsBooked: 12, bookingsMade: 39, showed: 7, stillToCome: 3, spend: 4210, spendComplete: true };

describe("headline strip", () => {
  it("labels the current month by name", () => {
    expect(periodLabel("2026-11-01", "2026-11-29", "2026-11-29")).toBe("November 2026");
    expect(periodLabel("2026-10-01", "2026-10-31", "2026-11-29")).toBe("October 2026");
    expect(periodLabel("2026-09-01", "2026-11-29", "2026-11-29")).toBe("September – November 2026");
    expect(periodLabel("2026-10-31", "2026-11-29", "2026-11-29")).toBe("31 Oct – 29 Nov 2026");
    expect(periodLabel(null, null, "2026-11-29")).toBe("All time");
  });

  it("counts months for averages", () => {
    expect(monthsInPeriod("2026-11-01", "2026-11-29")).toBe(1);
    expect(monthsInPeriod("2026-10-31", "2026-11-29")).toBe(1);
    expect(monthsInPeriod("2026-08-01", "2026-10-31")).toBe(3);
    expect(monthsInPeriod("2026-09-01", "2026-11-29")).toBeCloseTo(90 / (365.25 / 12), 3);
  });

  it("shows totals for one month", () => {
    const [b, s, c, v] = buildHeadline(base);
    // Bookings made in the month, not the 12 of this month's leads who booked.
    expect([b.value, b.sub]).toEqual(["39", ""]);
    expect([s.value, s.sub]).toEqual(["7", "+3 still to come"]);
    expect([c.value, c.sub]).toEqual(["$44", "$4,210 ÷ 96 leads"]);
    expect([v.value, v.sub]).toEqual(["13%", "1 in 8 leads books"]);
  });

  it("names past consults with no outcome as awaiting outcome, not still to come", () => {
    const [, s] = buildHeadline({ ...base, stillToCome: 0, awaitingOutcome: 6 });
    expect([s.value, s.sub]).toEqual(["7", "6 awaiting outcome"]);
    const [, both] = buildHeadline({ ...base, stillToCome: 2, awaitingOutcome: 1 });
    expect(both.sub).toBe("+2 still to come · 1 awaiting outcome");
  });

  it("averages per month over longer periods", () => {
    const [b, s] = buildHeadline({ ...base, from: "2026-08-01", to: "2026-10-31", bookingsMade: 34, showed: 20, stillToCome: 0 });
    expect([b.value, b.sub]).toEqual(["11", "avg/month · 34 total"]);
    expect([s.value, s.sub]).toEqual(["6.7", "avg/month · 20 total"]);
  });

  it("keeps still to come alongside the monthly average", () => {
    const [, s] = buildHeadline({ ...base, from: "2026-09-01", to: "2026-11-30", showed: 30, stillToCome: 4 });
    expect([s.value, s.sub]).toEqual(["10", "avg/month · 30 total · +4 still to come"]);
  });

  it("dashes bookings and shows that could not load, leaving the cohort tiles", () => {
    const [b, s, c, v] = buildHeadline({ ...base, bookingsMade: null, showed: null });
    expect([b.value, b.sub]).toEqual(["—", "could not load"]);
    expect([s.value, s.sub]).toEqual(["—", "could not load"]);
    expect(c.value).toBe("$44");
    expect(v.value).toBe("13%");
  });

  it("dashes what cannot be worked out", () => {
    const [, s, c, v] = buildHeadline({ ...base, leadsBooked: 0, showed: 0, stillToCome: 0, spendComplete: false });
    expect(s.sub).toBe("");
    expect([c.value, c.sub]).toEqual(["—", "spend still coming in"]);
    expect([v.value, v.sub]).toEqual(["—", "no bookings yet"]);
  });
});
