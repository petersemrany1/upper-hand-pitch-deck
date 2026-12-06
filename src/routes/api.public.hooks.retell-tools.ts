import { createFileRoute } from "@tanstack/react-router";

// Retell calls this while Ruby is on the phone (confirm, find times, move, flag).
// Signed by Retell with our API key; anything unsigned is refused.
export const Route = createFileRoute("/api/public/hooks/retell-tools")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyRetellRequest, handleRubyTool } = await import("@/lib/ruby-calls.server");
        const verified = await verifyRetellRequest(request);
        if (!verified.ok) return new Response("Unauthorized", { status: 401 });
        try {
          const req = JSON.parse(verified.body);
          return Response.json({ result: await handleRubyTool(req) });
        } catch (e) {
          console.error("retell-tools failed", (e as Error).message);
          return Response.json({ result: "Something went wrong on our side. Tell the patient a team member will follow up, and wrap up politely." });
        }
      },
    },
  },
});
