// Twilio webhook for inbound SMS/MMS messages.
// Twilio POSTs application/x-www-form-urlencoded with fields:
//   From, To, Body, MessageSid, NumMedia, MediaUrl0..N, MediaContentType0..N
// We:
//   1) Find or create the sms_thread for the From number (auto-links to clinic via DB trigger)
//   2) Download any MMS media into the sms-media bucket so it persists
//   3) Insert sms_messages row (which triggers thread preview update)
//   4) Apply appointment confirmations
//   5) Apply replies to automatic lead texts (call-now flag / opt-out; any
//      "we'll call you" answer is queued for the lead-auto-texts worker),
//      then reply with empty TwiML

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { validateTwilioSignature } from "../_shared/twilio-signature.ts";
import { isAutoTextOptOut } from "../_shared/auto-text-replies.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const MEDIA_LIMIT = 10;
const BYTE_LIMIT = 5_000_000;
const BUCKET = "sms-media";
const formats = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
} as const;
type Format = keyof typeof formats;

function format(value: string | null): Format | null {
  const type = value?.split(";")[0].trim().toLowerCase();
  if (type === "image/jpg") return "image/jpeg";
  return type && Object.hasOwn(formats, type) ? type as Format : null;
}

// Check binary signatures and structural markers independently of MIME headers.
// These checks do not attempt to decode images in the webhook.
function matchesImage(b: Uint8Array, type: Format) {
  const n = b.length;
  if (n < 20) return false;
  const view = new DataView(b.buffer, b.byteOffset, n);
  const at = (i: number, tag: string) => [...tag].every((c, j) => b[i + j] === c.charCodeAt(0));
  const dimensions = (w: number, h: number) => w > 0 && h > 0 && w * h <= 64_000_000;
  switch (type) {
    case "image/gif":
      return (at(0, "GIF87a") || at(0, "GIF89a")) && dimensions(view.getUint16(6, true), view.getUint16(8, true))
        && b.indexOf(0x2c, 13) > 0 && b[n - 1] === 0x3b;
    case "image/webp":
      return n >= 26 && at(0, "RIFF") && view.getUint32(4, true) === n - 8 && at(8, "WEBP")
        && (at(12, "VP8 ") || at(12, "VP8L") || at(12, "VP8X"))
        && view.getUint32(16, true) >= 5 && view.getUint32(16, true) <= n - 20;
    case "image/png": {
      if (n < 58 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a
        || view.getUint32(8) !== 13 || !at(12, "IHDR") || !dimensions(view.getUint32(16), view.getUint32(20))) return false;
      let pixels = false;
      for (let i = 33; i <= n - 12;) {
        const size = view.getUint32(i);
        if (at(i + 4, "IDAT") && size > 0) pixels = true;
        if (at(i + 4, "IEND")) return pixels && !size && i === n - 12 && view.getUint32(i + 8) === 0xae426082;
        i += 12 + size;
      }
      return false;
    }
    case "image/jpeg": {
      if (view.getUint16(0) !== 0xffd8 || view.getUint16(n - 2) !== 0xffd9) return false;
      let frame = false;
      for (let i = 2; i + 4 < n && b[i] === 0xff;) {
        if (b[i + 1] === 0xff) { i++; continue; }
        const marker = b[i + 1], size = view.getUint16(i + 2);
        if (size < 2 || i + 2 + size >= n - 2) return false;
        if (marker === 0xda) return frame && size >= 6;
        if (marker >= 0xc0 && marker <= 0xc3) {
          if (size < 8 || !dimensions(view.getUint16(i + 5), view.getUint16(i + 7))) return false;
          frame = true;
        }
        i += size + 2;
      }
      return false;
    }
  }
}

