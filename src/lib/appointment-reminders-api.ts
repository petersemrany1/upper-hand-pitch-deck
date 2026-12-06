import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ReminderSettings, ReminderMode, DeliveryKind } from "../../supabase/functions/_shared/appointment-confirmation";

export type ClinicReminderSettings = ReminderSettings & { clinic_name: string };
export type ReminderDelivery = { id: string; reminder_id: string; revision: string; kind: DeliveryKind; status: string; error: string | null; created_at: string; updated_at: string };
// New schema is deliberately isolated here until Supabase types are regenerated on release.
const db = () => supabase as unknown as SupabaseClient;
export async function loadClinicReminderSettings(): Promise<ClinicReminderSettings[]> {
  const rows: ClinicReminderSettings[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db().from("clinic_reminder_settings").select("*,clinic:partner_clinics(clinic_name)").order("clinic_id").range(offset, offset + 499);
    if (error) throw new Error("Reminder settings are unavailable. The reminder server update must be installed before these controls can be used.");
    rows.push(...data.map((r: ReminderSettings & { clinic: { clinic_name: string } }) => ({ ...r, clinic_name: r.clinic?.clinic_name || "Clinic" })));
    if (data.length < 500) return rows.sort((a, b) => a.clinic_name.localeCompare(b.clinic_name));
  }
}
export async function saveClinicReminderSettings(settings: ClinicReminderSettings, mode: ReminderMode = settings.mode): Promise<ClinicReminderSettings> {
  const { data, error } = await db().rpc("save_clinic_reminder_settings", {
    p_clinic: settings.clinic_id, p_mode: mode, p_timezone: settings.timezone, p_email: settings.alert_email,
    p_days: settings.call_days, p_closed: settings.closed_dates, p_time: settings.normal_send_time, p_version: settings.updated_at,
  });
  if (error) throw new Error(error.message);
  return { ...data, clinic_name: settings.clinic_name };
}
export type AiCall = { id: string; reminder_id: string; attempt: number; status: string; outcome: string | null; outcome_note: string | null; answered: boolean | null; summary: string | null; recording_url: string | null; duration_ms: number | null; error: string | null; created_at: string };
export async function loadAiCalls(reminderIds: string[]): Promise<AiCall[]> {
  const rows: AiCall[] = [];
  for (let start = 0; start < reminderIds.length; start += 100) {
    const { data, error } = await db().from("appointment_ai_calls").select("id,reminder_id,attempt,status,outcome,outcome_note,answered,summary,recording_url,duration_ms,error,created_at").in("reminder_id", reminderIds.slice(start, start + 100)).order("created_at", { ascending: false }).limit(1000);
    if (error) throw new Error("Could not load Ruby calls");
    rows.push(...data);
  }
  return rows;
}
/** Ruby's last 7 days, across clinics: how many calls were answered, and any the network marked as spam. */
export async function loadRubyHealth(): Promise<{ calls: number; answered: number; spam: number; today: number }> {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data, error } = await db().from("appointment_ai_calls").select("answered,status,disconnection_reason,created_at").gte("created_at", since).limit(5000);
  if (error) throw new Error("Could not load Ruby call stats");
  const finished = (data as Array<{ answered: boolean | null; status: string; disconnection_reason: string | null; created_at: string }>).filter(c => c.status === "ended");
  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  return {
    calls: finished.length,
    answered: finished.filter(c => c.answered).length,
    spam: finished.filter(c => c.disconnection_reason === "marked_as_spam" || c.disconnection_reason === "scam_detected").length,
    today: (data as Array<{ created_at: string }>).filter(c => new Date(c.created_at).toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }) === todayKey).length,
  };
}
export async function setClinicAiCalls(settings: ClinicReminderSettings, enabled: boolean): Promise<ClinicReminderSettings> {
  const { data, error } = await db().rpc("set_clinic_ai_calls", { p_clinic: settings.clinic_id, p_enabled: enabled });
  if (error) throw new Error(error.message);
  return { ...data, clinic_name: settings.clinic_name };
}
export async function recordConfirmationCall(reminderId: string, revision: string, result: "confirmed" | "no_answer" | "voicemail") {
  const { error } = await db().rpc("record_appointment_confirmation_call", { p_reminder: reminderId, p_revision: revision, p_result: result });
  if (error) throw new Error(error.message);
}
export async function loadReminderDeliveries(reminderIds: string[]): Promise<ReminderDelivery[]> {
  const rows: ReminderDelivery[] = [];
  for (let start = 0; start < reminderIds.length; start += 100) {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await db().from("appointment_reminder_deliveries").select("id,reminder_id,revision,kind,status,error,created_at,updated_at").in("reminder_id", reminderIds.slice(start, start + 100)).order("created_at", { ascending: false }).order("id").range(offset, offset + 499);
      if (error) throw new Error("Could not load reminder delivery status");
      rows.push(...data);
      if (data.length < 500) break;
    }
  }
  return rows;
}
