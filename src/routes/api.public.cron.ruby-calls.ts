import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Lovable's scheduler rings this every 5 minutes: starts Ruby's (AI) confirmation
// calls that are due. Claims are atomic, so overlapping runs never double-call.
// Does nothing until a clinic has Ruby switched on and Retell is configured.
export const Route = createFileRoute("/api/public/cron/ruby-calls")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const { runRubyCalls } = await import("@/lib/ruby-calls.server");
        try {
          return Response.json({ success: true, ...(await runRubyCalls()) });
        } catch (e) {
          console.error("ruby-calls cron failed", (e as Error).message);
          return Response.json({ error: (e as Error).message }, { status: 500 });
        }
      },
    },
  },
});
