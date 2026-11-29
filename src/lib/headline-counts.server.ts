import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isExampleBooking } from "./booking-performance";
import { addDays, sydneyMidnight } from "./reporting-period";
import { sydneyTodayISO } from "./timezone";
import { countBookingsMade, countShows, hairShowState, showsPeriod, type HeadlineCounts } from "./headline-counts";

const PAGE = 1000;

/**
 * Hair headline Bookings and Shows for a Sydney-day period (admin client).
 * Bookings: clinic_appointments by booked_at, with the Booking performance
 * panel's rules (test/demo names out, nothing booked after now). Shows:
 * clinic_appointments by appointment_date, "show"/"proceeded" attended.
 */
export async function readHairHeadlineCounts(
  db: SupabaseClient<Database>,
  range: { from: string | null; to: string | null },
  now = new Date(),
): Promise<HeadlineCounts> {
  const today = sydneyTodayISO(now);
  const period = { from: range.from, to: range.to ?? today };
  const endInstant = sydneyMidnight(addDays(period.to, 1));
  const showDays = showsPeriod(period, today);
  const bookedBefore = endInstant < now.toISOString() ? endInstant : now.toISOString();

  async function pages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
    const out: T[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await read(offset, offset + PAGE - 1);
      if (error) throw new Error(`Headline query failed: ${error.message}`);
      out.push(...(data ?? []));
      if ((data?.length ?? 0) < PAGE) return out;
    }
  }

  const [made, inPeriod] = await Promise.all([
    pages((a, b) => {
      let q = db.from("clinic_appointments").select("id, booked_at, patient_name")
        .not("patient_name", "ilike", "%test%").not("patient_name", "ilike", "%demo%")
        .lt("booked_at", bookedBefore).order("booked_at").order("id").range(a, b);
      if (period.from) q = q.gte("booked_at", sydneyMidnight(period.from));
      return q;
    }),
    pages((a, b) => {
      let q = db.from("clinic_appointments").select("id, appointment_date, outcome, disqualified_at, patient_name")
        .not("patient_name", "ilike", "%test%").not("patient_name", "ilike", "%demo%")
        .lte("appointment_date", showDays.to).order("appointment_date").order("id").range(a, b);
      if (period.from) q = q.gte("appointment_date", period.from);
      return q;
    }),
  ]);

  const shows = countShows(
    inPeriod.filter((r) => !isExampleBooking(r.patient_name))
      .map((r) => ({ id: r.id, appointment_date: r.appointment_date, state: hairShowState(r) })),
    showDays,
  );
  return {
    bookingsMade: countBookingsMade(made.filter((r) => !isExampleBooking(r.patient_name)), period, now),
    ...shows,
  };
}
