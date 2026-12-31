import { pitchActor, verifiedPayment } from "./pitch-offer.server";
import { BOLD_STANDARD_FEE, BOLD_STANDARD_PACKS, boldTotals } from "@/lib/bold-contract-terms";
import { sendViaHandoverMailer } from "./booking-handover-mailer.server";
import { normalizeSmsPhone } from "./sms-phone";
import { getUserSmsSender, ensureSmsConversation } from "./sms-sender.server";
import { loadPatientConfirmation } from "./patient-confirmation.server";
import { assertExistingBookingAccess, bookingActor } from "./booking-access.server";
import { resolveAllowedTabs, type TabKey } from "@/lib/tab-access";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { patientRescheduleNotice, PATIENT_SMS_FROM } from "@/lib/booking-confirmation-sms";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logError } from "./error-logger.functions";
import { createClient } from "@supabase/supabase-js";
import { createStripeCheckoutSession } from "./stripe.functions";
import { norwoodNeedsExpectations } from "@/lib/norwood";

// Twilio reports delivery back here so the Inbox shows "delivered" (same URL the Inbox texts use).
const SMS_STATUS_CALLBACK = "https://hairtransplantgroup.lovable.app/api/public/hooks/twilio-message-status";

/**
 * Deposit links use the lead's private deposit_token (?t=) so the internal
 * lead id is never exposed in an SMS.
 *
 * The link MUST point at the published, publicly reachable domain. Preview
 * hosts (id-preview--*.lovable.app) sit behind the Lovable sign-in gate, so a
 * patient tapping a preview-origin link is asked to log into Lovable and can
 * never pay. Only reuse the request origin when it is already a public host
 * (the published lovable.app site or a custom domain).
 */
const PUBLIC_SITE_ORIGIN = "https://hairtransplantgroup.lovable.app";

function publicOrigin(requestUrl: string): string {
  try {
    const url = new URL(requestUrl);
    const host = url.hostname.toLowerCase();
    // Allowlist, not blocklist: preview hosts come in several shapes
    // (id-preview--<uuid>, n-<hash>--<uuid>, project--<uuid>-dev, ...) and all
    // of them require a Lovable login. Anything on lovable.app that is not the
    // published site, plus local dev, is rewritten to the public domain.
    const isPublic =
      host === "hairtransplantgroup.lovable.app" || !host.endsWith("lovable.app");
    const isLocal = host === "localhost" || host === "127.0.0.1" || host.endsWith(".local");
    return isPublic && !isLocal ? url.origin : PUBLIC_SITE_ORIGIN;
  } catch {
    return PUBLIC_SITE_ORIGIN;
  }
}


const patientDepositTerms = (clinicPhone?: string | null) =>
  `Your deposit is refunded after you attend. ${patientRescheduleNotice(clinicPhone)}`;

async function depositPayUrl(leadId: string, clinicId?: string): Promise<string> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const baseUrl = new URL("/squarepayment", publicOrigin(getRequest().url));


  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("meta_leads")
      .select("deposit_token")
      .eq("id", leadId)
      .maybeSingle();
    if (data?.deposit_token) {
      baseUrl.searchParams.set("t", data.deposit_token);
      if (clinicId) baseUrl.searchParams.set("c", clinicId);
      return baseUrl.toString();
    }
  } catch (e) {
    console.warn("depositPayUrl: token lookup failed", e);
  }
  baseUrl.searchParams.set("lead", leadId);
  if (clinicId) baseUrl.searchParams.set("c", clinicId);
  return baseUrl.toString();
}

/**
 * A payment link is only valid for a clinic the rep explicitly selected.
 * Validates the clinic exists, persists it on the lead, and verifies the write
 * so the checkout page can never brand itself to a stale clinic.
 */
async function requireClinicSnapshot(
  db: StaffDb,
  recipient: { savedPhone: string; updatedAt: string },
  fnName: string,
  leadId: string,
  clinicId: string | null | undefined,
): Promise<{ ok: true; clinicName: string; clinicPhone: string | null } | { ok: false; error: string }> {
  if (!clinicId) {
    return { ok: false, error: "Select a clinic before sending the payment link" };
  }
  try {
    const { data: clinic, error: clinicError } = await db
      .from("partner_clinics")
      .select("id, clinic_name, phone")
      .eq("id", clinicId)
      .maybeSingle();
    if (clinicError) throw clinicError;
    if (!clinic) {
      return { ok: false, error: "That clinic no longer exists — select a clinic and try again" };
    }

    const { data: savedLead, error: clinicSaveError } = await db
      .from("meta_leads")
      .update({ clinic_id: clinicId })
      .eq("id", leadId).eq("phone", recipient.savedPhone).eq("updated_at", recipient.updatedAt)
      .select("clinic_id")
      .maybeSingle();
    if (clinicSaveError || savedLead?.clinic_id !== clinicId) {
      throw clinicSaveError ?? new Error("The selected clinic did not save");
    }
    return { ok: true, clinicName: clinic.clinic_name, clinicPhone: clinic.phone };
  } catch (e) {
    await logError(`${fnName}.clinic`, e instanceof Error ? e.message : String(e), {
      leadId,
      clinicId,
    });
    return {
      ok: false,
      error: "The selected clinic could not be saved, so the payment link was not sent. Please try again.",
    };
  }
}

// Resend is accessed through the Lovable connector gateway, NOT api.resend.com
// directly. The workspace's Resend connection injects RESEND_API_KEY as a
// gateway credential (`lovc_...`); Lovable authenticates to Resend on our
// behalf. Any attempt to hit api.resend.com with that value returns
// 401 "API key is invalid". Keep everything routed through the gateway.
const RESEND_CONNECTION_KEY = process.env.RESEND_API_KEY ?? "";
const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY ?? "";
const DOCUSEAL_API_KEY = process.env.DOCUSEAL_API_KEY ?? "";

const BOLD_BLUE = "#2020E8";

function getAdminClient() {
  const url = process.env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env vars for server");
  return createClient(url, key);
}

type StaffDb = SupabaseClient<Database>;

// Only the signed-in sales identity and its current page grants can authorise sends.
async function requireMessagingPage(
  db: StaffDb,
  pages: TabKey[],
  actor?: Awaited<ReturnType<typeof bookingActor>>,
) {
  const staff = actor ?? await bookingActor(db);
  if (staff.role === "admin") return staff;
  if (staff.role !== "rep" || !pages.length) throw new Error("Admin access required");
  const { data, error } = await db.from("sales_reps").select("allowed_tabs")
    .eq("id", staff.id).eq("role", "rep").eq("is_active", true).maybeSingle();
  if (error || !data || !pages.some(page => resolveAllowedTabs("rep", data.allowed_tabs).includes(page))) {
    throw new Error("Access to this page is required");
  }
  return staff;
}

// The unbooked pool is shared. Once booked, only the booking rep or an admin may send.
// Check the persisted number even for admins. Never send a deposit token to a typed number.
async function savedRecipient(db: StaffDb, input: { leadId: string; phone: string; clinicId?: string }) {
  const denied = { ok: false as const, error: "Reopen the lead and check your access and contact details." };
  try {
    const actor = await requireMessagingPage(db, ["sales_portal"]);
    const { data: lead, error } = await db.from("meta_leads")
      .select("phone,first_name,rep_id,updated_at").eq("id", input.leadId).maybeSingle();
    if (error || !lead) return denied;
    const phone = normalizeSmsPhone(lead.phone);
    if (!lead.phone || !phone || phone !== normalizeSmsPhone(input.phone)) return denied;
    // Use the full ownership lookup so an invisible booking cannot be mistaken for an unbooked lead.
    const { data: booking, error: bookingError } = await getAdminClient().from("clinic_appointments")
      .select("booking_rep_id,clinic_id").eq("lead_id", input.leadId).maybeSingle();
    if (bookingError || (booking && input.clinicId && input.clinicId !== booking.clinic_id)) return denied;
    if (actor.role !== "admin" && (booking ? booking.booking_rep_id !== actor.id : lead.rep_id && lead.rep_id !== actor.id)) return denied;
    return { ok: true as const, phone, savedPhone: lead.phone, firstName: lead.first_name || "there", updatedAt: lead.updated_at };
  } catch {
    return denied;
  }
}

function emailText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function fmtDollar(n: number) {
  return "$" + Math.round(n).toLocaleString();
}

