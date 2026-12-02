// Worker for the automatic lead texts. Called every minute by
// /api/public/cron/lead-auto-texts. Rules live in ./lead-auto-texts.ts.
//
// 1. Queue nudges for leads that just reached N unanswered calls.
// 2. Claim due texts atomically (claim_lead_auto_texts) — never two at once
//    for the same lead, never re-sent after an interrupted attempt.
// 3. Re-check every rule under the claim, reserve the number that will call
//    the lead, send through Twilio, and log the text in the Inbox.

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  bodyFor,
  contactCardPath,
  countMissedCalls,
  decideAutoText,
  defaultSettingsFor,
  fillTemplate,
  nudgeCountFrom,
  type AutoTextBusiness,
  type AutoTextCall,
  type AutoTextKind,
  type AutoTextLead,
  type AutoTextSettings,
} from "./lead-auto-texts";
import { replyPlan, ruleIntent, type ReplyIntent } from "./lead-auto-text-replies";
import { classifyReply } from "./lead-auto-text-replies.server";
import {
  CALLBACK_CONFIRM_TEMPLATE, nowForPrompt, resolveCallback, ruleWhen, whenLabel, zoneForPlace, type When,
} from "./lead-callback-time";

// Same stable public host the manual SMS paths give Twilio for callbacks.
const PUBLIC_BASE = "https://hairtransplantgroup.lovable.app";
const STATUS_CALLBACK = `${PUBLIC_BASE}/api/public/hooks/twilio-message-status`;
// Legal's own delivery-status hook (updates legal_sms_messages).
const LEGAL_STATUS_CALLBACK = "https://boldfamilylaw.com.au/api/public/hooks/twilio-sms-status";
const BUSINESSES: AutoTextBusiness[] = ["hair", "legal"];
const BATCH = 20;

type Db = SupabaseClient;
const db = () => supabaseAdmin as unknown as Db;

type ClaimedRow = { id: string; claim_token: string; business: AutoTextBusiness; kind: AutoTextKind; lead_id: string; phone: string; due_at: string; attempted?: boolean };

type Context = {
  settings: AutoTextSettings | null;
  lead: (AutoTextLead & { first_name: string | null }) | null;
  is_test_lead: boolean;
  do_not_contact: boolean;
  auto_text_opted_out: boolean;
  sms_opted_out: boolean;
  recent_intro_to_phone: boolean;
  auto_texts_sent_today: number;
  calls: AutoTextCall[];
  rep_free: boolean;
  lead_state?: { status: string | null; excluded: boolean; callback_booked: boolean } | null;
};

export type AutoTextRunResult = {
  repliesRead: number;
  nudgesQueued: number;
  claimed: number;
  sent: number;
  skipped: number;
  deferred: number;
  failed: number;
};

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as T;
}

async function finish(row: ClaimedRow, status: "pending" | "skipped" | "failed" | "sent", extra: Record<string, unknown> = {}) {
  await rpc<boolean>("finish_lead_auto_text", { p_id: row.id, p_token: row.claim_token, p_status: status, ...extra });
}

async function queueNudges(business: AutoTextBusiness): Promise<number> {
  type Candidate = { lead_id: string; phone: string; calls: AutoTextCall[] | null };
  const candidates = business === "legal"
    ? await rpc<Candidate[]>("legal_lead_auto_text_nudge_candidates", { p_limit: 300 })
    : await rpc<Candidate[]>("lead_auto_text_nudge_candidates", { p_business: "hair", p_limit: 300 });
  if (!candidates?.length) return 0;
  const { data: settings } = await db().from("lead_auto_text_settings").select("nudge_after_missed").eq("business", business).maybeSingle();
  const threshold = Number(settings?.nudge_after_missed ?? defaultSettingsFor(business).nudge_after_missed);
  const now = new Date();
  const rows = candidates
    .filter((c) => countMissedCalls(c.calls ?? [], now, nudgeCountFrom(business)) >= threshold)
    .map((c) => ({ business, lead_id: c.lead_id, phone: c.phone, kind: "nudge", due_at: now.toISOString() }));
  if (rows.length === 0) return 0;
  const { error } = await db().from("lead_auto_texts")
    .upsert(rows, { onConflict: "business,lead_id,kind", ignoreDuplicates: true });
  if (error) throw new Error(`queue nudges: ${error.message}`);
  return rows.length;
}

