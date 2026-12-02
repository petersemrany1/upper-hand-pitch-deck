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

async function downloadMedia(mediaUrl: string, contentType: string): Promise<Uint8Array | null> {
  // Twilio media URLs require auth — use HTTP Basic Auth with API Key SID/Secret
  // (matching the pattern used by analyse-call / auto-analyse-call).
  const sid = Deno.env.get("TWILIO_API_KEY_SID");
  const secret = Deno.env.get("TWILIO_API_KEY_SECRET");
  if (!sid || !secret) {
    console.error("Missing TWILIO_API_KEY_SID or TWILIO_API_KEY_SECRET for media download");
    return null;
  }
  try {
    const auth = "Basic " + btoa(`${sid}:${secret}`);
    const res = await fetch(mediaUrl, {
      headers: {
        "Authorization": auth,
        "Accept": contentType || "*/*",
      },
      redirect: "follow",
    });
    if (!res.ok) {
      console.error("Media download failed", res.status, await res.text());
      return null;
    }
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    console.error("Media download error", e);
    return null;
  }
}

function extFromContentType(ct: string): string {
  if (!ct) return "bin";
  const parts = ct.split("/");
  if (parts.length !== 2) return "bin";
  const sub = parts[1].split(";")[0].trim();
  if (sub === "jpeg") return "jpg";
  return sub || "bin";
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
    const numMedia = parseInt(form.get("NumMedia")?.toString() ?? "0", 10);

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

    // 2) Download media into sms-media bucket
    const mediaUrls: string[] = [];
    for (let i = 0; i < numMedia; i++) {
      const url = form.get(`MediaUrl${i}`)?.toString() ?? "";
      const ct = form.get(`MediaContentType${i}`)?.toString() ?? "application/octet-stream";
      if (!url) continue;
      const bytes = await downloadMedia(url, ct);
      if (!bytes) continue;
      const ext = extFromContentType(ct);
      const path = `${threadId}/${messageSid || crypto.randomUUID()}_${i}.${ext}`;
      // Upload to the PUBLIC mms-images bucket so <img src> works in the inbox.
      // sms-media is private and getPublicUrl on it returns a 403 link.
      const { error: upErr } = await sb.storage.from("mms-images").upload(path, bytes, {
        contentType: ct, upsert: true,
      });
      if (upErr) {
        console.error("sms-inbound: media upload failed", upErr);
        continue;
      }
      const { data: pub } = sb.storage.from("mms-images").getPublicUrl(path);
      mediaUrls.push(pub.publicUrl);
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
