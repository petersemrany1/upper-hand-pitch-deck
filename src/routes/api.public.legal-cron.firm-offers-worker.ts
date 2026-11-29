import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { legalHookOff } from "@/legal/runtime/hooks";

// Firm offers' background check, for Lovable's scheduler (every 5-10 minutes):
// re-reads each sent offer's Annature envelope, marks the firm/Peter signatures,
// and stores the executed agreement and certificate once both have signed.
// For today's call-signing proposals it only reads from Annature: no email,
// text or invoice. (Older emailed offers would also get reminders, but only if
// BOLD_SENDER_APPROVED and BOLD_OFFER_REMINDERS_ENABLED are switched on.)
export const Route = createFileRoute("/api/public/legal-cron/firm-offers-worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const legalOff = legalHookOff();
        if (legalOff) return legalOff;
        try {
          const { runWorker } = await import("@/legal/lib/firm-offers/worker.server");
          return Response.json(await runWorker());
        } catch (e) {
          console.error("[firm-offers-worker] failed", e);
          return new Response("Worker failed; inspect durable jobs", { status: 503 });
        }
      },
    },
  },
});
