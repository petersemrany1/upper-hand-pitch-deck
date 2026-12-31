import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isInternalCall } from "./authorize-core.ts";

export const isRecordId = (id: unknown): id is string =>
  typeof id === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

export function deny(headers: Record<string,string>) {
  return new Response(JSON.stringify({ error: "Access denied" }), {
    status: 403, headers: { ...headers, "Content-Type": "application/json" },
  });
}

// Resolve staff through the session's sales identity, never a browser-supplied role or email.
export async function staffFor(req: Request, mode: "playback" | "staff" | "worker") {
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (mode === "worker" && isInternalCall({
    internalSecretHeader: req.headers.get("x-internal-secret"), bearerToken: bearer,
  }, { internalSecret: Deno.env.get("INTERNAL_FUNCTION_SECRET"), serviceRoleKey: secret })) {
    return { id: "", role: "worker" as const, session: null };
  }
  const token = bearer || (mode === "playback" && new URL(req.url).searchParams.get("token"));
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!url || !token || !key || !secret) return null;
  try {
    const opts = { auth: { persistSession: false, autoRefreshToken: false } };
    const session = createClient(url, key, { ...opts, global: { headers: { Authorization: "Bearer " + token } } });
    const { data: auth, error } = await session.auth.getUser(token);
    const user = auth?.user;
    if (error || !user?.email || !user.email_confirmed_at || user.is_anonymous ||
      (user.banned_until && Date.parse(user.banned_until) > Date.now())) return null;
    const actor = await session.rpc("booking_sales_actor").maybeSingle<{id:string; role:string}>();
    const who = actor.data;
    if (actor.error || !who || !isRecordId(who.id) || (who.role !== "admin" && who.role !== "rep")) return null;
    const profile = await createClient(url, secret, opts).from("sales_reps").select("email,role")
      .eq("id", who.id).eq("is_active", true).maybeSingle();
    if (profile.error || profile.data?.role !== who.role ||
      profile.data?.email?.toLowerCase() !== user.email.toLowerCase()) return null;
    return { id: who.id, role: who.role, session };
  } catch { return null; }
}

// Only the exact media endpoint for this account. No URL normalization of caller input.
export function recording(value: unknown, sid?: string | null) {
  const account = Deno.env.get("TWILIO_ACCOUNT_SID") ?? "";
  if (!/^AC[\da-fA-F]{32}$/.test(account) || typeof value !== "string") return null;
  const base = "https://api.twilio.com/2010-04-01/Accounts/" + account + "/Recordings/";
  if (!value.startsWith(base)) return null;
  const m = /^(RE[\da-fA-F]{32})(?:\.(mp3|wav))?$/.exec(value.slice(base.length));
  if (!m || (sid != null && m[1] !== sid)) return null;
  return { sid: m[1], url: base + m[1] + (m[2] ? "." + m[2] : "") };
}

// Some recordings redirect to a short-lived media URL. Never forward Basic credentials.
export async function audio(url: string, authorization: string) {
  const saved = recording(url);
  if (!saved) throw new Error("Recording unavailable");
  let result = await fetch(saved.url, { headers: { Authorization: authorization }, redirect: "manual" });
  if ([301,302,303,307,308].includes(result.status)) {
    const dest = new URL(result.headers.get("location") || "", saved.url);
    if (dest.protocol !== "https:" || dest.port || dest.username || dest.password ||
        !/\.(twilio|twiliocdn)\.com$/i.test(dest.hostname) || dest.href === saved.url) {
      throw new Error("Recording unavailable");
    }
    result = await fetch(dest.href, { redirect: "manual" });
  }
  if (result.status >= 300 && result.status < 400) throw new Error("Recording unavailable");
  return result;
}

// The approved training examples predate the call log. Match their IDs only after staff verification.
const trainingExamples = new Set([
  "66407415b4d4682e9460a4cb79b4aa60e51555f8cbdbb693b927985a7a3b1b56",
  "103aae6f840767158a2f650c33d90a1feadb96f707ea54083d7aadad62266a44",
  "f7d578db2b2dfadbdf1c0692acba92d07597575d440d0a5ddc1da1d36c7f106d",
  "9445ae1c5b3c8733f893e459d7dedbee33af0a02be6c6f520a228368d32484bb",
  "18c3ef20d992dae62a1ec477dce813a03fe330d58f039368e9dcd2920a38805b",
  "c30c9d1d914a16027851a194b853587d43d6b88089c3ca2b974d58892a586ca6"
]);
export async function isTrainingRecording(sid: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sid));
  return trainingExamples.has(Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,"0")).join(""));
}

