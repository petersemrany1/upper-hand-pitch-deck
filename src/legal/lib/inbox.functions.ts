import { personalLegalTexts } from "@/utils/personal-conversation";
import { readAllPages } from "@/lib/parallel-reads";
// Ported from the Legal app (family-law-floater/src/lib/inbox.functions.ts). Re-run the port script to refresh.
import { createServerFn } from "@tanstack/react-start";

import { requireInboxAccess } from "@/legal/lib/portal-access-middleware";

type InboxContext = {
  supabase: import("@supabase/supabase-js").SupabaseClient<
    import("@/legal/integrations/supabase/types").Database
  >;
};

/**
 * Who may see what. Admins see every conversation; everyone else only sees
 * clients they're involved with (assigned to them, booked by them, or called
 * by them). `leads` is null when the person sees everything.
 */
async function inboxAccess(context: InboxContext) {
  const [staff, scope, involved] = await Promise.all([
    context.supabase.rpc("has_sales_role"),
    context.supabase.rpc("is_sales_only_user"),
    (
      context.supabase.rpc as unknown as (
        fn: string,
      ) => Promise<{ data: unknown; error: unknown }>
    )("legal_inbox_scope"),
  ]);
  if (
    staff.error ||
    staff.data !== true ||
    scope.error ||
    typeof scope.data !== "boolean"
  )
    throw new Error("An active sales profile is required");
  const leads = inboxLeadSet(involved.error ? null : involved.data);
  if (scope.data) return { db: context.supabase, restricted: true, leads };
  const { supabaseAdmin } =
    await import("@/legal/integrations/supabase/client.server");
  return { db: supabaseAdmin, restricted: false, leads };
}

/** Reads the legal_inbox_scope answer. Anything unexpected shows nothing rather than everything. */
export function inboxLeadSet(value: unknown): Set<string> | null {
  const v = value as { all?: unknown; lead_ids?: unknown } | null;
  if (v && v.all === true) return null;
  const ids = Array.isArray(v?.lead_ids)
    ? v.lead_ids.filter((x): x is string => typeof x === "string")
    : [];
  return new Set(ids);
}

const canSee = (leads: Set<string> | null, leadId: string | null | undefined) =>
  leads === null || (!!leadId && leads.has(leadId));

export type InboxMessage = {
  id: string;
  kind: "sms";
  direction: "inbound" | "outbound";
  body: string | null;
  created_at: string;
  delivery_status: string | null;
};

export type InboxCall = {
  id: string;
  kind: "call";
  direction: string | null;
  created_at: string;
  call_status: string | null;
  duration_seconds: number | null;
  recording_url: string | null;
  transcript: string | null;
};

export type InboxItem = InboxMessage | InboxCall;

export type InboxConversation = {
  leadId: string | null;
  phone: string;
  name: string;
  lastMessageAt: string | null;
  lastBody: string | null;
  lastDirection: "inbound" | "outbound" | null;
};

