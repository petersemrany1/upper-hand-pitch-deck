import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/director-review")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const data = await request.json().catch(() => null);
        if (
          typeof data?.ticket !== "string" ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
            data.ticket,
          )
        )
          return new Response(null, { status: 400 });
        if (data.manager === true) {
          const { runTicket } =
            await import("@/lib/sales-manager/manager.server");
          await runTicket(data.ticket);
          return new Response(null, { status: 204 });
        }
        if (data.script === true) {
          const { consumeScript } =
            await import("@/lib/sales-director/scripts.server");
          await consumeScript(data.ticket, data.practice === true);
          return new Response(null, { status: 204 });
        }
        const { consume } =
          await import("@/lib/sales-director/diagnosis.server");
        await consume(data.ticket);
        return new Response(null, { status: 204 });
      },
    },
  },
});
