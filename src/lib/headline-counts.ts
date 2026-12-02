import { sydneyTodayISO } from "./timezone";

// The headline strip's "Bookings" and "Shows" in the plain sense (Hair and
// Legal): bookings MADE in the period, by the Sydney day they were booked, and
// consults whose APPOINTMENT falls in the period. Lead → booking and cost per
// lead stay on the lead cohort and are not worked out here.

/** First and last Sydney day of the period, inclusive. A null `from` is all time. */
export type HeadlinePeriod = { from: string | null; to: string };

/**
 * The days whose consults count toward Shows. A month-to-date period (from the
 * 1st of today's month to today) runs to the end of the month, so consults
 * booked for later this month show as "still to come".
 */
export function showsPeriod(period: HeadlinePeriod, today: string): HeadlinePeriod {
  const month = today.slice(0, 7);
  if (period.to !== today || period.from !== `${month}-01`) return period;
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: period.from, to: `${month}-${String(last).padStart(2, "0")}` };
}

export type MadeBooking = { id: string; booked_at: string };

/**
 * Bookings made in the period, each appointment once, by the Sydney day it was
 * booked. Same rule as the Booking performance "This month" card: a booking
 * time after `now` is ignored. Callers drop test/demo rows first, using the
 * same check as Booking performance.
 */
export function countBookingsMade(rows: MadeBooking[], period: HeadlinePeriod, now = new Date()): number {
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    const time = new Date(row.booked_at);
    if (!Number.isFinite(time.getTime()) || time > now) continue;
    const day = sydneyTodayISO(time);
    if ((period.from && day < period.from) || day > period.to) continue;
    seen.add(row.id);
  }
  return seen.size;
}

/** "showed": attended. "open": no outcome yet. "closed": no-show, disqualified or cancelled. */
export type ShowState = "showed" | "open" | "closed";
export type PeriodAppointment = { id: string; appointment_date: string | null; state: ShowState };

/**
 * Consults whose appointment date is in the period. `showed` counts the ones
 * marked attended. Ones with no outcome yet split by date: from `today` on they
 * are `stillToCome`; before today they already happened and are
 * `awaitingOutcome` (the clinic has not marked them). Without `today`, every
 * open consult counts as still to come.
 */
export function countShows(rows: PeriodAppointment[], period: HeadlinePeriod, today?: string) {
  const seen = new Set<string>();
  let showed = 0, stillToCome = 0, awaitingOutcome = 0;
  for (const row of rows) {
    const day = row.appointment_date?.slice(0, 10);
    if (!day || seen.has(row.id) || (period.from && day < period.from) || day > period.to) continue;
    seen.add(row.id);
    if (row.state === "showed") showed++;
    else if (row.state === "open") {
      if (today && day < today) awaitingOutcome++;
      else stillToCome++;
    }
  }
  return { showed, stillToCome, awaitingOutcome };
}

/** Hair: a clinic marks a consult "show" or "proceeded"; a disqualified one is closed. */
export function hairShowState(a: { outcome: string | null; disqualified_at: string | null }): ShowState {
  if (a.outcome === "show" || a.outcome === "proceeded") return "showed";
  if (a.outcome || a.disqualified_at) return "closed";
  return "open";
}

export type HeadlineCounts = { bookingsMade: number; showed: number; stillToCome: number; awaitingOutcome?: number };
