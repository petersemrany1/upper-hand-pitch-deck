// Portal-owned (not from the Legal app). GoCardless for law-firm packs:
// the firm connects its bank account once (a BECS direct debit mandate on a
// GoCardless-hosted page), then we charge that mandate for the pack.
//
// Settings (Lovable secrets):
//   LEGAL_GOCARDLESS_ACCESS_TOKEN  read-write access token from GoCardless
//   LEGAL_GOCARDLESS_ENVIRONMENT   "live" (default) or "sandbox"
import { createHmac, timingSafeEqual } from "node:crypto";
import { legalEnv } from "@/legal/runtime/env";
import { PORTAL_ORIGIN } from "@/lib/legal-host";
import type { Offer, PaymentRequest } from "./model";

export function gocardlessReady() {
  return !!legalEnv["GOCARDLESS_ACCESS_TOKEN"];
}

function base() {
  return legalEnv["GOCARDLESS_ENVIRONMENT"] === "sandbox"
    ? "https://api-sandbox.gocardless.com"
    : "https://api.gocardless.com";
}

export class GoCardlessError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function gc<T>(path: string, method: "GET" | "POST", body?: unknown, idempotencyKey?: string): Promise<T> {
  const token = legalEnv["GOCARDLESS_ACCESS_TOKEN"];
  if (!token) throw new Error("GoCardless isn't connected yet (LEGAL_GOCARDLESS_ACCESS_TOKEN)");
  const res = await fetch(base() + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "GoCardless-Version": "2015-07-06",
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = json["error"] as
      | { message?: string; errors?: { reason?: string; links?: { conflicting_resource_id?: string } }[] }
      | undefined;
    // A retried create that already happened: GoCardless points at the original.
    const existing = err?.errors?.find((e) => e.reason === "idempotent_creation_conflict")?.links
      ?.conflicting_resource_id;
    if (existing && method === "POST") {
      const resource = path.split("/")[1]!;
      return gc<T>(`/${resource}/${encodeURIComponent(existing)}`, "GET");
    }
    throw new GoCardlessError(`GoCardless: ${err?.message ?? `request failed (${res.status})`}`, res.status);
  }
  return json as T;
}

// ---- The link we text and email ----
// It's a short, permanent link on our own domain. Each visit makes a fresh
// GoCardless page, so the link never goes stale between follow-ups, and we
// can tell when they first opened it.

const sign = (offerId: string) =>
  createHmac("sha256", legalEnv["BOLD_OFFER_TOKEN_SECRET"] ?? "")
    .update(`bank-setup:${offerId}`)
    .digest("base64url")
    .slice(0, 22);

export function bankSetupUrl(offerId: string) {
  if ((legalEnv["BOLD_OFFER_TOKEN_SECRET"] ?? "").length < 32)
    throw new Error("Configure BOLD_OFFER_TOKEN_SECRET (at least 32 characters)");
  return `${PORTAL_ORIGIN}/pay/${offerId}.${sign(offerId)}`;
}

/** Offer id from a link token, or null if it was tampered with. */
export function readBankSetupToken(token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{22})$/i.exec(token);
  if (!m) return null;
  const want = Buffer.from(sign(m[1]!));
  const got = Buffer.from(m[2]!);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1]! : null;
}

// ---- Mandate (connect the bank account once) ----

type BillingRequest = {
  id: string;
  status: string; // pending | ready_to_fulfil | fulfilling | fulfilled | cancelled
  mandate_request?: { links?: { mandate?: string } };
  links?: { mandate_request_mandate?: string; customer?: string };
};

/** Makes (or, on a retry, finds) the one GoCardless billing request for this payment. */
export async function createBankSetup(o: Offer, p: PaymentRequest): Promise<string> {
  const r = await gc<{ billing_requests: BillingRequest }>(
    "/billing_requests",
    "POST",
    {
      billing_requests: {
        mandate_request: { currency: "AUD", scheme: "becs" },
        metadata: { offer_id: o.id, block: String(p.block) },
      },
    },
    `firm-offer-bank:${o.id}:${p.block}`,
  );
  return r.billing_requests.id;
}

/** A fresh hosted page for the billing request, with what we already know filled in. */
export async function bankSetupPage(o: Offer, billingRequestId: string): Promise<string> {
  const [given, ...rest] = o.draft.contactName.trim().split(/\s+/);
  const flow = await gc<{ billing_request_flows: { authorisation_url: string } }>(
    "/billing_request_flows",
    "POST",
    {
      billing_request_flows: {
        redirect_uri: `${PORTAL_ORIGIN}/pay/done`,
        exit_uri: `${PORTAL_ORIGIN}/pay/done?exit=1`,
        prefilled_customer: {
          given_name: given ?? "",
          family_name: rest.join(" "),
          email: o.details?.billingEmail || o.draft.email,
          company_name: o.details?.legalName || o.draft.firmName,
        },
        links: { billing_request: billingRequestId },
      },
    },
  );
  return flow.billing_request_flows.authorisation_url;
}

/** The mandate id once they've finished connecting their account, else null. */
export async function connectedMandate(billingRequestId: string): Promise<{ mandate: string | null; cancelled: boolean }> {
  const r = await gc<{ billing_requests: BillingRequest }>(
    `/billing_requests/${encodeURIComponent(billingRequestId)}`,
    "GET",
  );
  const br = r.billing_requests;
  const mandate = br.mandate_request?.links?.mandate ?? br.links?.mandate_request_mandate ?? null;
  return { mandate: br.status === "fulfilled" ? mandate : null, cancelled: br.status === "cancelled" };
}

// ---- Charges Peter makes himself in GoCardless ----
// We never charge automatically. We just watch the mandate for payments Peter
// creates in the GoCardless dashboard, and mark the pack paid when one clears.

export type MandatePayment = { id: string; status: string; amount: number; charge_date: string };

export async function mandatePayments(mandate: string): Promise<MandatePayment[]> {
  const r = await gc<{ payments: MandatePayment[] }>(
    `/payments?mandate=${encodeURIComponent(mandate)}&limit=50`,
    "GET",
  );
  return r.payments ?? [];
}

/** Where the money is, from the payments on their mandate. */
export function moneyFromMandate(payments: MandatePayment[], dueCents: number) {
  const cleared = payments.filter((p) => p.status === "confirmed" || p.status === "paid_out");
  const clearedCents = cleared.reduce((n, p) => n + p.amount, 0);
  const pending = payments.filter((p) =>
    ["pending_submission", "submitted", "pending_customer_approval"].includes(p.status),
  );
  const latest = [...payments].sort((a, b) => b.charge_date.localeCompare(a.charge_date))[0];
  const status: PaymentRequest["status"] =
    clearedCents >= dueCents
      ? "paid"
      : pending.length
        ? "processing"
        : latest && ["failed", "cancelled", "customer_approval_denied"].includes(latest.status)
          ? "failed"
          : latest?.status === "charged_back"
            ? "reversed"
            : clearedCents > 0
              ? "partially_paid"
              : "awaiting_payment";
  return { status, clearedCents, chargeDate: (pending[0] ?? latest)?.charge_date, latest };
}

/** Read-only check that the key works: "connected", "not connected" or "error". Reveals nothing else. */
export async function gocardlessHealth(): Promise<"connected" | "not connected" | "error"> {
  if (!gocardlessReady()) return "not connected";
  try {
    const r = await gc<{ creditors: { id: string }[] }>("/creditors?limit=1", "GET");
    return r.creditors?.length ? "connected" : "error";
  } catch {
    return "error";
  }
}
