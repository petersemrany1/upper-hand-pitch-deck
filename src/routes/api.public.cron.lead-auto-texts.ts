import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Lovable's scheduler rings this every minute: sends the automatic Hair lead
// texts ("expect our call" intro, "consultant free now" nudge, and the
// "we'll call you" answer to a reply). Safe to run concurrently or retry —
// texts are claimed atomically and an interrupted send is never repeated.
// Does nothing while Settings → Automatic lead texts is switched off.
export const Route = createFileRoute("/api/public/cron/lead-auto-texts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const { runLeadAutoTexts } = await import("@/lib/lead-auto-texts.server");
        try {
          const result = await runLeadAutoTexts();
          return Response.json({ success: true, ...result });
        } catch (e) {
          console.error("lead-auto-texts cron failed", (e as Error).message);
          return Response.json({ error: (e as Error).message }, { status: 500 });
        }
      },
    },
  },
});
