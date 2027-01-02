// Attendance Manager: everything the person can do to a booking.
import { rescheduleText, validateReschedule, type RescheduleSnapshot } from "@/lib/booking-reschedule";
import { clinicRescheduleCc, validClinicEmail } from "@/lib/clinic-reschedule-email";
import { deliverRescheduleNotifications } from "@/lib/clinic-email-delivery";
import { sydneyTodayISO, APP_TIMEZONE } from "@/lib/timezone";
import { sendClinicEmail } from "@/utils/clinic-mailer.server";
import { deliverClinicRescheduleEmail } from "@/utils/clinic-reschedule-email.server";
import { deliverRescheduleSms } from "@/utils/reschedule-sms.server";
import { ensureSmsConversation, getUserSmsSender } from "@/utils/sms-sender.server";
import { sendSms } from "../../../supabase/functions/send-appointment-reminders/twilio";
import { auMobile, db, phoneKey, type Actor, type Context } from "./desk.server";
import { addDay, dayIn, listOpens, type Biz } from "./model";
import type { CallFacts } from "./flow";
import { isReview, REVIEW_CLEAR, REVIEW_GREEN } from "./readiness";
import { cancelMessages, rebookEmail, timeWords } from "./messages";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Ref = {
  business: Biz; id: string; leadId: string | null; placeId: string | null; name: string; phone: string | null;
  date: string; time: string; outcome: string | null; status: string | null; active: boolean; row: Row;
};
export type Notice = { ok: boolean; message: string };
export type CallResult = "confirmed" | "no_answer" | "voicemail" | "callback" | "wrong_number" | "declined";

const GONE = "This appointment changed or was cancelled. Refresh the list.";

export async function findBooking(business: Biz, id: string): Promise<Ref | null> {
  const hair = business === "hair";
  const { data: r, error } = await db().from(hair ? "clinic_appointments" : "legal_firm_appointments").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this appointment. Please try again.");
  if (!r) return null;
  return {
    business, id, leadId: r.lead_id, placeId: hair ? r.clinic_id : r.firm_id, name: (hair ? r.patient_name : r.client_name)?.trim() || "Client",
    phone: hair ? r.patient_phone : r.client_phone, date: r.appointment_date, time: r.appointment_time, outcome: r.outcome, status: r.status ?? null,
    active: !r.outcome && !r.disqualified_at && (hair || r.status === "booked"), row: r,
  };
}
/** A cancelled Hair booking has no row left, only its record. */
export async function findBookingOrRecord(business: Biz, id: string): Promise<Ref | null> {
  const booking = await findBooking(business, id);
  if (booking) return booking;
  const { data: e } = await db().from("attendance_events").select("*").eq("business", business).eq("appointment_id", id).eq("kind", "cancelled").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return e && { business, id, leadId: e.lead_id, placeId: e.place_id, name: e.person_name || "Client", phone: e.phone, date: e.appointment_date, time: e.appointment_time, outcome: null, status: "cancelled", active: false, row: {} };
}

