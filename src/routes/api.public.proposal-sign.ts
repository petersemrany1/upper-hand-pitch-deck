// The signing page's API (in-portal proposal signing, 2026-12-17). Public: the
// private link in the page's address is the only key, checked on every call.
import { legalHookOff } from "@/legal/runtime/hooks";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z
  .object({
    ref: z.string().max(120),
    action: z.enum(["open", "pdf", "sign", "signed", "certificate", "question", "request-signer", "forward", "decline"]),
    message: z.string().max(1500).optional(),
    to: z.object({ name: z.string().max(120), email: z.string().max(180) }).strict().optional(),
    values: z.record(z.string(), z.string().max(300)).optional(),
    signature: z
      .union([
        z.object({ kind: z.literal("drawn"), png: z.string().max(400_000) }).strict(),
        z.object({ kind: z.literal("typed"), text: z.string().max(100) }).strict(),
      ])
      .nullable()
      .optional(),
    consent: z.boolean().optional(),
  })
  .strict();

const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

function clientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    ""
  ).slice(0, 64);
}

export const Route = createFileRoute("/api/public/proposal-sign")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const legalOff = legalHookOff();
        if (legalOff) return legalOff;
        try {
          const origin = request.headers.get("origin");
          if (!origin || origin !== new URL(request.url).origin)
            return new Response("Invalid origin", { status: 403, headers });
          const body = await request.text();
          if (body.length > 450_000) return new Response("Request too large", { status: 413, headers });
          const input = schema.parse(JSON.parse(body));
          const s = await import("@/legal/lib/firm-offers/portal-signing.server");
          const meta = { ip: clientIp(request), userAgent: (request.headers.get("user-agent") ?? "").slice(0, 400) };
          if (input.action === "open") return Response.json(await s.openSigning(input.ref, meta), { headers });
          if (input.action === "pdf") return Response.json(await s.signingPdf(input.ref), { headers });
          if (input.action === "sign")
            return Response.json(
              await s.submitSignature(
                input.ref,
                { values: input.values ?? {}, signature: input.signature ?? null, consent: input.consent === true },
                meta,
              ),
              { headers },
            );
          if (input.action === "question") return Response.json(await s.askQuestion(input.ref, input.message), { headers });
          if (input.action === "forward") return Response.json(
            { error: "Refresh this page to request a change of signer. No proposal has been sent." },
            { status: 409, headers },
          );
          if (input.action === "request-signer") return Response.json(await s.requestSignerChange(input.ref, input.to, input.message), { headers });
          if (input.action === "decline") return Response.json(await s.declineSigning(input.ref, input.message, meta), { headers });
          return Response.json(await s.signedFile(input.ref, input.action), { headers });
        } catch (error) {
          const message =
            error instanceof z.ZodError ? "Something in the form wasn't right. Please try again." : error instanceof Error ? error.message : "Request failed";
          return Response.json({ error: message }, { status: 400, headers });
        }
      },
    },
  },
});
