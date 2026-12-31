import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getUserSmsSender, ensureSmsConversation } from "./sms-sender.server";
import { createServerFn } from "@tanstack/react-start";

import { createClient } from "@supabase/supabase-js";
import { normalizeSmsPhone, INVALID_SMS_PHONE } from "./sms-phone";
import { z } from "zod";
import { logError } from "./error-logger.functions";

const MMS_STATUS_CALLBACK_PATH = "/api/public/hooks/twilio-message-status";

// Keep this exact quick reply in sync with IncomingCallDialog.
const CALLBACK_TEXT = "Hi, I'm just on the phone at the moment — I'll call you back shortly.";
const OUTBOUND_IMAGE = /\/(outbound\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(?:jpe?g|png|gif|webp))$/i;

function getAdminClient() {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase env not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or PUBLISHABLE_KEY).",
    );
  }
  return createClient(url, key);
}

// Always use the stable published domain so Twilio's status webhook can
// reach us regardless of which host (preview/prod) initiated the send.
const PUBLIC_STATUS_CALLBACK_BASE = "https://hairtransplantgroup.lovable.app";
function getMessageStatusCallbackUrl(): string | null {
  try {
    return new URL(MMS_STATUS_CALLBACK_PATH, PUBLIC_STATUS_CALLBACK_BASE).toString();
  } catch {
    return null;
  }
}

