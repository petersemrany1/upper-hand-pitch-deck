// Ruby's server side: starting calls (cron), answering Retell tool requests
// during a call, and recording what happened when a call ends.
import { verify as verifyRetellSignature } from "retell-sdk";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { availableRescheduleSlots, rescheduleText, validateReschedule, type RescheduleSnapshot } from "@/lib/booking-reschedule";
import { deliverRescheduleSms } from "@/utils/reschedule-sms.server";
import { formatAUPhone, consultationName, reminderCopy, type Reminder } from "../../supabase/functions/send-appointment-reminders/reminders";
import { sendSms } from "../../supabase/functions/send-appointment-reminders/twilio";
import { getSmsSender } from "@/utils/sms-sender.server";
import { PATIENT_SMS_FROM } from "@/lib/booking-confirmation-sms";
import { appointmentReminderSms, clinicSmsAddress } from "../../supabase/functions/_shared/patient-sms";
import { localClock, shiftDate } from "../../supabase/functions/_shared/appointment-confirmation";
import { RUBY_DAILY_CAP, RUBY_MAX_ATTEMPTS, looksLikeYes, nextRubyAttempt, offerableTimes, rubyMayCallNow, rubyVariables, spokenDay, spokenFullDate, spokenTime, zonedTime, type RubyBooking, type RubyCallRow } from "./ruby-calls";

// deno-lint-ignore no-explicit-any
const db = () => supabaseAdmin as any;
const RETELL_API = "https://api.retellai.com";
/** At most this many calls are started per worker run. */
const CALLS_PER_RUN = 10;

function retellConfig() {
  const apiKey = process.env.RETELL_API_KEY;
  const agentId = process.env.RETELL_RUBY_AGENT_ID;
  const fromNumber = process.env.RETELL_RUBY_FROM_NUMBER;
  return { apiKey, agentId, fromNumber, ready: Boolean(apiKey && agentId && fromNumber) };
}

export async function verifyRetellRequest(request: Request): Promise<{ ok: true; body: string } | { ok: false }> {
  const apiKey = process.env.RETELL_API_KEY;
  const signature = request.headers.get("x-retell-signature");
  const body = await request.text();
  if (!apiKey || !signature) return { ok: false };
  try { return (await verifyRetellSignature(body, apiKey, signature)) ? { ok: true, body } : { ok: false }; }
  catch { return { ok: false }; }
}

type ReminderRow = RubyBooking & {
  id: string; appointment_id: string; patient_first_name: string | null; patient_phone: string | null; confirmation_revision: string;
  appointment: { id: string; clinic_id: string; doctor_id: string | null; appointment_date: string; appointment_time: string; outcome: string | null; disqualified_at: string | null;
    clinic: { clinic_name: string; address: string | null; city: string | null; state: string | null; phone: string | null; parking_info?: string | null; team: Array<{ id: string; name: string; is_active: boolean; conducts_consultations: boolean }> } | null } | null;
};

