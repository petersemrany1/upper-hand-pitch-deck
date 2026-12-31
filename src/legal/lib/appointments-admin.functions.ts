// Ported from the Legal app (family-law-floater/src/lib/appointments-admin.functions.ts). Re-run the port script to refresh.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";

/** Admin-only actions for the Booked Appointments page. */

/** Record that a deposit was refunded outside the portal (Stripe dashboard, bank transfer…). */
export const markRefundedFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { appointmentId: string; reference?: string }) =>
    z
      .object({
        appointmentId: z.string().uuid(),
        reference: z.string().trim().max(200).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: authError } = await context.supabase.rpc("is_admin_user");
    if (authError || isAdmin !== true) throw new Error("Admins only");
    const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
    const { data: appt, error: readErr } = await supabaseAdmin
      .from("firm_appointments")
      .select("id, firm_id, lead_id, updated_at, notes, refund_status, stripe_refund_id")
      .eq("id", data.appointmentId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!appt) throw new Error("Appointment not found");
    if (!data.reference?.trim()) throw new Error("Enter the completed refund reference");
    if (!appt.refund_status || !["failed", "manual", "pending", "processing"].includes(appt.refund_status))
      throw new Error("Refresh and check the current refund status");
    if (appt.stripe_refund_id && appt.stripe_refund_id !== data.reference.trim())
      throw new Error("The reference must match the provider refund ID on this appointment");
    const stamp = new Date().toLocaleString("en-AU", {
      timeZone: "Australia/Sydney",
      dateStyle: "medium",
      timeStyle: "short",
    });
    const line = `[${stamp}] Refund marked done manually${data.reference ? ` — ${data.reference}` : ""} (was: ${appt.refund_status ?? "none"})`;
    let confirmation = supabaseAdmin
      .from("firm_appointments")
      .update({
        refund_status: "refunded",
        refund_processed_at: new Date().toISOString(),
        notes: appt.notes ? `${appt.notes}\n${line}` : line,
      })
      .eq("id", data.appointmentId)
      .eq("refund_status", appt.refund_status);
    // A new payment response, note or booking owner invalidates this confirmation.
    confirmation = appt.firm_id ? confirmation.eq("firm_id", appt.firm_id) : confirmation.is("firm_id", null);
    confirmation = appt.lead_id ? confirmation.eq("lead_id", appt.lead_id) : confirmation.is("lead_id", null);
    confirmation = confirmation.eq("updated_at", appt.updated_at);
    confirmation = appt.stripe_refund_id ? confirmation.eq("stripe_refund_id", appt.stripe_refund_id) : confirmation.is("stripe_refund_id", null);
    const { data: written, error } = await confirmation.select("id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!written) throw new Error("Refund changed. Refresh before confirming.");
    return { ok: true };
  });
