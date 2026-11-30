import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/legal/integrations/supabase/client.server";
import {
  claimClientCallerId,
  publicBaseUrl,
  recordOutboundSms,
  toAuE164,
  twilioForm,
} from "./twilio.server";
import { appointmentOffice } from "./firm-offices";
import { supportAppointmentText } from "./support-contact";
import type { ReminderAppointment } from "./appointment-reminders.server";

const db: SupabaseClient = supabaseAdmin;
type Contact = { name: string; phone: string; revision: string };
function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function getSupportContact(
  leadId: string,
): Promise<Contact | null> {
  const { data, error } = await db
    .from("legal_support_contacts")
    .select("name,phone,revision")
    .eq("active", true)
    .eq("lead_id", leadId)
    .maybeSingle();
  check(error);
  return data as Contact | null;
}

export async function saveSupportContact(
  leadId: string,
  expected: string | null,
  contact: { name: string; phone: string } | null,
  userId: string,
) {
  const table = db.from("legal_support_contacts");
  if (!contact) {
    if (!expected) return;
    const result = await table
      .update({ active: false })
      .eq("active", true)
      .eq("lead_id", leadId)
      .eq("revision", expected)
      .select("revision")
      .maybeSingle();
    check(result.error);
    if (!result.data)
      throw new Error(
        "This contact changed. Reopen the form to see the current details.",
      );
    return;
  }
  const phone = toAuE164(contact.phone);
  if (!phone || !/^\+614\d{8}$/.test(phone))
    throw new Error("Enter an Australian mobile number.");
  const { data: lead, error } = await db
    .from("client_leads")
    .select("phone")
    .eq("id", leadId)
    .single();
  check(error);
  if (phone === toAuE164(lead?.phone))
    throw new Error("Use a different number from the client’s mobile.");
  const values = {
    name: contact.name.trim(),
    phone,
    authorized_by: userId,
    revision: crypto.randomUUID(),
    authorized_at: new Date().toISOString(),
  };
  const result = expected
    ? await table
        .update(values)
        .eq("active", true)
        .eq("lead_id", leadId)
        .eq("revision", expected)
        .select("revision")
        .maybeSingle()
    : await table
        .insert({ ...values, lead_id: leadId })
        .select("revision")
        .single();
  if (result.error?.code === "23505" || (!result.error && !result.data))
    throw new Error(
      "This contact changed. Reopen the form to see the current details.",
    );
  check(result.error);
}

type Dispatch = {
  id: string;
  appointment_id: string;
  contact_revision: string;
  support_phone: string;
  from_phone: string;
  kind: string;
};
async function deliverCopy(copy: Dispatch) {
  const [{ data: contact, error: contactError }, { data, error }] =
    await Promise.all([
      db
        .from("legal_support_contacts")
        .select("name")
        .eq("active", true)
        .eq("revision", copy.contact_revision)
        .maybeSingle(),
      db
        .from("firm_appointments")
        .select(
          "id,firm_id,appointment_date,appointment_time,client_name,consult_mode,location_id,location_name,location_address,firms(firm_name,address,city,state),client_leads(first_name)",
        )
        .eq("id", copy.appointment_id)
        .single(),
    ]);
  check(contactError);
  check(error);
  const a = data as unknown as ReminderAppointment;
  const settings = await db
    .from("firm_reminder_settings")
    .select("timezone")
    .eq("firm_id", a.firm_id)
    .maybeSingle();
  check(settings.error);
  const body =
    contact &&
    supportAppointmentText({
      recipient: contact.name,
      client: a.client_leads?.first_name || a.client_name || "the client",
      date: a.appointment_date,
      time: a.appointment_time,
      timezone: settings.data?.timezone || "Australia/Sydney",
      firm: a.firms?.firm_name,
      zoom: a.consult_mode === "zoom",
      office: appointmentOffice(a, a.firms),
      booking: copy.kind === "booking",
    });
  // Last operation before contacting the provider rechecks consent, attendance and version under lock.
  const claim = await db.rpc("legal_claim_support_copy", { p_id: copy.id });
  check(claim.error);
  if (!claim.data || !body) return;
  const finish = async (state: string, sid?: string) => {
    const result = await db
      .from("legal_support_dispatches")
      .update({
        state,
        ...(sid ? { support_sid: sid, sent_at: new Date().toISOString() } : {}),
      })
      .eq("id", copy.id)
      .eq("state", "sending");
    check(result.error);
  };
  try {
    const result = await twilioForm(
      "/Messages.json",
      {
        To: copy.support_phone,
        From: copy.from_phone,
        Body: body,
        StatusCallback: publicBaseUrl() + "/api/public/hooks/twilio-sms-status",
      },
      true,
    );
    if (!result.ok || !result.json.sid) {
      await finish(result.status >= 500 || result.ok ? "uncertain" : "failed");
      throw new Error("Support contact SMS needs delivery review");
    }
    const sid = String(result.json.sid);
    await finish("sent", sid);
    await recordOutboundSms(null, copy.support_phone, body, sid, {
      from: copy.from_phone,
    });
  } catch (err) {
    await finish("uncertain");
    throw err;
  }
}

export async function deliverPendingSupportCopies(): Promise<string[]> {
  const expired = await db
    .from("legal_support_dispatches")
    .update({ state: "uncertain" })
    .eq("state", "sending")
    .lt("claimed_at", new Date(Date.now() - 10 * 60000).toISOString())
    .select("id");
  check(expired.error);
  const issues = (expired.data ?? []).map(
    (row) => row.id + ": support SMS outcome uncertain",
  );
  const { data, error } = await db
    .from("legal_support_dispatches")
    .select("id,appointment_id,contact_revision,support_phone,from_phone,kind")
    .eq("state", "pending")
    .order("primary_at")
    .limit(100);
  check(error);
  for (const row of (data ?? []) as Dispatch[]) {
    try {
      await deliverCopy(row);
    } catch {
      issues.push(row.id + ": support SMS needs review");
    }
  }
  return issues;
}

export async function sendCurrentSupportConfirmation(
  leadId: string,
  appointmentId: string,
  revision: string,
) {
  const a = await db
    .from("firm_appointments")
    .select("client_phone,client_leads(phone)")
    .eq("id", appointmentId)
    .eq("lead_id", leadId)
    .single();
  check(a.error);
  const lead = Array.isArray(a.data?.client_leads)
    ? a.data?.client_leads[0]
    : a.data?.client_leads;
  const phone = toAuE164(a.data?.client_phone || lead?.phone);
  if (!phone)
    throw new Error(
      "The booking has no client mobile to identify its sending line.",
    );
  const from = await claimClientCallerId(phone, { isCall: false });
  if (!from) throw new Error("No Legal sending number is available.");
  const request = await db.rpc("legal_request_support_confirmation", {
    p_appointment: appointmentId,
    p_lead: leadId,
    p_revision: revision,
    p_line: from,
  });
  check(request.error);
  const row = await db
    .from("legal_support_dispatches")
    .select("*")
    .eq("id", request.data)
    .single();
  check(row.error);
  if (row.data?.state === "pending") await deliverCopy(row.data as Dispatch);
  const result = await db
    .from("legal_support_dispatches")
    .select("state")
    .eq("id", request.data)
    .single();
  check(result.error);
  if (result.data?.state === "sent") return { sent: true };
  if (result.data?.state === "sending") return { sent: false };
  throw new Error(
    "The confirmation could not be sent. Check attendance, opt-outs and delivery history.",
  );
}