/** Cron: ring every patient whose next Ruby call is due. Safe to run concurrently. */
export async function runRubyCalls(now = new Date()) {
  const config = retellConfig();
  if (!config.ready) return { skipped: "Ruby is not configured (RETELL_API_KEY, RETELL_RUBY_AGENT_ID, RETELL_RUBY_FROM_NUMBER)" };
  await settleStaleCalls(now);
  const { data: settings, error: settingsError } = await db().from("clinic_reminder_settings").select("clinic_id,timezone,mode,ai_calls").eq("ai_calls", true).eq("mode", "confirmation");
  if (settingsError) throw settingsError;
  if (!settings?.length) return { started: 0, note: "Ruby is not switched on for any clinic" };
  const byClinic = new Map<string, { timezone: string }>(settings.map((s: { clinic_id: string; timezone: string }) => [s.clinic_id, s]));
  const { data: rows, error } = await db().from("appointment_reminders").select(`
    id, appointment_id, status, booking_date, booking_time, patient_first_name, patient_phone, created_at, schedule_changed_at,
    confirmation_revision, confirmation_state, confirmation_reason, confirmation_requested_at, confirmation_followup_at, confirmation_email_at,
    confirmation_ack_at, confirmation_confirmed_at, confirmation_method, confirmation_last_reply, confirmation_last_reply_at, confirmation_call_result, confirmation_last_call_at,
    appointment:clinic_appointments!appointment_reminders_appointment_id_fkey(
      id, clinic_id, doctor_id, appointment_date, appointment_time, outcome, disqualified_at,
      clinic:partner_clinics!clinic_appointments_clinic_id_fkey(clinic_name,address,city,state,phone,parking_info,team:partner_doctors(id,name,is_active,conducts_consultations))
    )`).eq("status", "confirmed").neq("confirmation_state", "confirmed")
    .gte("booking_date", now.toISOString().slice(0, 10)).lte("booking_date", shiftDate(now.toISOString().slice(0, 10), 4));
  if (error) throw error;
  const candidates = (rows as ReminderRow[]).filter(r => r.appointment && byClinic.has(r.appointment.clinic_id) && !r.appointment.outcome && !r.appointment.disqualified_at);
  if (!candidates.length) return { started: 0 };
  const { data: callRows, error: callError } = await db().from("appointment_ai_calls").select("reminder_id,revision,attempt,status,created_at,callback_at").in("reminder_id", candidates.map(r => r.id));
  if (callError) throw callError;
  // A patient who already texted us a yes (to any of our numbers, even before the
  // confirmation text went out) is not rung: that's what annoyed Dler on 10 Dec.
  const phones = [...new Set(candidates.map(r => formatAUPhone(r.patient_phone)).filter((p): p is string => Boolean(p)))];
  const earliest = candidates.reduce((t, r) => Math.min(t, Date.parse(r.schedule_changed_at || r.created_at || "") || Infinity), Infinity);
  const textedYes = new Map<string, number>();
  if (phones.length && Number.isFinite(earliest)) {
    const { data: inbound, error: inboundError } = await db().from("sms_messages").select("from_number,body,created_at")
      .eq("direction", "inbound").in("from_number", phones).gte("created_at", new Date(earliest).toISOString());
    if (inboundError) throw inboundError;
    for (const m of (inbound ?? []) as Array<{ from_number: string; body: string | null; created_at: string }>) {
      if (looksLikeYes(m.body)) textedYes.set(m.from_number, Math.max(textedYes.get(m.from_number) ?? 0, Date.parse(m.created_at)));
    }
  }
  // Daily cap across every clinic: lots of calls from one number gets it labelled "Spam likely".
  const dayStart = zonedTime(localClock(now, "Australia/Sydney").date, "00:00", "Australia/Sydney").toISOString();
  const { count: todayCount } = await db().from("appointment_ai_calls").select("id", { count: "exact", head: true }).gte("created_at", dayStart);
  const dailyCap = Number(process.env.RETELL_RUBY_DAILY_CAP) || RUBY_DAILY_CAP;
  const room = Math.max(0, Math.min(CALLS_PER_RUN, dailyCap - (todayCount ?? 0)));
  if (!room) return { started: 0, note: `Daily cap of ${dailyCap} Ruby calls reached` };
  const results: Array<Record<string, unknown>> = [];
  for (const row of candidates) {
    if (results.filter(r => r.started).length >= room) break;
    const clinic = row.appointment!.clinic;
    const timezone = byClinic.get(row.appointment!.clinic_id)!.timezone;
    const calls: RubyCallRow[] = (callRows ?? []).filter((c: { reminder_id: string; revision: string }) => c.reminder_id === row.id && c.revision === row.confirmation_revision);
    const latest = [...calls].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).at(-1);
    const pendingCallback = Boolean(latest?.callback_at);
    if (calls.length >= RUBY_MAX_ATTEMPTS && !pendingCallback) { await markUnreachedIfFinished(row.id); continue; }
    // Routine follow-up belongs to the human Attendance Manager. Honour only
    // a callback expressly requested on an earlier call for this revision.
    if (!pendingCallback) continue;
    const attempt = nextRubyAttempt(row, calls, timezone, clinic?.state ?? null, now);
    if (!attempt) continue;
    const to = formatAUPhone(row.patient_phone);
    const yesAt = to ? textedYes.get(to) : undefined;
    if (yesAt && yesAt >= Date.parse(row.schedule_changed_at || row.created_at || "")) { results.push({ id: row.id, skipped: "Patient already texted yes" }); continue; }
    if (!to || !clinic) { results.push({ id: row.id, error: "No valid phone number or clinic" }); continue; }
    // Testing guard: while RETELL_RUBY_TEST_ONLY_TO is set, Ruby calls nobody but that number.
    const testOnly = process.env.RETELL_RUBY_TEST_ONLY_TO?.trim();
    if (testOnly && to !== formatAUPhone(testOnly)) continue;
    const { data: callId, error: claimError } = await db().rpc("claim_ai_confirmation_call", { p_reminder: row.id, p_revision: row.confirmation_revision, p_attempt: attempt, p_to: to, p_from: config.fromNumber });
    if (claimError) { results.push({ id: row.id, error: claimError.message }); continue; }
    if (!callId) continue;
    const variables = rubyVariables({
      firstName: row.patient_first_name ?? "",
      bookingDate: row.booking_date!, bookingTime: row.booking_time!.slice(0, 5), today: localClock(now, timezone).date,
      clinicName: clinic.clinic_name, clinicAddress: clinicSmsAddress(clinic), clinicPhone: clinic.phone ?? "",
      consultantName: consultationName(row.appointment as never), parking: clinic.parking_info,
    });
    try {
      const res = await fetch(`${RETELL_API}/v2/create-phone-call`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from_number: config.fromNumber, to_number: to, override_agent_id: config.agentId, idempotency_key: `ruby-${callId}`,
          metadata: { ruby_call_id: callId, reminder_id: row.id, attempt },
          retell_llm_dynamic_variables: { ...variables, ruby_call_id: callId },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.call_id) throw new Error(body?.message || `Retell HTTP ${res.status}`);
      await db().from("appointment_ai_calls").update({ retell_call_id: body.call_id, status: "ongoing", updated_at: new Date().toISOString() }).eq("id", callId);
      results.push({ id: row.id, attempt, started: true });
    } catch (e) {
      await db().from("appointment_ai_calls").update({ status: "failed_to_start", error: (e as Error).message.slice(0, 500), ended_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", callId);
      results.push({ id: row.id, attempt, error: (e as Error).message });
    }
  }
  return { started: results.filter(r => r.started).length, results };
}

/** A call whose end event never arrived must not block later attempts forever. */
async function settleStaleCalls(now: Date) {
  const cutoff = new Date(now.getTime() - 30 * 60_000).toISOString();
  await db().from("appointment_ai_calls").update({ status: "ended", error: "No end event from Retell", ended_at: now.toISOString(), updated_at: now.toISOString() })
    .in("status", ["dialing", "ongoing"]).lt("created_at", cutoff);
}

async function markUnreachedIfFinished(reminderId: string) {
  const { data: reminder } = await db().from("appointment_reminders").select("confirmation_revision,confirmation_state,confirmation_reason").eq("id", reminderId).single();
  if (!reminder || reminder.confirmation_state === "confirmed" || (reminder.confirmation_reason ?? "").startsWith("ai_")) return;
  const { data: calls } = await db().from("appointment_ai_calls").select("id,status,outcome,created_at,callback_at").eq("reminder_id", reminderId).eq("revision", reminder.confirmation_revision).order("attempt");
  // A callback the patient asked for is still to come.
  if (calls?.length && calls[calls.length - 1].callback_at) return;
  if (!calls || calls.length < RUBY_MAX_ATTEMPTS || calls.some((c: { status: string }) => c.status === "dialing" || c.status === "ongoing")) return;
  // A callback request alone isn't an answer; anything else Ruby recorded is.
  if (calls.some((c: { outcome: string | null }) => c.outcome && c.outcome !== "callback")) return;
  await db().rpc("ai_flag_appointment", { p_call: calls[calls.length - 1].id, p_outcome: "unreached", p_note: null });
}

// ---------------------------------------------------------------- tools ----

type ToolRequest = { name: string; args: Record<string, unknown>; call?: { call_id?: string; to_number?: string; metadata?: Record<string, unknown>; retell_llm_dynamic_variables?: Record<string, string> } };

async function callRow(req: ToolRequest) {
  const fromMeta = req.call?.metadata?.ruby_call_id ?? req.call?.retell_llm_dynamic_variables?.ruby_call_id;
  const query = db().from("appointment_ai_calls").select("id,reminder_id,revision,appointment_id,retell_call_id");
  const { data } = req.call?.call_id ? await query.eq("retell_call_id", req.call.call_id).maybeSingle() : { data: null };
  if (data) return data;
  if (typeof fromMeta !== "string") return null;
  const { data: byId } = await db().from("appointment_ai_calls").select("id,reminder_id,revision,appointment_id,retell_call_id").eq("id", fromMeta).maybeSingle();
  // Never trust an id from the call unless Retell's own call id matches (or isn't stored yet).
  if (byId && byId.retell_call_id && req.call?.call_id && byId.retell_call_id !== req.call.call_id) return null;
  return byId;
}

async function snapshot(appointmentId: string): Promise<RescheduleSnapshot> {
  const { data, error } = await db().rpc("booking_schedule_snapshot", { p_id: appointmentId });
  if (error || !data) throw new Error("Could not load the booking");
  return data as RescheduleSnapshot;
}

/** Answers Ruby's tool calls. Always returns plain words she can act on. */
export async function handleRubyTool(req: ToolRequest, now = new Date()): Promise<string> {
  // Test calls (started by startRubyTestCall; metadata comes from Retell's own signed call record) never touch a booking.
  if (req.call?.metadata?.ruby_test === true) return handleTestTool(req, now);
  const call = await callRow(req);
  if (!call?.appointment_id) return "I couldn't find this booking. Tell the patient a team member will call them back, then call flag_for_team if possible and end the call politely.";
  switch (req.name) {
    case "confirm_appointment": {
      const { data, error } = await db().rpc("ai_confirm_appointment", { p_call: call.id });
      if (error) throw error;
      return data === "changed" ? "The booking was changed by the team while we were talking. Don't confirm anything; tell them the team will text the latest details." : "Confirmed. The booking is marked as confirmed.";
    }
    case "get_available_times": {
      const snap = await snapshot(call.appointment_id);
      const today = localClock(now, "Australia/Sydney").date;
      const from = typeof req.args.from_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.args.from_date) ? req.args.from_date : shiftDate(today, 1);
      const to = typeof req.args.to_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.args.to_date) ? req.args.to_date : shiftDate(from, 13);
      const days: Array<{ date: string; times: string[] }> = [];
      // Any open time the clinic calendar has (Peter, 2026-12-06), within a sane lookup window.
      for (let d = from; d <= to && d <= shiftDate(today, 120); d = shiftDate(d, 1)) {
        const times = availableRescheduleSlots(snap, d, now).map(s => s.time).filter(t => !(d === snap.appointment.appointment_date && t === snap.appointment.appointment_time.slice(0, 5)));
        days.push({ date: d, times });
      }
      const offer = offerableTimes(days, today);
      if (!offer.length) return "There are no open times in that range. Ask if another week suits, or offer to have the team call them.";
      return JSON.stringify({ instructions: "Offer two or three of these at most, by day and spoken time. Use the date and time values when booking.", options: offer });
    }
    case "reschedule_appointment": {
      const date = String(req.args.date ?? ""), time = String(req.args.time ?? "").slice(0, 5);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "Use a date (YYYY-MM-DD) and time (HH:MM) from get_available_times.";
      const snap = await snapshot(call.appointment_id);
      try { validateReschedule(snap, date, time, now); }
      catch (e) { return `That time can't be booked: ${(e as Error).message} Check get_available_times again and offer another option.`; }
      const phone = formatAUPhone(snap.appointment.patient_phone);
      if (!phone) return "The booking has no valid mobile number. Tell them the team will call to finish moving it, and call flag_for_team.";
      const { data: eventId, error } = await db().rpc("ai_commit_reschedule", { p_call: call.id, p_request: crypto.randomUUID(), p_date: date, p_time: time, p_sms: rescheduleText(snap, date, time), p_phone: phone });
      if (error) return `NOT BOOKED (${error.message}). Do not tell them it's done. Offer another time from get_available_times once; if that also fails, tell them the team will text them to lock in a new time, call flag_for_team with reason follow_up and the time they wanted, then say goodbye.`;
      const sms = await deliverRescheduleSms(eventId).catch(() => ({ status: "uncertain" }));
      const today = localClock(now, "Australia/Sydney").date;
      return `Done, it is booked in the system. Now tell the patient out loud before anything else: it's all done, the new day, date and time, their deposit carries over, and a text is coming. Then the confirmed goodbye, then end_call. The consultation is now ${spokenFullDate(date)} at ${spokenTime(time)} (${spokenDay(date, today)}). Their $75 deposit carries over. ${sms.status === "accepted" ? "A text with the new time and address is on its way." : "Tell them the team will text the new details shortly."}`;
    }
    case "schedule_callback": {
      const date = String(req.args.date ?? ""), time = String(req.args.time ?? "").slice(0, 5);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "Use a date (YYYY-MM-DD) and time (HH:MM, 24 hour) for the callback.";
      const { data: booking } = await db().from("clinic_appointments").select("appointment_date,clinic_id,clinic:partner_clinics!clinic_appointments_clinic_id_fkey(state)").eq("id", call.appointment_id).single();
      const { data: settings } = await db().from("clinic_reminder_settings").select("timezone").eq("clinic_id", booking?.clinic_id).maybeSingle();
      const timezone = settings?.timezone ?? "Australia/Sydney";
      const [h, m] = time.split(":").map(Number);
      if (!booking || date >= booking.appointment_date) return "Callbacks have to be before the day of the consultation. Ask for an earlier time, or just do the quick check now.";
      if (!rubyMayCallNow(date, h * 60 + m, booking.clinic?.state ?? null)) return "That time is outside calling hours (weekdays 9am to 7:45pm, Saturday 9am to 4:45pm, never Sunday or public holidays). Suggest a time inside those hours.";
      const at = zonedTime(date, time, timezone);
      if (at.getTime() < now.getTime() + 10 * 60_000) return "That's too soon. Ask for a time at least 10 minutes from now, or just do the quick check now.";
      await db().rpc("ai_schedule_callback", { p_call: call.id, p_at: at.toISOString(), p_note: String(req.args.note ?? "").slice(0, 480) });
      const today = localClock(now, timezone).date;
      return `Booked. You'll call them back ${spokenDay(date, today)} at ${spokenTime(time)}. Tell them that, then say goodbye.`;
    }
    case "send_booking_details": {
      const { data: row } = await db().from("appointment_reminders").select(`
        id, appointment_id, status, updated_at, booking_date, booking_time, patient_first_name, patient_phone, lead_id,
        three_day_sms_sent, twentyfour_hour_sms_sent, three_day_sms_claim, twentyfour_hour_sms_claim,
        appointment:clinic_appointments!appointment_reminders_appointment_id_fkey(
          id, appointment_date, appointment_time, doctor_id, outcome, disqualified_at,
          clinic:partner_clinics!clinic_appointments_clinic_id_fkey(clinic_name,address,city,state,phone,team:partner_doctors(id,name,is_active,conducts_consultations))
        )`).eq("id", call.reminder_id).maybeSingle();
      const phone = formatAUPhone(row?.patient_phone ?? null);
      let body: string;
      try { if (!row || !phone) throw new Error("no booking"); body = reminderCopy(row as Reminder, "3day"); }
      catch { return "Couldn't send the text. Tell them the details are in the reminder texts already sent to them, and give the address out loud if they want it."; }
      // Once per call is plenty: the same text to the same phone in the last 15 minutes counts.
      const { data: recent } = await db().from("sms_messages").select("id").eq("to_number", phone).eq("body", body).gte("sent_at", new Date(now.getTime() - 15 * 60_000).toISOString()).limit(1);
      if (recent?.length) return "Already sent during this call. Tell them it should be with them now.";
      const account = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
      if (!account || !token) return "Couldn't send the text. Tell them to check the reminder texts already sent, and give the address out loud if they want it.";
      const result = await sendSms(account, token, phone, body, await getSmsSender(PATIENT_SMS_FROM)).catch(() => ({ ok: false as const, sid: undefined, status: undefined, from: undefined }));
      if (!result.ok) return "Couldn't send the text. Tell them to check the reminder texts already sent, and give the address out loud if they want it.";
      try {
        const { data: existing } = await db().from("sms_threads").select("id").eq("phone", phone).maybeSingle();
        let threadId = existing?.id;
        if (!threadId) threadId = (await db().from("sms_threads").insert({ phone, display_name: row!.patient_first_name }).select("id").single()).data?.id;
        if (threadId) await db().from("sms_messages").insert({ thread_id: threadId, direction: "outbound", body, twilio_message_sid: result.sid, status: result.status ?? "queued", from_number: result.from, to_number: phone, lead_id: row!.lead_id, sent_at: new Date().toISOString() });
      } catch (e) { console.warn("Ruby details text sent but inbox logging failed", e); }
      return "Sent. Tell them a text with the date, time and address is on its way.";
    }
    case "flag_for_team": {
      const outcome = String(req.args.reason ?? "follow_up");
      const allowed = ["cancel_request", "wants_person", "wrong_number", "follow_up"];
      await db().rpc("ai_flag_appointment", { p_call: call.id, p_outcome: allowed.includes(outcome) ? outcome : "follow_up", p_note: String(req.args.note ?? "").slice(0, 480) });
      return "Noted for the team. Let the patient know someone from the team will be in touch, then wrap up politely.";
    }
    default:
      return "Unknown tool.";
  }
}

