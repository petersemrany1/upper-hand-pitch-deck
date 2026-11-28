import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Lovable's scheduler rings this every 15 minutes: Hair ad spend straight from
// Meta (last 7 days by default, so late Meta corrections are picked up; the
// body may narrow it with {"since","until"}). Same code as the Numbers page's
// manual sync; it upserts on the same date + ad key as the Make push, so the
// two never double count.
export const Route = createFileRoute("/api/public/cron/meta-ad-spend")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        let body: Record<string, unknown> = {};
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          body = {};
        }
        const { syncMetaSpend, MetaSyncError } = await import("@/lib/meta-spend.server");
        try {
          const result = await syncMetaSpend({
            since: typeof body.since === "string" ? body.since : undefined,
            until: typeof body.until === "string" ? body.until : undefined,
          });
          return Response.json({ success: true, ...result });
        } catch (e) {
          const status = e instanceof MetaSyncError ? e.status : 500;
          return Response.json({ error: (e as Error).message }, { status });
        }
      },
    },
  },
});
