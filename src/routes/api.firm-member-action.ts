import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/firm-member-action")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.json().catch(() => null);
        if (
          !body || Object.keys(body).length !== 1 ||
          typeof body?.ticket !== "string" ||
          !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
            body.ticket,
          )
        ) {
          return new Response(null, { status: 400 });
        }
        const { deliverMemberAction } =
          await import("@/legal/lib/firm-portal.server");
        try {
          await deliverMemberAction(body.ticket);
        } catch {
          return new Response(null, { status: 503 });
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
