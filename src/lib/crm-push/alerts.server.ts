import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  publicKey,
  createSigningKey,
  pushEndpoint,
  sendPush,
  type Device,
  type SigningKey,
} from "./web-push.server";

const db = supabaseAdmin as SupabaseClient;
const devices = () => db.from("crm_call_push_devices");

export async function requireCallAlertStaff(userId: string) {
  const { data, error } = await db.rpc("crm_call_push_is_staff", {
    p_user: userId,
  });
  if (error || data !== true)
    throw new Error("CRM staff access is required for phone alerts.");
}

async function signingKey(): Promise<SigningKey> {
  const read = () =>
    db
      .from("crm_call_push_keys")
      .select("private_jwk")
      .eq("id", true)
      .maybeSingle();
  const { data, error } = await read();
  if (error)
    throw new Error("Phone alerts are unavailable. Try again shortly.");
  if (data) return data.private_jwk;
  const key = createSigningKey();
  const created = await db
    .from("crm_call_push_keys")
    .insert({ id: true, private_jwk: key });
  if (!created.error) return key;
  if (created.error.code === "23505") {
    const winner = await read();
    if (winner.data) return winner.data.private_jwk;
  }
  throw new Error("Could not initialise phone alerts.");
}

export async function phoneAlertSettings(
  userId: string,
  sessionId: string,
  endpoint?: string,
) {
  let enabled = false;
  if (endpoint) {
    const { data, error } = await devices()
      .select("endpoint")
      .eq("endpoint", endpoint)
      .eq("user_id", userId)
      .eq("session_id", sessionId)
      .maybeSingle();
    if (error) throw new Error("Could not load phone alerts.");
    enabled = !!data;
  }
  return { enabled, key: publicKey(await signingKey()) };
}

export async function changePhoneAlerts(
  userId: string,
  sessionId: string,
  device: Device,
  enabled: boolean,
) {
  pushEndpoint(device.endpoint);
  if (enabled) {
    const result = await devices().upsert(
      { ...device, user_id: userId, session_id: sessionId },
      { onConflict: "endpoint" },
    );
    if (result.error) throw new Error("Could not enable this device.");
  } else {
    const result = await devices()
      .delete()
      .eq("endpoint", device.endpoint)
      .eq("user_id", userId);
    if (result.error) throw new Error("Could not turn off this device.");
  }
}
export async function testPhoneAlert(
  userId: string,
  sessionId: string,
  endpoint: string,
) {
  const { data, error } = await devices()
    .select("endpoint,p256dh,auth_key")
    .eq("user_id", userId)
    .eq("session_id", sessionId)
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (error || !data) throw new Error("Enable alerts on this device first.");
  const status = await sendPush(
    data,
    await signingKey(),
    { test: true },
    "crm-call-test",
  );
  if (status === 404 || status === 410) {
    await devices()
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", userId)
      .eq("session_id", sessionId);
    throw new Error("This phone subscription expired. Turn alerts on again.");
  }
  if (status < 200 || status >= 300)
    throw new Error(
      "Your phone notification service declined the test. Try again.",
    );
}

export async function deliverCallAlert(token: string) {
  // One opaque, short-lived capability per recipient and call. Concurrent callbacks send once.
  const { data: job, error } = await db
    .from("crm_call_push_jobs")
    .update({ claimed_at: new Date().toISOString() })
    .eq("token", token)
    .is("claimed_at", null)
    .gt("created_at", new Date(Date.now() - 45_000).toISOString())
    .select("user_id,business,call_sid")
    .maybeSingle();
  if (error) throw new Error("Unable to claim alert.");
  if (!job) return;
  const { data: targets, error: readError } = await db.rpc(
    "crm_call_push_active_devices",
    { p_owner: job.user_id },
  );
  if (readError) throw new Error("Unable to load alert devices.");
  if (!targets?.length) return;
  const key = await signingKey();
  await Promise.all(
    (targets as Device[]).map(async (device) => {
      try {
        const status = await sendPush(
          device,
          key,
          { business: job.business, tag: job.call_sid },
          job.call_sid.slice(2),
        );
        if (status === 404 || status === 410)
          await devices()
            .delete()
            .eq("endpoint", device.endpoint)
            .eq("user_id", job.user_id);
        else if (status < 200 || status >= 300)
          console.warn("CRM call push declined", status);
      } catch {
        console.warn("CRM call push could not reach notification service");
      }
    }),
  );
}