// ───────── Replies: understand each one before anything is sent back ─────────

/** A person's answer shouldn't arrive within seconds of their text. */
const REPLY_DELAY_MS = 90 * 1000;
/** How long a "thanks, we'll call you" waits for the reply to be read. */
const READ_WAIT_MS = 10 * 60 * 1000;

type ReplyRow = {
  provider_id: string;
  business: AutoTextBusiness;
  lead_id: string;
  body: string | null;
  received_at: string;
  intent: ReplyIntent | null;
  callback_at: string | null;
  callback_confirm: boolean | null;
  lead_auto_texts: { kind: AutoTextKind; body: string | null } | null;
};
const REPLY_COLS = "provider_id, business, lead_id, body, received_at, intent, callback_at, callback_confirm, lead_auto_texts(kind, body)";

/** The lead's own time zone: Hair from their clinic, Legal from their city. Sydney when unknown. */
async function leadTimeZone(business: AutoTextBusiness, leadId: string): Promise<string> {
  try {
    if (business === "legal") {
      const { data } = await db().from("legal_client_leads").select("city").eq("id", leadId).maybeSingle();
      return zoneForPlace((data as { city?: string | null } | null)?.city);
    }
    const { data: lead } = await db().from("meta_leads").select("clinic_id").eq("id", leadId).maybeSingle();
    const clinicId = (lead as { clinic_id?: string | null } | null)?.clinic_id;
    if (!clinicId) return zoneForPlace(null);
    const { data: clinic } = await db().from("clinics").select("state, city").eq("id", clinicId).maybeSingle();
    const c = clinic as { state?: string | null; city?: string | null } | null;
    return zoneForPlace(c?.state, c?.city);
  } catch {
    return zoneForPlace(null);
  }
}

/**
 * "Call me Friday at 2": book that callback on the lead. A named day or time
 * also gets a "we'll call you Friday around 2pm" text (the reply_ack).
 */
async function bookLaterCallback(r: ReplyRow, when: When, tz: string) {
  const received = new Date(r.received_at);
  // Read against when they sent it, but never book a time already gone.
  const base = new Date(Math.max(received.getTime(), Date.now() - 10 * 60_000));
  const { at, asked } = resolveCallback(when, base, tz);
  const out = await rpc<{ scheduled: boolean; reason?: string }>("schedule_lead_auto_text_callback", {
    p_provider_id: r.provider_id, p_at: at.toISOString(), p_confirm: asked,
  });
  if (!out?.scheduled && out?.reason !== "already_done") {
    console.log("lead-auto-texts: later reply not booked", r.provider_id, out?.reason);
  }
}

async function readReply(r: ReplyRow): Promise<ReplyIntent> {
  const answered = r.lead_auto_texts?.kind ?? "intro";
  const tz = await leadTimeZone(r.business, r.lead_id);
  const { intent, source, when } = await classifyReply({
    body: r.body ?? "", sentText: r.lead_auto_texts?.body ?? null, answered, business: r.business,
    now: nowForPrompt(new Date(r.received_at), tz),
  });
  await rpc("apply_lead_auto_text_reply_intent", { p_provider_id: r.provider_id, p_intent: intent, p_source: source });
  if (intent === "later") await bookLaterCallback(r, when, tz);
  return intent;
}

async function readNewReplies(): Promise<number> {
  const since = new Date(Date.now() - 2 * 24 * 3600_000).toISOString();
  const { data, error } = await db().from("lead_auto_text_replies").select(REPLY_COLS)
    .is("intent", null).gte("received_at", since).order("received_at", { ascending: true }).limit(20);
  if (error) throw new Error(`read replies: ${error.message}`);
  let n = 0;
  for (const r of (data ?? []) as unknown as ReplyRow[]) {
    try {
      await readReply(r);
      n++;
    } catch (e) {
      console.error("lead-auto-texts: reading a reply failed", r.provider_id, (e as Error).message);
    }
  }
  return n;
}

