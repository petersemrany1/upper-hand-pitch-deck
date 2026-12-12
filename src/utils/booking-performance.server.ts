import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { bookingActor } from "./booking-access.server";
import { addDays, periodDates, sydneyMidnight, type ReportingPeriod } from "@/lib/reporting-period";
import { sydneyTodayISO } from "@/lib/timezone";
import { mapChunks, readAllPages } from "@/lib/parallel-reads";
import { bookingPerformance, connectedBookingConversion, isExampleBooking, type PerformanceBooking, type PerformanceCall, type PerformanceRep, type PerformanceShow } from "@/lib/booking-performance";

export type BookingPerformanceInput = { period: ReportingPeriod; start?: string; end?: string };
const PAGE = 500;

/** Caller-scoped, paginated reads; return aggregates only, never patient details. */
export async function loadBookingPerformance(db: SupabaseClient<Database>, input: BookingPerformanceInput, now = new Date()) {
  const actor = await bookingActor(db);
  const isAdmin = actor.role === "admin";
  const today = sydneyTodayISO(now);
  const dates = periodDates(input.period, input.start, input.end, now);
  if (!dates) throw new Error("Choose a valid start and end date.");
  const weekStart = periodDates("week", "", "", now)!.start!;
  const summaryStart = [addDays(today, -1), weekStart, `${today.slice(0, 7)}-01`].sort()[0];
  const fetchStart = dates.start ? [dates.start, summaryStart].sort()[0] : null;
  const end = dates.end && dates.end < today ? dates.end : today;
  const to = dates.end && dates.end < today ? sydneyMidnight(addDays(dates.end, 1)) : now.toISOString();

  async function loadReps() {
    return readAllPages<PerformanceRep & { first_name: string | null }>((from, to) => {
      let query = db.from("sales_reps").select("id, name, first_name, role, is_active").order("id").range(from, to);
      if (!isAdmin) query = query.eq("id", actor.id);
      return query;
    }, PAGE);
  }
  async function loadBookings() {
    return readAllPages<PerformanceBooking>((from, to) => {
      let query = db.from("clinic_appointments")
        .select("id, booked_at, booking_rep_id, patient_name, lead_id, patient_phone")
        .not("patient_name", "ilike", "%test%").not("patient_name", "ilike", "%demo%")
        .lt("booked_at", now.toISOString()).order("booked_at").order("id").range(from, to);
      if (fetchStart) query = query.gte("booked_at", sydneyMidnight(fetchStart));
      if (!isAdmin) query = query.eq("booking_rep_id", actor.id);
      return query;
    }, PAGE);
  }
  const showFrom = dates.start;
  // Shows: consults the clinic marked attended, by appointment day (the headline strip's rule).
  async function loadShows() {
    return readAllPages<PerformanceShow>((from, toRow) => {
      let query = db.from("clinic_appointments")
        .select("id, appointment_date, booking_rep_id, patient_name")
        .in("outcome", ["show", "proceeded"])
        .not("patient_name", "ilike", "%test%").not("patient_name", "ilike", "%demo%")
        .lte("appointment_date", end).order("appointment_date").order("id").range(from, toRow);
      if (showFrom) query = query.gte("appointment_date", showFrom);
      if (!isAdmin) query = query.eq("booking_rep_id", actor.id);
      return query;
    }, PAGE);
  }
  const callFrom = dates.start ? sydneyMidnight(dates.start) : null;
  async function loadCalls() {
    return readAllPages<PerformanceCall>((from, toRow) => {
      let query = db.from("call_records")
        .select("id, rep_id, lead_id, phone, called_at, direction, status, clinic_id, twilio_call_sid, duration, duration_seconds, outcome")
        .eq("direction", "outbound").or("clinic_id.is.null,lead_id.not.is.null")
        .lt("called_at", to).order("called_at").order("id").range(from, toRow);
      if (callFrom) query = query.gte("called_at", callFrom);
      if (!isAdmin) query = query.eq("rep_id", actor.id);
      return query;
    }, PAGE);
  }
  const [reps, bookings, calls, shows] = await Promise.all([loadReps(), loadBookings(), loadCalls(), loadShows()]);
  const nina = reps.filter(rep => (rep.first_name?.trim() || rep.name.trim().split(/\s+/)[0]).toLowerCase() === "nina")
    .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.id.localeCompare(b.id))[0];
  const conversionRep = isAdmin ? nina : reps.find(rep => rep.id === actor.id);
  // Read the conversion rep's bookings while the lead lookups run (it only needs the rep).
  const conversionBookingsRead = conversionRep ? readAllPages<PerformanceBooking>((from, toRow) =>
    db.from("clinic_appointments")
      .select("id, booked_at, booking_rep_id, patient_name, lead_id, patient_phone")
      .eq("booking_rep_id", conversionRep.id).lt("booked_at", now.toISOString())
      .not("patient_name", "ilike", "%test%").not("patient_name", "ilike", "%demo%")
      .order("booked_at").order("id").range(from, toRow), PAGE) : null;
  // Don't leave a failed early read unhandled while the lead lookups run.
  conversionBookingsRead?.catch(() => {});
  const leadIds = [...new Set(calls.map(c => c.lead_id).filter((id): id is string => !!id))];
  const excludedLeads = new Set<string>(), depositPaid = new Map<string, number>();
  const leadChunks = await mapChunks(leadIds, 400, async ids => {
    const { data, error } = await db.from("meta_leads").select("id, first_name, last_name, deposit_paid_at").in("id", ids);
    if (error) throw error;
    return data ?? [];
  }, 10);
  for (const lead of leadChunks.flat()) {
    if (isExampleBooking(`${lead.first_name ?? ""} ${lead.last_name ?? ""}`)) excludedLeads.add(lead.id);
    if (lead.deposit_paid_at) depositPaid.set(lead.id, Date.parse(lead.deposit_paid_at));
  }
  const actualCalls = calls.filter(call => !call.lead_id || !excludedLeads.has(call.lead_id));
  const firstActivity = [bookings[0]?.booked_at, actualCalls[0]?.called_at].filter((date): date is string => !!date).sort()[0];
  const start = dates.start ?? (firstActivity ? sydneyTodayISO(new Date(firstActivity)) : today);
  const report = bookingPerformance(bookings, reps, start, end, now, actualCalls, shows);
  let conversion = null;
  if (conversionRep) {
    // Include earlier bookings to exclude service calls, and later bookings to measure
    // conversion of the people connected in the selected period through this refresh.
    const conversionBookings = await conversionBookingsRead!;
    const counts = connectedBookingConversion(actualCalls, conversionBookings, conversionRep.id,
      dates.start ? sydneyMidnight(dates.start) : null, to, now.toISOString(), excludedLeads, depositPaid);
    conversion = { repId: conversionRep.id, repName: conversionRep.name, ...counts };
  }
  return { ...report, start, end, conversion, isAdmin, asOf: now.toISOString() };
}
