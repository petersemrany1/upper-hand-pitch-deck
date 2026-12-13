import { describe, expect, it } from "bun:test";
import { showsByAppointmentMonth } from "./shows-by-month";

const row = (id: string, appointment_date: string | null, outcome: string | null, extra: Partial<{ disqualified_at: string; patient_name: string }> = {}) =>
  ({ id, appointment_date, outcome, disqualified_at: null, patient_name: "Pat", ...extra });

describe("shows per month (Peter, 2026-12-13)", () => {
  it("groups consults by the month the appointment is scheduled for", () => {
    const months = showsByAppointmentMonth([
      row("a", "2026-09-02", "show"),       // booked in Aug, appointment in Sept -> Sept
      row("b", "2026-08-10", "no_show"),
      row("c", "2026-09-20", "proceeded"),
      row("d", "2026-09-29", null),
      row("e", "2026-09-04", null, { disqualified_at: "2026-09-10T00:00:00Z" }),
      row("f", "2026-09-05", "show", { patient_name: "Test Lead" }),
      row("g", null, "show"),
      row("a", "2026-09-02", "show"),
    ]);
    expect(months).toEqual([
      { month: "2026-09", booked: 4, showed: 2, noShow: 1, pending: 1 },
      { month: "2026-08", booked: 1, showed: 0, noShow: 1, pending: 0 },
    ]);
  });
});
