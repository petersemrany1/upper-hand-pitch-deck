// The words clients, clinics and firms receive from the Attendance Manager.
import { appointmentEmailLabel, type ClinicEmailDraft } from "@/lib/clinic-reschedule-email";
import type { RescheduleSnapshot } from "@/lib/booking-reschedule";
import { appointmentTimeSeconds } from "@/legal/lib/firm-no-shows";
import type { Biz } from "./model";

/** "Tuesday 5 January" */
export function dayWords(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "");
}
/** "2:30pm" from either saved format ("14:30:00" or "2:30pm"). */
export function timeWords(time: string): string {
  const s = appointmentTimeSeconds(time);
  if (s === null) return time;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`;
}
const first = (name: string) => name.trim().split(/\s+/)[0] || "there";
/** Legal texts never say what kind of law: someone else may see the phone. */
const visit = (business: Biz) => (business === "hair" ? "hair transplant consultation" : "consultation");

export type About = { business: Biz; name: string; place: string; date: string; time: string };
export const quickTexts = (a: About): { label: string; text: string }[] => [
  { label: "Tried to call you", text: `Hi ${first(a.name)}, I just tried to call you about your ${visit(a.business)} with ${a.place} on ${dayWords(a.date)} at ${timeWords(a.time)}. Can you still make it? Please reply YES or call me back on this number.` },
  { label: "Are you still coming?", text: `Hi ${first(a.name)}, just checking you're still right for your ${visit(a.business)} with ${a.place} on ${dayWords(a.date)} at ${timeWords(a.time)}. Please reply YES to confirm.` },
  { label: "Need a new time?", text: `Hi ${first(a.name)}, if ${dayWords(a.date)} at ${timeWords(a.time)} no longer suits, no problem. Reply with a day that works better and I'll move your ${visit(a.business)} with ${a.place}.` },
];
export const missedTexts = (a: About): { label: string; text: string }[] => [
  { label: "Sorry we missed you", text: `Hi ${first(a.name)}, sorry we missed you at your ${visit(a.business)} with ${a.place}. Would you like a new time? Reply with a day that suits or call me back on this number.` },
];
export function cancelMessages(a: About): { text: string; subject: string; body: string } {
  const when = `${dayWords(a.date)} at ${timeWords(a.time)}`;
  return {
    text: `Hi ${first(a.name)}, your ${visit(a.business)} on ${when} with ${a.place} has been cancelled. If you'd like to book a new time, just reply to this text.`,
    subject: `Consultation cancelled — ${a.name}`,
    body: `Hi ${a.place} team,\n\n${a.name} has cancelled their consultation on ${when}. That time is free again in your portal.\n\nWe've let the client know.`,
  };
}
export function rebookEmail(s: RescheduleSnapshot, date: string, time: string): ClinicEmailDraft {
  const name = s.appointment.patient_name;
  return {
    subject: `Consultation rebooked — ${name}`,
    body: `Hi ${s.clinic.clinic_name} team,\n\n${name} missed their consultation and has booked a new time:\n\nMissed appointment: ${appointmentEmailLabel(s.appointment.appointment_date, s.appointment.appointment_time)}\nNew appointment: ${appointmentEmailLabel(date, time)}\n\nThe patient will receive a text confirming their new appointment details.`,
  };
}