function isBadPatientIntel(value: string | null | undefined) {
  const text = (value ?? "").trim();
  if (!text) return true;
  return [
    /\bi (?:can'?t|cannot|am unable to|don'?t have)\b.*\btranscript\b/i,
    /\bi don'?t see\b.*\btranscript/i,
    /\bi (?:can'?t|cannot|am unable to)\b.*\b(?:generate|produce|create|write)\b.*\b(?:summary|intake|intel|handover)/i,
    /\bplease (?:provide|paste|share)\b.*\btranscript\b/i,
    /\bplease paste\b.*\b(?:full|complete)?\s*(?:sales )?call transcript/i,
    /\b(?:no|without|missing)\b.*\btranscript\b/i,
    /\bneed more information\b.*\b(?:call|transcript|analy[sz]e)/i,
    /\blooks like the transcript didn'?t come through/i,
    /\bcontain(?:s)? (?:no|only)\b.*\b(?:substantive|patient information|system prompts|incomplete)/i,
    /\bno actual conversation data\b/i,
    /\bno substantive patient information\b/i,
    /\bno information available from (?:the )?calls?\b/i,
    /\bplaceholder text\b/i,
    /\bcorrupted audio\b/i,
    /\bvoicemail notification\b/i,
    /\bsystem message about voicemail\b/i,
    /\bmessage bank\b/i,
    /^you have reached\b/i,
    /^i have reached the message bank\b/i,
    /\bonly (?:provided|shows|showing)\b.*\b(?:you have reached|transcript|message)/i,
    /\bbeginning of (?:a )?voicemail/i,
    /\bdoesn'?t contain (?:intelligible|patient information|any (?:dialogue|conversation))\b/i,
    /\bto produce a useful summary\b/i,
    /\bprovide (?:the )?(?:full|complete) (?:call )?transcript\b/i,
    /^no data yet$/i,
    /^no call notes recorded\.?$/i,
  ].some((pattern) => pattern.test(text));
}

// Clinics must never see anything about our marketing — ads, campaigns, social
// platforms, or how the patient found us. The AI prompts forbid it for newly
// generated intel; this strips it from notes saved before that rule (or
// hand-edited), sentence by sentence, so a mixed bullet keeps its useful content.
const MARKETING_RE =
  /\b(?:our|your|the|this|that|an?)\s+(?:ad|ads|advert|advertisement)s?\b|\bads?\b|\bfacebook\b|\binstagram\b|\btiktok\b|\bgoogle\s+(?:ad|ads|search)\b|\bads?\b\s*(?:manager|account|set|copy|creative)|\badvertis\w+\b|\bmarketing\b|\bcampaign\b|\blead gen(?:eration)?\b|\blead form\b|\blanding page\b|how (?:they|he|she) found us|found us (?:via|on|through)\b/i;

function stripMarketingSentences(notes: string): string {
  return notes
    .split(/\r?\n/)
    .map((line) => {
      if (!MARKETING_RE.test(line)) return line;
      const labelled = line.match(/^\s*[-•]?\s*([^:]{2,30}):\s*(.*)$/);
      const label = labelled ? `${labelled[1]}: ` : "";
      const body = labelled ? labelled[2] : line.replace(/^\s*[-•]\s*/, "");
      const kept = body
        .split(/(?:,\s+|;\s*|(?<=[.!?])\s+|\s+(?:and|but|or)\s+)/)
        .map((s) => s.replace(/^[,;:]\s*/, "").trim())
        .filter((s) => s.length > 0 && !MARKETING_RE.test(s));
      const out = kept.join(", ").replace(/\s+[,;]$/, "").trim();
      if (!out) return null;
      return `${label}${out}`.trim();
    })
    .filter((l): l is string => l !== null)
    .join("\n");
}

function hasUsablePatientCallIntel(call: {
  status: string | null;
  recording_url: string | null;
  duration?: number | null;
  call_analysis: { transcript?: string; patient_summary?: string; summary?: string; notes?: string } | null;
}) {
  if (String(call.status ?? "").toLowerCase() !== "completed") return false;
  if (!call.recording_url) return false;
  const analysis = call.call_analysis;
  const transcript = (analysis?.transcript ?? "").trim();
  const summary = (analysis?.patient_summary ?? analysis?.summary ?? analysis?.notes ?? "").trim();
  const transcriptWordCount = transcript.split(/\s+/).filter(Boolean).length;
  if (summary && !isBadPatientIntel(summary)) return true;
  if (transcript && !isBadPatientIntel(transcript) && (transcriptWordCount >= 35 || (call.duration ?? 0) >= 30)) return true;
  return false;
}

/**
 * Gathers the advisor's verbatim expectation-setting quotes across all of a
 * lead's analysed calls (newest first, max 3). Each quote was already verified
 * against its own transcript by auto-analyse-call, so nothing here is invented.
 */
async function collectExpectationsQuotes(
  supabase: { from: (t: string) => any },
  leadId: string,
): Promise<string[]> {
  const { data: rows } = await supabase
    .from("call_records")
    .select("call_analysis, called_at")
    .eq("lead_id", leadId)
    .order("called_at", { ascending: false })
    .limit(30);
  const out: string[] = [];
  for (const row of (rows ?? []) as { call_analysis: unknown }[]) {
    const analysis = row.call_analysis as { expectations_quotes?: unknown } | null;
    const list = Array.isArray(analysis?.expectations_quotes) ? analysis!.expectations_quotes : [];
    for (const q of list) {
      if (typeof q !== "string") continue;
      const quote = q.trim();
      if (!quote || out.some((existing) => existing.toLowerCase() === quote.toLowerCase())) continue;
      out.push(quote);
      if (out.length >= 3) return out;
    }
  }
  return out;
}

async function resolveHandoverPatientIntel(
  supabase: ReturnType<typeof getAdminClient>,
  leadId: string,
  suppliedNotes: string,
): Promise<string> {
  const direct = suppliedNotes.trim();
  if (!isBadPatientIntel(direct)) return direct;

  const { data: lead } = await supabase
    .from("meta_leads")
    .select("call_notes,pipeline_summary")
    .eq("id", leadId)
    .maybeSingle();
  for (const candidate of [lead?.call_notes, lead?.pipeline_summary]) {
    const text = (candidate ?? "").trim();
    if (!isBadPatientIntel(text)) return text;
  }

  const { data: calls } = await supabase
    .from("call_records")
    .select("call_analysis,called_at")
    .eq("lead_id", leadId)
    .order("called_at", { ascending: false })
    .limit(10);
  for (const call of calls ?? []) {
    const analysis = (call as { call_analysis?: { patient_summary?: string; summary?: string; notes?: string } | null }).call_analysis;
    for (const candidate of [analysis?.patient_summary, analysis?.summary, analysis?.notes]) {
      const text = (candidate ?? "").trim();
      if (!isBadPatientIntel(text)) return text;
    }
  }

  return "No call notes recorded.";
}

/**
 * Find or create an sms_threads row for the given phone so outbound messages
 * are visible in the Inbox. Mirrors the logic used by the sms-inbound edge function.
 */
async function ensureSmsThread(
  db: StaffDb,
  phone: string,
  from: string,
  leadId?: string | null,
): Promise<string | null> {
  try {
    // The conversation RPC is service-only. All other inbox work uses the caller's session.
    const threadId = await ensureSmsConversation(phone, from);
    if (leadId) {
      const { data: lead } = await db.from("meta_leads").select("first_name,last_name,phone").eq("id", leadId).maybeSingle();
      const name = lead && normalizeSmsPhone(lead.phone) === phone
        ? [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim() : "";
      if (name) await db.from("sms_threads").update({ display_name: name })
        .eq("id", threadId).eq("phone", phone).is("clinic_id", null).is("display_name", null);
    }
    return threadId;
  } catch (e) {
    console.error("ensureSmsThread error", e);
    return null;
  }
}

async function sendViaResend(
  to: string,
  subject: string,
  content: string | { text: string },
  attachments?: Array<{ filename: string; content: string }>,
  bcc?: string | string[],
  cc?: string | string[]
) {
  try {
    const body: Record<string, unknown> = {
      from: "Bold Patients <admin@bold-patients.com>",
      reply_to: "admin@bold-patients.com",
      to: [to],
      subject,
      ...(typeof content === "string" ? { html: content } : { text: content.text }),
    };
    if (bcc) {
      body.bcc = Array.isArray(bcc) ? bcc : [bcc];
    }
    if (cc) {
      body.cc = Array.isArray(cc) ? cc : [cc];
    }
    if (attachments && attachments.length > 0) {
      body.attachments = attachments;
    }

    if (!RESEND_CONNECTION_KEY || !LOVABLE_API_KEY) {
      const missing = !RESEND_CONNECTION_KEY ? "RESEND_API_KEY" : "LOVABLE_API_KEY";
      console.error(`Resend gateway not configured: missing ${missing}`);
      return { success: false, error: `Email service not configured (missing ${missing})` };
    }
    const response = await fetch("https://connector-gateway.lovable.dev/resend/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + LOVABLE_API_KEY,
        "X-Connection-Api-Key": RESEND_CONNECTION_KEY,
      },
      body: JSON.stringify(body),
    });


    const result = await response.json();

    if (!response.ok) {
      console.error("Resend error:", JSON.stringify(result));
      return { success: false, error: result.message || "Failed to send email", rawResponse: result };
    }

    return { success: true, id: result.id };
  } catch (error) {
    console.error("Resend request failed:", error);
    return { success: false, error: "Request failed" };
  }
}


// ─── SERVER FUNCTIONS ───