async function record(actor: Actor, b: Ref, kind: string, extra: Row = {}) {
  const { error } = await db().from("attendance_events").insert({
    business: b.business, appointment_id: b.id, lead_id: b.leadId, place_id: b.placeId, person_name: b.name, phone: b.phone,
    appointment_date: b.date, appointment_time: b.time, kind, actor_id: actor.id, actor_name: actor.name, ...extra,
  });
  if (error) throw new Error("Could not save that. Please try again.");
}
/** The database logs moves and cancels itself; put the person's name on that line. */
async function signRecord(actor: Actor, b: Ref, kind: "moved" | "cancelled") {
  const { data } = await db().from("attendance_events").select("id").eq("business", b.business).eq("appointment_id", b.id).eq("kind", kind).is("actor_id", null)
    .gte("created_at", new Date(Date.now() - 5 * 60_000).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (data) await db().from("attendance_events").update({ actor_id: actor.id, actor_name: actor.name }).eq("id", data.id);
}

// Keep the attendance record in sync with a phone confirmation. Undoing the
// confidence badge does not erase an existing confirmation or restart a chase.
export async function reviewPhone(actor: Actor, input: { business: Biz; id: string; date: string; time: string; green: boolean }) {
  const b = await findBooking(input.business, input.id);
  if (!b?.active || b.date !== input.date || b.time !== input.time || b.date < sydneyTodayISO()) throw new Error(GONE);
  if (input.green) await markConfirmed(b, actor, "confirmed");
  await record(actor, b, "outcome", { detail: input.green ? REVIEW_GREEN : REVIEW_CLEAR });
}

export async function startCall(actor: Actor, business: Biz, id: string): Promise<{ phone: string; leadId: string | null }> {
  const b = await findBookingOrRecord(business, id);
  if (!b) throw new Error(GONE);
  const phone = auMobile(b.phone);
  if (!phone) throw new Error("There is no valid phone number on this booking.");
  await record(actor, b, "called");
  // Only a Hair lead id belongs on a Hair call record.
  return { phone, leadId: business === "hair" ? b.leadId : null };
}

async function markConfirmed(b: Ref, actor: Actor, result: "confirmed" | "no_answer" | "voicemail") {
  if (b.business === "hair") {
    const { error } = await db().rpc("attendance_record_hair_call", { p_id: b.id, p_result: result });
    if (error) throw new Error(error.message);
    return;
  }
  const { data: state, error } = await db().from("legal_appointment_attendance").select("booking_version,status").eq("appointment_id", b.id).maybeSingle();
  if (error || !state) throw new Error("Could not load this client's confirmation. Please try again.");
  if (state.status === "confirmed" && result !== "confirmed") return;
  const saved = await db().rpc("legal_record_appointment_call", { p_appointment_id: b.id, p_version: state.booking_version, p_outcome: result, p_actor: actor.userId });
  if (saved.error) throw new Error(saved.error.message);
}

export async function saveResult(actor: Actor, input: { business: Biz; id: string; result: CallResult; byText?: boolean; phoneGreen?: { date: string; time: string }; callbackAt?: string | null; note?: string }) {
  const b = await findBookingOrRecord(input.business, input.id);
  if (!b) throw new Error(GONE);
  const { result } = input;
  if (result === "confirmed" && !b.active) throw new Error(GONE);
  if (input.phoneGreen && (input.phoneGreen.date !== b.date || input.phoneGreen.time !== b.time || !b.active)) throw new Error(GONE);
  let callbackAt: string | null = null;
  if (result === "callback") {
    const at = Date.parse(input.callbackAt ?? "");
    if (!Number.isFinite(at) || at < Date.now() || at > Date.now() + 60 * 86400_000) throw new Error("Choose a call back time in the future.");
    callbackAt = new Date(at).toISOString();
  }
  if (b.active && (result === "confirmed" || result === "no_answer" || result === "voicemail")) await markConfirmed(b, actor, result);
  // A result with no recent dial means they rang from another phone: still one try.
  if (result === "no_answer" || result === "voicemail") {
    const { data: dial, error } = await db().from("attendance_events").select("id").eq("business", b.business).eq("appointment_id", b.id).eq("kind", "called")
      .gte("created_at", new Date(Date.now() - 30 * 60_000).toISOString()).limit(1).maybeSingle();
    if (error) throw new Error("Could not save that. Please try again.");
    if (!dial) await record(actor, b, "called");
  }
  await record(actor, b, result, { callback_at: callbackAt, detail: input.byText ? "text" : result === "confirmed" && input.phoneGreen ? REVIEW_GREEN : input.note?.trim().slice(0, 1000) || null });
}

async function optedOut(phone: string): Promise<boolean> {
  const like = `%${phoneKey(phone)}`;
  const [a, b] = await Promise.all([
    db().from("patient_sms_opt_outs").select("phone").like("phone", like).limit(1),
    db().from("legal_appointment_sms_opt_outs").select("phone").like("phone", like).limit(1),
  ]);
  if (a.error || b.error) throw new Error("Could not check whether they asked for no texts. Please try again.");
  return !!(a.data?.length || b.data?.length);
}

/** Sends from the person's own number, so replies and call-backs reach them. */
async function sendText(context: Context, actor: Actor, b: Ref, body: string): Promise<Notice> {
  const to = auMobile(b.phone);
  if (!to?.startsWith("+614")) return { ok: false, message: "Text not sent: there is no valid mobile number." };
  if (!actor.admin && !actor.line) return { ok: false, message: "Text not sent: your phone number isn't set up yet." };
  if (await optedOut(to)) return { ok: false, message: "Text not sent: they asked for no texts. Call them instead." };
  const account = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
  if (!account || !token) return { ok: false, message: "Text not sent: texting isn't set up on the server." };
  const from = await getUserSmsSender(context.supabase);
  const thread = await ensureSmsConversation(to, from);
  const sent = await sendSms(account, token, to, body, from, fetch, "https://hairtransplantgroup.lovable.app/api/public/hooks/twilio-message-status");
  if (!sent.ok) return { ok: false, message: `Text not sent: ${sent.error}` };
  const { error } = await db().from("sms_messages").insert({
    sender_user_id: context.userId, thread_id: thread, direction: "outbound", body, media_urls: [], twilio_message_sid: sent.sid, status: sent.status ?? "queued",
    from_number: from, to_number: to, ...(b.business === "hair" && b.leadId ? { lead_id: b.leadId } : {}),
  });
  if (error) console.error("[attendance] text sent but not stored", error.message);
  return { ok: true, message: "Text sent." };
}
export async function textClient(context: Context, actor: Actor, business: Biz, id: string, body: string): Promise<Notice> {
  const b = await findBookingOrRecord(business, id);
  if (!b) throw new Error(GONE);
  const sent = await sendText(context, actor, b, body);
  if (sent.ok) await record(actor, b, "text", { detail: body.slice(0, 1000) });
  return sent;
}

/** They agreed the new time with us, so don't ask again if it's already inside the call window. */
async function confirmAfterMove(actor: Actor, b: Ref) {
  if (listOpens(b.date) > dayIn(APP_TIMEZONE, Date.now())) return;
  try {
    await markConfirmed(b, actor, "confirmed");
    await record(actor, b, "confirmed", { detail: "Agreed the new time" });
  } catch (e) { console.error("[attendance] moved but not marked yes", (e as Error).message); }
}
export async function afterMove(actor: Actor, business: Biz, id: string) {
  const b = await findBooking(business, id);
  if (!b?.active) throw new Error(GONE);
  await signRecord(actor, b, "moved");
  await confirmAfterMove(actor, b);
}

export type Day = { date: string; slots: { time: string; label: string }[] };
export async function legalDays(id: string, from: string): Promise<Day[]> {
  const b = await findBooking("legal", id);
  if (!b?.placeId) throw new Error(GONE);
  const [{ loadSlotContext }, { generateSlots }] = await Promise.all([import("@/legal/lib/firm-portal.server"), import("@/legal/lib/slot-generation")]);
  const c = await loadSlotContext(b.placeId, id);
  const now = new Date(), today = sydneyTodayISO(now), clock = now.toLocaleTimeString("en-GB", { timeZone: APP_TIMEZONE, hour12: false }).slice(0, 5);
  return Array.from({ length: 14 }, (_, i) => addDay(from < today ? today : from, i)).map((date) => {
    const [y, m, d] = date.split("-").map(Number);
    return { date, slots: generateSlots(new Date(y!, m! - 1, d!), c.tradingHours, c.blockedSlots, c.appts, c.overrides, c.firmState, c.bufferMinutes, c.consultationMinutes)
      .filter((s) => s.available && (date > today || s.time > clock) && (date !== b.date || timeWords(s.time) !== timeWords(b.time))).map((s) => ({ time: s.time, label: s.label })) };
  });
}
type LegalNotices = import("@/legal/lib/reschedule-notice").RescheduleNotices;
async function legalNotice(n: LegalNotices | undefined): Promise<Notice> {
  if (!n) return { ok: false, message: "Check the booking. No client text or firm email was recorded for this change." };
  const { noticeSummary } = await import("@/legal/lib/reschedule-notice");
  return noticeSummary(n);
}
export async function moveLegal(actor: Actor, id: string, date: string, time: string, previousDate: string, previousTime: string): Promise<Notice> {
  const b = await findBooking("legal", id);
  if (!b?.active || b.date !== previousDate || b.time !== previousTime) throw new Error(GONE);
  if (date === b.date && timeWords(time) === timeWords(b.time)) throw new Error("Choose a different date or time.");
  const { rescheduleAppointment } = await import("@/legal/lib/firm-portal.server");
  const done = await rescheduleAppointment(id, date, time, { isAdmin: true, firmId: null });
  const notice = await legalNotice(done.notices);
  try { await afterMove(actor, "legal", id); }
  catch { return { ok: false, message: `${notice.message} Check the call record before doing anything else. The booking has already moved.` }; }
  return notice;
}
export async function rebookLegal(actor: Actor, id: string, date: string, time: string): Promise<Notice> {
  const b = await findBooking("legal", id);
  if (!b?.placeId) throw new Error(GONE);
  const [{ validateSlot }, { reminderRowsFor }, { sendRescheduleNotices }] = await Promise.all([
    import("@/legal/lib/firm-portal.server"), import("@/legal/lib/booking.server"), import("@/legal/lib/reschedule-notice.server"),
  ]);
  const valid = await validateSlot(b.placeId, date, time);
  if (!valid.ok) throw new Error(valid.error ?? "That time is not available. Choose another time.");
  const { data: newId, error } = await db().rpc("attendance_rebook_legal", {
    p_previous: id, p_actor: actor.id, p_actor_name: actor.name, p_date: date, p_time: time, p_reminders: reminderRowsFor(id, date).map(({ send_at, kind }) => ({ send_at, kind })),
  });
  if (error) throw new Error(error.message);
  const fresh = await findBooking("legal", newId);
  if (fresh) await confirmAfterMove(actor, fresh);
  return legalNotice(await sendRescheduleNotices(newId, { date: b.date, time: b.time }));
}

export async function rebookHair(context: Context, actor: Actor, input: { id: string; requestId: string; version: string; date: string; time: string; clinicEmail: string }): Promise<Notice> {
  const deliver = async (event: string): Promise<Notice> => {
    const sent = await deliverRescheduleNotifications(() => deliverRescheduleSms(event), () => deliverClinicRescheduleEmail(event));
    const missed = [sent.status !== "accepted" ? "client text" : null, sent.email.status !== "accepted" ? "clinic email" : null].filter(Boolean).join(" and ");
    return missed ? { ok: false, message: `Rebooked, but the ${missed} needs attention.` } : { ok: true, message: "Rebooked. Client text and clinic email sent." };
  };
  // A retried click never books twice.
  const { data: earlier } = await db().from("appointment_reschedules").select("appointment_id").eq("id", input.requestId).maybeSingle();
  if (earlier) { if (earlier.appointment_id !== input.id) throw new Error("Request already used"); return deliver(input.requestId); }
  const { data: details, error } = await (context.supabase as any).rpc("get_booking_reschedule", { p_id: input.id }); // eslint-disable-line @typescript-eslint/no-explicit-any
  if (error) throw new Error(error.message);
  if (details.version !== input.version) throw new Error("Appointment or availability changed. Refresh and review the new details.");
  const saved = details.snapshot as RescheduleSnapshot;
  if (saved.appointment.outcome !== "noshow") throw new Error("Only a missed appointment can be rebooked here. Refresh.");
  const s = missedAsOpen(saved);
  validateReschedule(s, input.date, input.time);
  const phone = auMobile(s.appointment.patient_phone);
  if (!phone) throw new Error("The patient needs a valid phone number before a confirmation can be sent");
  if (!validClinicEmail(input.clinicEmail)) throw new Error("Add a valid email address in the clinic settings before rebooking.");
  const email = rebookEmail(s, input.date, input.time);
  const { data: event, error: failed } = await db().rpc("attendance_rebook_hair", {
    p_id: input.id, p_request: input.requestId, p_actor: actor.id, p_version: input.version, p_date: input.date, p_time: input.time, p_reason: "Rebooked after a no-show",
    p_sms: rescheduleText(s, input.date, input.time), p_phone: phone, p_email_subject: email.subject, p_email_body: email.body, p_expected_email: input.clinicEmail,
  });
  if (failed) throw new Error(failed.message);
  const fresh = await findBooking("hair", input.id);
  if (fresh) await confirmAfterMove(actor, fresh);
  return deliver(event);
}
/** Slot rules only accept open bookings; a missed one is about to be reopened. */
const missedAsOpen = (s: RescheduleSnapshot): RescheduleSnapshot => ({ ...s, appointment: { ...s.appointment, outcome: null }, reminder: { id: s.reminder?.id ?? "", status: "confirmed" } });

async function cancelPlan(b: Ref) {
  if (b.business === "hair") {
    const { data: c, error } = await db().from("partner_clinics").select("clinic_name,email,handover_cc").eq("id", b.placeId).single();
    if (error) throw new Error("Could not load the clinic. Please try again.");
    const to = c.email?.trim() || "";
    return { to, cc: clinicRescheduleCc(c.handover_cc, to), ...cancelMessages({ business: "hair", name: b.name, place: c.clinic_name, date: b.date, time: b.time }) };
  }
  const [{ data: f, error }, { getHandoverCc, HANDOVER_OWNER_EMAIL }] = await Promise.all([
    db().from("legal_firms").select("firm_name,email").eq("id", b.placeId).single(), import("@/legal/lib/handover-recipients.server"),
  ]);
  if (error) throw new Error("Could not load the firm. Please try again.");
  const to = f.email?.trim() || "";
  const cc = [...new Set([...(await getHandoverCc(b.placeId!)), HANDOVER_OWNER_EMAIL].map((v) => v.toLowerCase()))].filter((v) => v !== to.toLowerCase());
  return { to, cc, ...cancelMessages({ business: "legal", name: b.name, place: f.firm_name, date: b.date, time: b.time }) };
}
export async function previewCancel(business: Biz, id: string) {
  const b = await findBooking(business, id);
  if (!b?.active) throw new Error(GONE);
  return { ...(await cancelPlan(b)), date: b.date, time: b.time };
}
export async function cancelVisit(context: Context, actor: Actor, input: { business: Biz; id: string; date: string; time: string; reason: string }): Promise<Notice> {
  const b = await findBooking(input.business, input.id);
  if (!b?.active || b.date !== input.date || b.time !== input.time) throw new Error(GONE);
  const plan = await cancelPlan(b);
  if (b.business === "hair") {
    const { error } = await db().rpc("attendance_cancel_hair", { p_id: b.id, p_date: b.date, p_time: b.time });
    if (error) throw new Error(error.message);
  } else {
    // Matching on the saved time means a second click, or a move elsewhere, changes nothing.
    const { data, error } = await db().from("legal_firm_appointments").update({ status: "cancelled" }).eq("id", b.id).eq("status", "booked").is("outcome", null)
      .eq("appointment_date", b.date).eq("appointment_time", b.time).select("id");
    if (error) throw new Error("Could not cancel. Please try again.");
    if (!data?.length) throw new Error(GONE);
    await Promise.all([
      db().from("legal_appointment_reminders").delete().eq("appointment_id", b.id).is("sent_at", null),
      db().from("legal_firm_appointment_notes").insert({ appointment_id: b.id, firm_id: b.placeId, author_type: "admin", author_name: actor.name, body: "Cancelled with the client." }),
    ]);
  }
  await signRecord(actor, b, "cancelled");
  if (input.reason) await db().from("attendance_events").update({ detail: input.reason }).eq("business", b.business).eq("appointment_id", b.id).eq("kind", "cancelled").eq("actor_id", actor.id);
  // The booking is already cancelled, so a failed notice is reported, never thrown.
  const attempt = async (what: string, send: () => Promise<Notice>): Promise<Notice> => {
    try { return await send(); } catch (e) { return { ok: false, message: `${what} may not have been sent: ${(e as Error).message}` }; }
  };
  const place = b.business === "hair" ? "Clinic" : "Firm";
  const [text, email] = await Promise.all([
    attempt("Client text", () => sendText(context, actor, b, plan.text)),
    attempt(`${place} email`, async () => {
      if (!validClinicEmail(plan.to)) return { ok: false, message: `${place} email not sent: no email address saved.` };
      if (b.business === "hair") {
        const sent = await sendClinicEmail(plan.to, plan.subject, plan.body, plan.cc);
        return sent.status === "accepted" ? { ok: true, message: "Clinic email sent." } : { ok: false, message: `Clinic email needs attention: ${"error" in sent ? sent.error : "unknown"}` };
      }
      const { sendFirmHandover } = await import("@/legal/lib/email.server");
      const sent = await sendFirmHandover({ to: [plan.to], cc: plan.cc, subject: plan.subject, text: plan.body });
      return sent.ok ? { ok: true, message: "Firm email sent." } : { ok: false, message: `Firm email needs attention: ${sent.error ?? "unknown"}` };
    }),
  ]);
  if (!text.ok || !email.ok) await db().from("error_logs").insert({ function_name: "attendance-cancel", error_message: "Cancel notice not sent", context: { appointmentId: b.id, text: text.ok, email: email.ok } });
  return { ok: text.ok && email.ok, message: `Cancelled. ${text.message} ${email.message}` };
}

export type Item = { id: string; at: string; type: "text" | "call" | "ruby" | "note"; out: boolean; title: string; body: string | null;
  /** Which call log holds the audio, or a direct link for Ruby's calls. */
  recording: string | null; seconds: number | null };
// Only send the script the facts it needs, never payment identifiers.
export function callFacts(business: Biz, booking: Row, lead: Row): CallFacts {
  const hair = business === "hair";
  const paid = hair
    ? Number(booking.deposit_amount) === 75 && !!(booking.square_payment_id || booking.stripe_payment_intent_id)
    : !booking.rebooked_from && Number(lead.deposit_amount) === 75 && !!lead.deposit_paid_at;
  const provider = booking.doctor_name?.trim();
  return {
    depositPaid: paid && !booking.refund_processed_at && !booking.square_refund_id && !booking.stripe_refund_id
      && (!booking.refund_status || booking.refund_status === "none"),
    provider: hair
      ? !provider ? null : /^(?:dr\.?\s|doctor\s)|\b(?:doctor|surgeon)\b/i.test(provider) ? "doctor" : "consultant"
      : booking.lawyer_id ? "lawyer" : null,
  };
}

export type Client = {
  callFacts: CallFacts;
  business: Biz; id: string; name: string; phone: string | null; email: string | null; date: string; time: string; status: "open" | "showed" | "noshow" | "cancelled" | "other"; refunded: boolean;
  place: { name: string; phone: string | null; address: string | null; who: string | null; zoom: boolean };
  rep: string | null; notes: { label: string; text: string }[]; noTexts: boolean; items: Item[];
};
const EVENT_TITLE: Record<string, string> = {
  confirmed: "Said yes, they're coming", no_answer: "Call: no answer", voicemail: "Call: left a voicemail", callback: "Asked for a call back", wrong_number: "Wrong number",
  moved: "Appointment moved", cancelled: "Appointment cancelled", outcome: "Result marked", rebooked: "Rebooked after a no-show", declined: "Doesn't want to rebook",
};
export async function loadClient(business: Biz, id: string): Promise<Client> {
  const b = await findBookingOrRecord(business, id);
  if (!b) throw new Error(GONE);
  const hair = business === "hair", phone = auMobile(b.phone), none = Promise.resolve({ data: [], error: null });
  const top = (q: any, by = "created_at") => q.order(by, { ascending: false }).limit(150); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [place, lead, rep, texts, legalTexts, calls, legalCalls, ruby, events, noTexts, marks] = await Promise.all([
    db().from(hair ? "partner_clinics" : "legal_firms").select("*").eq("id", b.placeId).maybeSingle(),
    b.leadId ? db().from(hair ? "meta_leads" : "legal_client_leads").select("*").eq("id", b.leadId).maybeSingle() : { data: null },
    b.row.booking_rep_id ? db().from(hair ? "sales_reps" : "legal_sales_reps").select("name").eq("id", b.row.booking_rep_id).maybeSingle() : { data: null },
    phone ? top(db().from("sms_messages").select("id,direction,body,created_at,status,media_urls").or(`from_number.eq.${phone},to_number.eq.${phone}`)) : none,
    !hair && b.leadId ? top(db().from("legal_sms_messages").select("id,direction,body,created_at,status:delivery_status").eq("lead_id", b.leadId)) : none,
    phone ? top(db().from("call_records").select("id,direction,called_at,status,duration_seconds,duration,recording_url,recording_sid,transcript:call_analysis->>transcript,summary:call_analysis->>patient_summary").eq("phone", phone), "called_at") : none,
    !hair && b.leadId ? top(db().from("legal_call_records").select("id,direction,created_at,status:call_status,duration_seconds,recording_url,recording_sid,transcript").eq("lead_id", b.leadId)) : none,
    hair ? top(db().from("appointment_ai_calls").select("id,created_at,status,answered,outcome,outcome_note,summary,transcript,recording_url,duration_ms").eq("appointment_id", id)) : none,
    top(db().from("attendance_events").select("*").eq("business", business).eq("appointment_id", id)),
    phone ? optedOut(phone) : false,
    hair ? top(db().from("appointment_confirmation_events").select("id,actor_name,created_at").eq("appointment_id", id).eq("kind", "confirmed")) : none,
  ]);
  for (const r of [place, texts, legalTexts, calls, legalCalls, ruby, events, marks]) if (r.error) throw new Error("Could not load everything for this person. Please try again.");
  const p = place.data ?? {}, l = lead.data ?? {};
  const items: Item[] = [];
  for (const t of [...texts.data, ...legalTexts.data]) {
    const out = t.direction !== "inbound";
    items.push({ id: t.id, at: t.created_at, type: "text", out, title: out ? (/fail|undeliver/i.test(t.status ?? "") ? "Text from us, not delivered" : "Text from us") : "Text from them", body: t.body?.trim() ? t.body : t.media_urls?.length ? "Photo or file, no words" : "No words", recording: null, seconds: null });
  }
  for (const [source, c] of [...calls.data.map((c: Row) => ["hair", c]), ...legalCalls.data.map((c: Row) => ["legal", c])] as [string, Row][]) {
    const out = c.direction !== "inbound", seconds = c.duration_seconds ?? c.duration ?? null;
    items.push({ id: c.id, at: c.called_at ?? c.created_at, type: "call", out, title: out ? "We called" : "They called", body: c.transcript || c.summary || null, recording: c.recording_url || c.recording_sid ? source : null, seconds });
  }
  for (const c of ruby.data) items.push({ id: c.id, at: c.created_at, type: "ruby", out: true, title: c.outcome === "confirmed" ? "Ruby (AI) called, they said yes" : c.outcome === "rescheduled" ? "Ruby (AI) called, they moved" : c.answered ? "Ruby (AI) spoke to them" : "Ruby (AI) called, no answer", body: [c.outcome_note || c.summary, c.transcript].filter(Boolean).join("\n\n") || null, recording: c.recording_url, seconds: c.duration_ms ? Math.round(c.duration_ms / 1000) : null });
  for (const m of marks.data) items.push({ id: m.id, at: m.created_at, type: "note", out: true, title: "Marked as a yes", body: m.actor_name ? `By ${m.actor_name}` : null, recording: null, seconds: null });
  for (const e of events.data) {
    if (e.kind === "called" || e.kind === "text" || e.kind === "removed") continue;
    if (isReview(e.kind, e.detail)) {
      items.push({ id: e.id, at: e.created_at, type: "note", out: true, title: e.detail === REVIEW_GREEN ? "Marked green after speaking by phone" : "Green mark removed", body: e.actor_name || null, recording: null, seconds: null });
      continue;
    }
    const detail = e.kind === "moved" || e.kind === "rebooked" ? `From ${e.appointment_date} ${e.appointment_time} to ${e.detail}` : e.kind === "outcome" ? ({ show: "Showed up", proceeded: "Showed up and went ahead", signed: "Showed up and signed", noshow: "Didn't show", cleared: "Result cleared" } as Record<string, string>)[e.detail] ?? e.detail : e.detail === "text" ? "They said it by text" : e.detail;
    items.push({ id: e.id, at: e.created_at, type: "note", out: true, title: EVENT_TITLE[e.kind] ?? e.kind, body: [detail, e.actor_name ? `By ${e.actor_name}` : null].filter(Boolean).join(" · ") || null, recording: null, seconds: null });
  }
  items.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  const notes = [
    { label: "Notes from the sales calls", text: l.call_notes }, { label: "Sales rep's notes", text: l.rep_notes },
    { label: hair ? "What the clinic was told" : "What the firm was told", text: b.row.intel_notes },
  ].filter((n): n is { label: string; text: string } => typeof n.text === "string" && !!n.text.trim());
  return {
    callFacts: callFacts(business, b.row, l),
    business, id, name: b.name, phone, email: b.row.patient_email ?? b.row.client_email ?? l.email ?? null, date: b.date, time: b.time,
    status: b.active ? "open" : b.outcome === "noshow" || (b.status === "no_show" && !b.outcome) ? "noshow" : b.status === "cancelled" ? "cancelled" : ["show", "proceeded", "signed"].includes(b.outcome ?? "") ? "showed" : "other",
    refunded: !!b.row.refund_processed_at,
    place: { name: p.clinic_name ?? p.firm_name ?? "Not recorded", phone: p.phone ?? null, address: b.row.location_address ?? ([p.address, p.city, p.state].filter(Boolean).join(", ") || null), who: b.row.doctor_name?.split(" — ")[0] ?? null, zoom: b.row.consult_mode === "zoom" },
    rep: rep.data?.name ?? null, notes, noTexts, items,
  };
}

export async function loadRecording(business: Biz, id: string, source: Biz, callId: string): Promise<Response> {
  const b = await findBookingOrRecord(business, id);
  if (!b) throw new Error(GONE);
  const { data: call, error } = await db().from(source === "hair" ? "call_records" : "legal_call_records").select(source === "hair" ? "phone,recording_sid,recording_url" : "lead_id,recording_sid,recording_url").eq("id", callId).maybeSingle();
  // Only a call with this same client, never any recording by id.
  const theirs = call && (source === "hair" ? phoneKey(call.phone) && phoneKey(call.phone) === phoneKey(b.phone) : business === "legal" && call.lead_id && call.lead_id === b.leadId);
  if (error || !theirs) throw new Error("This recording is not available.");
  const { recordingMediaUrl } = await import("@/legal/lib/call-review.server");
  const legal = source === "legal" ? (await import("@/legal/lib/twilio.server")).twilioEnv() : null;
  const account = legal?.accountSid ?? process.env.TWILIO_ACCOUNT_SID ?? "", token = legal?.authToken ?? process.env.TWILIO_AUTH_TOKEN ?? "";
  const response = await fetch(recordingMediaUrl(account, call.recording_sid, call.recording_url), {
    headers: { Authorization: `Basic ${Buffer.from(`${account}:${token}`).toString("base64")}` }, signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok || !response.body) throw new Error("The recording could not be loaded. Please retry.");
  return new Response(response.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
