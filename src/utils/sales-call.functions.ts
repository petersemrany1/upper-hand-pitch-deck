import { mapChunks, readAllPages } from "@/lib/parallel-reads";
import { ALL_TAB_KEYS, changeHairTab, resolveAllowedTabs, type TabKey } from "@/lib/tab-access";
import { getUserSmsSender, ensureSmsConversation } from "./sms-sender.server";
import { saveSalesOutcome, stampLatestCallOutcome, updateSalesLead } from "./sales-outcome.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { salesCallCounts, dashboardMetrics, conversionPercent, isRankedRep } from "@/lib/leaderboard-metrics";
import { addDays, periodDates, sydneyMidnight } from "@/lib/reporting-period";
import { sydneyTodayISO } from "@/lib/timezone";
import { bookingActor, assertExistingBookingAccess } from "./booking-access.server";
import { consultationMemberLabel } from "@/lib/consultation-team";
import { createServerFn } from "@tanstack/react-start";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logError } from "./error-logger.functions";
import { APP_TIMEZONE } from "@/lib/timezone";
import { norwoodNeedsExpectations } from "@/lib/norwood";
import { abandonedLeadIds } from "@/components/sales-call/abandoned";
import { dateInBookingWindow, trialBookingWindow } from "@/lib/clinic-booking-window";
import { CALENDAR_APPROVAL_ONLY } from "@/lib/calendar-release";
import { futureScheduleSlots, type ClinicSchedule } from "@/lib/clinic-schedule";

type SalesContext = { userId: string; supabase: typeof supabaseAdmin };

// Bind the active, non-clinic staff identity from the caller's session to
// the current confirmed account. Reject stale email/role changes and locks.
async function salesStaff(context: SalesContext, tabs: TabKey[] = [], leadBooking?: string) {
  const actor = leadBooking
    ? await assertExistingBookingAccess(context.supabase, supabaseAdmin, leadBooking)
    : await bookingActor(context.supabase);
  if (!actor.id || (actor.role !== "admin" && actor.role !== "rep")) throw new Error("Sales access required");
  const [account, profile] = await Promise.all([
    supabaseAdmin.auth.admin.getUserById(context.userId),
    supabaseAdmin.from("sales_reps").select("id,role,email,name,first_name,allowed_tabs")
      .eq("id", actor.id).eq("is_active", true).maybeSingle(),
  ]);
  const user = account.data?.user;
  const rep = profile.data;
  if (account.error || profile.error || !user?.email || user.id !== context.userId || !user.email_confirmed_at
    || user.is_anonymous || (user.banned_until && Date.parse(user.banned_until) > Date.now())
    || !rep?.email || rep.role !== actor.role || rep.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new Error("Could not verify caller");
  }
  const allowed = resolveAllowedTabs(actor.role, rep.allowed_tabs);
  if (tabs.length && !tabs.some(tab => allowed.includes(tab))) throw new Error("Sales access required");
  return { ...rep, email: user.email };
}

async function assertAdmin(context: SalesContext): Promise<string> {
  const rep = await salesStaff(context);
  if (rep.role !== "admin") throw new Error("Forbidden: admin only");
  // The signed-in CRM identity must agree with the active booking role.
  // Never choose between two staff records for an account-management action.
  const staff = await context.supabase.rpc("current_sales_rep_id");
  if (staff.error || !staff.data || staff.data !== rep.id) {
    throw new Error("Could not verify administrator");
  }
  return rep.email;
}

// Unassigned enquiries are the shared pool. A booking additionally has
// a frozen owner, which can differ from the current lead assignment.
async function salesLead(context: SalesContext, leadId: string, tabs: TabKey[] = ["sales_portal"], checkBooking = false) {
  if (!leadId) throw new Error("Lead required");
  const actor = await salesStaff(context, tabs, checkBooking ? leadId : undefined);
  const { data, error } = await context.supabase.from("meta_leads")
    .select("id,rep_id").eq("id", leadId).maybeSingle();
  if (error || !data || (actor.role !== "admin" && data.rep_id !== null && data.rep_id !== actor.id)) {
    throw new Error("Lead unavailable");
  }
  return { actor, owner: data.rep_id };
}

const MMS_STATUS_CALLBACK_PATH = "/api/public/hooks/twilio-message-status";

function formatAUPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, "");
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("0")) return "+61" + cleaned.slice(1);
  if (cleaned.startsWith("61")) return "+" + cleaned;
  return "+61" + cleaned;
}

// Always use the stable published domain so Twilio's status webhook can
// reach us regardless of which host (preview/prod) initiated the send.
const PUBLIC_STATUS_CALLBACK_BASE = "https://hairtransplantgroup.lovable.app";
function getMessageStatusCallbackUrl(): string | null {
  try {
    return new URL(MMS_STATUS_CALLBACK_PATH, PUBLIC_STATUS_CALLBACK_BASE).toString();
  } catch {
    return null;
  }
}

/* ───────────────────────── Distance Matrix ───────────────────────── */

export const matchClinicsBySuburb = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { suburb: string }) => ({ suburb: String(data.suburb ?? "").trim() }))
  .handler(async ({ data, context }) => {
    await salesStaff(context, ["sales_portal"]);
    if (!data.suburb) return { success: false as const, error: "Suburb required", clinics: [] };

    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    const { data: clinics, error } = await supabaseAdmin
      .from("clinics")
      .select("id, clinic_name, address, doctor_name")
      .order("clinic_name");

    if (error || !clinics) {
      return { success: false as const, error: error?.message ?? "Failed to load clinics", clinics: [] };
    }

    const withAddr = clinics.filter((c) => !!c.address);
    const ranked: Array<{
      id: string; clinic_name: string; address: string | null; doctor_name: string | null;
      drive_minutes: number | null; drive_text: string | null;
    }> = [];

    if (apiKey && withAddr.length > 0) {
      try {
        const origin = encodeURIComponent(`${data.suburb}, Australia`);
        const dests = withAddr.map((c) => encodeURIComponent(`${c.address}`)).join("|");
        const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${origin}&destinations=${dests}&mode=driving&units=metric&key=${apiKey}`;
        const res = await fetch(url);
        const json = await res.json();
        const elements = json?.rows?.[0]?.elements ?? [];
        withAddr.forEach((c, i) => {
          const el = elements[i];
          const mins = el?.duration?.value ? Math.round(el.duration.value / 60) : null;
          ranked.push({
            id: c.id, clinic_name: c.clinic_name, address: c.address, doctor_name: c.doctor_name,
            drive_minutes: mins, drive_text: el?.duration?.text ?? null,
          });
        });
        ranked.sort((a, b) => (a.drive_minutes ?? 9999) - (b.drive_minutes ?? 9999));
      } catch (err) {
        await logError("matchClinicsBySuburb", err instanceof Error ? err.message : "Distance matrix failed", { suburb: data.suburb });
        for (const c of withAddr) ranked.push({ id: c.id, clinic_name: c.clinic_name, address: c.address, doctor_name: c.doctor_name, drive_minutes: null, drive_text: null });
      }
    } else {
      for (const c of clinics) ranked.push({ id: c.id, clinic_name: c.clinic_name, address: c.address, doctor_name: c.doctor_name, drive_minutes: null, drive_text: null });
    }

    return { success: true as const, clinics: ranked };
  });

/* ───────────────────────── Send MMS ───────────────────────── */

export const sendLeadMms = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; mediaUrl: string; body?: string }) => ({
    leadId: String(data.leadId ?? ""),
    mediaUrl: String(data.mediaUrl ?? ""),
    body: data.body ?? "",
  }))
  .handler(async ({ data, context }) => {
    if (!data.leadId || !data.mediaUrl) return { success: false as const, error: "leadId and mediaUrl required" };

    const { owner } = await salesLead(context, data.leadId);
    const library = await mmsLibrary();
    if (!library.success || !library.images.some(image => image.url === data.mediaUrl)) {
      return { success: false as const, error: "Choose a photo from the message library" };
    }
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    if (!accountSid || !authToken) return { success: false as const, error: "Twilio credentials not configured" };

    const contact = context.supabase.from("meta_leads").select("phone").eq("id", data.leadId);
    const { data: lead } = await (owner === null ? contact.is("rep_id", null) : contact.eq("rep_id", owner)).maybeSingle();
    if (!lead?.phone) return { success: false as const, error: "Lead has no phone" };

    const TWILIO_FROM = await getUserSmsSender(context.supabase, null, true);
    const to = formatAUPhone(lead.phone);
    const params = new URLSearchParams();
    params.set("To", to);
    params.set("From", TWILIO_FROM);
    if (data.body) params.set("Body", data.body);
    params.append("MediaUrl", data.mediaUrl);
    const statusCallback = getMessageStatusCallbackUrl();
    if (statusCallback) params.set("StatusCallback", statusCallback);

    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

    let twilioResult: { sid?: string; message?: string; status?: string } = {};
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Basic ${basicAuth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: params,
      });
      twilioResult = await res.json();
      if (!res.ok) {
        await logError("sendLeadMms", twilioResult.message || "Twilio MMS failed", { to, raw: twilioResult });
        return { success: false as const, error: twilioResult.message || `Twilio error ${res.status}` };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      await logError("sendLeadMms", msg, { to });
      return { success: false as const, error: msg };
    }

    // Persist to sms_threads + sms_messages
    const threadId = await ensureSmsConversation(to, TWILIO_FROM);
    if (threadId) {
      await supabaseAdmin.from("sms_messages").insert({
        sender_user_id: context.userId,
        thread_id: threadId, lead_id: data.leadId, phone: to, direction: "outbound",
        body: data.body || null, media_urls: [data.mediaUrl],
        twilio_message_sid: twilioResult.sid ?? null, status: twilioResult.status ?? "queued",
        from_number: TWILIO_FROM, to_number: to,
      });
    }
    return { success: true as const, sid: twilioResult.sid };
  });

/* ───────────────────────── List MMS images ───────────────────────── */

export const listMmsImages = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await salesStaff(context, ["sales_portal"]);
    return mmsLibrary();
  });

async function mmsLibrary() {
  const { data, error } = await supabaseAdmin.storage.from("mms-images").list("", { limit: 100 });
  if (error) return { success: false as const, error: error.message, images: [] };
  const images = (data ?? [])
    .filter((f) => f.name && !f.name.startsWith("."))
    .map((f) => {
      const { data: pub } = supabaseAdmin.storage.from("mms-images").getPublicUrl(f.name);
      return { name: f.name, url: pub.publicUrl };
    });
  return { success: true as const, images };
}

/* ───────────────────────── AI Coach (Claude streaming) ───────────────────────── */

const COACH_SYSTEM = `You are an expert sales coach specialising in NEPQ (Neuro-Emotional Persuasion Questioning) and the following sales framework in this exact order: Mindset → Opening (name, who you are, reference enquiry, pre-empt callback) → Discovery (clinical questions + WHY NOW + echoing) → Amplification (reflect pain back in one sentence, get the yes) → Education (knowledge check, product simply explained, connect to their situation) → Audiobook (paint the picture using their exact words, 2+ specific references, frame as tomorrow without the problem, then silence) → Commitment (open question only, no off-ramps) → Price and Sell (personalise to doctor, price journey in exact order) → Finance Check → Booking. Analyse the following call notes and give direct specific feedback on: 1) Did they follow the framework in order? 2) Did they use the correct opening? 3) Did they find the WHY NOW? 4) Did they amplify correctly by reflecting pain back? 5) Did they paint a genuine audiobook picture using the lead's own words? 6) Did they ask for commitment the right way with no off-ramps? 7) What was the strongest part of this call? 8) What one thing would have changed the outcome most? Be direct. Be specific. Be motivating. No vague feedback. Talk to them like a coach who cares.`;