// --------------------------------------------------------------- events ----

type RetellEvent = { event: string; call: {
  call_id: string; call_status?: string; metadata?: Record<string, unknown>; disconnection_reason?: string; duration_ms?: number;
  transcript?: string; recording_url?: string; end_timestamp?: number;
  call_analysis?: { call_summary?: string; in_voicemail?: boolean; user_sentiment?: string };
} };

const NOT_ANSWERED = new Set(["dial_no_answer", "dial_busy", "dial_failed", "voicemail_reached", "machine_detected", "invalid_destination", "telephony_provider_permission_denied", "telephony_provider_unavailable", "sip_routing_error", "marked_as_spam", "user_declined", "no_valid_payment", "concurrency_limit_reached", "scam_detected", "error_no_audio_received"]);

/** Did a person actually talk to Ruby? (A few words from the patient, not voicemail.) */
export function wasAnswered(e: RetellEvent["call"]): boolean {
  if (e.call_analysis?.in_voicemail) return false;
  if (e.disconnection_reason && NOT_ANSWERED.has(e.disconnection_reason)) return false;
  const spoken = (e.transcript ?? "").split("\n").filter(l => /^User:/i.test(l)).join(" ").replace(/^User:/gim, "").trim();
  return spoken.split(/\s+/).filter(Boolean).length >= 2;
}

