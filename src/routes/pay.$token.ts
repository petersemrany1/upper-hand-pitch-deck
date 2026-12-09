// The link firms get to set up payment: theboldportal.com/pay/<token>.
// Each visit opens a fresh GoCardless page, so the link never goes stale.
import { createFileRoute } from "@tanstack/react-router";

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f6f6f4;color:#111;display:grid;place-items:center;min-height:100vh}
main{background:#fff;border-radius:16px;padding:32px 28px;max-width:420px;margin:16px;box-shadow:0 1px 3px rgba(0,0,0,.08)}h1{font-size:22px;margin:0 0 10px}p{font-size:16px;line-height:1.5;color:#3f3f3c;margin:0}</style>
</head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
  );

async function open(token: string, request: Request) {
  if (token === "health") {
    const { gocardlessHealth } = await import("@/legal/lib/firm-offers/gocardless.server");
    return new Response(JSON.stringify({ gocardless: await gocardlessHealth() }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  if (token === "done") {
    const q = new URL(request.url).searchParams;
    if (q.has("card")) return page("Thank you", "Your payment's gone through. We'll start booking your appointments.");
    return q.has("exit")
      ? page("No problem", "You can finish this any time from the same link. If you'd rather pay another way, just reply to our text or email.")
      : page("You're all set", "Thanks, payment is set up. GoCardless will email you before the payment comes out, and we'll start booking your appointments.");
  }
  const { readBankSetupToken } = await import("@/legal/lib/firm-offers/gocardless.server");
  const offerId = readBankSetupToken(token);
  if (!offerId) return page("Link not found", "This link isn't valid. Please reply to our text or email and we'll send a new one.", 404);
  try {
    const [{ loadOffer }, { openBankSetup }] = await Promise.all([
      import("@/legal/lib/firm-offers/store.server"),
      import("@/legal/lib/firm-offers/pay-request.server"),
    ]);
    const offer = await loadOffer(offerId);
    if (offer.proposal !== "sent") return page("This link has expired", "Please reply to our text or email and we'll send a new one.", 410);
    const url = await openBankSetup(offer);
    if (!url) return page("Already set up", "Your payment is already set up, there's nothing else to do. Thanks!");
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
  } catch {
    return page("Something went wrong", "Sorry, we couldn't open the payment page just now. Please try again in a minute, or reply to our text or email.", 503);
  }
}

export const Route = createFileRoute("/pay/$token")({
  server: { handlers: { GET: ({ params, request }) => open(params.token, request) } },
});
