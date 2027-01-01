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
type Kind = "crm" | "attendance";
const devices = (kind: Kind = "crm") =>
  db.from(
    kind === "attendance"
      ? "attendance_reply_devices"
      : "crm_call_push_devices",
  );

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
  kind: Kind = "crm",
) {
  let enabled = false;
  if (endpoint) {
    const { data, error } = await devices(kind)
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
  kind: Kind = "crm",
) {
  pushEndpoint(device.endpoint);
  if (enabled) {
    const result = await devices(kind).upsert(
      {
        ...device,
        user_id: userId,
        session_id: sessionId,
        ...(kind === "attendance"
          ? { enabled_at: new Date().toISOString() }
          : { reply_enabled: true }),
      },
      { onConflict: "endpoint" },
    );
    if (result.error) throw new Error("Could not enable this device.");
  } else {
    const result = await devices(kind)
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
  kind: Kind = "crm",
) {
  const { data, error } = await devices(kind)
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
    kind === "attendance" ? "attendance-test" : "crm-call-test",
  );
  if (status === 404 || status === 410) {
    await devices(kind)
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

type Destination = Device & { owner_id: string; session_id: string };
export async function deliverCallAlert(token: string) {
  // Claim only once, and never log a subscription, token or message.
  const { data: job, error } = await db
    .from("crm_call_push_jobs")
    .update({ claimed_at: new Date().toISOString() })
    .eq("token", token)
    .is("claimed_at", null)
    .gt("created_at", new Date(Date.now() - 300_000).toISOString())
    .select("user_id,business,call_sid,alert_kind,conversation_id,created_at")
    .maybeSingle();
  if (error) throw new Error("Unable to claim alert.");
  if (!job) return;
  const record = async (result: string) => {
    await db
      .from("crm_call_push_jobs")
      .update({ push_result: result })
      .eq("token", token);
  };
  const kind = job.alert_kind;
  if (kind === "call" && Date.now() - Date.parse(job.created_at) > 45_000)
    return record("expired call");
  const { data: targets, error: failed } = await db.rpc(
    "crm_alert_destinations",
    {
      p_kind: kind,
      p_business: job.business,
      p_owner: job.user_id,
    },
  );
  if (failed || !targets?.length)
    return record(failed ? "destination error" : "no active device");
  const key = await signingKey();
  const payload =
    kind === "test"
      ? { test: true }
      : {
          business: job.business,
          tag: job.call_sid,
          ...(kind === "reply" ? { reply: job.conversation_id } : {}),
        };
  const outcomes = await Promise.all(
    (targets as Destination[]).map(async (d) => {
      try {
        const status = await sendPush(
          d,
          key,
          payload,
          job.call_sid.slice(2),
          kind === "reply" ? 600 : 30,
        );
        if (status === 404 || status === 410)
          await devices()
            .delete()
            .eq("endpoint", d.endpoint)
            .eq("user_id", job.user_id)
            .eq("session_id", d.session_id);
        return String(status);
      } catch (e) {
        return e instanceof Error && e.name === "TimeoutError"
          ? "timeout"
          : "delivery error";
      }
    }),
  );
  await record(outcomes.join(","));
}

type ReplyDevice = Device & {
  alert_id: string;
  owner_id: string;
  session_id: string;
};

export async function deliverAttendanceReply(token: string) {
  const { data, error } = await db.rpc("claim_attendance_reply_push", {
    p_token: token,
  });
  if (error) throw new Error("Could not check reply alert.");
  if (!data?.length) return;
  const key = await signingKey();
  await Promise.all(
    (data as ReplyDevice[]).map(async (d) => {
      try {
        const status = await sendPush(
          d,
          key,
          { reply: d.alert_id },
          d.alert_id.replaceAll("-", ""),
          600,
        );
        if (status === 404 || status === 410) {
          await devices("attendance")
            .delete()
            .eq("endpoint", d.endpoint)
            .eq("user_id", d.owner_id)
            .eq("session_id", d.session_id);
        } else if (status < 200 || status >= 300)
          console.warn("Reply push declined", status);
      } catch {
        console.warn("Reply push delivery failed");
      }
    }),
  );
}
