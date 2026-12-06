import { createFileRoute } from "@tanstack/react-router";

// Starts a practice Ruby call to a staff phone. Nothing in it changes a booking.
// Authorised with the Retell API key (whoever holds it can already place calls).
export const Route = createFileRoute("/api/public/hooks/ruby-test-call")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env.RETELL_API_KEY;
        const given = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!key || !given || given.length !== key.length) return new Response("Unauthorized", { status: 401 });
        let diff = 0;
        for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
        if (diff) return new Response("Unauthorized", { status: 401 });
        const { startRubyTestCall } = await import("@/lib/ruby-calls.server");
        try {
          const { to, clinic } = await request.json();
          return Response.json(await startRubyTestCall(String(to ?? ""), String(clinic ?? "")));
        } catch (e) {
          return Response.json({ error: (e as Error).message }, { status: 400 });
        }
      },
    },
  },
});
