import { createFileRoute } from "@tanstack/react-router";
import { finalMedia } from "@/legal/lib/firm-final-video.server";
export const Route = createFileRoute("/api/public/firm-video/$token")({
  server: {
    handlers: {
      GET: ({ params, request }) => finalMedia(params.token, request),
      HEAD: ({ params, request }) => finalMedia(params.token, request),
    },
  },
});