/** Every SMS conversation across all leads, newest first. */
export const listConversationsFn = createServerFn({ method: "GET" })
  .middleware([requireInboxAccess])
  .handler(async ({ context }) => {
    const { db, leads } = await inboxAccess(context);
    const { data: threads } = await db
      .from("sms_threads")
      .select("id, lead_id, phone, last_message_at")
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(leads === null ? 200 : 3000);

    const rows = (threads ?? [])
      .filter((t) => canSee(leads, t.lead_id))
      .slice(0, 200);
    const leadIds = [
      ...new Set(rows.map((t) => t.lead_id).filter(Boolean)),
    ] as string[];
    const names = new Map<string, string>();
    if (leadIds.length) {
      const { data: leads } = await db
        .from("client_leads")
        .select("id, first_name, last_name")
        .in("id", leadIds);
      for (const l of leads ?? []) {
        names.set(
          l.id,
          `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim() || "Unknown",
        );
      }
    }

    const conversations: InboxConversation[] = [];
    for (const t of rows) {
      const { data: last } = await db
        .from("sms_messages")
        .select("body, direction, created_at")
        .eq("thread_id", t.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      conversations.push({
        leadId: t.lead_id,
        phone: t.phone,
        name: (t.lead_id ? names.get(t.lead_id) : null) ?? t.phone,
        lastMessageAt: t.last_message_at ?? last?.created_at ?? null,
        lastBody: last?.body ?? null,
        lastDirection:
          (last?.direction as "inbound" | "outbound" | undefined) ?? null,
      });
    }
    return conversations;
  });

/** Full text + call history for one lead (or bare phone number), oldest first. */
export const getConversationFn = createServerFn({ method: "POST" })
  .middleware([requireInboxAccess])
  .inputValidator(
    (input: { leadId?: string | null; phone?: string | null; mine?: boolean }) => ({
      leadId:
        input?.leadId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.leadId,
        )
          ? input.leadId
          : null,
      phone: input?.phone ?? null,
      mine: input?.mine === true,
    }),
  )
  .handler(async ({ data, context }) => {
    const { db, leads } = await inboxAccess(context);
    if (!canSee(leads, data.leadId)) return [] as InboxItem[];
    const { toAuE164 } = await import("./twilio.server");
    const phone = toAuE164(data.phone);
    const items: InboxItem[] = [];
    if (!phone && !data.leadId) return items;
    let threads = db.from("sms_threads").select("id,lead_id,phone");
    const threadRows = await (data.leadId
      ? threads.eq("lead_id", data.leadId)
      : threads.eq("phone", phone!).is("lead_id", null));
    if (threadRows.error) throw threadRows.error;
    const ids = threadRows.data.map((t) => t.id);
    let messages = db
      .from("sms_messages")
      .select("*");
    if (data.leadId && ids.length)
      messages = messages.or(
        `lead_id.eq.${data.leadId},and(lead_id.is.null,thread_id.in.(${ids.join(",")}))`,
      );
    else if (data.leadId) messages = messages.eq("lead_id", data.leadId);
    else if (ids.length) messages = messages.in("thread_id", ids);
    else return items;
    const ordered = messages.order("created_at", { ascending: false }).order("id");
    // The most recent team messages may all be another rep’s. Retain older
    // personal history even when a shared thread exceeds the team preview limit.
    const firstPage = data.mine ? null : await ordered.limit(500);
    if (firstPage?.error) throw firstPage.error;
    const texts = firstPage?.data ?? await readAllPages((a,b) => ordered.range(a,b), 500, 1);
    const firmAccess = await context.supabase.rpc("can_manage_firm_pipeline");
    if (firmAccess.error) throw firmAccess.error;
    const mirrored = new Set<string>();
    if (firmAccess.data && texts.length) {
      const raw =
        context.supabase as import("@supabase/supabase-js").SupabaseClient;
      for (let i = 0; i < texts.length; i += 50) {
        const batch = texts.slice(i, i + 50);
        const sids = batch.flatMap((m) =>
          m.twilio_sid && /^[A-Za-z0-9]+$/.test(m.twilio_sid)
            ? [m.twilio_sid]
            : [],
        );
        const match = [
          `source_sms_id.in.(${batch.map((m) => m.id).join(",")})`,
        ];
        if (sids.length) match.push(`twilio_sid.in.(${sids.join(",")})`);
        const copies = await raw
          .from("firm_application_messages")
          .select("source_sms_id,twilio_sid")
          .or(match.join(","));
        if (copies.error) throw copies.error;
        for (const m of copies.data) {
          if (m.source_sms_id) mirrored.add(m.source_sms_id);
          if (m.twilio_sid) mirrored.add(m.twilio_sid);
        }
      }
    }
    const visibleTexts = texts.filter(m => !mirrored.has(m.id) && !mirrored.has(m.twilio_sid ?? ""));
    const personal = data.mine ? personalLegalTexts(visibleTexts, new Map(threadRows.data.map(t => [t.id,t])), context.userId) : null;
    for (const m of visibleTexts)
      if (!personal || personal.has(m.id))
        items.push({
          id: m.id, body: m.body, created_at: m.created_at, delivery_status: m.delivery_status,
          kind: "sms",
          direction: m.direction === "inbound" ? "inbound" : "outbound",
        });
    if (data.leadId) {
      let query = db
        .from("call_records")
        .select(
          "id,direction,created_at,call_status,duration_seconds,recording_url,transcript",
        )
        .eq("lead_id", data.leadId)
        .order("created_at", { ascending: false }).order("id");
      if (data.mine) {
        const rep = await context.supabase.rpc("current_sales_rep_id");
        if (rep.error) throw rep.error;
        if (!rep.data) return items.sort((a,b) => a.created_at.localeCompare(b.created_at));
        query = query.eq("rep_id", rep.data);
      }
      const firstPage = data.mine ? null : await query.limit(200);
      if (firstPage?.error) throw firstPage.error;
      const calls = firstPage?.data ?? await readAllPages((a,b) => query.range(a,b), 200, 1);
      for (const c of calls) if (!data.mine || c.direction === "outbound" || (c.direction === "inbound" && (c.duration_seconds ?? 0) > 0)) items.push({ ...c, kind: "call" });
    }
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at));
  });

export type CallLogEntry = {
  id: string;
  leadId: string | null;
  name: string;
  phone: string | null;
  direction: string | null;
  created_at: string;
  call_status: string | null;
  duration_seconds: number | null;
  recording_url: string | null;
  transcript: string | null;
};

/** Every call across all leads, newest first — the calls log. */
export const listCallsFn = createServerFn({ method: "GET" })
  .middleware([requireInboxAccess])
  .handler(async ({ context }) => {
    const { db, leads } = await inboxAccess(context);
    const { data: calls } = await db
      .from("call_records")
      .select(
        "id, lead_id, direction, created_at, call_status, duration_seconds, recording_url, transcript",
      )
      .order("created_at", { ascending: false })
      .limit(leads === null ? 300 : 3000);

    const rows = (calls ?? [])
      .filter((c) => canSee(leads, c.lead_id))
      .slice(0, 300);
    const leadIds = [
      ...new Set(rows.map((c) => c.lead_id).filter(Boolean)),
    ] as string[];
    const leadMap = new Map<string, { name: string; phone: string | null }>();
    if (leadIds.length) {
      const { data: leads } = await db
        .from("client_leads")
        .select("id, first_name, last_name, phone")
        .in("id", leadIds);
      for (const l of leads ?? []) {
        leadMap.set(l.id, {
          name:
            `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim() || "Unknown",
          phone: l.phone,
        });
      }
    }

    const entries: CallLogEntry[] = rows.map((c) => {
      const lead = c.lead_id ? leadMap.get(c.lead_id) : null;
      return {
        id: c.id,
        leadId: c.lead_id,
        name: lead?.name ?? "Unknown",
        phone: lead?.phone ?? null,
        direction: c.direction,
        created_at: c.created_at,
        call_status: c.call_status,
        duration_seconds: c.duration_seconds,
        recording_url: c.recording_url,
        transcript: c.transcript,
      };
    });
    return entries;
  });

