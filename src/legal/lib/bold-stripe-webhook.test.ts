import { beforeEach, expect, mock, test } from "bun:test";

const saved: Record<string, unknown> = {};
mock.module("@/legal/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: (_k: string, v: string) => ({ maybeSingle: async () => ({ data: saved[v] ? { value: saved[v] } : null }) }) }),
      upsert: async (row: { key: string; value: unknown }) => ((saved[row.key] = row.value), { error: null }),
    }),
  },
}));
process.env.LEGAL_LIVE = "true";
process.env.LEGAL_BOLD_STRIPE_SECRET_KEY = "rk_bad";
process.env.STRIPE_SECRET_KEY = "sk_good";

let endpoints: { id: string; url: string; status: string; enabled_events: string[] }[] = [];
const calls: string[] = [];
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  const auth = new Headers(init?.headers).get("Authorization");
  calls.push(`${init?.method ?? "GET"} ${url.replace("https://api.stripe.com/v1", "")}`);
  if (auth === "Bearer rk_bad") return new Response("{}", { status: 401 });
  if (url.includes("/webhook_endpoints?")) return Response.json({ data: endpoints });
  if (init?.method === "POST" && url.endsWith("/webhook_endpoints"))
    return Response.json({ id: "we_new", secret: "whsec_new" });
  return Response.json({});
}) as typeof fetch;

const { setupBoldStripeWebhook, boldStripeWebhookSecret } = await import("./webhook-keys.server");

beforeEach(() => {
  calls.length = 0;
  endpoints = [{ id: "we_old", url: "https://family-law-floater.lovable.app/api/public/hooks/bold-stripe", status: "enabled", enabled_events: ["checkout.session.completed"] }];
});

test("creates the live webhook, stores its secret and switches the old one off", async () => {
  const r = await setupBoldStripeWebhook();
  expect(r.action).toBe("created");
  expect(r.usedKey).toBe("STRIPE_SECRET_KEY");
  expect(r.url).toContain("/api/public/hooks/bold-stripe");
  expect(r.url).not.toContain("family-law-floater");
  expect(r.oldEndpointsSwitchedOff).toEqual(["https://family-law-floater.lovable.app/api/public/hooks/bold-stripe"]);
  expect(await boldStripeWebhookSecret()).toBe("whsec_new");
  expect(JSON.stringify(r)).not.toContain("whsec_new");
});

test("refuses on an account that has no bold-stripe webhook", async () => {
  endpoints = [{ id: "we_x", url: "https://example.com/other", status: "enabled", enabled_events: [] }];
  await expect(setupBoldStripeWebhook()).rejects.toThrow("No working Stripe key");
  expect(calls.some((c) => c.startsWith("POST"))).toBe(false);
});