// Server route handles streaming; this is a simple non-stream wrapper as fallback.
export const analyseCallNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { notes: string }) => ({ notes: String(data.notes ?? "") }))
  .handler(async ({ data, context }) => {
    await salesStaff(context, ["sales_portal"]);
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return { success: false as const, error: "ANTHROPIC_API_KEY not configured" };
    if (!data.notes.trim()) return { success: false as const, error: "Call notes are empty" };

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          system: COACH_SYSTEM,
          messages: [{ role: "user", content: `Call notes:\n\n${data.notes}` }],
        }),
      });
      const json = await res.json();
      if (!res.ok) return { success: false as const, error: json?.error?.message ?? `Claude error ${res.status}` };
      const text = json?.content?.[0]?.text ?? "";
      return { success: true as const, text };
    } catch (err) {
      return { success: false as const, error: err instanceof Error ? err.message : "Network error" };
    }
  });

/* Generate amplification + audiobook pre-fill from discovery notes */
export const discoveryToAmpAudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { notes: string }) => ({ notes: String(data.notes ?? "") }))
  .handler(async ({ data, context }) => {
    await salesStaff(context, ["sales_portal"]);
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return { success: false as const, error: "ANTHROPIC_API_KEY not configured" };
    if (!data.notes.trim()) return { success: false as const, error: "Discovery notes are empty" };

    const system = "You are a sales coach. Based on these discovery notes from a hair transplant sales call, generate two things: 1) An amplification sentence that reflects the lead's pain back to them in one sentence using this format: 'So let me make sure I understand... You've been dealing with [pain] for [timeframe], it's affecting [impacts], and you're tired of [consequences]... is that right?' 2) An audiobook picture moment: one sentence that paints a picture of their life after a successful hair transplant, using specific details from the notes, framed as waking up tomorrow without the problem. Return ONLY valid JSON with no surrounding prose: {\"amplification\": \"...\", \"audiobook\": \"...\"}";

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 800,
          system,
          messages: [{ role: "user", content: `Discovery notes:\n\n${data.notes}` }],
        }),
      });
      const json = await res.json();
      if (!res.ok) return { success: false as const, error: json?.error?.message ?? `Claude error ${res.status}` };
      const text: string = json?.content?.[0]?.text ?? "";
      // Try to parse JSON; tolerate code fences or stray text by grabbing the first {...} block.
      let parsed: { amplification?: string; audiobook?: string } | null = null;
      try { parsed = JSON.parse(text); } catch {
        const m = text.match(/\{[\s\S]*\}/);
        if (m) { try { parsed = JSON.parse(m[0]); } catch { /* ignore */ } }
      }
      if (!parsed?.amplification || !parsed?.audiobook) {
        return { success: false as const, error: "Could not parse AI response" };
      }
      return { success: true as const, amplification: parsed.amplification, audiobook: parsed.audiobook };
    } catch (err) {
      return { success: false as const, error: err instanceof Error ? err.message : "Network error" };
    }
  });

/* ───────────────────────── Finance check + booking persist ───────────────────────── */

export const saveFinanceCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; eligible: boolean; answers: Record<string, unknown> }) => ({
    leadId: String(data.leadId ?? ""), eligible: !!data.eligible, answers: data.answers ?? {},
  }))
  .handler(async ({ data, context }) => {
    if (!data.leadId) return { success: false as const, error: "leadId required" };
    const { owner } = await salesLead(context, data.leadId);
    const { error } = await updateSalesLead(context.supabase, data.leadId, owner, {
      finance_eligible: data.eligible,
      finance_form_answers: data.answers as never,
      updated_at: new Date().toISOString(),
    });
    if (error) return { success: false as const, error: error.message };
    return { success: true as const };
  });

