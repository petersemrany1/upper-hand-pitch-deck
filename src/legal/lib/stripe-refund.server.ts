// Ported from the Legal app (family-law-floater/src/lib/stripe-refund.server.ts). Re-run the port script to refresh.
import { legalEnv } from "@/legal/runtime/env";
/**
 * Legacy Stripe refunds. Deposits are taken through Square now, but bookings
 * paid before the switch have a Stripe PaymentIntent on file (`pi_...`), so
 * refunds for those must still go back through Stripe.
 */
export async function refundStripePayment(args: {
  paymentIntentId: string;
  expectedLeadId: string | null;
  amountCents?: number | null;
  reason?: string;
}): Promise<{ refundId: string; status: string }> {
  const key = legalEnv["STRIPE_SECRET_KEY"];
  if (!key) throw new Error("Stripe is no longer configured — refund this deposit manually.");

  // Only the exact paid intent for this lead may be refunded. When a legacy
  // payment has no matching metadata, send it to staff for reconciliation.
  if (!args.expectedLeadId || !/^pi_[A-Za-z0-9]+$/.test(args.paymentIntentId) ||
      !args.amountCents || args.amountCents < 1 || !Number.isSafeInteger(args.amountCents))
    throw new Error("Missing original Stripe deposit details");
  const check = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(args.paymentIntentId)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!check.ok) throw new Error("Could not confirm the original Stripe payment");
  const intent = await check.json() as {
    id?: string; metadata?: { lead_id?: string }; status?: string; currency?: string; amount_received?: number;
  };
  if (intent.id !== args.paymentIntentId || intent.metadata?.lead_id !== args.expectedLeadId ||
      intent.status !== "succeeded" || intent.currency !== "aud" || intent.amount_received !== args.amountCents)
    throw new Error("Verify the original Stripe deposit before refunding");

  const body = new URLSearchParams();
  body.set("payment_intent", args.paymentIntentId);
  body.set("amount", String(args.amountCents));
  if (args.reason) body.set("metadata[reason]", args.reason.slice(0, 200));

  const res = await fetch("https://api.stripe.com/v1/refunds", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": `refund-${args.paymentIntentId}`,
    },
    body,
  });

  const json = (await res.json()) as {
    id?: string;
    status?: string;
    payment_intent?: string | { id?: string } | null;
    amount?: number;
    currency?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message ?? `Stripe refund failed [${res.status}]`);
  }
  // This path refunds PaymentIntents only. Never acknowledge a different
  // payment or amount, even when the provider returns a successful status.
  const original = typeof json.payment_intent === "string"
    ? json.payment_intent
    : json.payment_intent?.id;
  if (
    json.error != null || typeof json.id !== "string" || /\s/.test(json.id) ||
    typeof json.status !== "string" || original !== args.paymentIntentId ||
    json.amount !== args.amountCents || json.currency !== "aud"
  ) {
    throw new Error("Verify the Stripe refund receipt against the original payment. Do not retry.");
  }
  return { refundId: json.id, status: json.status };
}
