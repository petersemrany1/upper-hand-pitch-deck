// Ported from the Legal app (family-law-floater/src/routes/api/public/hooks/annature.ts). Re-run the port script to refresh.
import { legalHookOff } from "@/legal/runtime/hooks";
import { legalEnv } from "@/legal/runtime/env";
import { createFileRoute } from "@tanstack/react-router";

/**
 * Annature e-signature webhook. Signature-verified (constant-time). Maps
 * recipient_viewed / envelope_completed / recipient_declined / envelope_voided
 * onto firm_contracts. Always 200 on unknown envelopes so Annature stops retrying.
 * Register in Annature → Developers → Webhooks: <APP_URL>/api/public/hooks/annature
 */
export const Route = createFileRoute("/api/public/hooks/annature")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const legalOff = legalHookOff();
        if (legalOff) return legalOff;
        const payload = await request.text();
        const { verifyAnnatureSignature, handleAnnatureEvent } =
          await import("@/legal/lib/firm-contracts.server");
        const header = request.headers.get("x-annature-signature");
        // A LEGAL_ANNATURE_WEBHOOK_SECRET still wins; otherwise the endpoint's own
        // key is read from Annature's API (it is a fixed per-endpoint key).
        let secrets = [legalEnv["ANNATURE_WEBHOOK_SECRET"]].filter(Boolean) as string[];
        if (!secrets.length) {
          try {
            const { annatureKeysFor } = await import("@/legal/lib/webhook-keys.server");
            secrets = await annatureKeysFor("/api/public/hooks/annature");
          } catch (e) {
            console.error("[annature-hook] key lookup failed", e);
            return new Response("Key lookup failed", { status: 503 });
          }
        }
        if (!secrets.length) {
          console.error("[annature-hook] no Annature endpoint key for this address");
          return new Response("Not configured", { status: 500 });
        }
        let ok = false;
        for (const secret of secrets)
          if (await verifyAnnatureSignature(payload, header, secret)) ok = true;
        if (!ok) {
          console.error("[annature-hook] invalid signature");
          return new Response("Invalid signature", { status: 400 });
        }
        let event: Parameters<typeof handleAnnatureEvent>[0];
        try {
          event = JSON.parse(payload) as typeof event;
        } catch {
          return Response.json({ received: true, ignored: "unparseable" });
        }
        try {
          const r = await handleAnnatureEvent(event);
          return Response.json({ received: true, ...r });
        } catch (error) {
          console.error("[annature-hook] apply failed", error);
          return Response.json({ received: true, handled: false, error: (error as Error).message });
        }
      },
    },
  },
});
