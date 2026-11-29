import { createFileRoute } from "@tanstack/react-router";

// Sealed firm-password transfer, step 2 (called by the OLD Legal app):
// returns this app's one-time public key, but only for the live nonce this app
// itself just issued (valid for 3 minutes). A public key is safe to show; it
// can only seal data that this app alone can open.
export const Route = createFileRoute("/api/public/legal-transfer-key")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const nonce = new URL(request.url).searchParams.get("nonce") ?? "";
        if (!/^[a-f0-9]{64}$/.test(nonce)) return new Response("Not found", { status: 404 });
        const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
        const { data } = await supabaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", "firm_password_transfer")
          .maybeSingle();
        const v = (data?.value ?? null) as { nonce?: string; public_key?: string; expires_at?: string } | null;
        if (!v || v.nonce !== nonce || !v.public_key || !v.expires_at || Date.parse(v.expires_at) < Date.now())
          return new Response("Not found", { status: 404 });
        return Response.json({ publicKey: v.public_key });
      },
    },
  },
});
