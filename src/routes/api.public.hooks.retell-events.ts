import { createFileRoute } from "@tanstack/react-router";

// Retell call lifecycle webhook (call_started / call_ended / call_analyzed) for Ruby.
export const Route = createFileRoute("/api/public/hooks/retell-events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyRetellRequest, handleRetellEvent } = await import("@/lib/ruby-calls.server");
        const verified = await verifyRetellRequest(request);
        if (!verified.ok) return new Response("Unauthorized", { status: 401 });
        try {
          await handleRetellEvent(JSON.parse(verified.body));
        } catch (e) {
          console.error("retell-events failed", (e as Error).message);
          return new Response("Error", { status: 500 });
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
