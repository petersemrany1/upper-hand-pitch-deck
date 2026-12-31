import { clinicRescheduleEmail,validClinicEmail } from "@/lib/clinic-reschedule-email";
import { rebookEmail } from "@/lib/attendance/messages";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getRescheduleDetails,rescheduleBooking } from "@/utils/booking-reschedule.functions";
import { availableRescheduleSlots,clinicNow,rescheduleText,type RescheduleSnapshot } from "@/lib/booking-reschedule";
import { toast } from "sonner";
import { RescheduleAvailability } from "./RescheduleAvailability";

/** Books a missed appointment again. Its own server step keeps the no-show on the record. */
export type RebookSave=(input:{id:string;requestId:string;version:string;date:string;time:string;clinicEmail:string})=>Promise<{ok:boolean;message:string}>;
export function BookingRescheduleDialog({appointmentId,onClose,onSaved,onCallBack,rebook,serviceLabel}:{serviceLabel?:ReactNode;appointmentId:string;onClose:()=>void;onSaved:(notice:{ok:boolean;message:string},date:string,time:string)=>void;onCallBack?:()=>void;rebook?:RebookSave}) {
 const [details,setDetails]=useState<{snapshot:RescheduleSnapshot;version:string;clinicEmail:string;clinicEmailCc:string[]}|null>(null);
 const [date,setDate]=useState("");const [time,setTime]=useState("");const [reason,setReason]=useState("");
 const [review,setReview]=useState(false);const [saving,setSaving]=useState(false);const [error,setError]=useState("");
 const [emailSubject,setEmailSubject]=useState("");const [emailBody,setEmailBody]=useState("");
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
 const [checking,setChecking]=useState(false);const loadRequest=useRef(0);
 const load=async(keepSelection=false)=>{const request=++loadRequest.current;setChecking(true);setError("");if(!keepSelection){setDetails(null);setReview(false);setRequestId(crypto.randomUUID());}try{const d=await getRescheduleDetails({data:{appointmentId}});if(request!==loadRequest.current)return;setDetails(d);if(!keepSelection){setDate(d.snapshot.appointment.appointment_date<clinicNow(d.snapshot.clinic.state).date?clinicNow(d.snapshot.clinic.state).date:d.snapshot.appointment.appointment_date);setTime("");}}catch(e){if(request===loadRequest.current)setError(e instanceof Error?e.message:"Could not load appointment");}finally{if(request===loadRequest.current)setChecking(false);}};
 useEffect(()=>{void load();return()=>{loadRequest.current++;};},[appointmentId]);
 useEffect(()=>{if(review||saving)return;const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void load(true);},30000);return()=>window.clearInterval(timer);},[appointmentId,review,saving]);
 const s=details?.snapshot;const slots=s?availableRescheduleSlots(s,date):[];
 const slotValid=slots.some(slot=>slot.time===time);
 useEffect(()=>{if(time&&!slotValid)setTime("");},[time,slotValid]);
 const choose=()=>{if(!s)return;const email=(rebook?rebookEmail:clinicRescheduleEmail)(s,date,time);setEmailSubject(email.subject);setEmailBody(email.body);setError("");setRequestId(crypto.randomUUID());setReview(true);};
 const save=async()=>{
  if(!details||saving)return;setSaving(true);setError("");
  try{if(rebook){const done=await rebook({id:appointmentId,requestId,version:details.version,date,time,clinicEmail:details.clinicEmail});(done.ok?toast.success:toast.warning)(done.message);onSaved(done,date,time);return;}
    const result=await rescheduleBooking({data:{appointmentId,requestId,version:details.version,date,time,reason,emailSubject,emailBody,clinicEmail:details.clinicEmail}});
    const ok=result.status==="accepted"&&result.email.status==="accepted";
    const needs=[result.status!=="accepted"?"patient text":null,result.email.status!=="accepted"?"clinic email":null].filter(Boolean).join(" and ");
    const message=ok?"Appointment rescheduled. Patient text and clinic email accepted for sending."
      :`Appointment rescheduled. Check the delivery status of the ${needs} before resending.`;
    if(ok)toast.success(message);
    else toast.warning(message,{duration:15000});
    onSaved({ok,message},date,time);
  }catch(e){setError(e instanceof Error?e.message:"Could not reschedule");}finally{setSaving(false);}
 };
 const label=(d:string,t:string)=>`${new Date(d+"T12:00:00").toLocaleDateString("en-AU",{weekday:"short",day:"numeric",month:"short",year:"numeric"})} at ${t.slice(0,5)}`;
 return <Dialog open onOpenChange={(open)=>{if(!open&&!saving)onClose();}}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader>{serviceLabel}<DialogTitle>{rebook?(review?"Confirm this new booking":"Rebook a missed appointment"):review?"Confirm this reschedule":"Reschedule appointment"}</DialogTitle><DialogDescription>Check the patient’s name, phone and clinic. Only confirming the new time will text the patient and email the clinic.</DialogDescription></DialogHeader>
 {error&&<div role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{error} <button type="button" disabled={saving||checking} onClick={()=>void load()} className="underline">Refresh details</button></div>}
 {!s&&!error&&<p>Loading appointment…</p>}
 {s&&<>
 <div className="rounded-lg border p-4 space-y-1"><p className="font-semibold">{s.appointment.patient_name}</p><p>{s.appointment.patient_phone||"No phone number"}</p><p>{s.clinic.clinic_name} · {s.appointment.doctor_name?.split(" — ")[0]}</p><p className="text-sm text-muted-foreground">{rebook?"Missed":"Current"}: {label(s.appointment.appointment_date,s.appointment.appointment_time)}</p></div>
 {!review?<><div className="flex items-center justify-between"><p className="text-sm font-semibold">{s.clinic.clinic_name} availability</p><button type="button" className="text-xs underline" disabled={checking} onClick={()=>void load(true)}>{checking?"Checking…":"Refresh availability"}</button></div>
 {!rebook&&s.reminder?.status!=="confirmed"&&<p role="alert" className="text-amber-800">This booking needs an active confirmation record before it can be moved. Check the booking before offering a time.</p>}
 <RescheduleAvailability snapshot={s} date={date} time={time} disabled={checking} onDate={value=>{setDate(value);setTime("");}} onTime={setTime}/>
 {!rebook&&<label className="grid gap-1 text-sm">Reason (optional)<textarea maxLength={500} className="rounded border p-2" value={reason} onChange={e=>setReason(e.target.value)}/></label>}
 <Button disabled={checking||!!error||!slotValid||(date===s.appointment.appointment_date&&time===s.appointment.appointment_time.slice(0,5))||(rebook?s.appointment.outcome!=="noshow":!!s.appointment.outcome||s.reminder?.status!=="confirmed")||!!s.appointment.disqualified_at} onClick={choose}>{rebook?"Review new booking":"Review reschedule"}</Button>
 {onCallBack&&<Button variant="outline" onClick={onCallBack}>Can’t choose now? Call back later</Button>}</>:<>
 <p>Move <strong>{s.appointment.patient_name}</strong> at <strong>{s.clinic.clinic_name}</strong> from <strong>{label(s.appointment.appointment_date,s.appointment.appointment_time)}</strong> to <strong>{label(date,time)}</strong>?</p>
 <div className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-semibold mb-2">Text to the patient</p><p>{rescheduleText(s,date,time)}</p></div>
 <div className="rounded-lg border p-3 space-y-3 text-sm">
 <div><p className="font-semibold">Email to the clinic</p><p className="text-muted-foreground">To: {details?.clinicEmail||"No email address saved"}</p>{!!details?.clinicEmailCc?.length&&<p className="text-muted-foreground break-words">CC: {details.clinicEmailCc.join(", ")}</p>}</div>
 {!validClinicEmail(details?.clinicEmail)&&<p role="alert" className="text-red-700">Add a valid email address in the clinic settings, then refresh these details.</p>}
 <label className="grid gap-1">Subject<input disabled={saving||!!rebook} maxLength={200} className="rounded border p-2" value={emailSubject} onChange={e=>setEmailSubject(e.target.value)}/></label>
 <label className="grid gap-1">Message<textarea disabled={saving||!!rebook} rows={10} maxLength={5000} className="rounded border p-2 leading-relaxed" value={emailBody} onChange={e=>setEmailBody(e.target.value)}/></label>
 </div>
 <p className="text-sm text-muted-foreground">The clinic portal will show the new time. Remaining reminders will follow the new date. The booking owner and deposit stay unchanged.</p>
 <div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={()=>setReview(false)}>Back</Button><Button disabled={saving||!emailSubject.trim()||!emailBody.trim()||!validClinicEmail(details?.clinicEmail)} onClick={save}>{saving?"Saving…":rebook?"Rebook & send":"Confirm reschedule & send"}</Button></div>
 </>}
 </>}
 </DialogContent></Dialog>;
}
