import { getSmsSender } from "./sms-sender.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { deliverRescheduleOnce } from "@/lib/reschedule-delivery";
import { sendSms } from "../../supabase/functions/send-appointment-reminders/twilio";
import { PATIENT_SMS_FROM } from "@/lib/booking-confirmation-sms";
import { formatAUPhone } from "../../supabase/functions/send-appointment-reminders/reminders";
const admin=()=>supabaseAdmin as any;

// Used by staff reschedules and by Ruby (AI confirmation calls).
// Claim once. Timeouts retain the claim and require review rather than blindly
// sending a duplicate. A definite rejection remains retryable on the same event.
export async function deliverRescheduleSms(eventId:string) {
 const db=admin();
 return deliverRescheduleOnce({
  async claim(){const {data,error}=await db.from("appointment_reschedules").update({sms_status:"sending",sms_error:null}).eq("id",eventId).in("sms_status",["pending","failed"]).select("*").maybeSingle();if(error)throw error;return data;},
  async existing(){const {data,error}=await db.from("appointment_reschedules").select("sms_status,sms_error").eq("id",eventId).single();if(error)throw error;return {status:data.sms_status,error:data.sms_error};},
  async send(event) {
    const account = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
    if (!account || !token) return { ok: false, error: "SMS service is not configured" };
    const sender = await getSmsSender(PATIENT_SMS_FROM);
    const { data: booking, error } = await db.from("clinic_appointments")
      .select("appointment_date,appointment_time,patient_phone,outcome,disqualified_at")
      .eq("id", event.appointment_id).maybeSingle();
    if (error) return { ok: false, error: "Could not verify the current appointment." };
    if (!booking || booking.outcome || booking.disqualified_at || booking.appointment_date !== event.new_date ||
        booking.appointment_time.slice(0, 5) !== event.new_time.slice(0, 5) || formatAUPhone(booking.patient_phone) !== event.sms_phone) {
      return { ok: false, error: "The appointment has changed again. This text is out of date." };
    }
    return sendSms(account, token, event.sms_phone, event.sms_body, sender);
  },
  async finish(status,result){const {error}=await db.from("appointment_reschedules").update({sms_status:status,sms_sid:result.sid??null,sms_error:result.error??null}).eq("id",eventId);if(error)throw error;},
  async log(event,result){
   const {data:a}=await db.from("clinic_appointments").select("lead_id,patient_name").eq("id",event.appointment_id).single();
   const {data:existing}=await db.from("sms_threads").select("id").eq("phone",event.sms_phone).maybeSingle();
   let threadId=existing?.id;
   if(!threadId){const {data:thread}=await db.from("sms_threads").insert({phone:event.sms_phone,display_name:a?.patient_name}).select("id").single();threadId=thread?.id;}
   if(threadId)await db.from("sms_messages").insert({thread_id:threadId,direction:"outbound",body:event.sms_body,twilio_message_sid:result.sid,status:result.status??"queued",from_number:result.from,to_number:event.sms_phone,lead_id:a?.lead_id,sent_at:new Date().toISOString()});
  }
 });
}
