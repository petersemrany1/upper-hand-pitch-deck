import { createFileRoute } from "@tanstack/react-router";

// Read-only results for the evening Ruby review: did the patients turn up?
// Authorised with the Retell API key, like the owner-text hook. No personal details.
export const Route = createFileRoute("/api/public/hooks/ruby-results")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const key = process.env.RETELL_API_KEY;
        const given = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!key || !given || given.length !== key.length) return new Response("Unauthorized", { status: 401 });
        let diff = 0;
        for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
        if (diff) return new Response("Unauthorized", { status: 401 });
        const q = new URL(request.url).searchParams;
        const from = q.get("from") ?? "", to = q.get("to") ?? "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return Response.json({ error: "from and to must be YYYY-MM-DD" }, { status: 400 });
        const { rubyResults } = await import("@/lib/ruby-results.server");
        try {
          return Response.json({ rows: await rubyResults(from, to) }, { headers: { "Cache-Control": "no-store" } });
        } catch (e) {
          console.error("ruby-results", e);
          return Response.json({ error: "Could not read results" }, { status: 500 });
        }
      },
    },
  },
});
