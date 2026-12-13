import { isExampleBooking } from "./booking-performance";
import { hairShowState } from "./headline-counts";

/** Peter's floor: at least this many shows a month. */
export const SHOWS_TARGET = 35;

export type ShowsRow = {
  id: string;
  appointment_date: string | null;
  outcome: string | null;
  disqualified_at: string | null;
  patient_name: string;
};
export type ShowsMonth = { month: string; booked: number; showed: number; noShow: number; pending: number };

/**
 * Consults grouped by the month their APPOINTMENT is scheduled for (Peter,
 * 2026-12-13): November = appointments 1–30 Nov, however early they were
 * booked. booked: consults scheduled that month. showed: clinic marked
 * show/proceeded. noShow: no-show, cancelled or disqualified. pending: no
 * outcome yet (still to come, or not marked by the clinic). Newest first.
 */
export function showsByAppointmentMonth(rows: ShowsRow[]): ShowsMonth[] {
  const months = new Map<string, ShowsMonth>();
  const seen = new Set<string>();
  for (const row of rows) {
    const day = row.appointment_date?.slice(0, 10);
    if (!day || seen.has(row.id) || isExampleBooking(row.patient_name)) continue;
    seen.add(row.id);
    const month = day.slice(0, 7);
    const m = months.get(month) ?? { month, booked: 0, showed: 0, noShow: 0, pending: 0 };
    m.booked++;
    const state = hairShowState(row);
    if (state === "showed") m.showed++;
    else if (state === "closed") m.noShow++;
    else m.pending++;
    months.set(month, m);
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}
