import { sydneyTodayISO } from "./timezone";
import { isExampleBooking } from "./booking-performance";
import { hairShowState } from "./headline-counts";

/** Peter's floor: at least this many shows from each month's bookings. */
export const SHOWS_TARGET = 35;

export type ShowsRow = {
  id: string;
  booked_at: string;
  outcome: string | null;
  disqualified_at: string | null;
  patient_name: string;
};
export type ShowsMonth = { month: string; booked: number; showed: number; noShow: number; pending: number };

/**
 * Shows counted against the month the consult was BOOKED (Sydney time), so a
 * consult booked in August that shows in September still counts for August.
 * showed: clinic marked show/proceeded. noShow: no-show, cancelled or
 * disqualified. pending: no outcome yet. Newest month first.
 */
export function showsByBookingMonth(rows: ShowsRow[]): ShowsMonth[] {
  const months = new Map<string, ShowsMonth>();
  const seen = new Set<string>();
  for (const row of rows) {
    const time = new Date(row.booked_at);
    if (seen.has(row.id) || isExampleBooking(row.patient_name) || !Number.isFinite(time.getTime())) continue;
    seen.add(row.id);
    const month = sydneyTodayISO(time).slice(0, 7);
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
