import { legalEnv } from "@/legal/runtime/env";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { MappedLead } from "./firm-leads.server";
const TEMPLATE = "firm-lead-alert";
export const FIRM_ALERT_TO = "peter@gobold.com.au";
const FROM = "Bold Alerts <alerts@bold-patients.com>";
export function firmAlertAuth(env: Record<string, string | undefined>, hostKey?: string) {
  const key = env.RESEND_API_KEY?.trim();
  if (key?.startsWith("re_")) return { key, gateway: null };
  const gateway = env.LOVABLE_API_KEY || hostKey;
  if (key?.startsWith("lovc_") && gateway) return { key, gateway };
  return null;
}
async function send(text: string, idempotencyKey: string, test = false, recipient = FIRM_ALERT_TO, subject?: string) {
  const auth = firmAlertAuth(legalEnv, process.env.LOVABLE_API_KEY);
  let status = "failed", messageId: string | null = null, error: string | null = null;
  try {
    if (!auth) throw new Error("New-firm email alerts are not configured. Check the Legal email connection.");
    const res = await fetch(auth.gateway ? "https://connector-gateway.lovable.dev/resend/emails" : "https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.gateway || auth.key}`, ...(auth.gateway ? { "X-Connection-Api-Key": auth.key } : {}), "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from: FROM, to: [recipient], subject: subject ?? (test ? "Bold firm lead alerts — test" : "🎉 New Legal Firm Application 🎉"), text }),
    });
    if (!res.ok) throw new Error(`Email provider rejected the alert (HTTP ${res.status}).`);
    const body = await res.json();
    if (typeof body.id !== "string" || !body.id.trim()) throw new Error("Email provider did not return a receipt; delivery is unconfirmed.");
    messageId = body.id; status = "sent";
  } catch (e) { error = e instanceof Error && e.message.startsWith("Email provider") ? e.message : auth ? "The email send could not be confirmed. Check the provider before retrying." : "New-firm email alerts are not configured."; }
  const log = await supabaseAdmin.from("email_send_log").insert({ template_name: TEMPLATE, recipient_email: recipient, status, message_id: messageId, error_message: error, metadata: { test, idempotency_key: idempotencyKey } });
  if (log.error) console.error("[firm-leads] could not save alert receipt");
  if (error) console.error("[firm-leads]", error);
  return { ok: status === "sent", error, recipient, receipt: messageId, logged: !log.error };
}
export async function sendNewFirmLeadAlert(lead: MappedLead, applicationId: string) {
  const value = (v: string | null) => v?.trim() || "—";
  return send([
    "New Legal Firm Application", "", `Name: ${value([lead.first_name, lead.last_name].filter(Boolean).join(" "))}`,
    `Company: ${value(lead.firm_name)}`, `Phone: ${value(lead.phone)}`, `Email: ${value(lead.email)}`,
    `Campaign: ${value(lead.campaign_name)}`, `Ad: ${value(lead.ad_name)}`, "", "Open the firm CRM: https://theboldportal.com/crm?biz=legal",
  ].join("\n"), `firm-lead-alert/${applicationId}`);
}
export async function firmLeadAlertStatus() {
  const [logs, latest] = await Promise.all([
    supabaseAdmin.from("email_send_log").select("created_at,status,error_message,message_id,metadata").eq("template_name", TEMPLATE).order("created_at", { ascending: false }).limit(5),
    supabaseAdmin.from("legal_firm_applications" as never).select("created_at").order("created_at", { ascending: false }).limit(1),
  ]);
  return { configured: !!firmAlertAuth(legalEnv, process.env.LOVABLE_API_KEY), recipient: FIRM_ALERT_TO, logAvailable: !logs.error,
    attempts: logs.data ?? [], latestLeadAt: (latest.data?.[0] as unknown as {created_at?: string} | undefined)?.created_at ?? null,
    leadReadAvailable: !latest.error, bookingSmsEnabled: legalEnv.FIRM_BOOKING_SMS_ENABLED === "true" };
}
export async function sendFirmLeadAlertTest() {
  // Same content and key for double clicks in this ten-minute window; no lead is created.
  return send("This is a test of Bold Portal's new-firm lead email alerts. Future new firm applications will use this sender and recipient. No lead or customer message was created.\n\nhttps://theboldportal.com/numbers?numbers=firm-ads", `firm-lead-alert/test/${Math.floor(Date.now() / 600_000)}`, true);
}

export function alertFirmSetter(applicationId:string, name:string, assignedEmail?:string) {
  return send("Call "+name+" about their Facebook application. They have not booked a time.\n\nOpen the record: https://theboldportal.com/crm?biz=legal&firm="+applicationId,
    "firm-setter-call/"+applicationId,false,assignedEmail||FIRM_ALERT_TO,"Call "+name+" · BOLD application");
}

export function notifyVideoApproval(id:string,key:string,name:string,sms:boolean,video:string) {
  const channel=sms?"SMS":"WhatsApp";
  return send("Hi Peter,\n\n"+name+"’s "+channel+" is ready for your approval.\n"+video+"\n\nReview the message and send it here:\nhttps://theboldportal.com/crm?biz=legal&tab=whatsapp#approval-"+id,
    "firm-video-approval/"+id+"/"+key,false,FIRM_ALERT_TO,name+" · approve "+channel+" video");
}
