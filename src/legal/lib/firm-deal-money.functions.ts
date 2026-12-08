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
    return halfDoneByApplication(rows);
  });