export const saveBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; clinicId: string | null; doctorId: string | null; date: string; time: string; repId?: string | null; promoteStatus?: boolean; norwoodLevel?: number | null; expectationsSet?: boolean | null }) => ({
    leadId: String(data.leadId ?? ""), clinicId: data.clinicId ?? null,
    doctorId: data.doctorId ?? null,
    date: String(data.date ?? ""), time: String(data.time ?? ""),
    repId: data.repId ?? null,
    // Hair loss stage (Norwood 1–7). Required before an appointment can be
    // booked; Norwood 5+ additionally requires the advisor to confirm that
    // realistic expectations were set with the patient.
    norwoodLevel: data.norwoodLevel == null ? null : Number(data.norwoodLevel),
    expectationsSet: data.expectationsSet === true ? true : data.expectationsSet === false ? false : null,
    // When true (Book button click), the server also promotes meta_leads.status
    // to "booked_deposit_paid" — atomically, only after clinic_appointments is
    // confirmed to exist so enforce_booking_before_status_lock can never block us.
    promoteStatus: data.promoteStatus === true,
  }))
  .handler(async ({ data, context }) => {
    const { actor, owner } = await salesLead(context, data.leadId, ["sales_portal", "appointments"], true);
    if (actor.role !== "admin" || !data.repId) data.repId = actor.id;
    if (!data.leadId || !data.clinicId || !data.doctorId || !data.date || !data.time) {
      return { success: false as const, error: "Lead, clinic, consultation team member, date and time are required" };
    }
    // Check before touching the lead; the database trigger is the final guard
    // for other writers and changes made while this form was open.
    const [{ data: terms, error: termsError }, { data: prior, error: priorError }] = await Promise.all([
      supabaseAdmin.from("clinic_trials").select("*").eq("clinic_id", data.clinicId).maybeSingle(),
      supabaseAdmin.from("clinic_appointments").select("clinic_id, is_free_trial").eq("lead_id", data.leadId).maybeSingle(),
    ]);
    if (termsError || priorError) return { success: false as const, error: "Could not check clinic availability. Please try again." };
    if (!(prior?.is_free_trial && prior.clinic_id === data.clinicId) && !dateInBookingWindow(trialBookingWindow(terms), data.date, sydneyTodayISO())) {
      return { success: false as const, error: "This clinic is not accepting new bookings for that date. Choose another available date or contact Admin." };
    }
    const norwood = data.norwoodLevel;
    if (norwood == null || !Number.isFinite(norwood) || norwood < 1 || norwood > 7) {
      return { success: false as const, error: "Select the patient's Norwood level (1–7) before booking" };
    }
    if (norwoodNeedsExpectations(norwood) && data.expectationsSet !== true) {
      return { success: false as const, error: "Set expectations with the patient before booking the appointment" };
    }
    const { data: doctor, error: doctorErr } = await supabaseAdmin
      .from("partner_doctors")
      .select("id, clinic_id, name, title")
      .eq("conducts_consultations", true)
      .eq("id", data.doctorId)
      .eq("clinic_id", data.clinicId)
      .eq("is_active", true)
      .maybeSingle();
    if (doctorErr || !doctor) {
      return { success: false as const, error: "The selected consultation team member is not available at this clinic. Please select the clinic and team member again." };
    }
    if (!CALENDAR_APPROVAL_ONLY) {
      const { data: schedule, error: scheduleError } = await (supabaseAdmin as any).rpc("get_clinic_schedule", { p_clinic: data.clinicId });
      const { data: existingAppointment, error: existingError } = await supabaseAdmin.from("clinic_appointments").select("id").eq("lead_id", data.leadId).maybeSingle();
      if (scheduleError || existingError || !schedule) return { success: false as const, error: "Could not check clinic availability. Please try again." };
      const current = schedule as ClinicSchedule;
      const existingDuration = current.appointments.find(a => a.id === existingAppointment?.id)?.consultation_duration_minutes;
      current.appointments = current.appointments.filter(a => a.id !== existingAppointment?.id);
      if (!futureScheduleSlots(current, data.date, new Date(), existingDuration ?? undefined).some(slot => slot.time === data.time.slice(0, 5))) return { success: false as const, error: "That appointment no longer fits the clinic calendar. Choose another time." };
    }
    // Prepare the lead update; reserve the appointment before changing its schedule.
    // Also reassign rep_id to the rep actually booking — credits the booking
    // to whoever closed it, not whoever first touched the lead.
    const updatePayload: {
      booking_date: string; booking_time: string; clinic_id: string | null;
      updated_at: string; rep_id?: string;
      norwood_level: number;
      expectations_set?: boolean;
      expectations_set_by?: string | null;
      expectations_set_at?: string;
    } = {
      booking_date: data.date, booking_time: data.time, clinic_id: data.clinicId,
      updated_at: new Date().toISOString(),
      norwood_level: norwood,
    };
    if (data.repId) updatePayload.rep_id = data.repId;
    if (data.expectationsSet === true) {
      updatePayload.expectations_set = true;
      updatePayload.expectations_set_by = data.repId ?? null;
      updatePayload.expectations_set_at = new Date().toISOString();
    }
    // Step 2: mirror into clinic_appointments so the slot is reserved and the
    // enforce_booking_before_status_lock trigger will accept our status change.
    // Intel notes are NOT written here — they are snapshotted only when the
    // handover email is sent.
    let savedAppointmentId: string | null = null;
    if (data.clinicId) {
      const { data: leadRow } = await context.supabase
        .from("meta_leads")
        .select("rep_id, first_name, last_name, phone, email, deposit_amount, stripe_payment_intent_id, square_payment_id")
        .eq("id", data.leadId)
        .maybeSingle();
      if (!leadRow || leadRow.rep_id !== owner) throw new Error("Lead unavailable");
      const patientName = `${leadRow?.first_name ?? ""} ${leadRow?.last_name ?? ""}`.trim() || "Patient";
      const { data: existing, error: existingErr } = await context.supabase
        .from("clinic_appointments")
        .select("id, deposit_amount, stripe_payment_intent_id, square_payment_id")
        .eq("lead_id", data.leadId)
        .limit(1);
      if (existingErr) throw new Error("Could not check existing booking");
      const nowIso = new Date().toISOString();
      const payload: any = {
        clinic_id: data.clinicId,
        doctor_id: doctor.id,
        doctor_name: consultationMemberLabel(doctor),
        lead_id: data.leadId,
        patient_name: patientName,
        patient_phone: leadRow?.phone ?? null,
        patient_email: leadRow?.email ?? null,
        appointment_date: data.date,
        appointment_time: data.time,
        norwood_level: norwood,
        expectations_set: data.expectationsSet === true ? true : null,
      };
      // Carry over deposit info from meta_leads if the payment (Square or
      // Stripe) landed before the booking row was created, so the clinic's
      // refund goes back through the same processor.
      if (leadRow?.square_payment_id) {
        payload.square_payment_id = leadRow.square_payment_id;
        payload.payment_processor = "square";
      } else if (leadRow?.stripe_payment_intent_id) {
        payload.stripe_payment_intent_id = leadRow.stripe_payment_intent_id;
        payload.payment_processor = "stripe";
      }
      if (leadRow?.deposit_amount != null) payload.deposit_amount = leadRow.deposit_amount;
      if (existing && existing.length > 0) {
        // Don't overwrite deposit fields already set on the appointment.
        if (existing[0].stripe_payment_intent_id || existing[0].square_payment_id) {
          delete payload.stripe_payment_intent_id;
          delete payload.square_payment_id;
          delete payload.payment_processor;
        }
        if (existing[0].deposit_amount != null) delete payload.deposit_amount;
        payload.booked_at = nowIso;
        const { data: changed, error: apptErr } = await context.supabase
          .from("clinic_appointments")
          .update(payload)
          .eq("id", existing[0].id).eq("lead_id", data.leadId).select("id").maybeSingle();
        if (!apptErr && !changed) throw new Error("Booking unavailable");
        if (apptErr) {
          await logError("saveBooking.appointmentUpdate", apptErr.message, { leadId: data.leadId });
          return { success: false as const, error: `Could not update clinic appointment: ${apptErr.message}` };
        }
      } else {
        // Plain insert: the lead uniqueness index is PARTIAL
        // (WHERE lead_id IS NOT NULL), which ON CONFLICT cannot target — an
        // upsert here fails with "no unique or exclusion constraint matching
        // the ON CONFLICT specification". A competing booking must be reviewed.
        const { error: apptErr } = await context.supabase
          .from("clinic_appointments")
          .insert({ ...payload, ...(data.repId ? { booking_rep_id: data.repId } : {}), intel_notes: null, booked_at: nowIso });
        if (apptErr) {
          const isDuplicate =
            (apptErr as { code?: string }).code === "23505" ||
            /duplicate key/i.test(apptErr.message);
          if (isDuplicate) {
            return { success: false as const, error: "This patient was just booked by another request. Refresh to review the saved appointment." };
          } else {
            await logError("saveBooking.appointmentInsert", apptErr.message, { leadId: data.leadId });
            return { success: false as const, error: `Could not create clinic appointment: ${apptErr.message}` };
          }
        }
      }


      // Verify the row actually exists before we try to promote status —
      // otherwise enforce_booking_before_status_lock will reject us.
      const { data: verifyAppt } = await supabaseAdmin
        .from("clinic_appointments")
        .select("id")
        .eq("lead_id", data.leadId)
        .limit(1);
      if (!verifyAppt || verifyAppt.length === 0) {
        await logError("saveBooking.appointmentMissing", "clinic_appointments row not found after upsert", { leadId: data.leadId });
        return { success: false as const, error: "Clinic appointment could not be reserved. Please retry." };
      }
      savedAppointmentId = verifyAppt[0].id;
    }

    // A rejected/racing slot must not leave an unreserved date on the lead.
    const { error } = await updateSalesLead(context.supabase, data.leadId, owner, updatePayload);
    if (error) return { success: false as const, error: error.message };

    // Step 3: promote status IF this call came from the Book button and a
    // clinic is set (no clinic = no appointment = trigger would block us).
    if (data.promoteStatus && data.clinicId) {
      const { error: statusErr } = await updateSalesLead(context.supabase, data.leadId, data.repId,
        { status: "booked_deposit_paid", updated_at: new Date().toISOString() });
      if (statusErr) {
        await logError("saveBooking.statusPromote", statusErr.message, { leadId: data.leadId });
        return { success: false as const, error: `Booked, but status update failed: ${statusErr.message}` };
      }
      await stampLatestCallOutcome(context.supabase, data.leadId, "booked_deposit_paid", data.repId);
    }

    // The appointment trigger owns the schedule/provider and resets flags only
    // on a real reschedule. Re-saving an unchanged booking must not resend SMS.
    try {
      if (savedAppointmentId) {
        const { error: reminderError } = await context.supabase
          .from("appointment_reminders")
          .update({ status: "confirmed" })
          .eq("appointment_id", savedAppointmentId);
        if (reminderError) throw reminderError;
      }
    } catch (e) {
      console.error("[saveBooking] reminder refresh failed", e);
    }
    return {
      success: true as const,
      booking: {
        id: savedAppointmentId,
        clinicId: data.clinicId,
        doctorId: doctor.id,
        doctorName: consultationMemberLabel(doctor),
        date: data.date,
        time: data.time,
      },
    };
  });


/**
 * Records the patient's hair-loss stage (Norwood 1–7) on the lead, plus — for
 * Norwood 5+ — the advisor's confirmation that realistic expectations were set
 * (who confirmed it and when). Saved as soon as the advisor answers, so the
 * answer survives even if the booking isn't completed on this call.
 */
