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

// ---------- Bold Marketing Stripe (firm contract payments) ----------
//
// Stripe only reveals a webhook's signing secret when the endpoint is created,
// so setupBoldStripeWebhook() creates the live endpoint itself with the Stripe
// key the app already has, stores the secret server-side (admins only) and
// switches off the old app's endpoint. A LEGAL_BOLD_STRIPE_WEBHOOK_SECRET
// secret, if ever set, still wins.

const BOLD_STRIPE_SETTING = "bold_stripe_webhook_secret";
const BOLD_STRIPE_PATH = "/api/public/hooks/bold-stripe";
let boldStripeCache: { at: number; secret: string | null } | null = null;

export async function boldStripeWebhookSecret(): Promise<string | null> {
  const fromSecret = legalEnv["BOLD_STRIPE_WEBHOOK_SECRET"];
  if (fromSecret) return fromSecret;
  if (boldStripeCache && Date.now() - boldStripeCache.at < TTL) return boldStripeCache.secret;
  const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", BOLD_STRIPE_SETTING)
    .maybeSingle();
  const secret = ((data?.value as { secret?: string } | null)?.secret ?? null) || null;
  boldStripeCache = { at: Date.now(), secret };
  return secret;
}

type StripeEndpoint = { id: string; url: string; status?: string; enabled_events?: string[]; api_version?: string | null };

async function stripeCall(key: string, method: string, path: string, form?: Record<string, string>) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

const isBoldPath = (url: string) => {
  try {
    return new URL(url).pathname.replace(/\/$/, "") === BOLD_STRIPE_PATH;
  } catch {
    return false;
  }
};

/**
 * Point Bold Marketing's contract-payment webhook at the live app. Only acts on
 * a Stripe account that already has a bold-stripe webhook (so it can't touch
 * the wrong account). Never returns the secret.
 */
export async function setupBoldStripeWebhook() {
  const candidates = [legalEnv["BOLD_STRIPE_SECRET_KEY"], process.env["STRIPE_SECRET_KEY"]].filter(
    (k): k is string => !!k,
  );
  let key: string | null = null;
  let endpoints: StripeEndpoint[] = [];
  for (const candidate of candidates) {
    const r = await stripeCall(candidate, "GET", "/webhook_endpoints?limit=100");
    if (!r.ok) continue;
    const list = ((r.json.data as StripeEndpoint[] | undefined) ?? []);
    if (list.some((e) => isBoldPath(e.url))) {
      key = candidate;
      endpoints = list;
      break;
    }
  }
  if (!key) throw new Error("No working Stripe key can see the Bold Marketing contract webhook");
  const url = `${publicBaseUrl().replace(/\/$/, "")}${BOLD_STRIPE_PATH}`;
  const old = endpoints.filter((e) => isBoldPath(e.url) && e.url.replace(/\/$/, "") !== url);
  const current = endpoints.find((e) => e.url.replace(/\/$/, "") === url);
  const template = old[0] ?? current;
  const events = template?.enabled_events?.length ? template.enabled_events : ["checkout.session.completed"];
  let action: "created" | "kept";
  let endpointId: string;
  if (current && current.status !== "disabled" && (await boldStripeWebhookSecret())) {
    action = "kept";
    endpointId = current.id;
  } else {
    // Stripe only shows a secret on creation: replace any copy we hold no secret for.
    if (current) await stripeCall(key, "DELETE", `/webhook_endpoints/${current.id}`);
    const form: Record<string, string> = { url, description: "Bold Portal: firm contract payments" };
    events.forEach((e, i) => (form[`enabled_events[${i}]`] = e));
    if (template?.api_version) form["api_version"] = template.api_version;
    const made = await stripeCall(key, "POST", "/webhook_endpoints", form);
    const secret = made.json.secret as string | undefined;
    if (!made.ok || !secret) throw new Error(`Stripe could not create the webhook (HTTP ${made.status})`);
    endpointId = made.json.id as string;
    const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("app_settings").upsert(
      { key: BOLD_STRIPE_SETTING, value: { secret, endpoint_id: endpointId, url, set_at: new Date().toISOString() } },
      { onConflict: "key" },
    );
    if (error) {
      await stripeCall(key, "DELETE", `/webhook_endpoints/${endpointId}`);
      throw new Error(`Could not save the Stripe webhook secret: ${error.message}`);
    }
    boldStripeCache = { at: Date.now(), secret };
    action = "created";
  }
  const disabled: string[] = [];
  for (const e of old) {
    if (e.status === "disabled") continue;
    const r = await stripeCall(key, "POST", `/webhook_endpoints/${e.id}`, { disabled: "true" });
    if (r.ok) disabled.push(e.url);
  }
  return {
    action,
    endpointId,
    url,
    events,
    oldEndpointsSwitchedOff: disabled,
    usedKey: key === legalEnv["BOLD_STRIPE_SECRET_KEY"] ? "LEGAL_BOLD_STRIPE_SECRET_KEY" : "STRIPE_SECRET_KEY",
    secretOverride: !!legalEnv["BOLD_STRIPE_WEBHOOK_SECRET"],
  };
}
