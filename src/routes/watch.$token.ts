import { createFileRoute } from "@tanstack/react-router";
import { watchPage, recordPlayback } from "@/legal/lib/watch-page.server";
export const Route = createFileRoute("/watch/$token")({
  server: {
    handlers: {
      GET: ({ params }) => watchPage(params.token),
      HEAD: async ({ params }) => {
        const page = await watchPage(params.token);
        return new Response(null, {
          status: page.status,
          headers: page.headers,
        });
      },
      POST: ({ request, params }) => recordPlayback(request, params.token),
    },
  },
});