export const saveNorwoodExpectations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; norwoodLevel: number; expectationsSet?: boolean | null; repId?: string | null }) => ({
    leadId: String(data.leadId ?? ""),
    norwoodLevel: Number(data.norwoodLevel),
    expectationsSet: data.expectationsSet === true ? true : data.expectationsSet === false ? false : null,
    repId: data.repId ?? null,
  }))
  .handler(async ({ data, context }) => {
    if (!data.leadId) return { success: false as const, error: "leadId required" };
    const { actor, owner } = await salesLead(context, data.leadId, ["sales_portal"], true);
    if (actor.role !== "admin" || !data.repId) data.repId = actor.id;
    const n = data.norwoodLevel;
    if (!Number.isFinite(n) || n < 1 || n > 7) {
      return { success: false as const, error: "Norwood level must be between 1 and 7" };
    }
    const patch: {
      norwood_level: number;
      updated_at: string;
      expectations_set?: boolean;
      expectations_set_by?: string | null;
      expectations_set_at?: string;
    } = {
      norwood_level: n,
      updated_at: new Date().toISOString(),
    };
    if (data.expectationsSet === true) {
      patch.expectations_set = true;
      patch.expectations_set_by = data.repId ?? null;
      patch.expectations_set_at = new Date().toISOString();
    } else if (data.expectationsSet === false) {
      patch.expectations_set = false;
    }
    const { error } = await updateSalesLead(context.supabase, data.leadId, owner, patch);
    if (error) return { success: false as const, error: error.message };
    // Keep an already-created appointment row in step (a re-book on the same lead).
    const { error: appointmentError } = await context.supabase
      .from("clinic_appointments")
      .update({
        norwood_level: n,
        ...(data.expectationsSet === true ? { expectations_set: true } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("lead_id", data.leadId);
    if (appointmentError) return { success: false as const, error: "Could not update booking" };
    return { success: true as const };
  });

export const clearBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: {
    action: "reset" | "cancel" | "no_show";
    appointmentId: string | null; leadId: string | null; reminderId: string | null;
    date: string | null; time: string | null;
  }) => data)
  .handler(async ({ data, context }) => {
    const retry = { success: false as const, error: "Booking not updated. Refresh and check its current details." };
    if (!data?.date || !data.time || !["reset", "cancel", "no_show"].includes(data.action)
      || (data.action === "reset" ? !data.leadId || !data.appointmentId : !data.reminderId)) return retry;
    const tabs: TabKey[] = [data.action === "reset" ? "sales_portal" : "appointments"];
    const { actor, owner } = data.leadId
      ? await salesLead(context, data.leadId, tabs, true)
      : { actor: await salesStaff(context, tabs), owner: null };
    // The caller cannot delete appointments directly under the existing row
    // policies. Commit the reminder, appointment and lead together or none.
    const { data: committed, error } = await (supabaseAdmin as unknown as SupabaseClient)
      .rpc("sales_booking_decision_v1", {
        p_actor: actor.id, p_owner: owner, p_lead: data.leadId, p_appointment: data.appointmentId,
        p_reminder: data.reminderId, p_date: data.date, p_time: data.time, p_action: data.action,
      });
    if (error || committed !== true) return retry;
    return { success: true as const };
  });

export const updateLeadStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; status: string; callbackAt?: string }) => {
    if (data.callbackAt !== undefined && (data.status !== "callback_scheduled" || !Number.isFinite(Date.parse(data.callbackAt)))) {
      throw new Error("Invalid callback date or time");
    }
    return { leadId: String(data.leadId ?? ""), status: String(data.status ?? ""),
      callbackAt: data.callbackAt === undefined ? undefined : new Date(data.callbackAt).toISOString() };
  })
  .handler(async ({ data, context }) => {
    if (data.status === "cancelled" || data.status === "no_show") {
      return { success: false as const, error: "Update this booking on the Appointments page." };
    }
    const { actor, owner } = await salesLead(context, data.leadId, ["sales_portal"], true);
    return saveSalesOutcome(context.supabase, data, owner, actor.id);
  });

export const saveCallNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; notes: string }) => ({
    leadId: String(data.leadId ?? ""), notes: String(data.notes ?? ""),
  }))
  .handler(async ({ data, context }) => {
    if (!data.leadId) return { success: false as const, error: "leadId required" };
    const { owner } = await salesLead(context, data.leadId);
    const { error } = await updateSalesLead(context.supabase, data.leadId, owner,
      { call_notes: data.notes, updated_at: new Date().toISOString() });
    if (error) return { success: false as const, error: error.message };
    return { success: true as const };
  });

// Reference implementation for the "correct" call_records insert pattern.
// Currently unused at runtime — the live outbound flow goes through the
// browser Twilio SDK (useTwilioDevice.ts -> insertCallRow) and the
// voice-outbound edge function, both of which now mirror the lead_id +
// rep_id pattern below. Keep this in sync with those writers.
export const logCallAttempt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: {
    leadId: string; repId: string | null; outcome: "no_answer" | "connected";
    attemptNumber: number; dialNumber: number; dayNumber: number; timeSlot: string;
    durationSeconds?: number;
  }) => data)
  .handler(async ({ data, context }) => {
    if (!data.leadId) return { success: false as const, error: "leadId required" };
    const { actor, owner } = await salesLead(context, data.leadId);
    if (!["no_answer", "connected"].includes(data.outcome)) throw new Error("Invalid call outcome");
    const { error } = await context.supabase.from("call_records").insert({
      lead_id: data.leadId, rep_id: actor.id, outcome: data.outcome,
      attempt_number: data.attemptNumber, dial_number: data.dialNumber,
      day_number: data.dayNumber, time_slot: data.timeSlot,
      duration_seconds: data.durationSeconds ?? null,
      status: data.outcome === "connected" ? "completed" : "no-answer",
      direction: "outbound",
    });
    if (error) return { success: false as const, error: error.message };
    if (data.outcome === "connected") {
      const { error: leadError } = await updateSalesLead(context.supabase, data.leadId, owner,
        { status: "contacted", updated_at: new Date().toISOString() });
      if (leadError) return { success: false as const, error: leadError.message };
    }
    return { success: true as const };
  });

/* ───────────────────────── Rep mapping ───────────────────────── */

export const ensureRepForEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { email: string; name?: string }) => ({
    email: String(data.email ?? "").toLowerCase().trim(), name: data.name ?? "",
  }))
  .handler(async ({ data, context }) => {
    // This is a self lookup. Only the admin add/invite flows can create staff.
    const rep = await salesStaff(context);
    if (rep.email.toLowerCase() !== data.email) return { success: false as const, error: "Account mismatch", rep: null };
    return { success: true as const, rep: { id: rep.id, first_name: rep.first_name, name: rep.name } };
  });


export const addRep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { name: string; email: string }) => ({
    name: String(data.name ?? "").trim(), email: String(data.email ?? "").toLowerCase().trim(),
  }))
  .handler(async ({ data, context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: e instanceof Error ? e.message : "Forbidden" };
    }
    if (!data.name) return { success: false as const, error: "Name required" };
    const { data: created, error } = await supabaseAdmin.from("sales_reps")
      .insert({ name: data.name, email: data.email || null }).select("*").single();
    if (error) return { success: false as const, error: error.message };
    return { success: true as const, rep: created };
  });

/* Invite a new rep: sends Supabase auth invite email + creates sales_reps row */
export const inviteRep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { firstName: string; lastName: string; email: string; role?: "rep" | "admin" | "caller"; password?: string; allowedTabs?: string[] | null }) => ({
    firstName: String(data.firstName ?? "").trim(),
    lastName: String(data.lastName ?? "").trim(),
    email: String(data.email ?? "").toLowerCase().trim(),
    role: data.role === "admin" ? ("admin" as const) : data.role === "caller" ? ("caller" as const) : ("rep" as const),
    password: typeof data.password === "string" && data.password.length > 0 ? data.password : undefined,
    allowedTabs: Array.isArray(data.allowedTabs)
      ? data.allowedTabs.filter((t): t is string => typeof t === "string").slice(0, 32)
      : null,
  }))
  .handler(async ({ data, context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.firstName) return { success: false as const, error: "First name required" };
    if (!data.lastName) return { success: false as const, error: "Last name required" };
    if (!data.email) return { success: false as const, error: "Username or email required" };
    const manualPassword = data.password;
    // In invite-link mode we MUST have a real email. In manual-password mode, allow a username
    // (no @) and synthesize an internal email so Supabase auth accepts it.
    if (!manualPassword && !data.email.includes("@")) {
      return { success: false as const, error: "A real email is required to send an invite link. Switch to 'I'll set a password' to use a username." };
    }
    if (manualPassword && manualPassword.length < 8) {
      return { success: false as const, error: "Password must be at least 8 characters" };
    }
    if (!data.email.includes("@")) {
      const safe = data.email.replace(/[^a-z0-9._-]/g, "");
      if (!safe) return { success: false as const, error: "Username must contain letters or numbers" };
      data.email = `${safe}@team.hairtransplantgroup.app`;
    }

    const fullName = `${data.firstName} ${data.lastName}`.trim();

    const { data: existing } = await supabaseAdmin.from("sales_reps")
      .select("*").ilike("email", data.email).maybeSingle();
    if (existing) return { success: false as const, error: "A rep with that email already exists" };

    const siteUrl = process.env.SITE_URL || "https://hairtransplantgroup.lovable.app";

    // Email is only required when we're sending an invite link (no manual password).
    const resendKey = process.env.RESEND_API_KEY;
    const lovableKey = process.env.LOVABLE_API_KEY;
    if (!manualPassword && (!resendKey || !lovableKey)) {
      return { success: false as const, error: "Email service not configured (missing RESEND_API_KEY or LOVABLE_API_KEY)" };
    }

    const rollbackAuthUser = async (userId: string | undefined) => {
      if (!userId) return;
      try { await supabaseAdmin.auth.admin.deleteUser(userId); } catch (e) {
        await logError("inviteRep.rollback", (e as Error).message, { email: data.email, userId });
      }
    };

    const findAuthUserByEmail = async (email: string) => {
      const needle = email.toLowerCase().trim();
      for (let page = 1; page <= 10; page += 1) {
        const { data: list, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw error;
        const match = list?.users.find((u) => u.email?.toLowerCase().trim() === needle);
        if (match) return match;
        if (!list?.users.length || list.users.length < 200) return null;
      }
      return null;
    };

    // 1. Create the auth user. If a previous attempt created the auth account
    // but failed before the sales_reps row, reuse it and finish the team row.
    const { data: createdUser, error: createUserErr } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      email_confirm: true,
      password: manualPassword,
      user_metadata: { first_name: data.firstName, last_name: data.lastName, full_name: fullName },
    });
    let newUserId = createdUser.user?.id;
    let createdNewAuthUser = Boolean(newUserId);
    if (createUserErr) {
      const alreadyExists = /already\s+(registered|exists)|user.*already/i.test(createUserErr.message);
      if (!alreadyExists) {
        await logError("inviteRep", createUserErr.message, { email: data.email });
        return { success: false as const, error: createUserErr.message };
      }
      try {
        const existingAuthUser = await findAuthUserByEmail(data.email);
        if (!existingAuthUser?.id) {
          await logError("inviteRep", createUserErr.message, { email: data.email, recovery: "auth user exists but could not be found" });
          return { success: false as const, error: createUserErr.message };
        }
        newUserId = existingAuthUser.id;
        createdNewAuthUser = false;
        if (manualPassword) {
          const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(existingAuthUser.id, {
            password: manualPassword,
            email_confirm: true,
            user_metadata: { first_name: data.firstName, last_name: data.lastName, full_name: fullName },
          });
          if (updateErr) return { success: false as const, error: updateErr.message };
        }
      } catch (e) {
        await logError("inviteRep.recoverAuthUser", (e as Error).message, { email: data.email });
        return { success: false as const, error: `Account exists, but failed to recover it: ${(e as Error).message}` };
      }
    }

    // If manual password mode: skip the email + link generation entirely.
    if (!manualPassword) {
      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: "recovery",
        email: data.email,
        options: { redirectTo: `${siteUrl}/reset-password` },
      });
      if (linkErr || !linkData.properties?.action_link) {
        await rollbackAuthUser(newUserId);
        const msg = linkErr?.message || "Failed to generate invite link";
        await logError("inviteRep", msg, { email: data.email });
        return { success: false as const, error: msg };
      }
      const actionLink = linkData.properties.action_link;

      const html = `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111">
          <h2 style="margin:0 0 12px">You've been invited to Bold Portal</h2>
          <p>Hi ${data.firstName},</p>
          <p>You've been added as a sales rep. Click the button below to set your password and sign in.</p>
          <p style="margin:24px 0">
            <a href="${actionLink}" style="background:#111;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">Set your password</a>
          </p>
          <p style="font-size:12px;color:#666">Or paste this link in your browser:<br>${actionLink}</p>
        </div>`;

      const sendVia = async (from: string, to: string) => {
        const resp = await fetch("https://connector-gateway.lovable.dev/resend/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${lovableKey}`,
            "X-Connection-Api-Key": resendKey!,
          },
          body: JSON.stringify({
            from,
            to: [to],
            subject: "You've been invited to Bold Portal",
            reply_to: "admin@bold-patients.com",
            html,
          }),
        });
        const body = await resp.text();
        return { ok: resp.ok, status: resp.status, body };
      };

      const explainResendError = (status: number, body: string): string => {
        let parsed: { message?: string; name?: string } = {};
        try { parsed = JSON.parse(body); } catch { /* ignore */ }
        const msg = parsed.message || body || "Unknown error";
        if (/domain is not verified/i.test(msg)) return "The verified sender domain rejected this invite email.";
        if (/can only send testing emails to your own email/i.test(msg)) return "The email provider rejected this recipient while in testing mode.";
        if (status === 429) return "Email rate limit hit. Try again in a few seconds.";
        return `Email send failed (${status}): ${msg}`;
      };

      let sendResult: { ok: boolean; status: number; body: string };
      try {
        sendResult = await sendVia("Bold Portal <admin@bold-patients.com>", data.email);
      } catch (e) {
        await rollbackAuthUser(newUserId);
        await logError("inviteRep:resend", (e as Error).message, { email: data.email });
        return { success: false as const, error: `Email send threw: ${(e as Error).message}` };
      }

      if (!sendResult.ok) {
        await rollbackAuthUser(newUserId);
        const friendly = explainResendError(sendResult.status, sendResult.body);
        await logError("inviteRep:resend", `Resend send failed [${sendResult.status}]: ${sendResult.body}`, { email: data.email });
        return { success: false as const, error: friendly };
      }
    }

    // Insert the sales_reps row.
    const { data: created, error: insertErr } = await supabaseAdmin.from("sales_reps")
      .insert({
        name: fullName,
        first_name: data.firstName,
        last_name: data.lastName,
        email: data.email,
        role: data.role,
        allowed_tabs: data.role === "admin" ? null : data.allowedTabs,
      } as never).select("*").single();
    if (insertErr) {
      if (createdNewAuthUser) await rollbackAuthUser(newUserId);
      await logError("inviteRep.insert", insertErr.message, { email: data.email, role: data.role });
      return { success: false as const, error: `Account created, but failed to save rep row: ${insertErr.message}` };
    }
    return { success: true as const, rep: created, userId: newUserId ?? null, mode: manualPassword ? ("password" as const) : ("invite" as const) };
  });