async function downloadMedia(
  source: string, account: string, message: string, type: Format, budget: { left: number }, signal: AbortSignal,
): Promise<Uint8Array | null> {
  // Never send credentials to a URL supplied by the message sender. Bind
  // the signed media resource to this account and message before the GET.
  const match = /^https:\/\/api\.twilio\.com\/2010-04-01\/Accounts\/(AC[0-9a-f]{32})\/Messages?\/((?:MM|SM)[0-9a-f]{32})\/Media\/ME[0-9a-f]{32}$/i.exec(source);
  if (!match || match[1] !== account || match[2] !== message) return null;
  const sid = Deno.env.get("TWILIO_API_KEY_SID");
  const secret = Deno.env.get("TWILIO_API_KEY_SECRET");
  if (!sid || !secret) return null;

  const initial = { Authorization: "Basic " + btoa(sid + ":" + secret), Accept: type };
  let res = await fetch(source, { headers: initial, redirect: "manual", signal });
  if ([301, 302, 303, 307, 308].includes(res.status)) {
    // Authenticated Twilio media may redirect once to a temporary CDN URL.
    // The redirect must not receive the account credentials.
    await res.body?.cancel();
    const dest = new URL(res.headers.get("location") ?? "", source);
    if (dest.protocol !== "https:" || dest.port || dest.username || dest.password ||
      !/\.(twilio|twiliocdn)\.com$/i.test(dest.hostname)) return null;
    res = await fetch(dest.href, { headers: { Accept: type }, redirect: "error", signal });
  }
  const length = res.headers.get("content-length");
  if (res.status !== 200 || !res.body || format(res.headers.get("content-type")) !== type ||
    (length !== null && (!/^\d+$/.test(length) || Number(length) > budget.left))) {
    await res.body?.cancel();
    return null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      budget.left -= value.length;
      if (budget.left < 0) { await reader.cancel(); return null; }
      chunks.push(value);
      total += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (length !== null && total !== Number(length)) return null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return matchesImage(bytes, type) ? bytes : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const sb = createClient(supabaseUrl, serviceKey);

  try {
    const form = await req.formData();

    // Reject any request that wasn't actually signed by Twilio. Otherwise an
    // attacker could inject fake SMS messages into our threads.
    if (!(await validateTwilioSignature(req, form))) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }

    const from = form.get("From")?.toString() ?? "";
    const to = form.get("To")?.toString() ?? "";
    const body = form.get("Body")?.toString() ?? "";
    const messageSid = form.get("MessageSid")?.toString() ?? "";
    const numMedia = Number(form.get("NumMedia")?.toString() ?? "0");

    console.log("sms-inbound: received", { from, to, messageSid, numMedia, bodyLen: body.length });

    if (!from) {
      return new Response("<Response/>", { status: 200, headers: { "Content-Type": "text/xml" } });
    }

    // Keep replies to old and personal numbers in the same contact conversation.
    const { data: threadId, error: threadError } = await sb.rpc("ensure_sms_thread", { p_phone: from, p_local_number: to });
    if (threadError || !threadId) {
      console.error("sms-inbound: thread lookup failed", threadError);
      return new Response("Message storage failed", { status: 500 });
    }

    // 2) Keep validated images private. Even a storage or media error must
    // not stop the text, appointment confirmation or opt-out below.
    const mediaUrls: string[] = [];
    if (numMedia > 0 && numMedia <= MEDIA_LIMIT && Number.isInteger(numMedia)) {
      const accountSid = form.get("AccountSid")?.toString() ?? "";
      const budget = { left: BYTE_LIMIT };
      const signal = AbortSignal.timeout(7_000);
      try {
        const { data: bucket, error } = await sb.storage.getBucket(BUCKET);
        if (error || bucket?.public !== false) {
          console.error("sms-inbound: private media storage unavailable");
        } else {
          for (let i = 0; i < numMedia && budget.left > 0 && !signal.aborted; i++) {
            const url = form.get(`MediaUrl${i}`)?.toString() ?? "";
            const type = format(form.get(`MediaContentType${i}`)?.toString() ?? null);
            if (!type) continue;
            try {
              const bytes = await downloadMedia(url, accountSid, messageSid, type, budget, signal);
              if (!bytes) continue;
              const path = `inbound/${threadId}/${messageSid}_${i}.${formats[type]}`;
              const { error: uploadError } = await sb.storage.from(BUCKET).upload(path, bytes, {
                contentType: type, upsert: true, cacheControl: "0",
              });
              if (uploadError) { console.error("sms-inbound: private media upload failed"); continue; }
              // Store neither a bearer token nor a public or time-limited URL.
              mediaUrls.push(`${supabaseUrl}/storage/v1/object/authenticated/${BUCKET}/${path}`);
            } catch {
              console.error("sms-inbound: attachment unavailable");
            }
          }
        }
      } catch {
        console.error("sms-inbound: could not confirm private media storage");
      }
      if (mediaUrls.length < numMedia) console.warn("sms-inbound: one or more attachments skipped");
    }

    // 3) Insert message
    const { error: msgErr } = await sb.from("sms_messages").insert({
      thread_id: threadId,
      direction: "inbound",
      body,
      media_urls: mediaUrls,
      twilio_message_sid: messageSid || null,
      status: "received",
      from_number: from,
      to_number: to,
    });
    if (msgErr && msgErr.code !== "23505") {
      console.error("sms-inbound: message insert failed", msgErr);
      return new Response("Message storage failed", { status: 500 });
    }
    // This RPC is independently idempotent: Twilio retries cannot confirm twice.
    const { data: appointmentReply, error: replyError } = await sb.rpc("consume_appointment_confirmation_reply", {
      p_sid: messageSid, p_from: from, p_to: to, p_body: body,
      p_opt_out: form.get("OptOutType")?.toString() ?? null,
    });
    if (replyError) {
      console.error("sms-inbound: appointment reply processing failed", replyError);
      return new Response("Reply processing failed", { status: 500 });
    }
    const reply = (appointmentReply ?? {}) as { matched?: boolean; duplicate?: boolean; opted_in?: boolean; confirmed?: boolean };
    const answeredReminder = Boolean(reply.matched || reply.duplicate || reply.opted_in);
    // A YES: send "thanks for confirming" now rather than on the next 5-minute run.
    if (reply.confirmed) {
      const kick = fetch(`${supabaseUrl}/functions/v1/send-appointment-reminders`, {
        method: "POST",
        headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
        body: "{}",
      }).then((r) => r.body?.cancel()).catch((e) => console.error("sms-inbound: reminder worker kick failed", e));
      // deno-lint-ignore no-explicit-any
      const runtime = (globalThis as any).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(kick); else await kick;
    }
    // Replies to automatic lead texts: idempotent per MessageSid; a failure here
    // never blocks the stored message or the confirmation. A reply to an
    // appointment reminder ("Yes", "running late") is not a reply to a lead
    // text, so it must never get the "we'll call you" answer; opt-outs still apply.
    const optOutType = form.get("OptOutType")?.toString() ?? null;
    const optOut = isAutoTextOptOut(body, optOutType);
    if (!answeredReminder || optOut) {
      const { error: autoTextError } = await sb.rpc("record_lead_auto_text_reply", {
        p_sid: messageSid, p_from: from, p_to: to, p_body: body,
        p_opt_out: optOut,
      });
      if (autoTextError) console.error("sms-inbound: automatic text reply processing failed", autoTextError.message);
    }

    return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response/>", {
      status: 200,
      headers: { "Content-Type": "text/xml", ...corsHeaders },
    });
  } catch (e) {
    console.error("sms-inbound error", e);
    // Let Twilio retry; a stored message is independently recovered by the worker.
    return new Response("Message processing failed", { status: 500 });
  }
});
