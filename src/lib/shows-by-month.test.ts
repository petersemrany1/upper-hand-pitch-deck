import { describe, expect, it } from "bun:test";
import { showsByBookingMonth } from "./shows-by-month";

const row = (id: string, booked_at: string, outcome: string | null, extra: Partial<{ disqualified_at: string; patient_name: string }> = {}) =>
  ({ id, booked_at, outcome, disqualified_at: null, patient_name: "Pat", ...extra });

describe("shows per month (Peter, 2026-12-13)", () => {
  it("counts a show in the month it was booked, not the month it happened", () => {
    const months = showsByBookingMonth([
      row("a", "2026-08-28T03:00:00Z", "show"),        // booked Aug, consult in Sept
      row("b", "2026-08-10T03:00:00Z", "no_show"),
      row("c", "2026-09-02T03:00:00Z", "proceeded"),
      row("d", "2026-09-03T03:00:00Z", null),
      row("e", "2026-09-04T03:00:00Z", null, { disqualified_at: "2026-09-10T00:00:00Z" }),
      row("f", "2026-09-05T03:00:00Z", "show", { patient_name: "Test Lead" }),
      row("a", "2026-08-28T03:00:00Z", "show"),
    ]);
    expect(months).toEqual([
      { month: "2026-09", booked: 3, showed: 1, noShow: 1, pending: 1 },
      { month: "2026-08", booked: 2, showed: 1, noShow: 1, pending: 0 },
    ]);
  });
  it("uses Sydney time for the booking month", () => {
    // 31 Aug 15:00 UTC is 1 Sept in Sydney.
    expect(showsByBookingMonth([row("a", "2026-08-31T15:00:00Z", "show")])[0].month).toBe("2026-09");
  });
});