export const sendSms = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { to: string; body?: string; mediaUrls?: string[]; threadId?: string }) =>
    z.object({
      to: z.string().trim(),
      threadId: z.string().uuid().nullish(),
      body: z.string().default(""),
      mediaUrls: z.array(z.string()).default([]),
    }).parse(input))
  .handler(async ({ data, context }) => {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    if (!accountSid || !authToken) {
      return { success: false as const, error: "TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN must be configured" };
    }
    if (!data.to.trim()) {
      return { success: false as const, error: "Recipient phone is required" };
    }
    if (!data.body.trim() && data.mediaUrls.length === 0) {
      return { success: false as const, error: "Message body or media is required" };
    }

    const mms = data.mediaUrls.length > 0;
    const formattedTo = normalizeSmsPhone(data.to);
    if (!formattedTo) return { success: false as const, error: INVALID_SMS_PHONE };
    const media = context.supabase.storage.from("mms-images");
    const paths: string[] = [];
    for (const url of data.mediaUrls) {
      const path = OUTBOUND_IMAGE.exec(url)?.[1];
      if (!path || media.getPublicUrl(path).data.publicUrl !== url) {
        return { success: false as const, error: "Attach a JPG, PNG, GIF or WebP image from your device." };
      }
      paths.push(path);
    }
    const { data: allowed, error: accessError } = await context.supabase.rpc("can_send_staff_sms" as never, {
      p_phone: formattedTo, p_thread_id: data.threadId ?? null, p_paths: paths,
      p_callback: !data.threadId && !mms && data.body === CALLBACK_TEXT,
    } as never);
    if (accessError || allowed !== true) {
      return { success: false as const, error: "Could not confirm the recipient or attachments. Reopen the conversation and check your access." };
    }
    let previous: string | null = null;
    if (data.threadId) {
      const {data: thread,error}=await context.supabase.from("sms_threads").select("phone").eq("id",data.threadId).single();
      if (error || !thread || normalizeSmsPhone(thread.phone)!==formattedTo) throw new Error("Reopen this conversation to verify the recipient.");
      const {data: history,error: readError}=await context.supabase.from("sms_messages")
        .select("from_number,to_number,direction").eq("thread_id",data.threadId)
        .or("and(direction.eq.inbound,to_number.not.is.null),and(direction.eq.outbound,from_number.not.is.null)")
        .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
      if (readError) throw new Error("Could not verify the sending number.");
      previous=history ? (history.direction==="inbound" ? history.to_number : history.from_number) : null;
    }
    // Prefer the thread's last shared number when the rep has no assigned line.
    const TWILIO_FROM = await getUserSmsSender(context.supabase, previous, mms);
    const threadId=data.threadId ?? await ensureSmsConversation(formattedTo,TWILIO_FROM);
    const params = new URLSearchParams();
    params.set("To", formattedTo);
    params.set("From", TWILIO_FROM);
    if (data.body) params.set("Body", data.body);
    for (const path of paths) params.append("MediaUrl", media.getPublicUrl(path).data.publicUrl);
    const statusCallback = getMessageStatusCallbackUrl();
    if (statusCallback) params.set("StatusCallback", statusCallback);

    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

    let twilioResult: { sid?: string; error_code?: string | number; message?: string; status?: string } = {};
    try {
      const res = await fetch(twilioUrl, {
        method: "POST",
        headers: {
          "Authorization": `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params,
      });
      twilioResult = await res.json();
      if (!res.ok) {
        await logError("sendSms", twilioResult.message || "Twilio SMS failed", {
          status: res.status, raw: twilioResult, to: formattedTo,
          stepsToReproduce: `Sent SMS to ${formattedTo} via Twilio REST API`,
        });
        return { success: false as const, error: twilioResult.message || `Twilio error ${res.status}` };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error contacting Twilio";
      await logError("sendSms", msg, { to: formattedTo });
      return { success: false as const, error: msg };
    }

    // Persist to DB
    const sb = getAdminClient();
    const { error: insertErr } = await sb.from("sms_messages").insert({
      sender_user_id: context.userId,
      thread_id: threadId,
      direction: "outbound",
      body: data.body || null,
      media_urls: data.mediaUrls,
      twilio_message_sid: twilioResult.sid ?? null,
      status: twilioResult.status ?? "queued",
      from_number: TWILIO_FROM,
      to_number: formattedTo,
    });
    if (insertErr) {
      await logError("sendSms", "Failed to insert message row", { raw: insertErr });
    }

    return { success: true as const, sid: twilioResult.sid, threadId };
  });

// Reset unread count when user opens a thread
export const markThreadRead = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { threadId: string; readThrough?: string; personal?: boolean }) => ({ threadId: String(data.threadId ?? ""), readThrough: data.readThrough, personal: data.personal === true }))
  .handler(async ({ data, context }) => {
    if (!data.threadId) return { success: false as const, error: "threadId required" };
    const table = context.supabase.from("sms_threads");
    const read = data.personal ? table.select("id").eq("id", data.threadId)
      : table.update({ unread_count: 0 }).eq("id", data.threadId).select("id");
    const { data: thread, error } = await read.maybeSingle();
    if (!thread && !error) return { success: false as const, error: "Conversation not found" };
    if (error) return { success: false as const, error: error.message };
    // Acknowledge only messages already loaded, so a simultaneous new reply stays unread.
    const readThrough = new Date(Math.min(Date.now(), Date.parse(data.readThrough ?? "") || Date.now())).toISOString();
    const { error: ackError } = await context.supabase.from("notification_acknowledgements").upsert({
      user_id: context.userId, notification_type: "sms_thread", notification_key: data.threadId,
      acknowledged_at: readThrough, metadata: { last_message_at: readThrough },
    }, { onConflict: "user_id,notification_type,notification_key" });
    if (ackError) return { success: false as const, error: ackError.message };
    return { success: true as const };
  });

// Explicitly follow an older text conversation whose historical sender wasn't recorded.
export const followSmsConversation = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { threadId: string }) => data)
  .handler(async ({ data, context }) => {
    const { data: thread, error } = await context.supabase.from("sms_threads").select("id").eq("id", data.threadId).maybeSingle();
    if (error || !thread) throw new Error("Conversation not found");
    const { error: followError } = await getAdminClient().from("sms_thread_participants").upsert({
      thread_id: thread.id, user_id: context.userId,
    }, { onConflict: "thread_id,user_id", ignoreDuplicates: true });
    if (followError) throw new Error(followError.message);
    return { success: true as const };
  });
