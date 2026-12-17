import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
export const Route = createFileRoute("/api/public/cron/ad-doctor")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { run } = await import("@/lib/ad-doctor/reviews.server");
        const business = (["hair", "legal", "partners"] as const)[
          Math.floor(Date.now() / 300000) % 3
        ];
        try {
          await run(business);
          return Response.json({ business, ok: true });
        } catch {
          return Response.json({ business, ok: false }, { status: 503 });
        }
      },
    },
  },
});