/** Free-text SMS from the inbox, sent on a rotating pool number. */
export const sendInboxSmsFn = createServerFn({ method: "POST" })
  .middleware([requireInboxAccess])
  .inputValidator(
    (input: { leadId?: string | null; phone: string; body: string }) => {
      if (!input?.phone) throw new Error("A phone number is required");
      if (!input?.body?.trim()) throw new Error("Type a message first");
      if (input.body.length > 1200) throw new Error("Message is too long");
      return {
        leadId: input.leadId ?? null,
        phone: input.phone,
        body: input.body.trim(),
      };
    },
  )
  .handler(async ({ data, context }) => {
    const { db, restricted, leads } = await inboxAccess(context);
    let leadId = data.leadId;
    if (restricted) {
      const { last9 } = await import("./twilio.server");
      const tail = last9(data.phone);
      if (!tail) throw new Error("A valid client phone number is required");
      let query = db.from("client_leads").select("id, phone");
      if (leadId) query = query.eq("id", leadId);
      const { data: leads, error } = await query.limit(1000);
      if (error) throw error;
      const lead = leads?.find((row) => last9(row.phone) === tail);
      if (!lead) throw new Error("You can only text your assigned clients");
      leadId = lead.id;
    }
    if (!canSee(leads, leadId))
      throw new Error("You can only text clients you're working with");
    const { sendSmsToLead } = await import("./twilio.server");
    const result = await sendSmsToLead(
      leadId,
      data.phone,
      data.body,
      context.userId,
    );
    return {
      ok: result.ok,
      error: result.error ?? null,
      from: result.from ?? null,
    };
  });