/* List reps for the team management screen — admin only */
export const listReps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message, reps: [] };
    }
    const { data, error } = await supabaseAdmin.from("sales_reps")
      .select("*").order("created_at", { ascending: true });
    if (error) return { success: false as const, error: error.message, reps: [] };
    return { success: true as const, reps: data ?? [] };
  });

export const setRepPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; tab: TabKey; checked: boolean }) => {
    if (!ALL_TAB_KEYS.includes(data.tab) || typeof data.checked !== "boolean") throw new Error("Invalid permission");
    return data;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: rep, error } = await supabaseAdmin.from("sales_reps").select("role,allowed_tabs")
      .eq("id", data.id).eq("is_active", true).single();
    if (error) throw error;
    const role = ["caller", "clinic_setter"].includes(rep.role) ? "caller" : rep.role === "admin" ? "admin" : "rep";
    const next = changeHairTab(role, rep.allowed_tabs, data.tab, data.checked);
    let update = supabaseAdmin.from("sales_reps").update({ allowed_tabs: next })
      .eq("id", data.id).eq("role", rep.role).eq("is_active", true);
    update = rep.allowed_tabs === null ? update.is("allowed_tabs", null) : update.filter("allowed_tabs", "eq", "{" + rep.allowed_tabs.map(v => JSON.stringify(v)).join(",") + "}");
    const saved = await update.select("id").maybeSingle();
    if (saved.error) throw saved.error;
    if (!saved.data) throw new Error("Access changed in another session. Refresh and try again.");
    return next;
  });

/* Update an existing rep's name fields — admin only */
export const updateRep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; firstName: string; lastName: string; allowedTabs?: string[] | null }) => ({
    id: String(data.id ?? ""),
    firstName: String(data.firstName ?? "").trim(),
    lastName: String(data.lastName ?? "").trim(),
    allowedTabs: data.allowedTabs === undefined
      ? undefined
      : Array.isArray(data.allowedTabs)
        ? data.allowedTabs.filter((t): t is string => typeof t === "string").slice(0, 32)
        : null,
  }))
  .handler(async ({ data, context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };
    const fullName = `${data.firstName} ${data.lastName}`.trim();
    const updatePayload: Record<string, unknown> = { first_name: data.firstName, last_name: data.lastName, name: fullName };
    if (data.allowedTabs !== undefined) updatePayload.allowed_tabs = data.allowedTabs;
    const { data: updated, error } = await supabaseAdmin.from("sales_reps")
      .update(updatePayload as never)
      .eq("id", data.id).select("*").single();
    if (error) return { success: false as const, error: error.message };
    return { success: true as const, rep: updated };
  });

/* Set/reset a rep's password — admin only */
export const setRepPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; password: string }) => ({
    id: String(data.id ?? ""),
    password: String(data.password ?? ""),
  }))
  .handler(async ({ data, context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };
    if (!data.password || data.password.length < 6) {
      return { success: false as const, error: "Password must be at least 6 characters" };
    }
    const { data: rep } = await supabaseAdmin.from("sales_reps")
      .select("email").eq("id", data.id).maybeSingle();
    if (!rep?.email) return { success: false as const, error: "Rep email not found" };
    try {
      const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
      const match = list?.users.find((u) => u.email?.toLowerCase() === rep.email!.toLowerCase());
      if (!match) return { success: false as const, error: "Auth user not found" };
      const { error } = await supabaseAdmin.auth.admin.updateUserById(match.id, { password: data.password });
      if (error) return { success: false as const, error: error.message };
      return { success: true as const };
    } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
  });

/* Update a rep's email (both auth.users and sales_reps) — admin only */
export const updateRepEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; email: string }) => ({
    id: String(data.id ?? ""),
    email: String(data.email ?? "").trim().toLowerCase(),
  }))
  .handler(async ({ data, context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };
    if (!data.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      return { success: false as const, error: "Invalid email address" };
    }
    const { data: rep } = await supabaseAdmin.from("sales_reps")
      .select("email").eq("id", data.id).maybeSingle();
    if (!rep?.email) return { success: false as const, error: "Rep not found" };
    try {
      const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
      const match = list?.users.find((u) => u.email?.toLowerCase() === rep.email!.toLowerCase());
      if (match) {
        const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(match.id, { email: data.email, email_confirm: true });
        if (authErr) return { success: false as const, error: authErr.message };
      }
      const { error } = await supabaseAdmin.from("sales_reps")
        .update({ email: data.email } as never)
        .eq("id", data.id);
      if (error) return { success: false as const, error: error.message };
      return { success: true as const };
    } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
  });




export const updateRepRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; role: "admin" | "rep" | "caller" }) => ({
    id: String(data.id ?? ""),
    role: data.role === "admin" ? ("admin" as const) : data.role === "caller" ? ("caller" as const) : ("rep" as const),
  }))
  .handler(async ({ data, context }) => {
    try { await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };
    const { error } = await supabaseAdmin.from("sales_reps")
      .update({ role: data.role } as never)
      .eq("id", data.id);
    if (error) return { success: false as const, error: error.message };
    return { success: true as const };
  });

/* Activate / deactivate a rep — admin only. Deactivating also signs them out of all sessions. */
export const setRepActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; active: boolean }) => ({
    id: String(data.id ?? ""),
    active: Boolean(data.active),
  }))
  .handler(async ({ data, context }) => {
    let callerEmail: string;
    try { callerEmail = await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };

    const { data: rep } = await supabaseAdmin.from("sales_reps")
      .select("email").eq("id", data.id).maybeSingle();
    if (!data.active && rep?.email && rep.email.toLowerCase() === callerEmail.toLowerCase()) {
      return { success: false as const, error: "You cannot deactivate yourself" };
    }

    const { error } = await supabaseAdmin.from("sales_reps")
      .update({ is_active: data.active } as never)
      .eq("id", data.id);
    if (error) return { success: false as const, error: error.message };

    // On deactivate, sign out any active session so they're kicked immediately.
    if (!data.active && rep?.email) {
      try {
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
        const match = list?.users.find((u) => u.email?.toLowerCase() === rep.email!.toLowerCase());
        if (match) await supabaseAdmin.auth.admin.signOut(match.id);
      } catch (e) {
        await logError("setRepActive.signOut", (e as Error).message, { email: rep.email });
      }
    }
    return { success: true as const };
  });