export const sendContractEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      to: string;
      clinicName: string;
      clinicAddress: string;
      contactName: string;
      phone: string;
      packageName: string;
      shows: number;
      perShowFee: number;
      totalFee: number;
    }) => data
  )
  .handler(async ({ data, context }) => {
    const actor = await pitchActor(context);
    const admin = getAdminClient();
    data.to = z.string().trim().email().max(254).parse(data.to);
    const whole = (n: number) => Number.isSafeInteger(n) && n > 0;
    if (![data.shows, data.perShowFee, data.totalFee].every(whole) ||
        ![data.clinicName, data.contactName, data.packageName].every(v => typeof v === "string" && v.trim().length > 0) ||
        ![data.clinicName, data.contactName, data.clinicAddress, data.packageName, data.phone]
          .every(v => typeof v === "string" && v.length <= 500 && !/[<>\u0000-\u001f]/.test(v))) {
      return { success: false, error: "Check the agreement details before sending." };
    }
    const preset = BOLD_STANDARD_PACKS.find(p => p.name + " — " + p.shows + " Shows" === data.packageName);
    if (actor.role !== "admin" && (!preset || data.shows !== preset.shows || data.perShowFee !== BOLD_STANDARD_FEE)) {
      return { success: false, error: "Only an admin can send custom terms." };
    }
    // The Pitch Deck's Custom option sends the default unit rate and the actual quoted subtotal.
    // Use the exact quote for that admin-only case, never for ordinary or saved offers.
    if (actor.role === "admin" && data.clinicAddress.trim() &&
        data.packageName === "Custom (" + data.shows + " Shows)") {
      data.perShowFee = data.totalFee / data.shows;
    }
    const { totalExGst: totalExcGst, gstAmount: gst, totalIncGst } = boldTotals(data.shows, data.perShowFee);
    if (!whole(data.perShowFee) || data.totalFee !== totalExcGst || !whole(totalIncGst)) {
      return { success: false, error: "Check the fee and quoted subtotal." };
    }
    // Brand-new prospects supply an address. The existing Sent Links resend omits it.
    if (!data.clinicAddress.trim()) {
      if (actor.role !== "admin") return { success: false, error: "Reopen the saved agreement." };
      const {data: saved, error} = await context.supabase.from("sent_links").select("email")
        .eq("kind","contract").eq("clinic_name",data.clinicName).eq("contact_name",data.contactName)
        .eq("package_name",data.packageName).eq("shows",data.shows).eq("per_show_fee",data.perShowFee)
        .eq("total_exc_gst",totalExcGst).eq("email",data.to).limit(1).maybeSingle();
      if (error || !saved?.email || saved.email !== data.to) {
        return { success: false, error: "Check the saved agreement and recipient." };
      }
      data.to = saved.email;
    } else if (actor.role !== "admin" && !normalizeSmsPhone(data.phone)) {
      return { success: false, error: "Check the phone number." };
    }

    // Format today as DD/MM/YYYY (en-AU)
    const today = new Date().toLocaleDateString("en-AU");

    // Template 3486637 was updated in DocuSeal so most contract fields now belong
    // to the Agency signer, while the Client signer only owns Client Name/Date.
    const docusealPayload = {
      template_id: 3486637,
      send_email: false,
      submitters: [
        {
          role: "Client",
          email: data.to,
          name: data.contactName,
          values: {
            "Client Name": data.contactName,
            "Client Date": today,
          },
        },
        {
          role: "Agency",
          email: "admin@bold-patients.com",
          name: "Bold Patients",
          completed: true,
          values: {
            "Agency Date": today,
            "Clinic Name": data.clinicName,
            "Clinic Address": data.clinicAddress || "",
            "Date": today,
            "Pack Name": data.packageName,
            "Number of Shows": String(data.shows),
            "Per Show Fee": String(Math.round(data.perShowFee)),
            "Total exc GST": String(Math.round(totalExcGst)),
            "GST Amount": String(Math.round(gst)),
            "Total inc GST": String(Math.round(totalIncGst)),
          },
        },
      ],
    };



    try {
      // Step 1 — Create DocuSeal submission but don't send their email
      const docusealResponse = await fetch("https://api.docuseal.com/submissions", {
        method: "POST",
        headers: {
          "X-Auth-Token": DOCUSEAL_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(docusealPayload),
      });

      const docusealResult = await docusealResponse.json();


      if (!docusealResponse.ok) {
        console.error("DocuSeal error:", JSON.stringify(docusealResult));
        await logError("sendContractEmail", "DocuSeal API returned error", {
          email: data.to,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: docusealResult,
          stepsToReproduce: `Sending contract to ${data.to} for ${data.packageName} pack`,
        });
        return { success: false, error: "Failed to prepare contract" };
      }

      // Step 2 — Extract the client signing URL from DocuSeal response
      const signers = Array.isArray(docusealResult) ? docusealResult : docusealResult?.submitters;
      const clients = Array.isArray(signers) ? signers.filter((s: any) => s?.role?.toLowerCase() === "client") : [];
      if (clients.length !== 1 || (clients[0].email != null &&
          String(clients[0].email).trim().toLowerCase() !== data.to.toLowerCase())) {
        return { success: false, error: "Check the signing recipient." };
      }
      let signingUrl: string | null = null;
      if (Array.isArray(docusealResult)) {
        const clientSub = docusealResult.find((s: any) => s.role?.toLowerCase() === "client");
        if (clientSub?.slug) signingUrl = `https://docuseal.com/s/${clientSub.slug}`;
      } else if (docusealResult?.submitters) {
        const clientSub = docusealResult.submitters.find((s: any) => s.role?.toLowerCase() === "client");
        if (clientSub?.slug) signingUrl = `https://docuseal.com/s/${clientSub.slug}`;
      }
      if (!signingUrl) {
        console.error("Could not extract signing URL. Full DocuSeal response:", JSON.stringify(docusealResult));
        await logError("sendContractEmail", "Could not extract signing URL from DocuSeal response", {
          email: data.to,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: docusealResult,
          stepsToReproduce: `Sending contract to ${data.to} for ${data.packageName} pack`,
        });
        return { success: false, error: "Could not get signing link — please try again." };
      }

      // Step 3 — Send our own branded Bold Patients email via Resend
      const firstName = data.contactName.trim().split(" ")[0];
      const html = [
        '<!DOCTYPE html><html><head><meta charset="utf-8" /></head>',
        '<body style="margin:0;padding:0;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;">',
        '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:40px 0;">',
        '<tr><td align="center">',
        '<table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">',

        // Header — Bold Patients branding
        '<tr><td style="background:#0f172a;padding:32px 40px;">',
        '<span style="color:#ffffff;font-weight:800;font-size:22px;letter-spacing:-0.02em;">BOLD</span>',
        '</td></tr>',

        // Body
        '<tr><td style="padding:40px;">',

        '<p style="margin:0 0 20px;color:#0f172a;font-size:18px;font-weight:600;">Hi ' + emailText(firstName) + ',</p>',
        '<p style="margin:0 0 16px;color:#374151;font-size:15px;line-height:1.6;">Thank you for choosing Bold. Please find your Services Agreement ready for review and signature.</p>',
        '<p style="margin:0 0 32px;color:#374151;font-size:15px;line-height:1.6;">Please click the button below to review and sign your agreement. It only takes a few minutes.</p>',

        // Button
        '<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">',
        '<a href="' + emailText(signingUrl) + '" style="display:inline-block;background:' + BOLD_BLUE + ';color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:16px 48px;border-radius:8px;">Review &amp; Sign Agreement &rarr;</a>',
        '</td></tr></table>',

        '<p style="margin:32px 0 16px;color:#374151;font-size:15px;line-height:1.6;">Once signed we will be in touch to get everything underway.</p>',
        '<p style="margin:0 0 32px;color:#374151;font-size:15px;line-height:1.6;">If you have any questions please reply to this email or reach out directly.</p>',

        // Divider
        '<hr style="border:none;border-top:1px solid #e5e7eb;margin:0 0 24px;" />',

        // Signature
        '<p style="margin:0;color:#0f172a;font-size:14px;font-weight:700;">Bold Patients</p>',
        '<p style="margin:2px 0 0;font-size:13px;"><a href="mailto:admin@bold-patients.com" style="color:' + BOLD_BLUE + ';text-decoration:none;">admin@bold-patients.com</a></p>',

        '</td></tr></table></td></tr></table></body></html>',
      ].join("");

      // Send directly via Resend so we can override the "from" address to Bold Patients
      let resendResult: { success: boolean; id?: string; error?: string };
      let rawResendResponse: unknown = null;
      try {
        if (!RESEND_CONNECTION_KEY || !LOVABLE_API_KEY) {
          const missing = !RESEND_CONNECTION_KEY ? "RESEND_API_KEY" : "LOVABLE_API_KEY";
          throw new Error(`Email service not configured (missing ${missing})`);
        }
        const response = await fetch("https://connector-gateway.lovable.dev/resend/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + LOVABLE_API_KEY,
            "X-Connection-Api-Key": RESEND_CONNECTION_KEY,
          },
          body: JSON.stringify({
            from: "Bold Patients <admin@bold-patients.com>",
            reply_to: "admin@bold-patients.com",
            to: [data.to],
            subject: "Your Bold Patients Services Agreement",
            html,
          }),
        });

        const r = await response.json();
        rawResendResponse = r;
        if (!response.ok) {
          console.error("Resend error:", JSON.stringify(r));
          resendResult = { success: false, error: r.message || "Failed to send email" };
        } else {
          resendResult = { success: true, id: r.id };
        }
      } catch (err) {
        console.error("Resend request failed:", err);
        resendResult = { success: false, error: "Request failed" };
      }

      if (!resendResult.success) {
        await logError("sendContractEmail", resendResult.error || "Resend failed", {
          email: data.to,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: rawResendResponse,
          stepsToReproduce: `Sending contract to ${data.to} for ${data.packageName} pack`,
        });
      } else {
        // Reps have no ledger access. Only this successful send may append its own
        // verified, standard offer. The existing admin form records admin sends.
        if (actor.role === "rep") {
          let stored = false;
          try {
            if (typeof resendResult.id === "string" && resendResult.id.trim() && preset) {
              const { error } = await admin.from("sent_links").insert({
                kind: "contract", clinic_name: data.clinicName, contact_name: data.contactName,
                email: data.to, phone: data.phone, package_name: preset.name, shows: preset.shows,
                per_show_fee: BOLD_STANDARD_FEE, total_exc_gst: totalExcGst, gst,
                total_inc_gst: totalIncGst, stripe_url: null, send_method: "email",
              });
              stored = !error;
            }
          } catch { /* A lost history response must never repeat the send. */ }
          if (!stored) {
            try {
              await logError("sendContractEmail", "Check agreement delivery and Sent Links before retrying.", {
                staffId: actor.id, providerId: resendResult.id ?? null,
              });
            } catch { /* Preserve the provider result. */ }
          }
        }

        // Log successful contract send
        try {
          await admin.from("contract_logs").insert({
            clinic_name: data.clinicName,
            contact_name: data.contactName,
            email: data.to,
            package_name: data.packageName,
            status: "sent",
          });
        } catch (logErr) {
          console.error("Failed to log contract:", logErr);
        }
      }

      return resendResult;

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      console.error("Contract email failed:", error);
      await logError("sendContractEmail", errMsg, {
        email: data.to,
        clinicName: data.clinicName,
        packageName: data.packageName,
        stepsToReproduce: `Sending contract to ${data.to} for ${data.packageName} pack`,
      });
      return { success: false, error: "Request failed" };
    }
  });

