import { createFileRoute } from "@tanstack/react-router";

// Contact card attached to the "expect our call" text when Settings →
// Automatic lead texts → "Attach contact card" is on. Twilio fetches it as
// MMS media. Only active pool numbers are served; nothing else is exposed.
export const Route = createFileRoute("/api/public/contact-card/$file")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const match = /^(614\d{8})\.vcf$/.exec(String(params.file ?? ""));
        if (!match) return new Response("Not found", { status: 404 });
        const number = `+${match[1]}`;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("phone_numbers")
          .select("number").eq("number", number).eq("status", "active").maybeSingle();
        if (error) return new Response("Unavailable", { status: 503 });
        if (!data) return new Response("Not found", { status: 404 });
        const { contactCard } = await import("@/lib/lead-auto-texts");
        return new Response(contactCard(number), {
          status: 200,
          headers: {
            "Content-Type": "text/vcard; charset=utf-8",
            "Content-Disposition": 'attachment; filename="Hair Transplant Group.vcf"',
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
