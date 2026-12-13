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

describe("why a month missed 35 (Peter, 2026-12-13)", () => {
  const m = (booked: number, showed: number, noShow: number, pending = 0) => ({ month: "2026-08", booked, showed, noShow, pending });
  it("needs 47 appointments at a 75% show rate", async () => {
    const { APPOINTMENTS_NEEDED } = await import("./shows-by-month");
    expect(APPOINTMENTS_NEEDED).toBe(47);
  });
  it("blames appointments when the show rate was fine", async () => {
    const { judgeMonth } = await import("./shows-by-month");
    const v = judgeMonth(m(28, 22, 6), false);
    expect(v.status).toBe("missed");
    expect(v.reason).toBe("Not enough appointments (28 of 47 needed)");
  });
  it("blames the show rate when there were enough appointments", async () => {
    const { judgeMonth } = await import("./shows-by-month");
    expect(judgeMonth(m(50, 30, 20), false).reason).toBe("Show rate too low (60%, goal 75%)");
  });
  it("names both, and calls a hit a hit", async () => {
    const { judgeMonth } = await import("./shows-by-month");
    expect(judgeMonth(m(20, 10, 10), false).reason).toBe("Not enough appointments (20 of 47 needed) and show rate too low (50%, goal 75%)");
    expect(judgeMonth(m(44, 37, 7), false)).toMatchObject({ status: "hit", reason: null });
  });
  it("projects open consults and marks the current month in progress", async () => {
    const { judgeMonth } = await import("./shows-by-month");
    expect(judgeMonth(m(53, 34, 14, 5), false)).toMatchObject({ status: "awaiting", projected: 38 });
    expect(judgeMonth(m(44, 15, 7, 22), true)).toMatchObject({ status: "in_progress", reason: null });
  });
});
