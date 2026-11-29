import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// One-off (safe to repeat), signed like the scheduler's calls: points Square's
// Legal deposit webhook at the live app and stores a fresh signing key, and
// reports which Annature webhook endpoints are live. Never returns a key.
export const Route = createFileRoute("/api/public/legal-cron/webhook-setup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const { setupSquareDepositWebhook, annatureEndpointStatus } = await import(
          "@/legal/lib/webhook-keys.server"
        );
        const [square, annature] = await Promise.allSettled([
          setupSquareDepositWebhook(),
          annatureEndpointStatus(),
        ]);
        const out = (r: PromiseSettledResult<unknown>) =>
          r.status === "fulfilled" ? r.value : { error: (r.reason as Error)?.message ?? String(r.reason) };
        return Response.json({ square: out(square), annature: out(annature) });
      },
    },
  },
});
