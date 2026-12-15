// Ported from the Legal app (family-law-floater/src/lib/firm-conversations.functions.ts). Re-run the port script to refresh.
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import type { FirmMessage, FirmConversationOverview, FirmSendResult } from "./firm-conversations";
import type { FirmMissedCall, FirmMissedCallCursor } from "./firm-callbacks";
async function admin(db: SupabaseClient) {
  const { data, error } = await db.rpc("is_admin_user");
  if (error || data !== true) throw new Error("Admins only");
}
export const getFirmConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { applicationId: string; before?: string }) =>
    z
      .object({ applicationId: z.string().uuid(), before: z.string().datetime({ offset: true }).optional() })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const db = context.supabase as SupabaseClient;
    if (!data.before) {
      try {
        const { syncWhatsAppForApplication } = await import("./firm-whatsapp-inbox.server");
        await syncWhatsAppForApplication(data.applicationId);
      } catch (error) {
        console.error("[firm-whatsapp] reply sync skipped", error);
      }
    }
    let query = db
      .from("firm_application_messages")
      .select("*")
      .eq("application_id", data.applicationId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.before) query = query.lt("created_at", data.before);
    const { data: messages, error } = await query;
    if (error) throw new Error(error.message);
    const { firmSender, verifyFirmSender, firmTextBlocked, FirmSenderConnectionError, setterLine } =
      await import("./firm-conversations.server");
    const { toAuE164 } = await import("./twilio.server");
    const { data: app, error: appError } = await db
      .from("firm_applications")
      .select("phone")
      .eq("id", data.applicationId)
      .single();
    if (appError) throw new Error(appError.message);
    let sender: string | null = null,
      configurationError: string | null = null;
    let canReconnect = false;
    try {
      sender = firmSender();
      await verifyFirmSender();
    } catch (error) {
      configurationError = error instanceof Error ? error.message : "Phone connection unavailable";
      canReconnect = error instanceof FirmSenderConnectionError;
    }
    const phone = toAuE164(app.phone);
    const optedOut = phone ? await firmTextBlocked(phone) : false;
    return {
      messages: messages as FirmMessage[],
      sender,
      configurationError,
      canReconnect: canReconnect && (await db.rpc("is_admin_user")).data === true,
      optedOut,
      setterLine: await setterLine().catch(() => null),
      hasMore: messages.length === 100,
    };
  });
export const getFirmConversationInbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { data, error } = await (context.supabase as SupabaseClient)
      .from("firm_conversation_overview")
      .select("*")
      .order("last_activity_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data as FirmConversationOverview[];
  });

/**
 * Firms whose last word was theirs (Today list, Inbox, board cards). Reads the
 * last 60 days of texts and calls with the caller's own permissions.
 */
export const getFirmWaitingOnUs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const db = context.supabase as SupabaseClient;
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const [messages, calls] = await Promise.all([
      db
        .from("firm_application_messages")
        .select("application_id,direction,created_at,body,local_number,status,reviewed_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(5000),
      db
        .from("firm_application_calls")
        .select("application_id,direction,status,created_at,reviewed_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(5000),
    ]);
    if (messages.error || calls.error) throw new Error(messages.error?.message ?? calls.error?.message);
    const { waitingOnUs } = await import("./firm-today");
    const { isFirmWhatsApp } = await import("./firm-conversations");
    type Row = { application_id: string | null; direction: string; created_at: string; reviewed_at: string | null };
    const events = [
      ...((messages.data ?? []) as (Row & { body: string; local_number: string | null; status: string | null })[])
        // Failed sends never reached them, so they don't count as our reply.
        .filter((m) => m.application_id && !(m.direction !== "inbound" && ["failed", "undelivered", "rejected"].includes(m.status ?? "")))
        .map((m) => ({
          application_id: m.application_id!,
          direction: m.direction === "inbound" ? ("inbound" as const) : ("outbound" as const),
          at: m.created_at,
          kind: isFirmWhatsApp({ local_number: m.local_number, body: m.body ?? "" }) ? ("whatsapp" as const) : ("text" as const),
          preview: (m.body ?? "").slice(0, 240),
          seen: !!m.reviewed_at,
        })),
      ...((calls.data ?? []) as (Row & { status: string })[])
        .filter((c) => c.application_id && !(c.direction !== "inbound" && ["failed", "canceled"].includes(c.status)))
        .map((c) => ({
          application_id: c.application_id!,
          direction: c.direction === "inbound" ? ("inbound" as const) : ("outbound" as const),
          at: c.created_at,
          kind:
            c.direction !== "inbound"
              ? ("call" as const)
              : c.status === "voicemail"
                ? ("voicemail" as const)
                : ["missed", "no-answer", "declined", "busy"].includes(c.status)
                  ? ("missed" as const)
                  : ("call" as const),
          preview: c.status === "voicemail" ? "Voicemail" : "Call",
          seen: !!c.reviewed_at,
        })),
    ];
    return waitingOnUs(events);
  });

