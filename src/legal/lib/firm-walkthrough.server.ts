import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/legal/integrations/supabase/client.server";
import { firmTextBlocked } from "./firm-conversations.server";
import { toAuE164, twilioEnv, twilioForm } from "./twilio.server";

const FORM = "1878354043168698";
const PAGE = "1209516142251694";
const SENDER = "whatsapp:+61495051956";
const TEMPLATE = "HXc04917f2fc69a56bc45b67b2468ace63";

export function walkthroughRecipient(input: unknown, now = Date.now()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const event = input as Record<string, unknown>;
  if (event.form_id !== FORM || event.page_id !== PAGE) return null;
  // This published form has exactly one optional box, for this video only.
  if (typeof event.wa_checkbox_key !== "string" || !event.wa_checkbox_key.trim()) return null;
  if (![true, 1, "1", "true"].includes(event.wa_checkbox_checked as string)) return null;
  if (typeof event.lead_id !== "string" || !/^\d{5,25}$/.test(event.lead_id)) return null;
  const age = now - Date.parse(String(event.meta_created_at ?? ""));
  if (!Number.isFinite(age) || age < -60_000 || age > 60 * 60_000) return null;
  if (typeof event.phone !== "string" || !/^[+\d ()-]+$/.test(event.phone)) return null;
  const phone = toAuE164(event.phone);
  if (!phone || !/^\+614\d{8}$/.test(phone)) return null;
  const name = String(event.first_name || event.full_name || "").trim().split(/\s+/)[0];
  const firstName = name && name.length <= 60 && !/[{}\p{C}]/u.test(name) ? name : "there";
  return { leadId: event.lead_id, phone, firstName };
}

function receiptId(leadId: string) {
  // One primary key per Meta submission, even on concurrent webhook deliveries.
  const h = createHash("sha256").update("bold-firm-walkthrough/" + leadId).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), "8" + h.slice(13, 16), "a" + h.slice(17, 20), h.slice(20, 32)].join("-");
}

/** Only called with the verified Make request. Source fields from a public CRM row
 * must never authorise a WhatsApp send or change its destination. */
export async function sendFirmWalkthrough(input: unknown, applicationId: string) {
  const recipient = walkthroughRecipient(input);
  if (!recipient) return "skipped";
  const { leadId, phone, firstName } = recipient;
  const { data: app, error } = await supabaseAdmin.from("firm_applications")
    .select("id,phone").eq("id", applicationId).maybeSingle();
  if (error) throw error;
  if (!app || toAuE164(app.phone) !== phone) return "no_matching_application";
  if (await firmTextBlocked(phone)) return "opted_out";
  twilioEnv(); // Missing credentials are safe to retry before the send is claimed.
  const id = receiptId(leadId);
  const notes = () => supabaseAdmin.from("firm_application_notes");
  const claimed = await notes().insert({ id, application_id: app.id, kind: "system",
    body: "WhatsApp walkthrough requested on the Bold application. Submitting to Twilio." });
  if (claimed.error?.code === "23505") return "already_processed";
  if (claimed.error) throw claimed.error;
  async function record(body: string) {
    const { error } = await notes().update({ body }).eq("id", id).eq("application_id", app!.id);
    if (error) throw error;
  }
  // A timeout can happen after Twilio accepts the message. Never replay an
  // ambiguous send automatically. The CRM note identifies it for reconciliation.
  let result: Awaited<ReturnType<typeof twilioForm>>;
  try {
    result = await twilioForm("/Messages.json", { From: SENDER, To: "whatsapp:" + phone,
      ContentSid: TEMPLATE, ContentVariables: JSON.stringify({ "1": firstName }) }, true);
  } catch {
    await record("WhatsApp walkthrough delivery is unconfirmed. Check Twilio before retrying.");
    return "unconfirmed";
  }
  const sid = result.json.sid;
  if (!result.ok || typeof sid !== "string" || !/^(?:SM|MM)[0-9a-f]{32}$/i.test(sid)) {
    const code = typeof result.json.code === "number" ? result.json.code : result.status;
    await record("WhatsApp walkthrough was not confirmed by Twilio (code " + code + "). Check the message log.");
    return "provider_error";
  }
  await record("Twilio accepted the WhatsApp walkthrough. Message ID " + sid + ".");
  return "accepted";
}