/** { send } = go ahead (with this wording, if not the usual one); otherwise why not (or wait until when). */
async function replyAnswerCheck(row: ClaimedRow, now: Date): Promise<{ skip: string } | { wait: Date; reason: string } | { send: true; body?: string }> {
  const { data, error } = await db().from("lead_auto_text_replies").select(REPLY_COLS)
    .eq("business", row.business).eq("lead_id", row.lead_id).order("received_at", { ascending: false }).limit(1);
  if (error) throw new Error(`reply for answer: ${error.message}`);
  const reply = (data?.[0] ?? null) as unknown as ReplyRow | null;
  if (!reply) return { skip: "no_reply_found" };
  const received = new Date(reply.received_at);
  let intent = reply.intent;
  if (!intent) {
    if (now.getTime() - received.getTime() < READ_WAIT_MS) return { wait: new Date(now.getTime() + 60_000), reason: "reading_reply" };
    intent = ruleIntent(reply.body, reply.lead_auto_texts?.kind ?? "intro");
    await rpc("apply_lead_auto_text_reply_intent", { p_provider_id: reply.provider_id, p_intent: intent, p_source: "rules" });
    if (intent === "later") {
      const tz = await leadTimeZone(reply.business, reply.lead_id);
      await bookLaterCallback(reply, ruleWhen(reply.body), tz);
      return { wait: new Date(now.getTime() + 5_000), reason: "booking_callback" };
    }
  }
  const earliest = received.getTime() + REPLY_DELAY_MS;
  // "Call me Friday at 2": confirm the callback we booked from it.
  if (intent === "later" && reply.callback_at && reply.callback_confirm) {
    const at = new Date(reply.callback_at);
    if (at.getTime() <= now.getTime()) return { skip: "callback_passed" };
    if (now.getTime() < earliest) return { wait: new Date(earliest), reason: "human_delay" };
    const tz = await leadTimeZone(reply.business, reply.lead_id);
    return { send: true, body: CALLBACK_CONFIRM_TEMPLATE.replace("{when}", whenLabel(at, now, tz)) };
  }
  // "Thanks", questions, "later" with no time, "not interested": a person handles it.
  if (!replyPlan(intent).autoAnswer) return { skip: `reply_${intent}` };
  if (now.getTime() < earliest) return { wait: new Date(earliest), reason: "human_delay" };
  return { send: true };
}

async function twilioSend(input: { from: string; to: string; body: string; mediaUrl?: string; statusCallback: string }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) return { ok: false as const, retry: true, error: "Twilio is not configured" };
  const params = new URLSearchParams({ To: input.to, From: input.from, Body: input.body, StatusCallback: input.statusCallback });
  if (input.mediaUrl) params.append("MediaUrl", input.mediaUrl);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; status?: string; message?: string };
  if (res.ok && data.sid) return { ok: true as const, sid: data.sid, status: data.status ?? "queued" };
  // A 5xx or a missing SID may still have been accepted: record, never retry.
  return { ok: false as const, retry: false, error: data.message || `Twilio HTTP ${res.status}` };
}

