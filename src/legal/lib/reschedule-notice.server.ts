// Portal-owned (not from the Legal app). After staff reschedule a Legal booking,
// text the client and email the firm — the same process Hair uses.
import { rescheduleClientText, rescheduleFirmEmail, type NoticeStatus, type RescheduleNoticeInput, type RescheduleNotices } from "./reschedule-notice";


async function db() {
  const { supabaseAdmin } = await import("@/legal/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** Loads everything the text and email need from the saved (already moved) booking. */
export async function rescheduleNoticeDetails(
  appointmentId: string,
  previous: { date: string; time: string },
): Promise<{ input: RescheduleNoticeInput; leadId: string | null; phone: string | null; firmId: string; firmEmail: string | null; date: string; time: string }> {
  const admin = await db();
  const { data: a, error } = await admin
    .from("firm_appointments")
    .select("id, firm_id, lead_id, lawyer_id, client_name, client_phone, appointment_date, appointment_time, consult_mode, location_id, location_name, location_address, location_parking_info, location_nearby_landmarks")
    .eq("id", appointmentId)
    .maybeSingle();
  if (error || !a) throw new Error("Could not load the appointment");
  if (!a.firm_id || !a.appointment_date || !a.appointment_time) throw new Error("This appointment is missing its firm or time");
  const [{ data: firm }, { data: lead }] = await Promise.all([
    admin.from("firms").select("firm_name, email, phone, address, city, state").eq("id", a.firm_id).maybeSingle(),
    a.lead_id
      ? admin.from("client_leads").select("first_name, last_name, phone, lawyer_id").eq("id", a.lead_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const lawyerId = a.lawyer_id ?? lead?.lawyer_id ?? null;
  const { data: lawyer } = lawyerId
    ? await admin.from("firm_lawyers").select("name, firm_id").eq("id", lawyerId).maybeSingle()
    : { data: null };
  const { appointmentOffice } = await import("./firm-offices");
  const office = appointmentOffice(a, firm);
  const clientName =
    [lead?.first_name, lead?.last_name].filter(Boolean).join(" ").trim() || a.client_name?.trim() || "Client";
  return {
    input: {
      clientName,
      firmName: firm?.firm_name ?? "the firm",
      firmPhone: firm?.phone ?? null,
      // Only a lawyer at this firm is ever named.
      lawyerName: lawyer && lawyer.firm_id === a.firm_id ? lawyer.name : null,
      zoom: a.consult_mode === "zoom",
      officeName: office.name,
      officeAddress: office.address,
      previousDate: previous.date,
      previousTime: previous.time,
      date: a.appointment_date,
      time: a.appointment_time,
    },
    leadId: a.lead_id,
    phone: lead?.phone ?? a.client_phone ?? null,
    firmId: a.firm_id,
    firmEmail: firm?.email?.trim() || null,
    date: a.appointment_date,
    time: a.appointment_time,
  };
}

/** One guard row per channel per new time, so a retry never sends twice. */
async function once(key: string, send: () => Promise<{ ok: boolean; error?: string }>): Promise<NoticeStatus> {
  const admin = await db();
  const { error: claimError } = await admin.from("app_settings").insert({ key, value: { sent_at: new Date().toISOString() } });
  if (claimError) {
    return claimError.code === "23505"
      ? { status: "already_sent" }
      : { status: "failed", error: "Could not reserve the send. Please retry." };
  }
  let result: { ok: boolean; error?: string };
  try {
    result = await send();
  } catch (e) {
    // Unknown outcome: keep the guard so nobody double-sends; staff check the inbox/email log.
    return { status: "failed", error: `Sending could not be confirmed (${(e as Error).message}). Check before resending.` };
  }
  if (!result.ok) {
    await admin.from("app_settings").delete().eq("key", key);
    return { status: "failed", error: result.error ?? "Send failed" };
  }
  return { status: "sent" };
}

export async function sendRescheduleNotices(
  appointmentId: string,
  previous: { date: string; time: string },
): Promise<RescheduleNotices> {
  let details: Awaited<ReturnType<typeof rescheduleNoticeDetails>>;
  try {
    details = await rescheduleNoticeDetails(appointmentId, previous);
  } catch (e) {
    const failed: NoticeStatus = { status: "failed", error: (e as Error).message };
    return { text: failed, email: failed };
  }
  const base = `reschedule_notice:${appointmentId}:${details.date}:${details.time}`;

  const text = (async (): Promise<NoticeStatus> => {
    if (!details.phone) return { status: "skipped", error: "No phone number for the client" };
    const { sendSmsToLead } = await import("./twilio.server");
    return once(`${base}:text`, () => sendSmsToLead(details.leadId, details.phone, rescheduleClientText(details.input)));
  })();

  const email = (async (): Promise<NoticeStatus> => {
    if (!details.firmEmail) return { status: "skipped", error: "The firm has no email address" };
    const [{ getHandoverCc, HANDOVER_OWNER_EMAIL }, { sendFirmHandover }] = await Promise.all([
      import("./handover-recipients.server"),
      import("./email.server"),
    ]);
    let cc: string[];
    try {
      cc = await getHandoverCc(details.firmId);
    } catch (e) {
      return { status: "failed", error: (e as Error).message };
    }
    const to = details.firmEmail;
    cc = [...new Set([...cc, HANDOVER_OWNER_EMAIL].map((v) => v.toLowerCase()))].filter((v) => v !== to.toLowerCase());
    const draft = rescheduleFirmEmail(details.input);
    return once(`${base}:email`, () => sendFirmHandover({ to: [to], cc, subject: draft.subject, text: draft.text }));
  })();

  const settled = await Promise.allSettled([text, email]);
  const pick = (r: PromiseSettledResult<NoticeStatus>): NoticeStatus =>
    r.status === "fulfilled" ? r.value : { status: "failed", error: "Check the inbox and email log before resending." };
  const notices = { text: pick(settled[0]), email: pick(settled[1]) };
  if (notices.text.status === "failed" || notices.email.status === "failed") {
    await (await db()).from("error_logs").insert({ source: "legal-reschedule-notice", message: "Reschedule text or firm email failed", detail: { appointmentId, ...notices } });
  }
  return notices;
}

/** Finds the latest "Rescheduled from X → Y" note and sends any notice not yet sent for it. */
export async function resendLatestRescheduleNotices(appointmentId: string): Promise<{ ok: boolean; notices: RescheduleNotices }> {
  const admin = await db();
  const [{ data: appt }, { data: notes, error }] = await Promise.all([
    admin.from("firm_appointments").select("appointment_date, appointment_time, status, outcome").eq("id", appointmentId).maybeSingle(),
    admin
      .from("firm_appointment_notes")
      .select("body, created_at")
      .eq("appointment_id", appointmentId)
      .like("body", "Rescheduled from %")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (error || !appt) throw new Error("Could not load the appointment");
  if (appt.status !== "booked" || appt.outcome) throw new Error("Only an upcoming appointment can be confirmed");
  const match = /^Rescheduled from (\d{4}-\d{2}-\d{2}) (\S+) → (\d{4}-\d{2}-\d{2}) (\S+)/.exec(notes?.[0]?.body ?? "");
  if (!match) throw new Error("This appointment has not been rescheduled");
  if (match[3] !== appt.appointment_date || match[4] !== appt.appointment_time)
    throw new Error("The appointment changed since its last reschedule. Reschedule it again instead.");
  return { ok: true, notices: await sendRescheduleNotices(appointmentId, { date: match[1]!, time: match[2]! }) };
}
