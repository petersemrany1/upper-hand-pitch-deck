import { describe, expect, it } from "bun:test";
import { countBookingsMade, countShows, hairShowState } from "./headline-counts";
import { legalHeadlineCounts, legalShowState } from "@/legal/lib/headline-counts";

const november = { from: "2026-11-01", to: "2026-11-30" };
const now = new Date("2026-11-29T06:15:00Z"); // 5:15pm 29 Nov, Sydney (AEDT, UTC+11)

describe("bookings made", () => {
  it("counts by the Sydney day the booking was made", () => {
    const rows = [
      { id: "oct-late", booked_at: "2026-10-31T12:59:00Z" }, // 11:59pm 31 Oct Sydney
      { id: "nov-first", booked_at: "2026-10-31T13:00:00Z" }, // midnight 1 Nov Sydney
      { id: "mid", booked_at: "2026-11-15T01:00:00Z" },
      { id: "today", booked_at: "2026-11-29T05:00:00Z" },
    ];
    expect(countBookingsMade(rows, november, now)).toBe(3);
  });

  it("ends on the last Sydney day of the period", () => {
    const later = new Date("2026-12-05T00:00:00Z");
    const rows = [
      { id: "nov-last", booked_at: "2026-11-30T12:59:00Z" }, // 11:59pm 30 Nov Sydney
      { id: "dec-first", booked_at: "2026-11-30T13:00:00Z" }, // midnight 1 Dec Sydney
    ];
    expect(countBookingsMade(rows, november, later)).toBe(1);
  });

  it("counts each appointment once and ignores bookings after now", () => {
    const rows = [
      { id: "a", booked_at: "2026-11-02T01:00:00Z" },
      { id: "a", booked_at: "2026-11-02T01:00:00Z" },
      { id: "future", booked_at: "2026-11-29T07:00:00Z" },
    ];
    expect(countBookingsMade(rows, november, now)).toBe(1);
  });

  it("counts everything up to the end day when the period is all time", () => {
    const rows = [{ id: "old", booked_at: "2025-01-01T01:00:00Z" }, { id: "new", booked_at: "2026-11-02T01:00:00Z" }];
    expect(countBookingsMade(rows, { from: null, to: "2026-11-29" }, now)).toBe(2);
  });

  it("adds up across a multi-month period", () => {
    const rows = ["2026-09-03", "2026-09-20", "2026-10-07", "2026-11-11", "2026-11-28"].map((d, i) => ({ id: `b${i}`, booked_at: `${d}T02:00:00Z` }));
    expect(countBookingsMade(rows, { from: "2026-09-01", to: "2026-11-30" }, now)).toBe(5);
    expect(countBookingsMade(rows, { from: "2026-10-01", to: "2026-10-31" }, now)).toBe(1);
  });
});