/* Remove a rep — admin only. Also deletes their auth user. */
export const deleteRep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => ({ id: String(data.id ?? "") }))
  .handler(async ({ data, context }) => {
    let callerEmail: string;
    try { callerEmail = await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };

    const { data: rep } = await supabaseAdmin.from("sales_reps")
      .select("email").eq("id", data.id).maybeSingle();
    if (rep?.email && rep.email.toLowerCase() === callerEmail.toLowerCase()) {
      return { success: false as const, error: "You cannot remove yourself" };
    }

    const { error } = await supabaseAdmin.from("sales_reps").delete().eq("id", data.id);
    if (error) return { success: false as const, error: error.message };

    // Best-effort: delete the matching auth user too.
    if (rep?.email) {
      try {
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
        const match = list?.users.find((u) => u.email?.toLowerCase() === rep.email!.toLowerCase());
        if (match) await supabaseAdmin.auth.admin.deleteUser(match.id);
      } catch (e) {
        await logError("deleteRep.authDelete", (e as Error).message, { email: rep.email });
      }
    }
    return { success: true as const };
  });

/* ───────────────────────── Leaderboard ───────────────────────── */

export type LeaderboardRange =
  | "today" | "yesterday" | "today_yesterday" | "week" | "lastweek"
  | "7d" | "30d" | "90d" | "month" | "lastmonth" | "year" | "lastyear" | "all" | "custom";

type LeaderboardInput = { range: LeaderboardRange; from?: string | null; to?: string | null; city?: string | null };
export const getLeaderboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: LeaderboardInput) => data)
  .handler(async ({ data, context }) => {
    await bookingActor(context.supabase);
    const result = await calculateLeaderboard(data);
    return { ...result, rows: result.rows.filter(isRankedRep) };
  });

// The dashboard consumes the same calculation, returning only the caller's aggregate.
export const getDashboardConversion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: LeaderboardInput) => data)
  .handler(async ({ data, context }) => {
    const actor = await bookingActor(context.supabase);
    const result = await calculateLeaderboard(data);
    const rows = actor.role === "admin" ? result.rows : result.rows.filter(r => r.id === actor.id);
    return dashboardMetrics(rows);
  });

