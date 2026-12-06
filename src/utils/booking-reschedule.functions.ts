import { clinicRescheduleCc, validateClinicEmailDraft, validClinicEmail } from "@/lib/clinic-reschedule-email";
import { deliverRescheduleNotifications } from "@/lib/clinic-email-delivery";
import { deliverClinicRescheduleEmail } from "./clinic-reschedule-email.server";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { bookingActor } from "./booking-access.server";
import { validateReschedule,rescheduleText,type RescheduleSnapshot } from "@/lib/booking-reschedule";
import { formatAUPhone } from "../../supabase/functions/send-appointment-reminders/reminders";
import { deliverRescheduleSms } from "./reschedule-sms.server";
const admin=()=>supabaseAdmin as any;
const id=(value:string)=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw new Error("Invalid appointment reference");return value;};

export const getRescheduleDetails=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
 .inputValidator((data:{appointmentId:string})=>({appointmentId:id(data.appointmentId)}))
 .handler(async({data,context})=>{
   const {data:details,error}=await (context.supabase as any).rpc("get_booking_reschedule",{p_id:data.appointmentId});
   if(error)throw new Error(error.message);
   const {data:clinic,error:clinicError}=await admin().from("partner_clinics").select("email, handover_cc").eq("id",details.snapshot.appointment.clinic_id).single();
   if(clinicError)throw new Error("Could not load the clinic email address");
   const clinicEmail=clinic.email?.trim()||"";
   return {...details,clinicEmail,clinicEmailCc:clinicRescheduleCc(clinic.handover_cc,clinicEmail)} as {snapshot:RescheduleSnapshot;version:string;clinicEmail:string;clinicEmailCc:string[]};
 });

export const rescheduleBooking=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
 .inputValidator((data:{appointmentId:string;requestId:string;version:string;date:string;time:string;reason:string;emailSubject:string;emailBody:string;clinicEmail:string})=>({...data,...validateEmailInput(data),appointmentId:id(data.appointmentId),requestId:id(data.requestId),reason:String(data.reason??"").trim().slice(0,500)}))
 .handler(async({data,context})=>{
   const actor=await bookingActor(context.supabase);
   const {data:details,error}=await (context.supabase as any).rpc("get_booking_reschedule",{p_id:data.appointmentId});
   if(error)throw new Error(error.message);
   // A retried request never moves the appointment twice or queues another text.
   const {data:previous,error:previousError}=await admin().from("appointment_reschedules").select("appointment_id,actor_id,new_date,new_time,email_subject,email_body,email_to").eq("id",data.requestId).maybeSingle();
   if(previousError)throw new Error("Could not check the previous reschedule. Please try again.");
   if(previous){if(details.snapshot.appointment.appointment_date!==previous.new_date || details.snapshot.appointment.appointment_time.slice(0,5)!==previous.new_time.slice(0,5))throw new Error("The appointment changed again. Refresh before sending a confirmation.");if(previous.appointment_id!==data.appointmentId||previous.actor_id!==actor.id||previous.new_date!==data.date||previous.new_time.slice(0,5)!==data.time)throw new Error("Request already used");if(previous.email_subject!==data.emailSubject||previous.email_body!==data.emailBody||previous.email_to!==data.clinicEmail)throw new Error("This reschedule was already saved with different email details. Refresh the booking.");return {eventId:data.requestId,...await notifications(data.requestId)};}
   if(details.version!==data.version)throw new Error("Appointment or availability changed. Refresh and review the new details.");
   const snapshot=details.snapshot as RescheduleSnapshot;
   validateReschedule(snapshot,data.date,data.time);
   const phone=formatAUPhone(snapshot.appointment.patient_phone);
   if(!phone)throw new Error("The patient needs a valid phone number before a confirmation can be sent");
   const {data:eventId,error:commitError}=await admin().rpc("commit_booking_reschedule_email",{p_id:data.appointmentId,p_request:data.requestId,p_actor:actor.id,p_version:data.version,p_date:data.date,p_time:data.time,p_reason:data.reason,p_sms:rescheduleText(snapshot,data.date,data.time),p_phone:phone,p_email_subject:data.emailSubject,p_email_body:data.emailBody,p_expected_email:data.clinicEmail});
   if(commitError)throw new Error(commitError.message);
   return {eventId:eventId as string,...await notifications(eventId)};
 });
export const retryRescheduleSms=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
 .inputValidator((data:{eventId:string})=>({eventId:id(data.eventId)}))
 .handler(async({data,context})=>{
   await bookingActor(context.supabase);
   const {data:event,error}=await (context.supabase as any).from("appointment_reschedules").select("id,appointment_id,new_date,new_time").eq("id",data.eventId).maybeSingle();
   if(error||!event)throw new Error("You do not have access to this booking");
   const {data:a}=await context.supabase.from("clinic_appointments").select("appointment_date,appointment_time").eq("id",event.appointment_id).single();
   if(!a||a.appointment_date!==event.new_date||a.appointment_time.slice(0,5)!==event.new_time.slice(0,5))throw new Error("The appointment has changed again. Do not send the old confirmation.");
   return deliverRescheduleSms(event.id);
 });

function validateEmailInput(data:{emailSubject:string;emailBody:string;clinicEmail:string}) {
 const draft=validateClinicEmailDraft({subject:data.emailSubject,body:data.emailBody});
 const clinicEmail=String(data.clinicEmail??"").trim();
 if(!validClinicEmail(clinicEmail))throw new Error("Add a valid email address in the clinic settings before rescheduling.");
 return {emailSubject:draft.subject,emailBody:draft.body,clinicEmail};
}
function notifications(eventId:string) {
 return deliverRescheduleNotifications(()=>deliverRescheduleSms(eventId),()=>deliverClinicRescheduleEmail(eventId));
}
export const retryRescheduleEmail=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
 .inputValidator((data:{eventId:string})=>({eventId:id(data.eventId)}))
 .handler(async({data,context})=>{
   await bookingActor(context.supabase);
   const {data:event,error}=await (context.supabase as any).from("appointment_reschedules").select("id").eq("id",data.eventId).maybeSingle();
   if(error||!event)throw new Error("You do not have access to this booking");
   return deliverClinicRescheduleEmail(event.id);
 });
