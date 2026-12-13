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

/** A show rate at or above this is healthy (team average is ~73%). */
export const SHOW_RATE_GOAL = 0.75;
/** Appointments a month needs to reach the target at the goal show rate. */
export const APPOINTMENTS_NEEDED = Math.ceil(SHOWS_TARGET / SHOW_RATE_GOAL);

export type MonthStatus = "hit" | "missed" | "in_progress" | "awaiting";
export type MonthVerdict = {
  status: MonthStatus;
  showRate: number | null;
  enoughAppointments: boolean;
  goodShowRate: boolean | null;
  /** Shows expected once open consults are marked, at this month's show rate (goal rate if none yet). */
  projected: number;
  /** Plain-English reason a month fell short, or null. */
  reason: string | null;
};

/** Did the month hit 35, and if not, was it appointments or show rate? */
export function judgeMonth(m: ShowsMonth, inProgress: boolean): MonthVerdict {
  const decided = m.showed + m.noShow;
  const showRate = decided ? m.showed / decided : null;
  const enoughAppointments = m.booked >= APPOINTMENTS_NEEDED;
  const goodShowRate = showRate === null ? null : showRate >= SHOW_RATE_GOAL;
  const projected = m.showed + Math.round(m.pending * (showRate ?? SHOW_RATE_GOAL));
  const status: MonthStatus = m.showed >= SHOWS_TARGET ? "hit" : inProgress ? "in_progress" : m.pending ? "awaiting" : "missed";
  let reason: string | null = null;
  // An unfinished month can still recover, so only judge finished or awaiting months.
  if (status === "missed" || status === "awaiting") {
    const few = `not enough appointments (${m.booked} of ${APPOINTMENTS_NEEDED} needed)`;
    const low = showRate === null ? "" : `show rate too low (${Math.round(showRate * 100)}%, goal ${Math.round(SHOW_RATE_GOAL * 100)}%)`;
    const text = !enoughAppointments && goodShowRate === false ? `${few} and ${low}` : !enoughAppointments ? few : goodShowRate === false ? low : null;
    reason = text && text.charAt(0).toUpperCase() + text.slice(1);
  }
  return { status, showRate, enoughAppointments, goodShowRate, projected, reason };
}