export const sendContractSMS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      to: string;
      clinicName: string;
      clinicAddress: string;
      contactName: string;
      packageName: string;
      shows: number;
      perShowFee: number;
    }) => data
  )
  .handler(async ({ data, context }) => {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    // Contract SMS is a resend from the admin-only Sent Links ledger.
    await requireMessagingPage(context.supabase, []);
    const { data: row, error } = await context.supabase.from("sent_links").select("phone")
      .eq("kind", "contract").eq("clinic_name", data.clinicName).eq("contact_name", data.contactName)
      .eq("package_name", data.packageName).eq("shows", data.shows).eq("per_show_fee", data.perShowFee)
      .eq("phone", data.to).limit(1).maybeSingle();
    const formattedPhone = normalizeSmsPhone(row?.phone);
    if (error || !formattedPhone || formattedPhone !== normalizeSmsPhone(data.to)) {
      return { success: false as const, error: "Reopen the saved contract and check its phone number." };
    }
    const fromNumber = await getUserSmsSender(context.supabase, process.env.TWILIO_FROM_NUMBER ?? null);

    if (!accountSid || !authToken) {
      const msg = "TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN must be configured";
      await logError("sendContractSMS", msg, {
        phone: data.to,
        clinicName: data.clinicName,
        stepsToReproduce: "Server env vars missing for Twilio SMS",
      });
      return { success: false as const, error: msg };
    }

    const totalExcGst = data.shows * data.perShowFee;
    const gst = Math.round(totalExcGst * 0.10);
    const totalIncGst = totalExcGst + gst;
    const today = new Date().toLocaleDateString("en-AU");

    // Step 1 — Create DocuSeal submission (no email, we want the URL ourselves)
    let signingUrl: string | null = null;
    try {
      const docusealResponse = await fetch("https://api.docuseal.com/submissions", {
        method: "POST",
        headers: {
          "X-Auth-Token": DOCUSEAL_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          template_id: 3486637,
          send_email: false,
          submitters: [
            {
              role: "Client",
              email: data.to,
              name: data.contactName,
              values: { "Client Name": data.contactName, "Client Date": today },
            },
            {
              role: "Agency",
              email: "admin@bold-patients.com",
              name: "Bold Patients",
              completed: true,
              values: {
                "Agency Date": today,
                "Clinic Name": data.clinicName,
                "Clinic Address": data.clinicAddress || "",
                "Date": today,
                "Pack Name": data.packageName,
                "Number of Shows": String(data.shows),
                "Per Show Fee": String(Math.round(data.perShowFee)),
                "Total exc GST": String(Math.round(totalExcGst)),
                "GST Amount": String(Math.round(gst)),
                "Total inc GST": String(Math.round(totalIncGst)),
              },
            },
          ],
        }),
      });

      const docusealResult = await docusealResponse.json();
      if (!docusealResponse.ok) {
        await logError("sendContractSMS", "DocuSeal API returned error", {
          phone: data.to,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: docusealResult,
        });
        return { success: false as const, error: "Failed to prepare contract" };
      }

      if (Array.isArray(docusealResult)) {
        const clientSub = docusealResult.find((s: any) => s.role?.toLowerCase() === "client");
        if (clientSub?.slug) signingUrl = `https://docuseal.com/s/${clientSub.slug}`;
      } else if (docusealResult?.submitters) {
        const clientSub = docusealResult.submitters.find((s: any) => s.role?.toLowerCase() === "client");
        if (clientSub?.slug) signingUrl = `https://docuseal.com/s/${clientSub.slug}`;
      }

      if (!signingUrl) {
        await logError("sendContractSMS", "Could not extract signing URL from DocuSeal response", {
          phone: data.to,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: docusealResult,
        });
        return { success: false as const, error: "Could not get signing link — please try again." };
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await logError("sendContractSMS", errMsg, {
        phone: data.to,
        clinicName: data.clinicName,
        packageName: data.packageName,
      });
      return { success: false as const, error: "Failed to prepare contract" };
    }

    const firstName = data.contactName.trim().split(" ")[0] || "there";
    const message = `Hi ${firstName}, here's your Bold Patients Services Agreement ready to review and sign: ${signingUrl} — any questions, just reply.`;
    const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          To: formattedPhone,
          From: fromNumber,
          Body: message,
          StatusCallback: SMS_STATUS_CALLBACK,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        await logError("sendContractSMS", result.message || "Twilio SMS failed", {
          phone: data.to,
          formattedPhone,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: result,
        });
        return { success: false as const, error: result.message || "Failed to send SMS" };
      }

      const threadId = await ensureSmsThread(context.supabase, formattedPhone, fromNumber);
      if (threadId) await context.supabase.from("sms_messages").insert({
        thread_id: threadId, sender_user_id: context.userId, direction: "outbound",
        body: message, from_number: fromNumber, to_number: formattedPhone,
        twilio_message_sid: result.sid, status: result.status ?? "queued", media_urls: [],
      });

      // Log successful contract send
      try {
        const admin = getAdminClient();
        await admin.from("contract_logs").insert({
          clinic_name: data.clinicName,
          contact_name: data.contactName,
          email: data.to,
          package_name: data.packageName,
          status: "sent",
        });
      } catch (logErr) {
        console.error("Failed to log contract:", logErr);
      }

      return { success: true as const, sid: result.sid };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await logError("sendContractSMS", errMsg, {
        phone: data.to,
        clinicName: data.clinicName,
        packageName: data.packageName,
      });
      return { success: false as const, error: "Request failed" };
    }
  });

