import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CLINIC_TIMEZONES, REMINDER_MODE_LABELS, confirmationAlertRecipients, type ReminderMode } from "../../supabase/functions/_shared/appointment-confirmation";
import { loadRubyHealth, saveClinicReminderSettings, setClinicAiCalls, type ClinicReminderSettings } from "@/lib/appointment-reminders-api";
import { RUBY_DAILY_CAP, RUBY_LOW_ANSWER_RATE } from "@/lib/ruby-calls";
import "./appointment-reminders.css";

export function AppointmentReminderSettings({ settings, onSaved }: { settings: ClinicReminderSettings[]; onSaved: (settings: ClinicReminderSettings) => void }) {
  return <details className="appointment-reminder-settings">
    <summary>Clinic reminder settings <span>Choose Off, Text reminders or YES confirmation for each clinic</span></summary>
    {settings.some(s => s.ai_calls) && <RubyHealth />}
    <div className="appointment-reminder-settings-list">
      {settings.map(s => <ClinicSettings key={`${s.clinic_id}:${s.updated_at}`} settings={s} onSaved={onSaved} />)}
    </div>
  </details>;
}
/**
 * One number ringing lots of people can get labelled "Spam likely", and then
 * nobody answers. Show the answer rate so a drop is noticed early.
 */
function RubyHealth() {
  const [health, setHealth] = useState<Awaited<ReturnType<typeof loadRubyHealth>> | null>(null);
  useEffect(() => { loadRubyHealth().then(setHealth).catch(() => setHealth(null)); }, []);
  if (!health) return null;
  const rate = health.calls ? health.answered / health.calls : null;
  const low = rate !== null && health.calls >= 20 && rate < RUBY_LOW_ANSWER_RATE;
  const warn = low || health.spam > 0;
  return <p className={`appointment-reminder-ruby-health${warn ? " is-warning" : ""}`}>
    <strong>Ruby, last 7 days:</strong> {health.calls ? `${health.answered} of ${health.calls} calls answered (${Math.round(rate! * 100)}%)` : "no calls yet"} · {health.today} of {RUBY_DAILY_CAP} calls used today
    {health.spam > 0 && <> · <strong>{health.spam} blocked as spam by the phone network</strong></>}
    {warn && <> — her number may be getting flagged as spam. Tell Claude so we can register the number or add a second one.</>}
  </p>;
}
function ClinicSettings({ settings, onSaved }: { settings: ClinicReminderSettings; onSaved: (settings: ClinicReminderSettings) => void }) {
  const [draft, setDraft] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(settings.closed_dates.join(", "));
  async function save(mode?: ReminderMode) {
    setBusy(true);
    try {
      const dates = closed.split(/[,\s]+/).filter(Boolean);
      if (dates.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d)) throw new Error("Enter closed dates as YYYY-MM-DD, separated by commas");
      if (!draft.call_days.length) throw new Error("Choose at least one day your team makes calls");
      const saved = await saveClinicReminderSettings({ ...draft, alert_email: confirmationAlertRecipients(draft.alert_email).join(","), closed_dates: dates }, mode);
      onSaved(saved);
      toast.success(`${settings.clinic_name}: ${REMINDER_MODE_LABELS[saved.mode]}`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save reminder settings"); }
    finally { setBusy(false); }
  }
  async function toggleRuby(enabled: boolean) {
    setBusy(true);
    try { const saved = await setClinicAiCalls(settings, enabled); onSaved(saved); toast.success(`${settings.clinic_name}: Ruby calls ${enabled ? "on" : "off"}`); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not change Ruby calls"); }
    finally { setBusy(false); }
  }
  return <div className="appointment-reminder-clinic">
    <div className="appointment-reminder-clinic-main">
      <div><strong>{settings.clinic_name}</strong><p>{settings.timezone.replace("Australia/", "")} local time · saves for everyone</p></div>
      <label><span className="sr-only">Reminder mode for {settings.clinic_name}</span><select aria-label={`Reminder mode for ${settings.clinic_name}`} value={settings.mode} disabled={busy} onChange={e => void save(e.target.value as ReminderMode)}>
        {Object.entries(REMINDER_MODE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    {settings.mode === "confirmation" && <label className="appointment-reminder-ai"><input type="checkbox" checked={Boolean(settings.ai_calls)} disabled={busy} onChange={e => void toggleRuby(e.target.checked)} /> <span><strong>Ruby calls</strong> (AI assistant) ring patients who haven't replied YES</span></label>}
    <p className="appointment-reminder-description">{settings.mode === "confirmation" && settings.ai_calls ? "Two days before: 9am and 1pm confirmation texts. No YES yet? Ruby calls at 3pm, then 10am the next day (2 calls max, Sundays and public holidays skipped). Anyone who has already texted a yes is skipped. She confirms, moves the booking (deposit carries over) or flags it here. No emails." : settings.mode === "off" ? "Reminders and confirmation follow-up emails are off. Booking and reschedule receipts are separate." : settings.mode === "reminders" ? `Three days before and the day before at ${settings.normal_send_time.slice(0, 5)}. No reply required.` : "9am and 1pm: confirmation texts in clinic time. 4:30pm Sydney: email the call list for people who haven't replied to the second text, allowing at least 30 minutes to respond."}</p>
    <details className="appointment-reminder-advanced"><summary>Timezone, email & call days</summary>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <div className="appointment-reminder-form-grid">
          <label>Clinic timezone<select value={draft.timezone} onChange={e => setDraft({ ...draft, timezone: e.target.value })}>{CLINIC_TIMEZONES.map(zone => <option key={zone} value={zone}>{zone.replace("Australia/", "")}</option>)}</select></label>
          <label>Call-alert emails (separate with commas)<input required type="email" multiple value={draft.alert_email} onChange={e => setDraft({ ...draft, alert_email: e.target.value })} /></label>
          <label>Ordinary reminder time<input required type="time" min="09:00" max="18:00" value={draft.normal_send_time.slice(0, 5)} onChange={e => setDraft({ ...draft, normal_send_time: e.target.value })} /></label>
        </div>
        <fieldset><legend>Days your team makes confirmation calls</legend><div className="appointment-reminder-days">{[1, 2, 3, 4, 5, 6, 0].map(day => <label key={day}><input type="checkbox" checked={draft.call_days.includes(day)} onChange={e => setDraft({ ...draft, call_days: e.target.checked ? [...draft.call_days, day].sort() : draft.call_days.filter(d => d !== day) })} />{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]}</label>)}</div></fieldset>
        <label>Public holidays or other days your call team is closed<input value={closed} onChange={e => setClosed(e.target.value)} placeholder="YYYY-MM-DD, YYYY-MM-DD" /></label>
        <p>If the day before is unstaffed, confirmation moves to the last staffed day. A normal day-before reminder still goes out.</p>
        <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save details"}</button>
      </form>
    </details>
  </div>;
}
