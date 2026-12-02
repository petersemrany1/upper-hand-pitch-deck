import {
  countBookingsMade,
  countShows,
  type HeadlineCounts,
  showsPeriod,
  type ShowState,
} from "@/lib/headline-counts";
import { isExampleBooking } from "./booking-performance";
import { sydneyTodayISO } from "./timezone";

// Legal headline Bookings and Shows, from the same rows the Booking
// performance panel and the Numbers report already load (test firm, test
// enquiries and test/demo names are dropped by loadReportingData).

type Appointment = {
  id: string;
  created_at: string;
  client_name: string | null;
  appointment_date: string | null;
  status: string;
  outcome: string | null;
  disqualified_at: string | null;
};

/** Same reading as the Numbers report: attended is outcome "show"/"signed" or status "showed"; cancelled and disqualified drop out. */
export function legalShowState(a: Appointment): ShowState {
  if (a.status === "cancelled" || a.disqualified_at || a.outcome === "disqualified") return "closed";
  if (a.outcome === "show" || a.outcome === "signed" || a.status === "showed") return "showed";
  if (a.outcome === "noshow" || a.status === "no_show") return "closed";
  // Anything else is still to come, or (in the past) waiting on an outcome,
  // exactly as the Numbers report treats it.
  return "open";
}

/**
 * Bookings: firm appointments by the day they were created, the Booking
 * performance rule (every appointment row counts once, whatever happened to
 * it later). Shows: appointments dated in the period.
 */
export function legalHeadlineCounts(
  appointments: Appointment[],
  range: { from: string | null; to: string | null },
  now = new Date(),
): HeadlineCounts {
  const period = { from: range.from ?? null, to: range.to ?? sydneyTodayISO(now) };
  const real = appointments.filter((a) => !isExampleBooking(a.client_name ?? ""));
  return {
    bookingsMade: countBookingsMade(
      real.map((a) => ({ id: a.id, booked_at: a.created_at })),
      period,
      now,
    ),
    ...countShows(
      real.map((a) => ({ id: a.id, appointment_date: a.appointment_date, state: legalShowState(a) })),
      showsPeriod(period, sydneyTodayISO(now)),
      sydneyTodayISO(now),
    ),
  };
}
