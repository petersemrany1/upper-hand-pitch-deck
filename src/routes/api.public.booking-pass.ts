import { createFileRoute } from "@tanstack/react-router";

async function receive({ request }: { request: Request }) {
  const { supabaseAdmin } =
    await import("@/integrations/supabase/client.server");
  const { serveMedia } = await import("@/lib/booking-pass/delivery.server");
  return serveMedia(request, supabaseAdmin);
}

export const Route = createFileRoute("/api/public/booking-pass")({
  server: { handlers: { GET: receive, HEAD: receive } },
});
