// Portal-owned (not from the Legal app). Card option for law-firm packs:
// a Square payment link on the same Square account the portal already uses
// for legal client deposits (LEGAL_SQUARE_ACCESS_TOKEN / LEGAL_SQUARE_LOCATION_ID).
// Paid status is read back from the Square order.
import { legalEnv } from "@/legal/runtime/env";
import { PORTAL_ORIGIN } from "@/lib/legal-host";

const API = "https://connect.squareup.com/v2";

export function squarePackReady() {
  return !!legalEnv["SQUARE_ACCESS_TOKEN"] && !!legalEnv["SQUARE_LOCATION_ID"];
}

async function square<T>(path: string, method: "GET" | "POST", body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${legalEnv["SQUARE_ACCESS_TOKEN"] ?? ""}`,
      "Square-Version": "2025-01-23",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as { errors?: { detail?: string }[] } & T;
  if (!res.ok) throw new Error(`Square: ${json.errors?.[0]?.detail ?? `request failed (${res.status})`}`);
  return json;
}

/** One link per proposal payment; a retry with the same key returns the same link. */
export async function createPackCardLink(input: {
  offerId: string;
  block: 1 | 2;
  itemName: string;
  amountCents: number;
  email?: string;
}) {
  const r = await square<{ payment_link: { id: string; url: string; order_id: string } }>(
    "/online-checkout/payment-links",
    "POST",
    {
      idempotency_key: `firm-offer-card:${input.offerId}:${input.block}`,
      order: {
        location_id: legalEnv["SQUARE_LOCATION_ID"],
        // Not a bare UUID, so the client-deposit webhook never mistakes it for a lead.
        reference_id: `fo-${input.offerId}`,
        line_items: [
          { name: input.itemName.slice(0, 255), quantity: "1", base_price_money: { amount: input.amountCents, currency: "AUD" } },
        ],
      },
      checkout_options: { redirect_url: `${PORTAL_ORIGIN}/pay/done?card=1`, ask_for_shipping_address: false },
      pre_populated_data: input.email ? { buyer_email: input.email } : undefined,
      payment_note: `firm-offer:${input.offerId}:${input.block}`,
    },
  );
  return { url: r.payment_link.url, orderId: r.payment_link.order_id, linkId: r.payment_link.id };
}

/** Cents paid on the order so far. */
export async function paidOnOrder(orderId: string): Promise<number> {
  const r = await square<{ order: { state?: string; tenders?: { amount_money?: { amount?: number } }[]; net_amount_due_money?: { amount?: number }; total_money?: { amount?: number } } }>(
    `/orders/${encodeURIComponent(orderId)}`,
    "GET",
  );
  const o = r.order;
  if (o.state === "COMPLETED") return o.total_money?.amount ?? 0;
  return (o.tenders ?? []).reduce((n, t) => n + (t.amount_money?.amount ?? 0), 0);
}
