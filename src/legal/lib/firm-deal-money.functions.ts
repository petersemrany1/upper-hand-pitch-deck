// Portal-owned (not from the Legal app). For the CRM board: which firms have
// signed their proposal but not paid, or paid but not signed.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
import { halfDoneByApplication, type OfferMoneyRow } from "@/lib/crm/model";

export const getFirmHalfDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
    const rows: OfferMoneyRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await (supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient)
        .from("firm_offers")
        .select("application_id, revision, proposal:snapshot->>proposal, signature:snapshot->>signature, payments:snapshot->payments")
        .order("id")
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as OfferMoneyRow[]));
      if (!data || data.length < 1000) break;
    }
    // A firm you moved to Signed (e.g. signed on paper) counts as signed even if Annature doesn't know.
    const { data: signed, error } = await (supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient)
      .from("firm_applications")
      .select("id")
      .eq("stage", "signed");
    if (error) throw new Error(error.message);
    return halfDoneByApplication(rows, new Set((signed ?? []).map((r: { id: string }) => r.id)));
  });