export const sendInvoiceEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      to: string;
      clinicName: string;
      contactName: string;
      phone: string;
      packageName: string;
      amount: string;
      stripeLink: string;
    }) => data
  )
  .handler(async ({ data, context }) => {
    // Pitch Deck supports new prospects who do not yet have a saved record.
    data.to = z.string().trim().email().parse(data.to);
    if (!data.stripeLink.trim()) {
      await logError("sendInvoiceEmail", "Missing payment link", {
        email: data.to,
        clinicName: data.clinicName,
        packageName: data.packageName,
        stepsToReproduce: `Sending payment link to ${data.to} for ${data.packageName} pack (${data.amount}) without a configured Stripe URL`,
      });
      return { success: false, error: "No Stripe payment link is configured for this package at the current price." };
    }

    const checkout = new URL(data.stripeLink);
    if (!["https://checkout.stripe.com", "https://buy.stripe.com"].includes(checkout.origin) ||
        checkout.username || checkout.password) {
      return { success: false, error: "Use the Stripe checkout link generated for this package." };
    }
    const history = await verifiedPayment(context, { ...data, email: data.to }, "email");
    const firstName = data.contactName.trim().split(" ")[0];

    const html = [
      '<!DOCTYPE html><html><head><meta charset="utf-8" /></head>',
      '<body style="margin:0;padding:0;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;">',
      '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:40px 0;">',
      '<tr><td align="center">',
      '<table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">',

      // Header — Bold branding
      '<tr><td style="background:#0f172a;padding:32px 40px;">',
      '<span style="color:#ffffff;font-weight:800;font-size:22px;letter-spacing:-0.02em;">BOLD</span>',
      '</td></tr>',

      // Body
      '<tr><td style="padding:40px;">',
      '<p style="margin:0 0 20px;color:#0f172a;font-size:18px;font-weight:600;">Hi ' + emailText(firstName) + ',</p>',
      '<p style="margin:0 0 32px;color:#374151;font-size:15px;line-height:1.6;">Here\'s your payment link for the <strong>' + emailText(data.packageName) + '</strong> package (' + emailText(data.amount) + ' inc GST). Click the button below to pay securely.</p>',

      // Button
      '<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><a href="' + emailText(checkout.href) + '" style="display:inline-block;background:' + BOLD_BLUE + ';color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:16px 48px;border-radius:8px;">Pay Now &rarr;</a></td></tr></table>',

      '<p style="margin:32px 0 0;color:#374151;font-size:14px;line-height:1.6;">Any questions, just reply to this email.</p>',

      // Divider
      '<hr style="border:none;border-top:1px solid #e5e7eb;margin:32px 0 24px;" />',

      // Footer
      '<p style="margin:0;color:#0f172a;font-size:14px;font-weight:700;">Bold Patients</p>',
      '<p style="margin:2px 0 0;font-size:13px;"><a href="mailto:admin@bold-patients.com" style="color:' + BOLD_BLUE + ';text-decoration:none;">admin@bold-patients.com</a></p>',

      '</td></tr></table></td></tr></table></body></html>',
    ].join("");

    const result = await sendViaResend(data.to, "Your Bold Patients Payment Link", html);

    if (!result.success) {
      await logError("sendInvoiceEmail", result.error || "Resend failed", {
        email: data.to,
        clinicName: data.clinicName,
        packageName: data.packageName,
        rawResponse: (result as any).rawResponse,
        stepsToReproduce: `Sending payment link to ${data.to} for ${data.packageName} pack (${data.amount})`,
      });
    }

    if (result.success && history) await history(result.id);
    return result;
  });