async function processRow(row: ClaimedRow, out: AutoTextRunResult) {
  const legal = row.business === "legal";
  const ctx = await rpc<Context | null>(legal ? "legal_lead_auto_text_context" : "lead_auto_text_context",
    { p_id: row.id, p_token: row.claim_token });
  if (!ctx) return; // claim lost (another run finished it)
  const settings = { ...defaultSettingsFor(row.business), ...(ctx.settings ?? {}) } as AutoTextSettings;
  // Legal "free now" text: only while a firm can still take the client.
  const showsAvailable = legal && row.kind === "nudge"
    ? await rpc<boolean>("legal_lead_shows_available", { p_lead_id: row.lead_id })
    : undefined;
  const now = new Date();
  const decision = decideAutoText({
    kind: row.kind, now, dueAt: new Date(row.due_at), settings, lead: ctx.lead,
    isTestLead: ctx.is_test_lead, doNotContact: ctx.do_not_contact,
    autoTextOptedOut: ctx.auto_text_opted_out, smsOptedOut: ctx.sms_opted_out,
    recentIntroToPhone: ctx.recent_intro_to_phone, autoTextsSentToday: Number(ctx.auto_texts_sent_today) || 0,
    calls: ctx.calls ?? [], repFree: ctx.rep_free, showsAvailable,
    leadState: legal
      ? ctx.lead_state
        ? { status: ctx.lead_state.status, excluded: ctx.lead_state.excluded, callbackBooked: ctx.lead_state.callback_booked }
        : { status: null, excluded: true, callbackBooked: false }
      : undefined,
  });
  if (decision.action === "skip") { await finish(row, "skipped", { p_reason: decision.reason }); out.skipped++; return; }
  if (decision.action === "defer") {
    await finish(row, "pending", { p_due_at: decision.until.toISOString(), p_reason: decision.reason });
    out.deferred++; return;
  }
  let replyBody: string | undefined;
  if (row.kind === "reply_ack") {
    const check = await replyAnswerCheck(row, now);
    if ("skip" in check) { await finish(row, "skipped", { p_reason: check.skip }); out.skipped++; return; }
    if ("wait" in check) { await finish(row, "pending", { p_due_at: check.wait.toISOString(), p_reason: check.reason }); out.deferred++; return; }
    replyBody = check.body;
  }

  // The texted number is the number that calls them (Hair: voice_destination_routes,
  // Legal: legal_voice_destination_routes); the reserve functions write it.
  const wantCard = !legal && settings.vcard_enabled && row.kind === "intro";
  type Reserved = { number: string; mms_enabled: boolean } | null;
  const number = legal
    ? await rpc<Reserved>("legal_reserve_lead_text_number", { p_id: row.id, p_token: row.claim_token })
    : await rpc<Reserved>("reserve_lead_text_number", { p_id: row.id, p_token: row.claim_token, p_mms: wantCard });
  if (!number?.number) {
    // Nothing able to text right now (pool exhausted / released): try again shortly.
    await finish(row, "pending", { p_due_at: new Date(now.getTime() + 15 * 60_000).toISOString(), p_reason: "no_sms_number" });
    out.deferred++; return;
  }
  const body = fillTemplate(replyBody ?? bodyFor(row.kind, settings), ctx.lead?.first_name);
  const withCard = wantCard && number.mms_enabled;
  row.attempted = true;
  const sent = await twilioSend({
    from: number.number, to: `+${row.phone}`, body,
    statusCallback: legal ? LEGAL_STATUS_CALLBACK : STATUS_CALLBACK,
    mediaUrl: withCard ? `${PUBLIC_BASE}${contactCardPath(number.number)}` : undefined,
  });
  if (!sent.ok) {
    if (sent.retry) {
      await finish(row, "pending", { p_due_at: new Date(now.getTime() + 15 * 60_000).toISOString(), p_reason: "twilio_not_configured" });
      out.deferred++;
    } else {
      await finish(row, "failed", { p_error: sent.error });
      out.failed++;
    }
    return;
  }
  await finish(row, "sent", { p_sid: sent.sid, p_body: body, p_contact_card: withCard, p_provider_status: sent.status });
  out.sent++;
}

export async function runLeadAutoTexts(): Promise<AutoTextRunResult> {
  const out: AutoTextRunResult = { repliesRead: 0, nudgesQueued: 0, claimed: 0, sent: 0, skipped: 0, deferred: 0, failed: 0 };
  try {
    out.repliesRead = await readNewReplies();
  } catch (e) {
    console.error("lead-auto-texts: reading replies failed", (e as Error).message);
  }
  for (const business of BUSINESSES) {
    try {
      out.nudgesQueued += await queueNudges(business);
    } catch (e) {
      // One business failing (e.g. Legal's migration not applied yet) never stops the other.
      console.error(`lead-auto-texts: ${business} nudges failed`, (e as Error).message);
    }
  }
  const claimed = await rpc<ClaimedRow[]>("claim_lead_auto_texts", { p_limit: BATCH });
  out.claimed = claimed?.length ?? 0;
  for (const row of claimed ?? []) {
    try {
      await processRow(row, out);
    } catch (e) {
      console.error("lead-auto-texts: row failed", row.id, (e as Error).message);
      if (!row.attempted) {
        // Nothing reached Twilio: release it for a later run.
        await finish(row, "pending", { p_due_at: new Date(Date.now() + 5 * 60_000).toISOString(), p_reason: "worker_error" })
          .catch(() => {});
        out.deferred++;
      } else {
        // Twilio may have accepted it; a retry could double text. The next
        // claim marks it failed after 10 minutes.
        out.failed++;
      }
    }
  }
  return out;
}
