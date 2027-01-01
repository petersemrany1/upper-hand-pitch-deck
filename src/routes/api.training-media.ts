import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/training-media")({
  server: { handlers: {
    GET: async ({ request }) => {
      try {
        const { streamLesson } = await import("@/lib/training-gate.server");
        return await streamLesson(request);
      } catch {
        return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
      }
    },
  } },
});