export async function handleRetellEvent(e: RetellEvent) {
  if (!e?.call?.call_id || !["call_started", "call_ended", "call_analyzed"].includes(e.event)) return;
  const { data: row } = await db().from("appointment_ai_calls").select("id,reminder_id,revision,outcome,attempt").eq("retell_call_id", e.call.call_id).maybeSingle();
  if (!row) return;
  const now = new Date().toISOString();
  if (e.event === "call_started") { await db().from("appointment_ai_calls").update({ status: "ongoing", updated_at: now }).eq("id", row.id); return; }
  const answered = wasAnswered(e.call);
  await db().from("appointment_ai_calls").update({
    status: "ended", answered, disconnection_reason: e.call.disconnection_reason ?? null, duration_ms: e.call.duration_ms ?? null,
    transcript: e.call.transcript ?? null, recording_url: e.call.recording_url ?? null,
    ...(e.call.call_analysis?.call_summary ? { summary: e.call.call_analysis.call_summary } : {}),
    ended_at: e.call.end_timestamp ? new Date(e.call.end_timestamp).toISOString() : now, updated_at: now,
  }).eq("id", row.id);
  if (e.event !== "call_ended") return;
  // A patient who spoke to Ruby but didn't land anywhere is the team's to follow up — no more robot calls.
  if (answered && !row.outcome) {
    await db().rpc("ai_flag_appointment", { p_call: row.id, p_outcome: "follow_up", p_note: "Spoke to Ruby but didn't confirm or move the booking." });
    return;
  }
  if (row.attempt >= RUBY_MAX_ATTEMPTS) await markUnreachedIfFinished(row.reminder_id);
}

