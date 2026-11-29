// Webhook signing keys that no person has to copy by hand.
//
// - Annature: its "signature" is a fixed per-endpoint key (not an HMAC) that
//   Annature's own API returns (GET /v1/endpoints). We look it up with the
//   Annature API login the app already has, and cache it briefly.
// - Square: the signing key is shown only in Square's dashboard, or returned
//   by its Webhook Subscriptions API when a subscription is created or its key
//   is rotated. setupSquareDepositWebhook() does that once with the Square
//   access token the app already has and stores the key server-side in
//   legal_app_settings (admins only). A LEGAL_SQUARE_WEBHOOK_SIGNATURE_KEY
//   secret, if ever set, still wins.
import { randomUUID } from "node:crypto";
import { legalEnv } from "@/legal/runtime/env";
import { publicBaseUrl } from "./twilio.server";

const ANNATURE_API = "https://api.annature.com.au/v1";
const SQUARE_API = "https://connect.squareup.com/v2";
const SQUARE_VERSION = "2025-01-23";
const SQUARE_SETTING = "square_webhook_signature";
const SQUARE_EVENTS = ["payment.created", "payment.updated"];
const TTL = 10 * 60 * 1000;

export function squareDepositWebhookUrl(): string {
  return (
    legalEnv["SQUARE_WEBHOOK_NOTIFICATION_URL"] ||
    `${publicBaseUrl().replace(/\/$/, "")}/api/public/hooks/square-deposit`
  );
}

// ---------- Annature ----------

type AnnatureEndpoint = { id: string; url: string; signature?: string; active?: boolean; created?: string };
let annatureCache: { at: number; endpoints: AnnatureEndpoint[] } | null = null;