async function calculateLeaderboard(data: LeaderboardInput) {
    const now = new Date();
    const today = sydneyTodayISO(now);
    const week = periodDates('week', '', '', now)!;
    let start: string | null = today, end: string | null = today;
    switch(data.range) {
      case 'yesterday': start=end=addDays(today,-1); break;
      case 'today_yesterday': start=addDays(today,-1); break;
      case 'week': start=week.start; end=week.end; break;
      case 'lastweek': start=addDays(week.start!,-7); end=addDays(week.start!,-1); break;
      case '7d': start=addDays(today,-6); break;
      case '30d': start=addDays(today,-29); break;
      case '90d': start=addDays(today,-89); break;
      case 'month': start=periodDates('month','','',now)!.start; break;
      case 'lastmonth': end=addDays(today.slice(0,7)+'-01',-1); start=end.slice(0,7)+'-01'; break;
      case 'year': start=today.slice(0,4)+'-01-01'; break;
      case 'lastyear': start=(Number(today.slice(0,4))-1)+'-01-01'; end=(Number(today.slice(0,4))-1)+'-12-31'; break;
      case 'all': start=null; break;
      case 'custom': {
        const dates=periodDates('custom',data.from||'',data.to||'',now);
        if(!dates) throw new Error('Choose a valid start and end date.');
        start=dates.start; end=dates.end; break;
      }
    }
    const from = new Date(start ? sydneyMidnight(start) : '1900-01-01T00:00:00Z');
    const endInstant = end ? new Date(sydneyMidnight(addDays(end,1))) : now;
    const to = endInstant < now ? endInstant : now;

    // Reps, dials and both booking tables don't depend on each other: read
    // them side by side (pages too) instead of one after another.
    const repsRead = supabaseAdmin.from("sales_reps").select("*");

    // Call metrics come from Twilio-derived call_records. The Twilio status
    // callback writes `duration` in seconds; `duration_seconds` is legacy.
    // Sales-call portal only: exclude clinic prospecting dials (clinic_id set, no lead_id).
    // IMPORTANT: the Data API caps every response at 1000 rows. Over a 30-day
    // window Bec alone dials well past that, so an unpaginated read silently
    // truncated the leaderboard to the OLDEST 1000 dials (which is why calls /
    // convos / conv% disagreed with the dashboard). Page through explicitly.
    type LeaderboardCall = {
      id: string; rep_id: string | null; lead_id: string | null; clinic_id: string | null;
      duration: number | null; duration_seconds: number | null;
      outcome: string | null; status: string | null; called_at: string;
    };
    const PAGE = 1000;
    const callsRead = readAllPages<LeaderboardCall>((a, b) => supabaseAdmin.from("call_records")
        .select("id, rep_id, lead_id, clinic_id, duration, duration_seconds, outcome, status, called_at")
        .gte("called_at", from.toISOString()).lt("called_at", to.toISOString())
        // Outbound dials only — inbound calls are not rep "calls made" and were
        // inflating calls/convos vs the dashboard.
        .eq("direction", "outbound")
        // Calls from the attendance line are reminders, not sales calls.
        .eq("is_attendance" as never, false as never)
        .or("clinic_id.is.null,lead_id.not.is.null")
        .order("called_at", { ascending: true }).order("id")
        .range(a, b) as unknown as PromiseLike<{ data: LeaderboardCall[] | null; error: unknown }>, PAGE);

    // Bookings are counted from appointment rows, using booked_at as the time
    // the booking was made (dedicated field, falls back to created_at via
    // backfill + default). Do not use the appointment date itself — a booking
    // made today for next week should still count on today's leaderboard.
    type BookingRow = {id:string;lead_id:string|null;booked_at:string|null;booking_rep_id?:string|null};
    const bookingsRead = (table: "appointment_reminders" | "clinic_appointments") => readAllPages<BookingRow>((a, b) => {
        const base = table === "appointment_reminders" ? supabaseAdmin.from("appointment_reminders").select("id,lead_id,booked_at").neq("status","cancelled") : supabaseAdmin.from("clinic_appointments").select("id,lead_id,booked_at,booking_rep_id");
        return base.gte("booked_at",from.toISOString()).lt("booked_at",to.toISOString()).order("id").range(a, b);
      }, PAGE);
    const [{ data: reps, error: repsError }, calls, appointmentBookings, clinicAppointmentBookings] = await Promise.all([
      repsRead, callsRead, bookingsRead("appointment_reminders"), bookingsRead("clinic_appointments"),
    ]);
    if(repsError) throw repsError;
    // NOTE: we intentionally do NOT fall back to meta_leads.booking_date here.
    // booking_date is the APPOINTMENT date, not when the booking was made.
    // Bookings now only count from appointment_reminders / clinic_appointments,
    // both of which have a dedicated booked_at timestamp.
    const metaBookings: { id: string; rep_id: string | null; status: string; booking_date: string }[] = [];

    const relevantLeadIds = Array.from(new Set([
      ...((calls ?? []).map((c) => c.lead_id).filter(Boolean) as string[]),
      ...((appointmentBookings ?? []).map((b) => b.lead_id).filter(Boolean) as string[]),
      ...((clinicAppointmentBookings ?? []).map((b) => b.lead_id).filter(Boolean) as string[]),
      ...((metaBookings ?? []).map((b) => b.id).filter(Boolean) as string[]),
    ]));

    // Chunk the lead lookup too: `.in()` on 1000+ ids also hits the row cap.
    type LeadRow = { id: string; rep_id: string | null; first_name: string | null; last_name: string | null; deposit_paid_at: string | null; campaign_name: string | null };
    const leadRows: LeadRow[] = (await mapChunks(relevantLeadIds, 500, async slice => {
      const { data: chunk, error: chunkError } = await supabaseAdmin
        .from("meta_leads")
        .select("id, rep_id, first_name, last_name, deposit_paid_at, campaign_name")
        .in("id", slice);
      if(chunkError) throw chunkError;
      return (chunk ?? []) as unknown as LeadRow[];
    }, 10)).flat();
    // Deposit-paid timestamp per lead: any dial placed AFTER the deposit was
    // taken is a follow-up service call, not a sales call — excluded from the
    // leaderboard Calls count so reps aren't penalised/padded for follow-ups.
    const leadDepositPaidAt = new Map<string, number>();
    for (const l of leadRows ?? []) {
      if (l.deposit_paid_at) leadDepositPaidAt.set(l.id as string, new Date(l.deposit_paid_at as string).getTime());
    }

    const repCreatedAt = new Map((reps ?? []).map((r) => [r.id as string, new Date(r.created_at as string).getTime()]));
    const repCanOwnAt = (repId: string | null | undefined, at: string | null | undefined) => {
      if (!repId || !at) return false;
      const created = repCreatedAt.get(repId);
      return created === undefined || new Date(at).getTime() >= created;
    };
    const leadRep = new Map((leadRows ?? []).map((l) => [l.id as string, l.rep_id as string | null]));
    const leadCallRep = new Map<string, string>();
    const leadCallEvents = new Map<string, { repId: string; calledAt: string }[]>();
    for (const c of calls ?? []) {
      if (c.lead_id && c.rep_id && repCanOwnAt(c.rep_id as string, c.called_at as string)) {
        const leadId = c.lead_id as string;
        const repId = c.rep_id as string;
        leadCallRep.set(leadId, repId);
        const events = leadCallEvents.get(leadId) ?? [];
        events.push({ repId, calledAt: c.called_at as string });
        leadCallEvents.set(leadId, events);
      }
    }
    // Credit the rep who actually made the closest call BEFORE the booking was
    // created. If another rep briefly touched the same lead earlier that day,
    // they must not steal the booking from the closer. Fall back to the lead's
    // current owner only when there is no matching in-window call.
    const repIdForLead = (leadId: string, at?: string | null) => {
      const events = leadCallEvents.get(leadId) ?? [];
      if (events.length > 0) {
        const bookedMs = at ? new Date(at).getTime() : Number.POSITIVE_INFINITY;
        const beforeBooking = events
          .filter((event) => new Date(event.calledAt).getTime() <= bookedMs)
          .sort((a, b) => new Date(b.calledAt).getTime() - new Date(a.calledAt).getTime());
        const caller = beforeBooking[0]?.repId ?? events[events.length - 1]?.repId;
        if (caller) return caller;
      }
      const owner = leadRep.get(leadId) ?? null;
      if (owner && (!at || repCanOwnAt(owner, at))) return owner;
      return null;
    };

    // HARD RULE — exclude any test lead. Matches first="peter" + last starting with "test"
    // (so "Peter Test", "Peter Test 2", "Peter Test 3", etc. are all skipped),
    // and any lead whose first OR last name is literally "test".
    const excludedLeadIds = new Set(
      (leadRows ?? [])
        .filter((l) => {
          if(data.city && !(l.campaign_name||"").toLowerCase().includes(data.city.toLowerCase())) return true;
          const fn = (l.first_name ?? "").trim().toLowerCase();
          const ln = (l.last_name ?? "").trim().toLowerCase();
          if (fn === "peter" && ln.startsWith("test")) return true;
          if (fn === "test" || ln === "test") return true;
          return false;
        })
        .map((l) => l.id as string),
    );

    // Dedupe reps by email (keeps the row with an email so calls attribute correctly).
    // Reps with no email get kept under their id only.
    const seenEmail = new Set<string>();
    const dedupedReps = (reps ?? []).filter((r) => {
      // The attendance person confirms bookings; they are not in the sales race.
      if (r.role !== "admin" && r.allowed_tabs?.length === 1 && r.allowed_tabs[0] === "attendance_manager") return false;
      const e = (r.email ?? "").trim().toLowerCase();
      if (!e) return true;
      if (seenEmail.has(e)) return false;
      seenEmail.add(e);
      return true;
    });

    // Orphan rep_id reconciliation: when a rep gets re-invited, their sales_reps
    // row gets a new id but historical call_records still reference the old id.
    // We can't recover the original email from a deleted rep row, so as a safety
    // net we map ANY orphan rep_id (one that isn't in sales_reps anymore) to the
    // single surviving rep that owns most of the leads those orphan calls were on.
    const knownRepIds = new Set((reps ?? []).map((r) => r.id as string));
    const orphanRepLeadCounts = new Map<string, Map<string, number>>(); // orphanRepId -> (currentRepId -> count)
    for (const c of calls ?? []) {
      if (!c.rep_id || knownRepIds.has(c.rep_id as string)) continue;
      const leadOwner = c.lead_id ? leadRep.get(c.lead_id as string) : null;
      if (!leadOwner || !knownRepIds.has(leadOwner) || !repCanOwnAt(leadOwner, c.called_at as string)) continue;
      const inner = orphanRepLeadCounts.get(c.rep_id as string) ?? new Map<string, number>();
      inner.set(leadOwner, (inner.get(leadOwner) ?? 0) + 1);
      orphanRepLeadCounts.set(c.rep_id as string, inner);
    }
    const orphanToCurrentRep = new Map<string, string>();
    for (const [orphanId, ownerCounts] of orphanRepLeadCounts.entries()) {
      let bestId: string | null = null;
      let bestCount = 0;
      for (const [ownerId, n] of ownerCounts.entries()) {
        if (n > bestCount) { bestCount = n; bestId = ownerId; }
      }
      if (bestId) orphanToCurrentRep.set(orphanId, bestId);
    }

    const repIdForCall = (c: { rep_id: string | null; lead_id: string | null; called_at: string | null }) => {
      // Attribution rule: credit ONLY the rep who actually clicked dial on this
      // call (rep_id stamped on the call_record). Do NOT fall back to the lead's
      // assigned owner — assignment ≠ who called.
      // Exception: sibling-call lookup on the same lead is still allowed because
      // it recovers the rep_id for Twilio's duplicate recording row (same
      // physical dial, just a second row without rep_id).
      const raw = (repCanOwnAt(c.rep_id, c.called_at) ? c.rep_id : null)
        || (c.lead_id ? leadCallRep.get(c.lead_id) ?? null : null);
      if (!raw) return null;
      if (!knownRepIds.has(raw)) return orphanToCurrentRep.get(raw) ?? null;
      return raw;
    };

    const blank = () => ({ calls: 0, attempted: 0, connected: 0, bookings: 0, short: 0, convos: 0, holds: 0, notReached: 0, workSeconds: 0, breakSeconds: 0, breakGaps: 0, idleSeconds: 0, idleGaps: 0 });
    const byRep = new Map<string, ReturnType<typeof blank>>();
    for (const r of dedupedReps) byRep.set(r.id, blank());

    const metricCallsByRep = new Map<string, LeaderboardCall[]>();
    for(const call of calls) {
      const repId=repIdForCall(call); if(!repId)continue;
      const list=metricCallsByRep.get(repId)||[]; list.push(call); metricCallsByRep.set(repId,list);
    }
    for(const [repId, repCalls] of metricCallsByRep) {
      byRep.set(repId,{...(byRep.get(repId)||blank()),...salesCallCounts(repCalls,excludedLeadIds,leadDepositPaidAt)});
    }

    // Break time = idle gaps between consecutive calls per rep. Use the END of
    // the previous call, not just start-to-start, otherwise call duration gets
    // incorrectly counted as break.
    const callsByRep = new Map<string, { start: number; end: number }[]>();
    for (const c of calls ?? []) {
      if (c.status === "ringing" || c.status === "initiated" || c.status === "queued" || c.status === "in-progress") continue;
      const repId = repIdForCall(c);
      if (!repId) continue;
      const start = new Date(c.called_at).getTime();
      const durMs = Math.max(((c.duration ?? c.duration_seconds ?? 0) as number) * 1000, 0);
      const end = start + durMs;
      if (!callsByRep.has(repId)) callsByRep.set(repId, []);
      callsByRep.get(repId)!.push({ start, end });
    }
    for (const [repId, repCalls] of callsByRep.entries()) {
      repCalls.sort((a, b) => a.start - b.start);
      let breakSecs = 0;
      let gapCount = 0;
      for (let i = 1; i < repCalls.length; i++) {
        const gapSecs = (repCalls[i].start - repCalls[i - 1].end) / 1000;
        // CRITICAL: only count gaps under 30 minutes (1800 seconds) as break.
        // Gaps longer than 30 minutes mean end of session — do not count them.
        if (gapSecs > 0 && gapSecs < 1800) {
          breakSecs += gapSecs;
          gapCount += 1;
        }
      }
      const s = byRep.get(repId) ?? blank();
      s.breakSeconds = Math.round(breakSecs);
      s.breakGaps = gapCount;
      byRep.set(repId, s);
    }

    // Work = sum of active segments from first call start to last call END,
    // splitting whenever the idle gap between calls exceeds 30 minutes. Each
    // isolated call contributes at least 60s so one quick dial is not zero.
    const MIN_SEGMENT_SECS = 60;
    const GAP_LIMIT_SECS = 1800;
    for (const [repId, repCalls] of callsByRep.entries()) {
      // already sorted above when computing breakSeconds
      if (repCalls.length === 0) continue;
      let workSecs = 0;
      let segStart = repCalls[0].start;
      let segEnd = repCalls[0].end;
      for (let i = 1; i < repCalls.length; i++) {
        const gapSecs = (repCalls[i].start - segEnd) / 1000;
        if (gapSecs < GAP_LIMIT_SECS) {
          segEnd = Math.max(segEnd, repCalls[i].end);
        } else {
          workSecs += Math.max((segEnd - segStart) / 1000, MIN_SEGMENT_SECS);
          segStart = repCalls[i].start;
          segEnd = repCalls[i].end;
        }
      }
      workSecs += Math.max((segEnd - segStart) / 1000, MIN_SEGMENT_SECS);
      const s = byRep.get(repId) ?? blank();
      s.workSeconds = Math.round(workSecs);
      byRep.set(repId, s);
    }

    const bookingOwners = new Map((clinicAppointmentBookings ?? []).map(b => [b.lead_id, b.booking_rep_id]));
    const bookedLeadIds = new Map<string, string | null>();
    for (const b of appointmentBookings ?? []) {
      if (b.lead_id) bookedLeadIds.set(b.lead_id as string, b.booked_at as string | null);
    }
    for (const b of clinicAppointmentBookings ?? []) {
      if (b.lead_id) bookedLeadIds.set(b.lead_id as string, b.booked_at as string | null);
    }
    for (const b of metaBookings ?? []) {
      bookedLeadIds.set(b.id as string, null);
    }

    for (const [leadId, bookedAt] of bookedLeadIds.entries()) {
      if (excludedLeadIds.has(leadId)) continue; // skip Peter Test
      const repId = bookingOwners.get(leadId) ?? repIdForLead(leadId, bookedAt);
      if (!repId) continue;
      const s = byRep.get(repId) ?? blank();
      s.bookings += 1;
      byRep.set(repId, s);
    }

    // Average IDLE time between calls, EXCLUDING gaps that contain a booking —
    // the pause after a booked call is the rep building the clinic handover /
    // taking the deposit, not idle dialling time. Same 30-min session boundary
    // as the break calculation.
    const bookingTimesByRep = new Map<string, number[]>();
    for (const [leadId, bookedAt] of bookedLeadIds.entries()) {
      if (excludedLeadIds.has(leadId) || !bookedAt) continue;
      const repId = bookingOwners.get(leadId) ?? repIdForLead(leadId, bookedAt);
      if (!repId) continue;
      const list = bookingTimesByRep.get(repId) ?? [];
      list.push(new Date(bookedAt).getTime());
      bookingTimesByRep.set(repId, list);
    }
    for (const [repId, repCalls] of callsByRep.entries()) {
      // repCalls already sorted by start.
      const bookings = (bookingTimesByRep.get(repId) ?? []).sort((a, b) => a - b);
      let idleSecs = 0;
      let idleCount = 0;
      for (let i = 1; i < repCalls.length; i++) {
        const gapSecs = (repCalls[i].start - repCalls[i - 1].end) / 1000;
        if (gapSecs <= 0 || gapSecs >= GAP_LIMIT_SECS) continue;
        const gapStart = repCalls[i - 1].end;
        const gapEnd = repCalls[i].start;
        const isHandover = bookings.some((b) => b >= gapStart && b <= gapEnd);
        if (isHandover) continue;
        idleSecs += gapSecs;
        idleCount += 1;
      }
      const s = byRep.get(repId) ?? blank();
      s.idleSeconds = Math.round(idleSecs);
      s.idleGaps = idleCount;
      byRep.set(repId, s);
    }

    const rows = dedupedReps.map((r) => {
      const s = byRep.get(r.id) ?? blank();
      const holdRate = s.connected > 0 ? Math.round((s.holds / s.connected) * 100) : 0;
      const conversion = conversionPercent(s.bookings, s.convos) ?? 0;
      return {
        id: r.id, name: r.name, email: r.email,
        calls: s.calls,
        notReached: s.notReached,
        short: s.short,
        convos: s.convos,
        holds: s.holds,
        holdRate,
        conversion,
        bookings: s.bookings,
        workMinutes: Math.round(s.workSeconds / 60),
        breakMinutes: Math.round(s.breakSeconds / 60),
        breakGaps: s.breakGaps,
        // Average idle gap between calls in seconds, booking/handover gaps excluded.
        avgIdleSeconds: s.idleGaps > 0 ? Math.round(s.idleSeconds / s.idleGaps) : 0,
        bonus: s.bookings * 50,
      };
    }).sort((a, b) => b.bookings - a.bookings || b.calls - a.calls);

    return { success: true as const, rows };
  }

