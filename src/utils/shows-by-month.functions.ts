import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "@/lib/parallel-reads";
import { showsByBookingMonth, type ShowsRow } from "@/lib/shows-by-month";

/** Admin only: every month's bookings and how many of them showed. */
export const getShowsByMonth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { bookingActor } = await import("./booking-access.server");
    const actor = await bookingActor(context.supabase);
    if (actor.role !== "admin") throw new Error("Admins only");
    const rows = await readAllPages<ShowsRow>((from, to) => context.supabase.from("clinic_appointments")
      .select("id, booked_at, outcome, disqualified_at, patient_name")
      .not("patient_name", "ilike", "%test%").not("patient_name", "ilike", "%demo%")
      .order("booked_at").order("id").range(from, to), 1000);
    return showsByBookingMonth(rows);
  });