// ------------------------------------------------------------ test calls ----

/**
 * A full practice call to a staff phone: real clinic details and real open
 * times (read-only), but confirming, moving, callbacks and flags change nothing.
 */
export async function startRubyTestCall(to: string, clinicName: string, now = new Date()) {
  const config = retellConfig();
  if (!config.ready) throw new Error("Ruby is not configured");
  const phone = formatAUPhone(to);
  if (!phone) throw new Error("Invalid phone");
  const { data: clinic, error } = await db().from("partner_clinics").select("id,clinic_name,address,city,state,phone,parking_info,team:partner_doctors(id,name,is_active,conducts_consultations)").ilike("clinic_name", `%${clinicName}%`).limit(1).maybeSingle();
  if (error || !clinic) throw new Error("Clinic not found");
  const { data: settings } = await db().from("clinic_reminder_settings").select("timezone").eq("clinic_id", clinic.id).maybeSingle();
  const timezone = settings?.timezone ?? "Australia/Sydney";
  const today = localClock(now, timezone).date;
  const { data: appt } = await db().from("clinic_appointments").select("id,doctor_id").eq("clinic_id", clinic.id).gte("appointment_date", today).is("outcome", null).order("appointment_date").limit(1).maybeSingle();
  if (!appt) throw new Error("No upcoming booking at this clinic to read availability from");
  const team = (clinic.team ?? []).filter((d: { is_active: boolean; conducts_consultations: boolean }) => d.is_active && d.conducts_consultations);
  const consultant = team.find((d: { id: string }) => d.id === appt.doctor_id) ?? team[0];
  let bookingDate = shiftDate(today, 2);
  if (new Date(`${bookingDate}T12:00:00Z`).getUTCDay() === 0) bookingDate = shiftDate(bookingDate, 1);
  const variables = rubyVariables({ firstName: "Peter", bookingDate, bookingTime: "11:00", today, clinicName: clinic.clinic_name, clinicAddress: clinicSmsAddress(clinic), clinicPhone: clinic.phone ?? "", consultantName: consultant?.name ?? "the specialist", parking: clinic.parking_info });
  const res = await fetch(`${RETELL_API}/v2/create-phone-call`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from_number: config.fromNumber, to_number: phone, override_agent_id: config.agentId,
      metadata: { ruby_test: true, test_appointment_id: appt.id, timezone },
      retell_llm_dynamic_variables: { ...variables, ruby_call_id: "test" } }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.call_id) throw new Error(body?.message || `Retell HTTP ${res.status}`);
  return { call_id: body.call_id, variables };
}

