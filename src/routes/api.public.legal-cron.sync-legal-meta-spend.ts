import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Lovable's scheduler rings this daily: Legal ad spend straight from Meta
// (last 30 days, so outages and late Meta corrections are picked up). It passes the call on
// to the Legal doorbell, signed with this app's internal secret.
export const Route = createFileRoute("/api/public/legal-cron/sync-legal-meta-spend")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const secret = process.env.INTERNAL_FUNCTION_SECRET;
        if (!secret) return new Response("INTERNAL_FUNCTION_SECRET is not configured", { status: 500 });
        const body = await request.text().catch(() => "");
        const target = new URL("/api/public/hooks/sync-legal-meta-spend", request.url);
        const res = await fetch(target, {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-secret": secret },
          body: body && body.trim().startsWith("{") ? body : "{}",
        });
        return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "text/plain" } });
      },
    },
  },
});
