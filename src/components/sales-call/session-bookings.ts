import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/parallel-reads";

export async function paidSessionBookings(
  db: SupabaseClient<Database>,
  repId: string,
  startedAt: string,
) {
  const rows = await readAllPages(
    (a, b) =>
      db
        .from("clinic_appointments")
        .select(
          "id,lead_id,meta_leads!clinic_appointments_lead_id_fkey!inner(status,deposit_paid_at)",
        )
        .eq("booking_rep_id", repId)
        .eq("meta_leads.status", "booked_deposit_paid")
        .gte("meta_leads.deposit_paid_at", startedAt)
        .order("id")
        .range(a, b),
    500,
    1,
  );
  return new Set(rows.flatMap((row) => (row.lead_id ? [row.lead_id] : [])))
    .size;
}