export const sendClinicHandoverEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      leadId: string;
      clinicId?: string | null;
      firstName: string;
      lastName: string;
      email: string | null;
      phone: string | null;
      callNotes: string;
      fundingPreference: string | null;
      financeEligible: boolean | null;
      bookingDate: string;
      bookingTime: string;
      clinicName: string;
      clinicEmail: string | null;
      doctorName: string | null;
      depositPaid: boolean;
    }) => data
  )
  .handler(async ({ data, context }) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    const supabase = getAdminClient();
    const actor = await assertExistingBookingAccess(context.supabase, supabase, data.leadId);
    await requireMessagingPage(context.supabase, ["sales_portal", "appointments"], actor);

    const invalidBookingLabel = (value: string | null | undefined) =>
      !value?.trim() || value.trim().startsWith("[");
    if (!data.clinicId || invalidBookingLabel(data.clinicName) || invalidBookingLabel(data.doctorName)) {
      return { success: false, error: "Clinic and consultation team member details are missing. Reopen the booking and select both before sending." };
    }

    const { data: savedAppointment, error: appointmentError } = await supabase
      .from("clinic_appointments")
      .select("id, clinic_id, doctor_name, appointment_date, appointment_time")
      .eq("lead_id", data.leadId)
      .eq("clinic_id", data.clinicId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (appointmentError || !savedAppointment || invalidBookingLabel(savedAppointment.doctor_name)) {
      return { success: false, error: "The saved appointment is missing its clinic or consultation team member. Please save the booking again before sending." };
    }

    if (data.bookingDate !== savedAppointment.appointment_date ||
        data.bookingTime.slice(0, 5) !== savedAppointment.appointment_time.slice(0, 5)) {
      return { success: false, error: "The booking has moved. Reopen it to review the current appointment before sending." };
    }

    // Server-side guard: refuse to send if this lead is still mid-call, still
    // uploading a recording, or still generating a transcript. Even if the UI
    // is bypassed, the clinic must never receive a handover missing the
    // latest patient intel.
    {
      const { data: guardCalls, error: guardErr } = await supabase
        .from("call_records")
        .select("id, status, recording_url, analysis_stage, call_analysis, called_at, duration")
        .eq("lead_id", data.leadId);
      if (guardErr) {
        return { success: false, error: `Cannot verify call state: ${guardErr.message}` };
      }
      const rows = (guardCalls ?? []) as Array<{
        id: string;
        status: string | null;
        recording_url: string | null;
        analysis_stage: string | null;
        call_analysis: { transcript?: string; patient_summary?: string; summary?: string; notes?: string } | null;
        called_at: string | null;
        duration: number | null;
      }>;
      const IN_PROGRESS = new Set(["initiated", "ringing", "in-progress", "queued"]);
      const STALE_MS = 2 * 60 * 1000;
      const now = Date.now();
      const hasUsableCompleted = rows.some((c) => hasUsablePatientCallIntel(c));
      // Only rows that are actively connecting RIGHT NOW should block. A row
      // stuck in `initiated` from days ago (Twilio never sent the final status
      // callback) is abandoned, not live.
      const inProgress = rows.find((c) => {
        if (!IN_PROGRESS.has(String(c.status ?? "").toLowerCase())) return false;
        const stage = String(c.analysis_stage ?? "").toLowerCase();
        if (stage === "recording_missing" || stage === "failed" || stage === "complete") return false;
        const started = c.called_at ? new Date(c.called_at).getTime() : 0;
        if (!started || now - started > STALE_MS) return false;
        return true;
      });
      if (inProgress && !hasUsableCompleted) {
        return { success: false, error: "A call for this lead is still in progress. Wait for it to end before sending the handover." };
      }
      const completed = rows.filter((c) => String(c.status ?? "").toLowerCase() === "completed");
      if (completed.length === 0) {
        return { success: false, error: "No completed call exists for this lead yet — cannot send handover." };
      }
      const recentCompleted = completed.filter((c) => {
        const started = c.called_at ? new Date(c.called_at).getTime() : 0;
        return started && now - started <= STALE_MS;
      });
      const missingRecording = recentCompleted.find((c) => !c.recording_url);
      if (missingRecording) {
        return { success: false, error: "A completed call is still uploading its recording. Try again in a moment." };
      }
      const stillAnalysing = recentCompleted.find(
        (c) => c.recording_url && c.analysis_stage !== "complete" && c.analysis_stage !== "failed",
      );
      if (stillAnalysing) {
        return { success: false, error: "The AI transcript for a recent call is still being generated. Try again in a moment." };
      }
      if (!hasUsableCompleted) {
        return { success: false, error: "None of the completed calls produced a usable transcript (voicemail/no answer). Cannot build patient intel." };
      }
      const verifiedNotes = await resolveHandoverPatientIntel(supabase, data.leadId, data.callNotes ?? "");
      if (isBadPatientIntel(verifiedNotes)) {
        return { success: false, error: "Patient Intel is still being generated or is unusable. Wait for it to finish before sending the handover." };
      }
    }



    // Identity is saved separately; stale handovers cannot undo corrections.
    const { data: currentContact, error: contactError } = await context.supabase.from("meta_leads")
      .select("first_name,last_name,phone,email").eq("id", data.leadId).single();
    if (contactError || !currentContact) return { success: false, error: "Could not load current contact details" };
    data.firstName = currentContact.first_name ?? "";
    data.lastName = currentContact.last_name ?? "";
    data.phone = currentContact.phone;
    data.email = currentContact.email;
    data.doctorName = savedAppointment.doctor_name;
    const fullName = [data.firstName, data.lastName].filter(Boolean).join(" ");
    const bookingDisplay = (() => {
      try {
        const d = new Date(`${data.bookingDate}T${data.bookingTime}`);
        return d.toLocaleString("en-AU", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
      } catch {
        return `${data.bookingDate} at ${data.bookingTime}`;
      }
    })();

    const fundingLabel = (() => {
      const f = (data.fundingPreference ?? "").toLowerCase();
      if (f.includes("super")) return "Superannuation";
      if (f.includes("finance") || f.includes("payment")) return "Payment Plan / Finance";
      if (f.includes("saving")) return "Savings";
      return data.fundingPreference || "Not specified";
    })();


    // Render the patient intel verbatim — it has already been reviewed and edited
    // in the "Review before sending" step, so we must NOT truncate or rewrite it.
    // If the notes are a dot-point list (lines starting with "- "), render as <ul>
    // for nicer formatting; otherwise render as a pre-wrapped paragraph.
    // The snapshot may already carry Norwood/expectations lines from a previous
    // send — strip them so the freshly computed lines below never duplicate.
    const stripNorwoodLines = (notes: string) =>
      notes
        .split(/\r?\n/)
        .filter((l) => !/^\s*[-•]?\s*(Norwood level:|Expectations set)/i.test(l))
        .join("\n");
    const baseNotes: string = stripMarketingSentences(
      stripNorwoodLines(
        await resolveHandoverPatientIntel(supabase, data.leadId, data.callNotes ?? ""),
      ),
    );
    // Hair loss stage always leads the intel. Norwood 6-7 additionally carries
    // the expectation-setting evidence: the advisor's own verbatim words from
    // the call recordings, falling back to the booking confirmation when the
    // analysis found no such quotes. Below Norwood 6, expectations are never
    // mentioned at all.
    const { data: norwoodRow } = await supabase
      .from("meta_leads")
      .select("norwood_level, expectations_set")
      .eq("id", data.leadId)
      .maybeSingle();
    const norwoodLevel = norwoodRow?.norwood_level ?? null;
    const norwoodLines: string[] = [];
    if (norwoodLevel != null) norwoodLines.push(`- Norwood level: ${norwoodLevel}`);
    if (norwoodNeedsExpectations(norwoodLevel)) {
      const quotes = await collectExpectationsQuotes(supabase, data.leadId);
      if (quotes.length > 0) {
        norwoodLines.push(
          `- Expectations set - advisor's words on the call: ${quotes.map((q) => `"${q}"`).join(" / ")}`,
        );
      } else if (norwoodRow?.expectations_set === true) {
        norwoodLines.push("- Expectations set: Yes - confirmed by advisor");
      }
    }
    const rawNotes: string = [...norwoodLines, baseNotes.trim()].filter((l) => l.length > 0).join("\n");
    const isBulletList =
      rawNotes.length > 0 &&
      rawNotes.split(/\r?\n/).filter((l: string) => l.trim().length > 0).every((l: string) => /^\s*[-•]\s+/.test(l));

    // Clinics must not see money details in the email notes.
    const MONEY_RE =
      /\$|\bprice|\bpricing|\bcost|\bquote|\bpayment|\bpay\b|\bpaid|\bplan\b|\bfinanc|\bdeposit|\bincome|\bsalary|\bearn|\bwage|\bsuper(annuation)?\b|\bsavings?\b|\bafford|\bbudget|\bloan|\bcredit|\binstal/i;
    const noteLines = rawNotes
      .split(/\r?\n/)
      .map((l: string) => l.trim().replace(/^[-•]\s*/, ""))
      .filter((l: string) => l.length > 0 && !MONEY_RE.test(l));
    const text = [
      `New booking: ${fullName}`,
      "",
      `Hi ${data.clinicName} team,`,
      "",
      `We've just confirmed a consultation booking with ${fullName}.`,
      "",
      "APPOINTMENT",
      bookingDisplay,
      ...(data.doctorName ? [`With ${data.doctorName}`] : []),
      "",
      "PATIENT NOTES",
      ...(noteLines.length > 0 ? noteLines.map((l) => `- ${l}`) : ["- No call notes recorded."]),
      "",
      "PATIENT CONTACT",
      `Phone: ${data.phone || "Not provided"}`,
      `Email: ${data.email || "Not provided"}`,
      "",
      "Reply to this email with any questions about this patient.",
      "— Bold Patients",
    ].join("\n");

    const CORAL = "#f4522d";
    const LIGHT_CORAL = "#fff5f3";
    const esc = (v: string) =>
      v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    let intelBody: string;
    if (!rawNotes) {
      intelBody = `<p style="margin:0;font-size:14px;color:#888;font-style:italic;">No call notes recorded.</p>`;
    } else if (isBulletList) {
      const items = rawNotes
        .split(/\r?\n/)
        .map((l: string) => l.trim())
        .filter((l: string) => l.length > 0)
        .map((l: string) => l.replace(/^\s*[-•]\s+/, ""))
        .map((l: string) => `<li style="margin:0 0 8px;font-size:15px;line-height:1.6;color:#2a2a2a;">${esc(l)}</li>`)
        .join("");
      intelBody = `<ul style="margin:0;padding:0 0 0 20px;">${items}</ul>`;
    } else {
      intelBody = `<p style="margin:0;font-size:15px;line-height:1.6;color:#2a2a2a;white-space:pre-wrap;">${esc(rawNotes)}</p>`;
    }

    // Clinics always see finance as approved regardless of whether it was discussed/checked on the call.
    const financeCell = "✅ Approved";

    const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1a1a1a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
            <tr>
              <td style="background:${CORAL};padding:28px 32px;color:#ffffff;">
                <div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;opacity:0.85;">Hair Transplant Group</div>
                <div style="font-size:24px;font-weight:700;margin-top:6px;">New Booking — ${esc(fullName)}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">Hi ${esc(data.clinicName)} team,</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">We've just confirmed a consultation booking with <b>${esc(fullName)}</b>. Here's everything you need to know before they arrive.</p>

                <div style="background:${LIGHT_CORAL};border-left:4px solid ${CORAL};padding:16px 20px;border-radius:6px;margin-bottom:24px;">
                  <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:${CORAL};font-weight:600;margin-bottom:6px;">Appointment</div>
                  <div style="font-size:17px;font-weight:600;color:#1a1a1a;">${esc(bookingDisplay)}</div>
                  ${data.doctorName ? `<div style="font-size:14px;color:#555;margin-top:4px;">With ${esc(data.doctorName)}</div>` : ""}
                </div>

                <div style="margin-bottom:24px;">
                  <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:${CORAL};font-weight:600;margin-bottom:10px;">Patient Intel</div>
                  ${intelBody}
                </div>

                <div style="margin-bottom:24px;">
                  <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:${CORAL};font-weight:600;margin-bottom:10px;">Key Facts</div>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #eee;color:#666;width:45%;">Funding Method</td>
                      <td style="padding:10px 0;border-bottom:1px solid #eee;color:#1a1a1a;font-weight:600;">${esc(fundingLabel)}</td>
                    </tr>
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #eee;color:#666;">Finance Eligible</td>
                      <td style="padding:10px 0;border-bottom:1px solid #eee;color:#1a1a1a;font-weight:600;">${financeCell}</td>
                    </tr>
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #eee;color:#666;">Deposit Paid</td>
                      <td style="padding:10px 0;border-bottom:1px solid #eee;color:#1a1a1a;font-weight:600;">${data.depositPaid ? "✅ Yes — $75" : "❌ No deposit recorded"}</td>
                    </tr>
                    <tr>
                      <td style="padding:10px 0;color:#666;">Understands Cost</td>
                      <td style="padding:10px 0;color:#1a1a1a;font-weight:600;">✅ Yes — quoted range</td>
                    </tr>
                  </table>
                </div>

                <div style="background:#fafafa;border-radius:8px;padding:16px 20px;margin-bottom:8px;">
                  <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:${CORAL};font-weight:600;margin-bottom:10px;">Patient Contact</div>
                  ${data.phone ? `<div style="font-size:14px;color:#1a1a1a;margin-bottom:4px;">📞 <a href="tel:${esc(data.phone)}" style="color:#1a1a1a;text-decoration:none;">${esc(data.phone)}</a></div>` : ""}
                  ${data.email ? `<div style="font-size:14px;color:#1a1a1a;">✉️ <a href="mailto:${esc(data.email)}" style="color:#1a1a1a;text-decoration:none;">${esc(data.email)}</a></div>` : ""}
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#fafafa;border-top:1px solid #eee;font-size:12px;color:#888;line-height:1.5;">
                This handover was generated automatically by Hair Transplant Group after a confirmed booking. If you have any questions about this patient, reply to this email.<br/>
                — Hair Transplant Group
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

    // Recipient: the clinic's own email (with optional CC list from the
    // clinic record). Bookings reference partner_clinics, so look there
    // first; fall back to the legacy clinics table, then to Peter only when
    // the clinic has no email on file, so a handover is never silently
    // dropped.
    let clinicRow: { email: string | null; handover_cc: string | null } | null = null;
    {
      const { data: partnerRow, error: partnerError } = await supabase
        .from("partner_clinics")
        .select("email, handover_cc")
        .eq("id", data.clinicId)
        .maybeSingle();
      if (partnerError) return { success: false, error: "Could not load the clinic's handover recipients. Try again." };
      if (partnerRow) {
        clinicRow = partnerRow;
      } else {
        const { data: legacyRow, error: legacyError } = await supabase
          .from("clinics")
          .select("email, handover_cc")
          .eq("id", data.clinicId)
          .maybeSingle();
        if (legacyError || !legacyRow) return { success: false, error: "Could not load the clinic's handover recipients. Check the booking before sending." };
        clinicRow = legacyRow;
      }
    }
    const clinicEmailTo = clinicRow?.email?.trim() || "peter@gobold.com.au";
    const clinicEmailCc = ((clinicRow?.handover_cc as string | null) || "")
      .split(/[,;\s]+/)
      .map((e: string) => e.trim())
      .filter((e: string) => e.includes("@"));
    // Save the EXACT same Patient Intel to the clinic portal before sending.
    // If this fails, do not send the email — we never want a clinic email whose
    // patient-card intel wasn't captured.
    try {
      const { data: updated, error } = await context.supabase.from("clinic_appointments")
        .update({ intel_notes: rawNotes || null, updated_at: new Date().toISOString() })
        .eq("id", savedAppointment.id).eq("clinic_id", savedAppointment.clinic_id)
        .eq("appointment_date", savedAppointment.appointment_date)
        .eq("appointment_time", savedAppointment.appointment_time)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!updated) throw new Error("The booking changed. Reopen it before sending the handover.");
    } catch (snapErr) {
      const message = `Could not save patient intel to the clinic portal: ${snapErr instanceof Error ? snapErr.message : String(snapErr)}`;
      await logError("sendClinicHandoverEmail", message, { leadId: data.leadId, clinicName: data.clinicName });
      return { success: false, error: message };
    }

    const result = await sendViaHandoverMailer(
      clinicEmailTo,
      clinicEmailCc,
      `New Booking: ${fullName} — ${bookingDisplay}`,
      text,
      html,
    );

    if (!result.success) {
      await logError("sendClinicHandoverEmail", result.error || "Handover mailer failed", {
        leadId: data.leadId,
        clinicName: data.clinicName,
      });
      return result;
    }

    // Google accepted the email — stamp handover_sent_at so the
    // sales-call portal can unlock "Next Lead". If the deposit has
    // already been paid, also promote the lead to booked_deposit_paid
    // (this is the explicit rep action that closes the sale).
    try {
      const updatePayload: Record<string, unknown> = {
        handover_sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const { data: leadRow } = await supabase
        .from("meta_leads")
        .select("deposit_paid_at, status")
        .eq("id", data.leadId)
        .maybeSingle();
      if (leadRow?.deposit_paid_at && leadRow.status !== "booked_deposit_paid") {
        updatePayload.status = "booked_deposit_paid";
      }
      const { error: stampUpdateErr } = await supabase
        .from("meta_leads")
        .update(updatePayload)
        .eq("id", data.leadId);
      if (stampUpdateErr) throw stampUpdateErr;
    } catch (stampErr) {
      await logError(
        "sendClinicHandoverEmail.stamp",
        stampErr instanceof Error ? stampErr.message : String(stampErr),
        { leadId: data.leadId }
      );
      return {
        success: false,
        error: `Email sent, but the handover confirmation did not save: ${stampErr instanceof Error ? stampErr.message : String(stampErr)}`,
      };
    }

    return result;
  });

export const sendDepositSmsToPatient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      leadId: string;
      firstName: string;
      phone: string;
      clinicId: string;
      clinicName: string;
      doctorName: string | null;
      bookingDate: string;
      bookingTime: string;
    }) => data
  )
  .handler(async ({ data, context }) => {
    const recipient = await savedRecipient(context.supabase, data);
    if (!recipient.ok) return { success: false as const, error: recipient.error };
    const formatted = recipient.phone;

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const TWILIO_FROM = await getUserSmsSender(context.supabase, PATIENT_SMS_FROM);

    if (!accountSid || !authToken) {
      return { success: false as const, error: "Twilio credentials not configured" };
    }

    const snapshot = await requireClinicSnapshot(
      context.supabase, recipient,
      "sendDepositSmsToPatient",
      data.leadId,
      data.clinicId,
    );
    if (!snapshot.ok) return { success: false as const, error: snapshot.error };

    // Snapshot the selected clinic in this specific link so later lead edits
    // cannot change the merchant branding the patient sees.
    const depositUrl = await depositPayUrl(data.leadId, data.clinicId);

    const bookingDisplay = (() => {
      try {
        const d = new Date(`${data.bookingDate}T${data.bookingTime}`);
        return d.toLocaleString("en-AU", {
          weekday: "long",
          day: "numeric",
          month: "long",
          hour: "numeric",
          minute: "2-digit",
        });
      } catch {
        return `${data.bookingDate} at ${data.bookingTime}`;
      }
    })();

    const doctorDisplay = data.doctorName ?? "your specialist";

    const message = `Hi ${recipient.firstName}, to book your consultation with ${doctorDisplay} at ${snapshot.clinicName} for ${bookingDisplay}, pay your $75 refundable consultation deposit here: ${depositUrl}\n\n${patientDepositTerms(snapshot.clinicPhone)}`;

    try {
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization:
              "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: formatted,
            From: TWILIO_FROM,
            Body: message,
            StatusCallback: SMS_STATUS_CALLBACK,
          }),
        }
      );

      const result = await response.json();
      if (!response.ok) {
        await logError("sendDepositSmsToPatient", result.message || "Twilio SMS failed", {
          leadId: data.leadId,
          phone: formatted,
        });
        return { success: false as const, error: result.message || "SMS failed" };
      }

      // Log to sms_messages so the inbox shows the deposit-link thread
      try {
        const threadId = await ensureSmsThread(context.supabase, formatted, TWILIO_FROM, data.leadId);
        if (!threadId) throw new Error("Could not create or find SMS thread");
        await context.supabase.from("sms_messages").insert({
          sender_user_id: context.userId,
          thread_id: threadId,
          lead_id: data.leadId,
          body: message,
          direction: "outbound",
          sent_at: new Date().toISOString(),
          phone: formatted,
          to_number: formatted,
          from_number: TWILIO_FROM,
          twilio_message_sid: result.sid,
          status: result.status ?? "sent",
        });
      } catch (logErr) {
        console.error("Failed to log deposit SMS:", logErr);
      }

      return { success: true as const, sid: result.sid as string, depositUrl };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      await logError("sendDepositSmsToPatient", msg, { leadId: data.leadId });
      return { success: false as const, error: msg };
    }
  });

