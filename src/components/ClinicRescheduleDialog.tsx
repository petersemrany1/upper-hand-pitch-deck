import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getClinicRescheduleDetails, rescheduleClinicBooking } from "@/utils/clinic-reschedule.functions";
import { availableRescheduleSlots, clinicNow, rescheduleText, validateReschedule, type RescheduleSnapshot } from "@/lib/booking-reschedule";
import { formatAUPhone } from "../../supabase/functions/send-appointment-reminders/reminders";
import { RescheduleAvailability } from "./RescheduleAvailability";
import { toast } from "sonner";

type Details = { snapshot: RescheduleSnapshot; version: string };
type Delivery = { status: string; error: string | null };
const label = (date: string, time: string) => `${new Date(date + "T12:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" })} at ${Number(time.slice(0, 2)) % 12 || 12}:${time.slice(3, 5)} ${Number(time.slice(0, 2)) >= 12 ? "pm" : "am"}`;

export function ClinicRescheduleDialog({ appointmentId, onClose, onSaved }: { appointmentId: string; onClose: () => void; onSaved: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const inFlight = useRef(false);
  const loadSequence = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setDetails(null); setError(""); setReview(false); setDelivery(null);
    requestId.current = crypto.randomUUID();
    try {
      const next = await getClinicRescheduleDetails({ data: { appointmentId } });
      if (sequence !== loadSequence.current) return;
      setDetails(next);
      setDate(next.snapshot.appointment.appointment_date < clinicNow(next.snapshot.clinic.state).date ? clinicNow(next.snapshot.clinic.state).date : next.snapshot.appointment.appointment_date);
      setTime("");
    } catch (e) { if (sequence === loadSequence.current) setError(e instanceof Error ? e.message : "Could not load appointment details"); }
  }, [appointmentId]);
  useEffect(() => { const sequence = loadSequence; void load(); return () => { sequence.current++; }; }, [load]);
  const snapshot = details?.snapshot;
  const slotValid = !!snapshot && availableRescheduleSlots(snapshot, date).some(slot => slot.time === time);
  const phoneValid = !!snapshot && !!formatAUPhone(snapshot.appointment.patient_phone);
  function choose() {
    if (!snapshot) return;
    try {
      validateReschedule(snapshot, date, time);
      if (!phoneValid) throw new Error("Add a valid patient phone number before sending the updated text.");
      setError(""); setReview(true); requestId.current = crypto.randomUUID();
    } catch (e) { setError(e instanceof Error ? e.message : "Check the appointment details"); }
  }
  async function save() {
    if (!details || !review || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const result = await rescheduleClinicBooking({ data: { appointmentId, requestId: requestId.current, version: details.version, date, time, confirmed: true } });
      if (result.status === "accepted") {
        toast.success("Appointment rescheduled. Updated patient text queued for sending.");
        onSaved();
      } else setDelivery(result);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not confirm the result. Try again to check the same reschedule safely."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const close = () => { if (!inFlight.current) { if (delivery) onSaved(); else onClose(); } };
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="z-[111] max-h-[90dvh] w-[calc(100%-24px)] overflow-y-auto sm:max-w-xl" overlayClassName="z-[110]">
      <DialogHeader>
        <DialogTitle>{delivery ? "Appointment rescheduled" : review ? "Send the updated appointment text?" : "Reschedule appointment"}</DialogTitle>
        <DialogDescription>{review ? "Confirm below to update the appointment and automatically text the patient." : "Choose a new appointment time, then review the text we’ll send to the patient."}</DialogDescription>
      </DialogHeader>
      {error && <div role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{error}{!delivery && <button type="button" disabled={busy} className="ml-2 underline" onClick={() => void load()}>Refresh details</button>}</div>}
      {!snapshot && !error && <p role="status">Loading appointment…</p>}
      {snapshot && <>
        <div className="rounded-lg border p-3 text-sm"><p className="font-semibold">{snapshot.appointment.patient_name}</p><p>{snapshot.clinic.clinic_name}</p><p>{snapshot.appointment.patient_phone || "No phone number saved"}</p><p>{delivery ? "New appointment" : "Current appointment"}: {label(delivery ? date : snapshot.appointment.appointment_date, delivery ? time : snapshot.appointment.appointment_time)}</p></div>
        {delivery ? <>
          <div role="alert" className="rounded bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">The appointment is saved, but the text {delivery.status === "failed" ? "could not be sent" : "has not been confirmed as sent"}.</p><p>{delivery.error || "Contact Hair Transplant Group to check the message status."}</p></div>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={onSaved}>Done</Button>{delivery.status === "failed" && <Button disabled={busy} onClick={() => void save()}>{busy ? "Sending…" : "Retry patient text"}</Button>}</div>
        </> : !review ? <>
          <RescheduleAvailability snapshot={snapshot} date={date} time={time} onDate={value => { setDate(value); setTime(""); setError(""); }} onTime={setTime} />
          {!phoneValid && <p role="alert" className="text-sm text-red-700">Add a valid patient phone number before sending the updated text.</p>}
          <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={close}>Cancel</Button><Button disabled={!slotValid || !phoneValid || !!snapshot.appointment.outcome || !!snapshot.appointment.disqualified_at || snapshot.reminder?.status !== "confirmed" || (date === snapshot.appointment.appointment_date && time === snapshot.appointment.appointment_time.slice(0, 5))} onClick={choose}>Review updated text</Button></div>
        </> : <>
          <p>New appointment: <strong>{label(date, time)}</strong></p>
          <div className="rounded-lg bg-slate-50 p-3 text-sm"><p className="mb-2 font-semibold">Text to {snapshot.appointment.patient_phone}</p><p>{rescheduleText(snapshot, date, time)}</p></div>
          <p className="text-sm text-muted-foreground">We’ll send this updated message automatically when you click OK. Remaining reminders will follow the new date.</p>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => { setReview(false); setError(""); }}>Back</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving and sending…" : "OK, reschedule and send text"}</Button></div>
        </>}
      </>}
    </DialogContent>
  </Dialog>;
}
