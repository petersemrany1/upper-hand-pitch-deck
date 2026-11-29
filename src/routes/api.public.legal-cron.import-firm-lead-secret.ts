import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// One-off: carry the firm-application shared secret (the x-firm-booking-secret
// header Make sends) from the old Legal app by sealed transfer, and keep it
// server-side (legal_app_settings, admins only). Never returned or logged.
const OLD_APP = "https://family-law-floater.lovable.app/api/public/firm-lead-secret-export";

export const Route = createFileRoute("/api/public/legal-cron/import-firm-lead-secret")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        try {
          const { fetchSealedFromOldApp } = await import("@/legal/lib/sealed-transfer.server");
          const { secret } = await fetchSealedFromOldApp<{ secret?: string }>(OLD_APP);
          if (!secret || secret.length < 32) return Response.json({ error: "Old app returned no usable secret" }, { status: 502 });
          const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
          const { error } = await supabaseAdmin
            .from("app_settings")
            .upsert({ key: "firm_booking_lead_secret", value: { secret, set_at: new Date().toISOString() } }, { onConflict: "key" });
          if (error) return Response.json({ error: error.message }, { status: 500 });
          return Response.json({ stored: true, length: secret.length });
        } catch (e) {
          return Response.json({ error: (e as Error).message }, { status: 502 });
        }
      },
    },
  },
});
