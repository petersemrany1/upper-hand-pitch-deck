import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Safety net for Legal deposits, rung by Lovable's scheduler every 10 minutes:
// any lead with a Square deposit link (sent in the last 14 days) that isn't
// marked paid is checked against Square (read-only there). If Square shows it
// paid, the deposit is recorded, exactly as the webhook would have done. So a
// missed or rejected webhook can't lose a deposit.
export const Route = createFileRoute("/api/public/legal-cron/reconcile-deposits")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
        const { reconcileLeadDeposit } = await import("@/legal/lib/square-deposit.server");
        const since = new Date(Date.now() - 14 * 86400_000).toISOString();
        const { data, error } = await supabaseAdmin
          .from("client_leads")
          .select("id")
          .is("deposit_paid_at", null)
          .not("stripe_checkout_session_id", "is", null)
          .not("stripe_checkout_session_id", "like", "cs_%")
          .gte("updated_at", since)
          .order("updated_at", { ascending: false })
          .limit(100);
        if (error) return Response.json({ error: error.message }, { status: 500 });
        let checked = 0,
          recorded = 0;
        const failed: string[] = [];
        for (const row of data ?? []) {
          checked++;
          try {
            const r = await reconcileLeadDeposit(row.id as string);
            if (r.paid) recorded++;
          } catch (e) {
            failed.push(`${row.id}: ${(e as Error).message}`.slice(0, 200));
          }
        }
        return Response.json({ checked, recorded, failed });
      },
    },
  },
});