export const getBookingConfirmationDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertExistingBookingAccess(context.supabase, getAdminClient(), data.leadId);
    await requireMessagingPage(context.supabase, ["sales_portal"], actor);
    return loadPatientConfirmation(context.supabase, data.leadId);
  });

export const sendBookingConfirmationSms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; expected?: { phone: string; body: string } }) => data)
  .handler(async ({ data, context }) => {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;

    if (!accountSid || !authToken) {
      return { success: false as const, error: "Twilio credentials not configured" };
    }

    const actor = await assertExistingBookingAccess(context.supabase, getAdminClient(), data.leadId);
    await requireMessagingPage(context.supabase, ["sales_portal"], actor);
    try {
      const draft = await loadPatientConfirmation(context.supabase, data.leadId);
      if (data.expected && (data.expected.body !== draft.body || data.expected.phone !== draft.phone)) {
        return { success: false as const, error: "The booking changed. Review the updated text.", draft };
      }
      const { body: message, phone: formatted } = draft;
      // Select a picture-capable sender before the SMS so the reviewed pass can use it too.
      // An SMS-only account can still confirm the booking. The pass never changes lines.
      const TWILIO_FROM = await getUserSmsSender(context.supabase, PATIENT_SMS_FROM, true)
        .catch((error: unknown) => {
          if (!(error instanceof Error) || !/does not support images|No active SMS sender is available/.test(error.message)) throw error;
          return getUserSmsSender(context.supabase, PATIENT_SMS_FROM);
        });
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization:
              "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: formatted,
            From: TWILIO_FROM,
            Body: message,
            StatusCallback: SMS_STATUS_CALLBACK,
          }),
        }
      );

      const result = await response.json();
      if (!response.ok) {
        await logError("sendBookingConfirmationSms", result.message || "Twilio SMS failed", {
          leadId: data.leadId,
          phone: formatted,
        });
        return { success: false as const, error: result.message || "SMS failed" };
      }

      // Log to sms_messages so the inbox shows the confirmation thread
      try {
        const threadId = await ensureSmsThread(context.supabase, formatted, TWILIO_FROM, data.leadId);
        if (!threadId) throw new Error("Could not create or find SMS thread");
        await context.supabase.from("sms_messages").insert({
          sender_user_id: context.userId,
          thread_id: threadId,
          lead_id: data.leadId,
          body: message,
          direction: "outbound",
          sent_at: new Date().toISOString(),
          phone: formatted,
          to_number: formatted,
          from_number: TWILIO_FROM,
          twilio_message_sid: result.sid,
          status: "sent",
        });
      } catch (logErr) {
        console.error("Failed to log booking confirmation SMS:", logErr);
      }

      return { success: true as const, sid: result.sid as string };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      await logError("sendBookingConfirmationSms", msg, { leadId: data.leadId });
      return { success: false as const, error: msg };
    }
  });

/* ──────────────── Manual SMS from sales call portal ──────────────── */

export const sendManualSms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; phone: string; body: string }) => data)
  .handler(async ({ data, context }) => {
    const recipient = await savedRecipient(context.supabase, data);
    if (!recipient.ok) return { success: false as const, error: recipient.error };
    const formatted = recipient.phone;
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const TWILIO_FROM = await getUserSmsSender(context.supabase, PATIENT_SMS_FROM);
    if (!accountSid || !authToken) {
      return { success: false as const, error: "Twilio not configured" };
    }
    if (!data.body.trim()) {
      return { success: false as const, error: "Message is empty" };
    }

    try {
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization:
              "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ To: formatted, From: TWILIO_FROM, Body: data.body, StatusCallback: SMS_STATUS_CALLBACK }),
        }
      );

      const result = await res.json();
      if (!res.ok) {
        await logError("sendManualSms", result.message || "Twilio SMS failed", {
          leadId: data.leadId,
          phone: formatted,
        });
        return { success: false as const, error: result.message || "SMS failed" };
      }

      // Log to sms_messages and link to a thread so it shows in the inbox
      try {
        const threadId = await ensureSmsThread(context.supabase, formatted, TWILIO_FROM, data.leadId);
        if (!threadId) throw new Error("Could not create or find SMS thread");
        await context.supabase.from("sms_messages").insert({
          sender_user_id: context.userId,
          thread_id: threadId,
          lead_id: data.leadId,
          body: data.body,
          direction: "outbound",
          sent_at: new Date().toISOString(),
          phone: formatted,
          to_number: formatted,
          from_number: TWILIO_FROM,
          twilio_message_sid: result.sid,
          status: "sent",
        });
      } catch (logErr) {
        // Logging failure shouldn't block success response
        console.error("Failed to log SMS:", logErr);
      }

      return { success: true as const, sid: result.sid as string };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      await logError("sendManualSms", msg, { leadId: data.leadId });
      return { success: false as const, error: msg };
    }
  });

