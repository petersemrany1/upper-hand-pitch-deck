import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/attendance-reply-push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.json().catch(() => null);
        if (
          typeof body?.token !== "string" ||
          !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
            body.token,
          )
        ) {
          return new Response(null, { status: 400 });
        }
        const { deliverAttendanceReply } =
          await import("@/lib/crm-push/alerts.server");
        await deliverAttendanceReply(body.token);
        return new Response(null, { status: 204 });
      },
    },
  },
});