/* ───────────────────────── Find lead by inbound phone ───────────────────────── */

// Strip everything except digits, then keep the last 9 (Australian mobile/landline
// significant digits) so "+61412345678", "0412345678", "412345678" all match.
function phoneTail9(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = String(raw).replace(/[^0-9]/g, "");
  return digits.slice(-9);
}

export const findLeadByPhone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { phone: string }) => ({ phone: String(data.phone ?? "") }))
  .handler(async ({ data, context }) => {
    const actor = await salesStaff(context, ["sales_portal", "phone"]);
    const tail = phoneTail9(data.phone);
    if (!tail || tail.length !== 9) return { success: false as const, error: "No phone provided", lead: null };

    // Fast path: ask the DB to find rows whose phone CONTAINS the last 9 digits.
    // This returns in milliseconds vs scanning 2000 rows JS-side.
    const query = context.supabase
      .from("meta_leads")
      .select("id, first_name, last_name, phone, day_number, status, call_notes, callback_scheduled_at, booking_date, booking_time")
      .ilike("phone", `%${tail}%`)
      .limit(10);
    if (actor.role !== "admin") query.or("rep_id.is.null,rep_id.eq." + actor.id);
    const { data: candidates, error } = await query;

    if (error) return { success: false as const, error: error.message, lead: null };

    const match = (candidates ?? []).find((l) => phoneTail9(l.phone) === tail);
    if (!match) return { success: true as const, lead: null };

    // Count attempts for context (run after match found — small query)
    const { count } = await context.supabase
      .from("call_records")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", match.id);

    return {
      success: true as const,
      lead: {
        id: match.id,
        first_name: match.first_name,
        last_name: match.last_name,
        phone: match.phone,
        day_number: match.day_number,
        status: match.status,
        call_notes: match.call_notes,
        callback_scheduled_at: match.callback_scheduled_at,
        booking_date: match.booking_date,
        booking_time: match.booking_time,
        attempt_count: count ?? 0,
      },
    };
  });

/* ───────────────────────── Rep Sessions ───────────────────────── */
// Persists Start/End Session in DB so the timer survives tab refreshes.
// Source of truth = `started_at` of the rep's currently open row.

// Server-owned session timestamps and presence checks for invoice evidence.
async function repSessionAction(context: SalesContext, action: "current" | "start" | "end" | "heartbeat") {
  const { id: repId } = await salesStaff(context, ["sales_portal"]);
  const { data, error } = await (supabaseAdmin as unknown as SupabaseClient).rpc("rep_invoice_session_action", { p_rep: repId, p_action: action });
  if (error) throw new Error(error.message);
  return data as { id: string; started_at: string } | null;
}
export const getCurrentRepSession = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => repSessionAction(context, "current"));
export const startRepSession = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const row = await repSessionAction(context, "start");
    if (!row) throw new Error("Could not start calling session");
    return row;
  });
export const endRepSession = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { id: repId } = await salesStaff(context, ["sales_portal"]);
    const { data, error } = await (supabaseAdmin as unknown as SupabaseClient)
      .rpc("end_session_after_handovers", { p_rep: repId });
    if (error) throw new Error("Could not check outstanding handovers. Please retry.");
    return data as import("@/lib/handover-session").EndSessionResult;
  });
export const heartbeatRepSession = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await repSessionAction(context, "heartbeat"); return { ok: true as const }; });

// Marks leads that are still "new" but were dialled hours ago with nobody
// answering as no_answer, so the new list only holds leads nobody has tried.
// Rule lives in src/components/sales-call/abandoned.ts (unit tested). Runs
// when a rep starts a calling session; safe to run any number of times.
export const sweepAbandonedCalls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await salesStaff(context, ["sales_portal"]);
    const cols = "id, status, callback_scheduled_at, booking_date";
    const pool = () => {
      const query = context.supabase.from("meta_leads").select(cols);
      if (actor.role !== "admin") query.or("rep_id.is.null,rep_id.eq." + actor.id);
      return query;
    };
    const [blank, fresh] = await Promise.all([
      pool().is("status", null).limit(5000),
      pool().in("status", ["", "new", "New"]).limit(5000),
    ]);
    if (blank.error) return { success: false as const, error: blank.error.message, swept: 0 };
    if (fresh.error) return { success: false as const, error: fresh.error.message, swept: 0 };
    const leads = [...(blank.data ?? []), ...(fresh.data ?? [])];
    if (leads.length === 0) return { success: true as const, swept: 0 };

    const calls: { lead_id: string | null; called_at: string | null; duration: number | null; duration_seconds: number | null }[] = [];
    const ids = leads.map((l) => l.id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await context.supabase
        .from("call_records")
        .select("lead_id, called_at, duration, duration_seconds")
        .in("lead_id", ids.slice(i, i + 200))
        .limit(10000);
      if (error) return { success: false as const, error: error.message, swept: 0 };
      calls.push(...(data ?? []));
    }

    const toSweep = abandonedLeadIds(leads, calls, new Date());
    if (toSweep.length === 0) return { success: true as const, swept: 0 };
    for (let i = 0; i < toSweep.length; i += 200) {
      const query = context.supabase
        .from("meta_leads")
        .update({ status: "no_answer", updated_at: new Date().toISOString() })
        .in("id", toSweep.slice(i, i + 200))
        .or("status.is.null,status.eq.new,status.eq.New,status.eq.\"\"")
        .is("booking_date", null).is("callback_scheduled_at", null);
      if (actor.role !== "admin") query.or("rep_id.is.null,rep_id.eq." + actor.id);
      const { error } = await query;
      if (error) return { success: false as const, error: error.message, swept: i };
    }
    return { success: true as const, swept: toSweep.length };
  });

/* Admin-only: mint a one-time login token for another rep so the admin can
   sign in as them without knowing their password. Returns a magic-link token
   hash that the browser exchanges for a real session via verifyOtp. */
export const impersonateRep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => ({ id: String(data.id ?? "") }))
  .handler(async ({ data, context }) => {
    let adminEmail: string;
    try { adminEmail = await assertAdmin(context); } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
    if (!data.id) return { success: false as const, error: "id required" };
    const { data: rep } = await supabaseAdmin
      .from("sales_reps")
      .select("email, name")
      .eq("id", data.id).eq("is_active", true)
      .maybeSingle();
    if (!rep?.email) return { success: false as const, error: "That person has no login email" };
    try {
      const { data: link, error } = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email: rep.email,
      });
      if (error) return { success: false as const, error: error.message };
      const tokenHash = link?.properties?.hashed_token;
      if (!tokenHash) return { success: false as const, error: "Could not create login token" };
      return {
        success: true as const,
        email: rep.email,
        name: rep.name as string | null,
        tokenHash,
        adminEmail,
      };
    } catch (e) {
      return { success: false as const, error: (e as Error).message };
    }
  });