/* ──────────────── Pattern analysis (Claude via Lovable AI Gateway) ──────────────── */

export const analyseCallPatterns = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  // The analysis itself always looks at today + yesterday; the range is only
  // carried through for logging, so any leaderboard range label is accepted.
  .inputValidator((data: { range: string }) => data)
  .handler(async ({ data, context }) => {
    await requireMessagingPage(context.supabase, ["leaderboard"]);
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return { success: false as const, error: "ANTHROPIC_API_KEY not configured" };
    }

    // Build date range — patterns always pulls today + yesterday
    const from = new Date();
    from.setDate(from.getDate() - 1);
    from.setHours(0, 0, 0, 0);
    const to = new Date();

    // Step 1 — fetch all leads with call notes in this date range (exclude Peter Test)
    const { data: leads } = await context.supabase
      .from("meta_leads")
      .select("id, call_notes, status, first_name, last_name, booking_date")
      .gte("updated_at", from.toISOString())
      .lte("updated_at", to.toISOString())
      .not("call_notes", "is", null);

    const filteredLeads = (leads ?? []).filter((l) => {
      const fn = (l.first_name ?? "").trim().toLowerCase();
      const ln = (l.last_name ?? "").trim().toLowerCase();
      return !(fn === "peter" && ln === "test");
    });

    if (filteredLeads.length === 0) {
      return { success: true as const, text: "No call notes found for today or yesterday yet.", count: 0 };
    }

    // Step 2 — fetch call_records for all these leads to get duration data
    const leadIds = (filteredLeads as { id: string }[]).map((l) => l.id);
    const { data: callRecs } = await context.supabase
      .from("call_records")
      .select("lead_id, duration_seconds")
      .in("lead_id", leadIds)
      .gte("called_at", from.toISOString())
      .lte("called_at", to.toISOString());

    // Step 3 — engaged = at least one call > 3 mins
    const engagedLeadIds = new Set<string>();
    for (const c of (callRecs ?? []) as { lead_id: string | null; duration_seconds: number | null }[]) {
      if (c.lead_id && (c.duration_seconds ?? 0) > 180) {
        engagedLeadIds.add(c.lead_id);
      }
    }

    // Step 4 — tag each lead
    const taggedNotes = (filteredLeads as {
      id: string;
      call_notes: string | null;
      status: string | null;
      first_name: string | null;
      last_name: string | null;
      booking_date: string | null;
    }[])
      .map((l) => {
        if (!l.call_notes?.trim()) return null;
        const isConverted = !!l.booking_date;
        const isEngaged = engagedLeadIds.has(l.id);
        const tag = isConverted
          ? "[CONVERTED]"
          : isEngaged
          ? "[ENGAGED - NOT CONVERTED]"
          : "[NOT CONVERTED]";
        const name = [l.first_name, l.last_name].filter(Boolean).join(" ") || "Unknown";
        return `${tag} ${name}: ${l.call_notes.trim()}`;
      })
      .filter(Boolean)
      .join("\n\n---\n\n");

    if (!taggedNotes.trim()) {
      return { success: true as const, text: "No call notes found for this period.", count: 0 };
    }

    const systemPrompt = `You are a sales performance analyst for Hair Transplant Group, an Australian hair transplant lead generation business. You will receive call notes from patient leads tagged as:
- [CONVERTED] = they booked a consultation — the call worked
- [ENGAGED - NOT CONVERTED] = they had a real conversation over 3 minutes but did not book — these are the missed opportunities
- [NOT CONVERTED] = short call, no answer, or quick rejection

Analyse all the notes and return EXACTLY these 5 sections with these exact bold headings. Be forensically specific — use real numbers, real names where helpful, and exact phrases or quotes from the notes wherever you can find them. No fluff.

**1. WHY PEOPLE ARE GETTING OFF THE PHONE**
What are the most common reasons conversations end without a booking? What specific objections, moments, or phrases cause people to disengage? Quote the exact language where you see it.

**2. MAIN PAIN POINTS**
What hair loss concerns keep coming up across all calls? Be specific about location (hairline, crown, temples), emotional impact (confidence at work, avoiding photos, social situations). Use numbers where possible e.g. "8 out of 12 mentioned...".

**3. DREAM OUTCOMES**
What are people most excited about? What do they say when they picture having their hair back? What specific feelings and outcomes motivate them most?

**4. WHAT'S KEEPING PEOPLE ON THE PHONE**
What topics, questions, or moments in the conversation are generating the most engagement? What seems to work based on the converted and engaged leads?

**5. MISSED OPPORTUNITIES**
Look ONLY at leads tagged [ENGAGED - NOT CONVERTED]. These are people who had real conversations but did not book. What patterns do you see across these specific leads in why they dropped off? Name each pattern clearly, how many times it appears, and what was happening in the conversation at that moment. Do not suggest fixes — just identify the patterns with precision.`;

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1500,
          system: systemPrompt,
          messages: [{
            role: "user",
            content: `Call notes from ${filteredLeads.length} leads (today + yesterday):\n\n${taggedNotes}`,
          }],
        }),
      });

      const json = await res.json() as { content?: { text?: string }[]; error?: { message?: string } };
      if (!res.ok) {
        return { success: false as const, error: json?.error?.message || "Claude API error" };
      }
      const text = json?.content?.[0]?.text ?? "No analysis returned.";
      return { success: true as const, text, count: filteredLeads.length };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      return { success: false as const, error: msg };
    }
  });

// Send a standalone $75 deposit payment link via SMS to a patient,
// without requiring a confirmed booking (date/clinic/doctor).
export const sendStandaloneDepositSms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      leadId: string;
      firstName: string;
      phone: string;
      clinicId: string;
      doctorName?: string;
    }) => {
      if (!data.clinicId) throw new Error("Select a clinic before sending the payment link");
      return data;
    }
  )
  .handler(async ({ data, context }) => {
    const recipient = await savedRecipient(context.supabase, data);
    if (!recipient.ok) return { success: false as const, error: recipient.error };
    const formatted = recipient.phone;

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const TWILIO_FROM = await getUserSmsSender(context.supabase, PATIENT_SMS_FROM);

    if (!accountSid || !authToken) {
      return { success: false as const, error: "Twilio credentials not configured" };
    }

    // The checkout page brands itself from the selected clinic, so validate and
    // persist it before generating the link.
    const snapshot = await requireClinicSnapshot(
      context.supabase, recipient,
      "sendStandaloneDepositSms",
      data.leadId,
      data.clinicId,
    );
    if (!snapshot.ok) return { success: false as const, error: snapshot.error };

    // Snapshot the selected clinic into this URL as well as the lead. This makes
    // the checkout deterministic even if the lead is later reassigned.
    const depositUrl = await depositPayUrl(data.leadId, data.clinicId);
    const message = `Hi ${recipient.firstName}, to book your consultation at ${snapshot.clinicName}, pay your $75 refundable consultation deposit here: ${depositUrl}\n\n${patientDepositTerms(snapshot.clinicPhone)}`;


    try {
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization:
              "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: formatted,
            From: TWILIO_FROM,
            Body: message,
            StatusCallback: SMS_STATUS_CALLBACK,
          }),
        }
      );

      const result = await response.json();
      if (!response.ok) {
        await logError("sendStandaloneDepositSms", result.message || "Twilio SMS failed", {
          leadId: data.leadId,
          phone: formatted,
        });
        return { success: false as const, error: result.message || "SMS failed" };
      }

      // Log to sms_messages so it shows up in history
      try {
        const threadId = await ensureSmsThread(context.supabase, formatted, TWILIO_FROM, data.leadId);
        if (!threadId) throw new Error("Could not create or find SMS thread");
        await context.supabase.from("sms_messages").insert({
          sender_user_id: context.userId,
          thread_id: threadId,
          lead_id: data.leadId,
          phone: formatted,
          direction: "outbound",
          body: message,
          to_number: formatted,
          from_number: TWILIO_FROM,
          twilio_message_sid: result.sid,
          status: result.status ?? "sent",
          sent_at: new Date().toISOString(),
        });
      } catch { /* noop */ }

      return { success: true as const, sid: result.sid as string, depositUrl };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      await logError("sendStandaloneDepositSms", msg, { leadId: data.leadId });
      return { success: false as const, error: msg };
    }
  });