/** Shared history includes missed calls even after later messages or outgoing calls. */
export const getMissedFirmCalls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { before?: FirmMissedCallCursor }) =>
    z
      .object({
        before: z
          .object({ createdAt: z.string().datetime({ offset: true }), id: z.string().uuid() })
          .optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    let query = (context.supabase as SupabaseClient)
      .from("firm_application_calls")
      .select("id,application_id,phone,status,created_at,reviewed_at")
      .eq("direction", "inbound")
      .in("status", ["missed", "no-answer", "declined", "voicemail"])
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(51);
    if (data.before)
      query = query.or(
        `created_at.lt.${data.before.createdAt},and(created_at.eq.${data.before.createdAt},id.lt.${data.before.id})`,
      );
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    const calls = (rows ?? []).slice(0, 50) as FirmMissedCall[];
    const last = calls.at(-1);
    return {
      calls,
      nextCursor: (rows?.length > 50 && last
        ? { createdAt: last.created_at, id: last.id }
        : null) as FirmMissedCallCursor | null,
    };
  });
export const sendFirmMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: { applicationId: string; id: string; body: string; channel?: "sms" | "whatsapp" | "setter" }) =>
    z
      .object({
        applicationId: z.string().uuid(),
        id: z.string().uuid(),
        body: z.string().trim().min(1).max(1600),
        channel: z.enum(["sms", "whatsapp", "setter"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { sendFirmText } = await import("./firm-conversations.server");
    return (await sendFirmText({ ...data, userId: context.userId })) as FirmSendResult;
  });
export const reviewFirmConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { applicationId: string; messageIds: string[]; callIds: string[] }) =>
    z
      .object({
        applicationId: z.string().uuid(),
        messageIds: z.array(z.string().uuid()).max(100),
        callIds: z.array(z.string().uuid()).max(50),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
    const db = supabaseAdmin as SupabaseClient;
    for (const [table, ids] of [
      ["firm_application_messages", data.messageIds],
      ["firm_application_calls", data.callIds],
    ] as const) {
      if (!ids.length) continue;
      const { error } = await db
        .from(table)
        .update({ reviewed_at: new Date().toISOString() })
        .eq("application_id", data.applicationId)
        .eq("direction", "inbound")
        .in("id", ids)
        .is("reviewed_at", null);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const readFirmConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: { applicationId: string; messageThrough: string | null; callThrough: string | null }) =>
      z
        .object({
          applicationId: z.string().uuid(),
          messageThrough: z.string().datetime({ offset: true }).nullable(),
          callThrough: z.string().datetime({ offset: true }).nullable(),
        })
        .parse(data),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { markFirmConversationRead } = await import("./firm-conversations.server");
    return markFirmConversationRead(data);
  });

/** Only an authenticated admin can change the configured sender's inbound routing. */
export const reconnectFirmNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await admin(context.supabase);
    const { verifyFirmSender } = await import("./firm-conversations.server");
    await verifyFirmSender({ repair: true });
    return { ok: true };
  });