export async function listAnnatureEndpoints(force = false): Promise<AnnatureEndpoint[]> {
  if (!force && annatureCache && Date.now() - annatureCache.at < TTL) return annatureCache.endpoints;
  const id = legalEnv["ANNATURE_ID"];
  const key = legalEnv["ANNATURE_KEY"];
  if (!id || !key) throw new Error("Annature API login is not configured");
  const res = await fetch(`${ANNATURE_API}/endpoints`, {
    headers: { "X-Annature-Id": id, "X-Annature-Key": key, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Annature endpoints lookup failed (HTTP ${res.status})`);
  const body = (await res.json()) as unknown;
  const list = Array.isArray(body)
    ? body
    : ((body as { data?: unknown; endpoints?: unknown })?.data ??
      (body as { endpoints?: unknown })?.endpoints ??
      []);
  const endpoints = (Array.isArray(list) ? list : []) as AnnatureEndpoint[];
  annatureCache = { at: Date.now(), endpoints };
  return endpoints;
}

const samePath = (url: string, path: string) => {
  try {
    const u = new URL(url);
    return u.pathname.replace(/\/$/, "") === path && /(^|\.)boldfamilylaw\.com\.au$/.test(u.hostname);
  } catch {
    return false;
  }
};

/** Keys of the active Annature endpoints that deliver to `path` on our domain. */
export async function annatureKeysFor(path: string): Promise<string[]> {
  const pick = (eps: AnnatureEndpoint[]) =>
    eps.filter((e) => e.active !== false && e.signature && samePath(e.url, path)).map((e) => e.signature!);
  const keys = pick(await listAnnatureEndpoints());
  // A new endpoint may have been made since the cache was filled.
  return keys.length ? keys : pick(await listAnnatureEndpoints(true));
}

// ---------- Square ----------

let squareCache: { at: number; key: string | null } | null = null;

export async function squareSignatureKey(): Promise<string | null> {
  const fromSecret = legalEnv["SQUARE_WEBHOOK_SIGNATURE_KEY"];
  if (fromSecret) return fromSecret;
  if (squareCache && Date.now() - squareCache.at < TTL) return squareCache.key;
  const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", SQUARE_SETTING)
    .maybeSingle();
  const key = ((data?.value as { signature_key?: string } | null)?.signature_key ?? null) || null;
  squareCache = { at: Date.now(), key };
  return key;
}

async function square(method: string, path: string, body?: unknown) {
  const token = legalEnv["SQUARE_ACCESS_TOKEN"];
  if (!token) throw new Error("Square access token is not configured");
  const res = await fetch(`${SQUARE_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Square-Version": SQUARE_VERSION,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errors = (json.errors as { code?: string; detail?: string }[] | undefined) ?? [];
    throw new Error(
      `Square ${method} ${path} failed (HTTP ${res.status}${errors[0] ? `, ${errors[0].code}: ${errors[0].detail}` : ""})`,
    );
  }
  return json;
}

type Subscription = {
  id: string;
  name?: string;
  enabled?: boolean;
  event_types?: string[];
  notification_url?: string;
  signature_key?: string;
};

/**
 * Make sure Square sends Legal deposit payments to the live app, and store a
 * fresh signing key for it. Creates the subscription if missing, otherwise
 * switches it on, adds any missing event types and rotates its key.
 * Never returns the key itself.
 */
export async function setupSquareDepositWebhook() {
  const url = squareDepositWebhookUrl();
  const list = (await square("GET", "/webhooks/subscriptions?include_disabled=true&limit=100")) as {
    subscriptions?: Subscription[];
  };
  const subs = list.subscriptions ?? [];
  const existing = subs.find((s) => (s.notification_url ?? "").replace(/\/$/, "") === url.replace(/\/$/, ""));
  let key: string | undefined;
  let action: "created" | "rotated";
  let subscriptionId: string;
  if (!existing) {
    const made = (await square("POST", "/webhooks/subscriptions", {
      idempotency_key: randomUUID(),
      subscription: {
        name: "Legal deposits (Upper Hand portal)",
        event_types: SQUARE_EVENTS,
        notification_url: url,
        api_version: SQUARE_VERSION,
      },
    })) as { subscription?: Subscription };
    key = made.subscription?.signature_key;
    subscriptionId = made.subscription?.id ?? "";
    action = "created";
  } else {
    subscriptionId = existing.id;
    const events = [...new Set([...(existing.event_types ?? []), ...SQUARE_EVENTS])];
    if (existing.enabled === false || events.length !== (existing.event_types ?? []).length)
      await square("PUT", `/webhooks/subscriptions/${existing.id}`, {
        subscription: { enabled: true, event_types: events },
      });
    const rotated = (await square("POST", `/webhooks/subscriptions/${existing.id}/signature-key`, {
      idempotency_key: randomUUID(),
    })) as { signature_key?: string };
    key = rotated.signature_key;
    action = "rotated";
  }
  if (!key) throw new Error("Square did not return a signing key");
  const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("app_settings").upsert(
    {
      key: SQUARE_SETTING,
      value: { signature_key: key, subscription_id: subscriptionId, url, set_at: new Date().toISOString() },
    },
    { onConflict: "key" },
  );
  if (error) throw new Error(`Could not save the Square signing key: ${error.message}`);
  squareCache = { at: Date.now(), key };
  return {
    action,
    subscriptionId,
    url,
    eventTypes: SQUARE_EVENTS,
    otherSubscriptions: subs
      .filter((s) => s.id !== subscriptionId)
      .map((s) => ({ id: s.id, url: s.notification_url, enabled: s.enabled })),
    secretOverride: !!legalEnv["SQUARE_WEBHOOK_SIGNATURE_KEY"],
  };
}

/** Annature endpoint list without keys, for checking which are live. */
export async function annatureEndpointStatus() {
  const eps = await listAnnatureEndpoints(true);
  return eps.map((e) => ({ id: e.id, url: e.url, active: e.active, created: e.created, hasKey: !!e.signature }));
}

/**
 * Ask Square to send a sample payment event to the deposit webhook and report
 * how the live app answered (200 = signature accepted). The sample payment
 * matches no lead, so nothing is recorded.
 */
export async function testSquareDepositWebhook() {
  const url = squareDepositWebhookUrl();
  const list = (await square("GET", "/webhooks/subscriptions?include_disabled=true&limit=100")) as {
    subscriptions?: Subscription[];
  };
  const sub = (list.subscriptions ?? []).find(
    (s) => (s.notification_url ?? "").replace(/\/$/, "") === url.replace(/\/$/, ""),
  );
  if (!sub) throw new Error("No Square subscription for the deposit webhook");
  const res = (await square("POST", `/webhooks/subscriptions/${sub.id}/test`, {
    event_type: "payment.updated",
  })) as { subscription_test_result?: { status_code?: number; payload?: string } };
  return { subscriptionId: sub.id, statusCode: res.subscription_test_result?.status_code ?? null };
}