async function handleTestTool(req: ToolRequest, now: Date): Promise<string> {
  const vars = req.call?.retell_llm_dynamic_variables ?? {};
  const meta = req.call?.metadata ?? {};
  const timezone = typeof meta.timezone === "string" ? meta.timezone : "Australia/Sydney";
  const today = localClock(now, timezone).date;
  switch (req.name) {
    case "confirm_appointment": return "Confirmed. The booking is marked as confirmed.";
    case "get_available_times": {
      const snap = await snapshot(String(meta.test_appointment_id));
      const from = typeof req.args.from_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.args.from_date) ? req.args.from_date : shiftDate(today, 1);
      const to = typeof req.args.to_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.args.to_date) ? req.args.to_date : shiftDate(from, 13);
      const days: Array<{ date: string; times: string[] }> = [];
      for (let d = from; d <= to && d <= shiftDate(today, 120); d = shiftDate(d, 1)) days.push({ date: d, times: availableRescheduleSlots(snap, d, now).map(s => s.time) });
      const offer = offerableTimes(days, today);
      if (!offer.length) return "There are no open times in that range. Ask if another week suits, or offer to have the team call them.";
      return JSON.stringify({ instructions: "Offer two or three of these at most, by day and spoken time. Use the date and time values when booking.", options: offer });
    }
    case "reschedule_appointment": {
      const date = String(req.args.date ?? ""), time = String(req.args.time ?? "").slice(0, 5);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "Use a date (YYYY-MM-DD) and time (HH:MM) from get_available_times.";
      const snap = await snapshot(String(meta.test_appointment_id));
      if (!availableRescheduleSlots(snap, date, now).some(s => s.time === time)) return "NOT BOOKED (that time isn't open). Do not tell them it's done. Offer another time from get_available_times once; if that also fails, tell them the team will text them to lock in a new time, call flag_for_team with reason follow_up, then say goodbye.";
      return `Done, it is booked in the system. Now tell the patient out loud before anything else: it's all done, the new day, date and time, their deposit carries over, and a text is coming. Then the confirmed goodbye, then end_call. The consultation is now ${spokenFullDate(date)} at ${spokenTime(time)} (${spokenDay(date, today)}). Their $75 deposit carries over. A text with the new time and address is on its way.`;
    }
    case "schedule_callback": {
      const date = String(req.args.date ?? ""), time = String(req.args.time ?? "").slice(0, 5);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "Use a date (YYYY-MM-DD) and time (HH:MM, 24 hour) for the callback.";
      const [h, m] = time.split(":").map(Number);
      if (date >= (vars.appointment_date_iso ?? "")) return "Callbacks have to be before the day of the consultation. Ask for an earlier time, or just do the quick check now.";
      if (!rubyMayCallNow(date, h * 60 + m, null)) return "That time is outside calling hours (weekdays 9am to 7:45pm, Saturday 9am to 4:45pm, never Sunday or public holidays). Suggest a time inside those hours.";
      return `Booked. You'll call them back ${spokenDay(date, today)} at ${spokenTime(time)}. Tell them that, then say goodbye.`;
    }
    case "send_booking_details": {
      const account = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
      const phone = formatAUPhone(req.call?.to_number ?? null);
      if (!account || !token || !phone) return "Couldn't send the text. Tell them to check the reminder texts already sent.";
      const body = "[Ruby test] " + appointmentReminderSms({ firstName: vars.first_name ?? "there", date: vars.appointment_full_date ?? "", time: vars.appointment_time ?? "", consultantName: vars.consultant_name, clinicName: vars.clinic_name ?? "", clinicAddress: vars.clinic_address || "address on file", clinicPhone: vars.clinic_phone || "the clinic" }, "3day");
      const result = await sendSms(account, token, phone, body, await getSmsSender(PATIENT_SMS_FROM)).catch(() => ({ ok: false }));
      return result.ok ? "Sent. Tell them a text with the date, time and address is on its way." : "Couldn't send the text. Tell them to check the reminder texts already sent.";
    }
    case "flag_for_team": return "Noted for the team. Let the patient know someone from the team will be in touch, then wrap up politely.";
    default: return "Unknown tool.";
  }
}
