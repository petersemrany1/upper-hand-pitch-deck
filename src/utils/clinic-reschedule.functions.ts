import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { bookingActor } from "./booking-access.server";
import { deliverRescheduleSms } from "./reschedule-sms.server";
import { rescheduleText, validateReschedule, type RescheduleSnapshot } from "@/lib/booking-reschedule";
import { formatAUPhone } from "../../supabase/functions/send-appointment-reminders/reminders";

const admin = () => supabaseAdmin as SupabaseClient;
const id = (value: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new Error("Invalid appointment reference");
  return value;
};

// First read through the caller's RLS scope, then require their assigned clinic
// or an administrator. A sales rep cannot use this path to bypass sales review.
async function detailsFor(context: { supabase: SupabaseClient; userId: string }, appointmentId: string) {
  const { data: appointment, error } = await context.supabase.from("clinic_appointments").select("clinic_id").eq("id", appointmentId).maybeSingle();
  if (error || !appointment) throw new Error("You do not have access to this booking");
  const { data: clinicUser, error: accessError } = await context.supabase.rpc("is_clinic_user_for", { _clinic_id: appointment.clinic_id });
  if (accessError) throw new Error("Could not verify clinic access");
  let actor = { id: context.userId, role: "clinic" };
  if (!clinicUser) {
    actor = await bookingActor(context.supabase);
    if (actor.role !== "admin") throw new Error("Clinic or administrator access required");
  }
  // PostgreSQL computes the token from exactly the same snapshot it commits.
  const { data: version, error: versionError } = await admin().rpc("clinic_reschedule_version", { p_id: appointmentId });
  if (versionError || !version?.snapshot) throw new Error("Could not load appointment details. Please try again.");
  return { actor, snapshot: version.snapshot as RescheduleSnapshot, version: version.version as string };
}

export const getClinicRescheduleDetails = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { appointmentId: string }) => ({ appointmentId: id(data.appointmentId) }))
  .handler(async ({ data, context }) => {
    const { snapshot, version } = await detailsFor(context, data.appointmentId);
    return { snapshot, version };
  });

export const rescheduleClinicBooking = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: { appointmentId: string; requestId: string; version: string; date: string; time: string; confirmed: boolean }) => {
    if (data.confirmed !== true) throw new Error("Confirm the updated patient text before rescheduling");
    return { ...data, appointmentId: id(data.appointmentId), requestId: id(data.requestId) };
  })
  .handler(async ({ data, context }) => {
    const { actor, snapshot, version } = await detailsFor(context, data.appointmentId);
    const { data: previous, error } = await admin().from("appointment_reschedules").select("appointment_id,actor_id,actor_role,new_date,new_time").eq("id", data.requestId).maybeSingle();
    if (error) throw new Error("Could not check this reschedule. Please try again.");
    if (previous) {
      if (previous.appointment_id !== data.appointmentId || previous.actor_id !== actor.id || previous.actor_role !== actor.role || previous.new_date !== data.date || previous.new_time.slice(0, 5) !== data.time) throw new Error("Request already used");
      if (snapshot.appointment.appointment_date !== data.date || snapshot.appointment.appointment_time.slice(0, 5) !== data.time) throw new Error("The appointment changed again. Do not send the old confirmation.");
    } else {
      if (version !== data.version) throw new Error("Appointment or availability changed. Refresh and review the new details.");
      validateReschedule(snapshot, data.date, data.time);
      const phone = formatAUPhone(snapshot.appointment.patient_phone);
      if (!phone) throw new Error("Add a valid patient phone number before rescheduling and sending a text");
      const { error: commitError } = await admin().rpc("commit_clinic_reschedule", {
        p_id: data.appointmentId, p_request: data.requestId, p_actor: actor.id, p_actor_role: actor.role,
        p_version: data.version, p_date: data.date, p_time: data.time,
        p_sms: rescheduleText(snapshot, data.date, data.time), p_phone: phone,
      });
      if (commitError) throw new Error(commitError.message);
    }
    // The appointment is already saved. A delivery outage must never tell the
    // clinic that the appointment itself failed or encourage a second move.
    try { return { eventId: data.requestId, ...await deliverRescheduleSms(data.requestId) }; }
    catch { return { eventId: data.requestId, status: "uncertain", error: "The appointment was saved, but the text status could not be checked. Contact Hair Transplant Group before retrying." }; }
  });