describe("shows", () => {
  it("counts attended appointments dated in the period, and the open ones as still to come", () => {
    const rows = [
      { id: "s1", appointment_date: "2026-11-01", state: "showed" as const },
      { id: "s2", appointment_date: "2026-11-30", state: "showed" as const },
      { id: "n1", appointment_date: "2026-11-10", state: "closed" as const },
      { id: "o1", appointment_date: "2026-11-12", state: "open" as const }, // past, no outcome
      { id: "o2", appointment_date: "2026-11-30", state: "open" as const }, // still to come
      { id: "oct", appointment_date: "2026-10-31", state: "showed" as const },
      { id: "dec", appointment_date: "2026-12-01", state: "open" as const },
      { id: "none", appointment_date: null, state: "open" as const },
    ];
    expect(countShows(rows, november)).toEqual({ showed: 2, stillToCome: 2, awaitingOutcome: 0 });
    // Given today, a past consult with no outcome is awaiting one, not still to come.
    expect(countShows(rows, november, "2026-11-20")).toEqual({ showed: 2, stillToCome: 1, awaitingOutcome: 1 });
  });

  it("reads Hair outcomes", () => {
    expect(hairShowState({ outcome: "show", disqualified_at: null })).toBe("showed");
    expect(hairShowState({ outcome: "proceeded", disqualified_at: null })).toBe("showed");
    expect(hairShowState({ outcome: "noshow", disqualified_at: null })).toBe("closed");
    expect(hairShowState({ outcome: "disqualified", disqualified_at: "2026-11-02T00:00:00Z" })).toBe("closed");
    expect(hairShowState({ outcome: null, disqualified_at: "2026-11-02T00:00:00Z" })).toBe("closed");
    expect(hairShowState({ outcome: null, disqualified_at: null })).toBe("open");
  });

  it("reads Legal outcomes like the Numbers report", () => {
    const a = { id: "x", created_at: "2026-11-01T00:00:00Z", client_name: "Client", appointment_date: "2026-11-20", status: "booked", outcome: null, disqualified_at: null };
    expect(legalShowState(a)).toBe("open");
    expect(legalShowState({ ...a, outcome: "show" })).toBe("showed");
    expect(legalShowState({ ...a, outcome: "signed" })).toBe("showed");
    expect(legalShowState({ ...a, status: "showed" })).toBe("showed");
    expect(legalShowState({ ...a, outcome: "noshow" })).toBe("closed");
    expect(legalShowState({ ...a, status: "no_show" })).toBe("closed");
    expect(legalShowState({ ...a, status: "cancelled" })).toBe("closed");
    expect(legalShowState({ ...a, outcome: "disqualified" })).toBe("closed");
    expect(legalShowState({ ...a, outcome: "show", disqualified_at: "2026-11-21T00:00:00Z" })).toBe("closed");
  });
});

describe("Legal headline counts", () => {
  const row = (id: string, created_at: string, appointment_date: string | null, extra: Partial<{ status: string; outcome: string | null; client_name: string }> = {}) => ({
    id, created_at, appointment_date, client_name: "Client", status: "booked", outcome: null, disqualified_at: null, ...extra,
  });
  it("counts bookings by creation day (cancelled ones too, as Booking performance does) and shows by appointment day", () => {
    const rows = [
      row("oct-made-nov-appt", "2026-10-30T01:00:00Z", "2026-11-05", { outcome: "show" }),
      row("nov-made", "2026-10-31T13:30:00Z", "2026-11-25"), // 12:30am 1 Nov Sydney; past, no outcome
      row("nov-cancelled", "2026-11-10T01:00:00Z", "2026-11-20", { status: "cancelled" }),
      row("nov-made-dec-appt", "2026-11-20T01:00:00Z", "2026-12-02"),
      row("today-appt", "2026-11-21T01:00:00Z", "2026-11-29"),
      row("test", "2026-11-21T01:00:00Z", "2026-11-22", { client_name: "Test Client", outcome: "show" }),
    ];
    expect(legalHeadlineCounts(rows, { from: "2026-11-01", to: "2026-11-29" }, now)).toEqual({
      bookingsMade: 4,
      showed: 1,
      stillToCome: 1, // today's consult
      awaitingOutcome: 1, // 25 Nov already happened, no outcome saved
    });
  });
});

import { showsPeriod } from "./headline-counts";
describe("showsPeriod", () => {
  it("runs month-to-date to the end of the month", () => {
    expect(showsPeriod({ from: "2026-11-01", to: "2026-11-29" }, "2026-11-29")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(showsPeriod({ from: "2027-02-01", to: "2027-02-03" }, "2027-02-03")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });
  it("leaves other periods alone", () => {
    expect(showsPeriod({ from: "2026-10-31", to: "2026-11-29" }, "2026-11-29")).toEqual({ from: "2026-10-31", to: "2026-11-29" });
    expect(showsPeriod({ from: "2026-10-01", to: "2026-10-31" }, "2026-11-29")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(showsPeriod({ from: null, to: "2026-11-29" }, "2026-11-29")).toEqual({ from: null, to: "2026-11-29" });
  });
});
