import { reliableRead } from "@/lib/reliable-read";
import { mapChunks, readAllPages } from "@/lib/parallel-reads";
import { AppointmentReminderSettings } from "@/components/AppointmentReminderSettings";
import { AppointmentConfirmationStatus } from "@/components/AppointmentConfirmationStatus";
import { loadClinicReminderSettings, loadReminderDeliveries, loadAiCalls, recordConfirmationCall, type AiCall, type ClinicReminderSettings, type ReminderDelivery } from "@/lib/appointment-reminders-api";
import { clinicDaysUntil, localClock, confirmationDay, shiftDate, type ConfirmationFields } from "../../supabase/functions/_shared/appointment-confirmation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { periodDates } from "@/lib/reporting-period";
import { sydneyTodayISO } from "@/lib/timezone";
import { BookingRescheduleDialog } from "@/components/BookingRescheduleDialog";
import { retryRescheduleSms,retryRescheduleEmail } from "@/utils/booking-reschedule.functions";
import { useAuth } from "@/hooks/useAuth";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AppointmentConfirmationCalls } from "@/components/AppointmentConfirmationCalls";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Phone as PhoneIcon, X, ChevronDown, ChevronUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import { useCurrentRepId } from "@/hooks/useCurrentRepId";
import { updateLeadStatus, clearBooking } from "@/utils/sales-call.functions";
import { sendClinicHandoverEmail } from "@/utils/resend.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/_dashboard/booked-appointments")({
  validateSearch: (search: Record<string, unknown>): { view?: "confirmations" } => ({
    view: search.view === "confirmations" ? "confirmations" : undefined,
  }),
  component: AppointmentWorkspace,
});

function AppointmentWorkspace() {
  const { view } = Route.useSearch();
  return <div style={{ height: "100%", overflowY: "auto", background: "#f7f7f5" }}>
    <nav className="appointment-view-tabs" aria-label="Appointment views">
      <Link to="/booked-appointments" search={{}} aria-current={!view ? "page" : undefined}>Appointments</Link>
      <Link to="/booked-appointments" search={{ view: "confirmations" }} aria-current={view ? "page" : undefined}>Confirmation calls</Link>
    </nav>
    {view === "confirmations" ? <AppointmentConfirmationCalls /> : <BookedAppointmentsPage />}
  </div>;
}

type Reminder = ConfirmationFields & {
  clinic_id?: string;
  id: string;
  appointment_id: string | null;
  schedule_changed_at: string | null;
  clinic_name?: string;
  /** The rep who made the booking; only they (or an admin) can change it. */
  booking_rep_id?: string | null;
  reschedule_event?: {id:string;sms_status:string;sms_error:string|null;created_at:string;actor_name:string;new_date:string;new_time:string;email_status:string|null;email_error:string|null;email_to:string|null};
  lead_id: string | null;
  booking_date: string | null;
  booking_time: string | null;
  doctor_name: string | null;
  patient_first_name: string | null;
  patient_last_name: string | null;
  patient_phone: string | null;
  three_day_sms_sent: boolean;
  three_day_sms_sent_at: string | null;
  twentyfour_hour_sms_sent: boolean;
  twentyfour_hour_sms_sent_at: string | null;
  status: string;
  created_at: string;
};

type RawReminder = Reminder & { appointment: { id: string; clinic_id: string; booking_rep_id: string | null; outcome: string | null; disqualified_at: string | null; clinic: { clinic_name: string } | null } | null };

type Lead = { id: string; rep_id: string | null; last_name: string | null; first_name: string | null };

/** Preserve the saved consultation name; never infer a Dr prefix. */
function consultationName(name: string | null | undefined): string | null {
  return name?.trim() || null;
}

const COLOR = {
  bg: "#f7f7f5",
  card: "#ffffff",
  border: "#e8e8e6",
  text: "#111111",
  muted: "#aaaaaa",
  coral: "#f4522d",
  coralBg: "#fff1ee",
  amber: "#b45309",
  amberBg: "#fffbeb",
  green: "#059669",
  greenBg: "#ecfdf5",
  red: "#dc2626",
  redBg: "#fef2f2",
  grey: "#6b6b6b",
  greyBg: "#f3f3f3",
};

const cardStyle: React.CSSProperties = {
  background: COLOR.card,
  border: `0.5px solid ${COLOR.border}`,
  borderRadius: 14,
  boxShadow: "none",
};

function todayInSydney(): Date {
  const s = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  return new Date(s + "T00:00:00");
}

function daysBetween(a: Date, b: Date): number {
  const ms = b.setHours(0, 0, 0, 0) - a.setHours(0, 0, 0, 0);
  return Math.round(ms / 86400000);
}

function parseBookingDate(d: string): Date {
  return new Date(d + "T00:00:00");
}

function fmtDay(d: string): string {
  return parseBookingDate(d).toLocaleDateString("en-AU", { day: "numeric" });
}
function fmtMonth(d: string): string {
  return parseBookingDate(d).toLocaleDateString("en-AU", { month: "short" }).toUpperCase();
}
function fmtTime(t: string): string {
  const [h, m] = t.split(":");
  const hh = parseInt(h, 10);
  const ampm = hh >= 12 ? "PM" : "AM";
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${hour12}:${m} ${ampm}`;
}
function fmtSendDate(d: string, daysBefore: number): string {
  const date = parseBookingDate(d);
  date.setDate(date.getDate() - daysBefore);
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}
// Returns the send date as a comparable Date (3pm Sydney on booking_date - daysBefore)
function sendDateAt3pm(d: string, daysBefore: number): Date {
  const date = parseBookingDate(d);
  date.setDate(date.getDate() - daysBefore);
  date.setHours(15, 0, 0, 0);
  return date;
}

type Filter = "all" | "week" | "month" | "past" | "custom";



export function BookedAppointmentsPage() {
  const { role, ready } = useAuth();
  const [rescheduling, setRescheduling] = useState<string | null>(null);
  const [rows, setRows] = useState<Reminder[]>([]);
  const [leads, setLeads] = useState<Record<string, Lead>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [customStart,setCustomStart]=useState(sydneyTodayISO());
  const [customEnd,setCustomEnd]=useState(sydneyTodayISO());
  const [pastOpen, setPastOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<Reminder | null>(null);
  const [editHandover, setEditHandover] = useState<Reminder | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [clinicSettings, setClinicSettings] = useState<ClinicReminderSettings[]>([]);
  const [settingsError, setSettingsError] = useState("");
  const [deliveries, setDeliveries] = useState<ReminderDelivery[]>([]);
  const [aiCalls, setAiCalls] = useState<AiCall[]>([]);
  const [selectedClinic, setSelectedClinic] = useState("all");
  const [attention, setAttention] = useState("all");
  const [deliveryError, setDeliveryError] = useState("");
  const settingsFor = useCallback((r: Reminder) => clinicSettings.find(s => s.clinic_id === r.clinic_id), [clinicSettings]);
  const localDays = useCallback((r: Reminder) => r.booking_date ? clinicDaysUntil(r.booking_date, new Date(), settingsFor(r)?.timezone || "Australia/Sydney") : -1, [settingsFor]);
  const needsCall = useCallback((r: Reminder) => r.status === "confirmed" && r.confirmation_state === "needs_call" && localDays(r) >= 0, [localDays]);

  // Twilio device for placing calls
  const twilio = useTwilioDevice(true);
  const myRepId = useCurrentRepId();
  const [repNames, setRepNames] = useState<Record<string, string>>({});
  // Every rep sees every booking (Peter, 2026-12-10) and can reschedule any of
  // them (Peter, 2026-12-14; the booker keeps the credit). Other changes stay
  // with the rep who booked it, or an admin — the database enforces the same.
  const ownerProps = (r: Reminder) => ({
    canManage: role === "admin" || (!!myRepId && r.booking_rep_id === myRepId),
    canReschedule: role === "admin" || !!myRepId,
    ownerName: r.booking_rep_id ? repNames[r.booking_rep_id]?.split(" ")[0] || null : null,
  });

  const readState = useRef({version:0,busy:false,loaded:false});
  const [readError,setReadError] = useState(false);
  const load = useCallback(async (background = false) => {
    const state=readState.current;
    const request=++state.version;
    const current=()=>request===state.version;
    state.busy=true;
    if (!background && !state.loaded) setLoading(true);
    try{
      // These requests are independent. Never publish half a page of reminders.
      const [rawRows,settings,history,reps] = await Promise.all([
        reliableRead(()=>readAllPages((start,end)=>supabase
        .from("appointment_reminders")
        .select("*, appointment:clinic_appointments!appointment_reminders_appointment_id_fkey(id,clinic_id,booking_rep_id,outcome,disqualified_at,clinic:partner_clinics!clinic_appointments_clinic_id_fkey(clinic_name))")
        .or("patient_first_name.is.null,patient_first_name.not.ilike.%test%")
        .or("patient_last_name.is.null,patient_last_name.not.ilike.%test%")
        .order("booking_date", { ascending: true }).order("id").range(start,end),500,1),15000,current) as unknown as Promise<RawReminder[]>,
        reliableRead(loadClinicReminderSettings,10000,current).catch(()=>null),
        reliableRead(()=>readAllPages((start,end)=>(supabase as unknown as SupabaseClient).from("appointment_reschedules").select("id,appointment_id,sms_status,sms_error,created_at,actor_name,new_date,new_time,email_status,email_error,email_to").order("created_at",{ascending:false}).order("id").range(start,end),500,1),12000,current).catch(()=>null),
        reliableRead(async()=>{
          const {data,error}=await supabase.from("sales_reps").select("id, name");
          if(error)throw error;
          return data;
        },10000,current).catch(()=>null),
      ]);
      if(!current())return;
      const ids=Array.from(new Set(rawRows.map(r=>r.lead_id).filter(Boolean))) as string[];
      const reminderIds=rawRows.map(r=>r.id);
      // Chunk long ID lists to avoid truncated URLs. Calls and texts are read-only.
      const [deliveries,calls,leads] = await Promise.all([
        mapChunks(reminderIds,100,part=>reliableRead(()=>loadReminderDeliveries(part),12000,current),3).catch(()=>null),
        mapChunks(reminderIds,100,part=>reliableRead(()=>loadAiCalls(part),12000,current),2).catch(()=>null),
        mapChunks(ids,80,part=>reliableRead(async()=>{
          const {data,error}=await supabase.from("meta_leads").select("id, rep_id, first_name, last_name").in("id",part);
          if(error)throw error;
          if(!data)throw new Error("No lead data");
          return data;
        },12000,current),2).catch(()=>null)
      ]);
      if(!current())return;
      if(settings)setClinicSettings(settings);
      setSettingsError(settings?"":"Could not load reminder settings.");
      if(deliveries)setDeliveries(deliveries.flat());
      if(calls)setAiCalls(calls.flat());
      const missing=[!deliveries&&"delivery status",!history&&"reschedules",!reps&&"rep names",!leads&&"lead details"].filter(Boolean);
      setDeliveryError(missing.length?"Could not refresh "+missing.join(", ")+".":"");
      const list = rawRows.map((r) => ({...r,
        status:r.appointment?.disqualified_at ? "cancelled" : r.appointment?.outcome === "noshow" ? "no_show" : ["show","proceeded"].includes(r.appointment?.outcome ?? "") ? "showed_up" : r.status,
        clinic_name:r.appointment?.clinic?.clinic_name,
        clinic_id:r.appointment?.clinic_id,
        booking_rep_id:r.appointment?.booking_rep_id ?? null,
        reschedule_event:history?.find((event: NonNullable<Reminder["reschedule_event"]> & {appointment_id:string})=>event.appointment_id===r.appointment_id),
      })) as Reminder[];
      state.loaded=true;
      setRows(list);
      if(reps)setRepNames(Object.fromEntries(reps.map(x=>[x.id,x.name??""])));
      if(leads)setLeads(Object.fromEntries(leads.flat().map(l=>[l.id,l as Lead])));
      setReadError(false);
    }catch{
      if(current())setReadError(true);
    }finally{
      if(current()){state.busy=false;setLoading(false);}
    }
  },[]);

  useEffect(() => {
    if (!ready) return;
    const state=readState.current;
    void load();
    const refresh = () => { if (!state.busy && document.visibilityState === "visible") void load(true); };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => { state.version++;state.busy=false;window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [ready,load]);

  const today = todayInSydney();

  const stats = useMemo(() => {
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const week = periodDates("week")!;

    let thisMonth = 0, thisWeek = 0, showed = 0, noShow = 0;
    for (const r of rows) {
      if (!r.booking_date) continue;
      const d = parseBookingDate(r.booking_date);
      const inMonth = d >= startOfMonth && d <= endOfMonth;
      if (inMonth && r.status === "showed_up") showed++;
      if (inMonth && r.status === "no_show") noShow++;
      if (r.status === "confirmed") {
        if (inMonth) thisMonth++;
        if (r.booking_date >= week.start! && r.booking_date <= week.end!) thisWeek++;
      }
    }
    return { thisMonth, thisWeek, showed, noShow };
  }, [rows, today]);

  const filtered = useMemo(() => {
    let list = rows.filter(r => selectedClinic === "all" || r.clinic_id === selectedClinic);
    if (attention === "needs_call") list = list.filter(needsCall);
    if (attention === "awaiting") list = list.filter(r => r.status === "confirmed" && r.confirmation_state === "awaiting_reply" && localDays(r) >= 0);
    if (attention === "confirmed") list = list.filter(r => r.confirmation_state === "confirmed");
    if (filter === "all") return list;
    if (filter === "past") return list.filter(r => localDays(r) < 0);
    const range = periodDates(filter, customStart, customEnd);
    if (!range) return [];
    return list.filter(r => r.booking_date && (!range.start || r.booking_date >= range.start) && (!range.end || r.booking_date <= range.end));
  }, [rows, filter, customStart, customEnd, selectedClinic, attention, localDays, needsCall]);

  const grouped = useMemo(() => {
    const todayTomorrow: Reminder[] = [];
    const upcoming: Reminder[] = [];
    const pastCancelled: Reminder[] = [];
    for (const r of filtered) {
      if (!r.booking_date) { pastCancelled.push(r); continue; }
      const diff = localDays(r);
      if (r.status === "cancelled" || r.status === "no_show" || r.status === "showed_up" || diff < 0) {
        pastCancelled.push(r);
      } else if (diff <= 1) {
        todayTomorrow.push(r);
      } else {
        upcoming.push(r);
      }
    }
    return { todayTomorrow, upcoming, pastCancelled };
  }, [filtered, localDays]);

  const onCall = (r: Reminder) => {
    if (!r.patient_phone) { toast.error("No phone number"); return; }
    const params: Record<string, string> = {};
    if (r.lead_id) params.leadId = r.lead_id;
    if (myRepId) params.repId = myRepId;
    void twilio.call(r.patient_phone, params);
  };

  const recordCall = async (r: Reminder, result: "confirmed" | "no_answer" | "voicemail") => {
    setBusy(r.id);
    try {
      await recordConfirmationCall(r.id, r.confirmation_revision, result);
      toast.success(result === "confirmed" ? "Attendance confirmed — further chasing stopped" : "Call outcome saved");
      await load(true);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save call result"); }
    finally { setBusy(null); }
  };
  const confirmationProps = (r: Reminder) => ({
    reminderSettings: settingsFor(r),
    deliveries: deliveries.filter(d => d.reminder_id === r.id && d.revision === r.confirmation_revision),
    aiCalls: aiCalls.filter(c => c.reminder_id === r.id),
    onRecordCall: (result: "confirmed" | "no_answer" | "voicemail") => void recordCall(r, result),
  });
  useEffect(() => {
    if (loading) return;
    const appointment = new URLSearchParams(window.location.search).get("appointment");
    if (appointment && /^[0-9a-f-]{36}$/i.test(appointment)) document.getElementById(`appointment-${appointment}`)?.scrollIntoView({ block: "center" });
  }, [loading]);

  const onCancel = async (r: Reminder) => {
    setBusy(r.id);
    const upd = await supabase
      .from("appointment_reminders")
      .update({ status: "cancelled" })
      .eq("id", r.id);
    if (upd.error) { setBusy(null); toast.error("Cancel failed"); return; }
    if (r.lead_id) {
      // Free the clinic slot first (clearBooking also resets status to "new"),
      // THEN set status to "cancelled" so it isn't overwritten.
      await clearBooking({ data: { leadId: r.lead_id } });
      await updateLeadStatus({ data: { leadId: r.lead_id, status: "cancelled" } });
    }
    setBusy(null);
    setConfirmCancel(null);
    toast.success("Appointment cancelled");
    void load();
  };

  const onNoShow = async (r: Reminder) => {
    setBusy(r.id);
    const upd = await supabase
      .from("appointment_reminders")
      .update({ status: "no_show" })
      .eq("id", r.id);
    if (upd.error) { setBusy(null); toast.error("Failed"); return; }
    if (r.lead_id) {
      await updateLeadStatus({ data: { leadId: r.lead_id, status: "no_show" } });
    }
    setBusy(null);
    toast.success("Marked as no-show");
    void load();
  };

  const onShowedUp = async (r: Reminder) => {
    setBusy(r.id);
    const upd = await supabase
      .from("appointment_reminders")
      .update({ status: "showed_up" })
      .eq("id", r.id);
    if (upd.error) { setBusy(null); toast.error("Failed"); return; }
    setBusy(null);
    toast.success("Marked as showed up");
    void load();
  };

  return (
    <div style={{ background: COLOR.bg, height: "100vh", overflowY: "auto", fontFamily: "'DM Sans', system-ui, sans-serif", color: COLOR.text }}>
      <div style={{ maxWidth: 1200, margin: "0 auto", padding: "32px 24px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 24 }}>
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em", marginBottom: 4 }}>Booked Appointments</h1>
            <p style={{ fontSize: 13, color: COLOR.grey }}>
              {role === "admin" ? "All bookings" : "Everyone's bookings · you can change your own"} · Manage appointments and automated SMS reminders
            </p>
          </div>
        </div>
        {settingsError && <div role="alert" style={{ ...cardStyle, padding: 16, marginBottom: 16, color: COLOR.red }}>{settingsError}</div>}
        {deliveryError && !settingsError && <p role="alert" style={{ color: COLOR.red }}>{deliveryError}</p>}
        {role === "admin" && clinicSettings.length > 0 && <AppointmentReminderSettings settings={clinicSettings} onSaved={saved => { setClinicSettings(current => current.map(s => s.clinic_id === saved.clinic_id ? saved : s)); void load(true); }} />}
        <div className="appointment-reminder-toolbar">
          <select aria-label="Filter appointments by clinic" value={selectedClinic} onChange={e => setSelectedClinic(e.target.value)}>
            <option value="all">All clinics</option>
            {clinicSettings.map(s => <option key={s.clinic_id} value={s.clinic_id}>{s.clinic_name}</option>)}
          </select>
          {[["all", "All confirmations"], ["needs_call", `Needs a call (${rows.filter(r => (selectedClinic === "all" || r.clinic_id === selectedClinic) && needsCall(r)).length})`], ["awaiting", "Awaiting YES"], ["confirmed", "Attendance confirmed"]].map(([value, label]) => <button key={value} aria-pressed={attention === value} onClick={() => { setAttention(value); setFilter("all"); }}>{label}</button>)}
        </div>

        {/* Stats strip */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 20 }}>
          <StatCard label="This Month" value={stats.thisMonth} />
          <StatCard label="This Week" value={stats.thisWeek} />
          <StatCard label="Showed Up" value={stats.showed} />
          <StatCard label="No Shows" value={stats.noShow} accent={COLOR.red} />
        </div>

        {/* Filters */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {([
            ["all", "All"],
            ["week", "This Week (Mon–Sun)"],
            ["month", "This Month"],
            ["past", "Past"],
            ["custom", "Custom dates"],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              style={{
                fontSize: 12, fontWeight: 500,
                padding: "8px 14px", borderRadius: 999,
                background: filter === k ? COLOR.coral : COLOR.card,
                color: filter === k ? "#fff" : COLOR.text,
                border: `0.5px solid ${filter === k ? COLOR.coral : COLOR.border}`,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {filter === "custom" && <div style={{display:"flex",gap:12,flexWrap:"wrap",marginBottom:12}}>
          <label>From <input aria-label="Appointment start date" type="date" value={customStart} max={customEnd} onChange={e=>setCustomStart(e.target.value)} /></label>
          <label>To <input aria-label="Appointment end date" type="date" value={customEnd} min={customStart} onChange={e=>setCustomEnd(e.target.value)} /></label>
          {!periodDates("custom",customStart,customEnd) && <p role="alert">Choose a valid start and end date.</p>}
        </div>}
        <p style={{fontSize:12,color:COLOR.muted,marginBottom:20}}>Appointment times and reminder schedules use each clinic’s local timezone · Both dates included</p>

        {readError && <p role="alert">Couldn’t refresh appointments. {rows.length>0 && "Showing previous results."} <button className="underline" onClick={()=>void load()}>Try again</button></p>}
        {readError && !rows.length ? null : loading ? (
          <div style={{ ...cardStyle, padding: 40, textAlign: "center", color: COLOR.muted }}>Loading...</div>
        ) : (
          <>
            <Section title="Today & Tomorrow" rows={grouped.todayTomorrow} renderCard={(r) => (
              <Card key={r.id} {...confirmationProps(r)} {...ownerProps(r)} r={r} today={today} onCall={onCall} onCancel={() => setConfirmCancel(r)} onNoShow={onNoShow} onShowedUp={onShowedUp} onEditHandover={() => setEditHandover(r)} onReschedule={() => r.appointment_id && setRescheduling(r.appointment_id)} onRetrySms={async () => { if (!r.reschedule_event) return; try { const result = await retryRescheduleSms({data:{eventId:r.reschedule_event.id}}); if (result.status === "accepted") toast.success("Confirmation accepted for sending"); else toast.warning(result.error || "Check SMS status"); void load(); } catch(e) { toast.error(e instanceof Error ? e.message : "Could not send"); } }} busy={busy === r.id} />
            )} />

            <Section title="Upcoming" rows={grouped.upcoming} renderCard={(r) => (
              <Card key={r.id} {...confirmationProps(r)} {...ownerProps(r)} r={r} today={today} onCall={onCall} onCancel={() => setConfirmCancel(r)} onNoShow={onNoShow} onShowedUp={onShowedUp} onEditHandover={() => setEditHandover(r)} onReschedule={() => r.appointment_id && setRescheduling(r.appointment_id)} onRetrySms={async () => { if (!r.reschedule_event) return; try { const result = await retryRescheduleSms({data:{eventId:r.reschedule_event.id}}); if (result.status === "accepted") toast.success("Confirmation accepted for sending"); else toast.warning(result.error || "Check SMS status"); void load(); } catch(e) { toast.error(e instanceof Error ? e.message : "Could not send"); } }} busy={busy === r.id} />
            )} />

            {/* Past & Cancelled — collapsible */}
            <div style={{ marginTop: 24 }}>
              <button
                onClick={() => setPastOpen((v) => !v)}
                style={{
                  fontSize: 10, fontWeight: 600, color: COLOR.muted,
                  textTransform: "uppercase", letterSpacing: "0.08em",
                  background: "transparent", border: "none", cursor: "pointer",
                  display: "flex", alignItems: "center", gap: 6,
                  padding: 0, marginBottom: 12,
                }}
              >
                Past & Cancelled ({grouped.pastCancelled.length})
                {pastOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              {pastOpen && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {grouped.pastCancelled.length === 0 ? (
                    <div style={{ ...cardStyle, padding: 20, textAlign: "center", color: COLOR.muted, fontSize: 13 }}>None</div>
                  ) : grouped.pastCancelled.map((r) => (
                    <Card key={r.id} {...confirmationProps(r)} {...ownerProps(r)} r={r} today={today} onCall={onCall} onCancel={() => setConfirmCancel(r)} onNoShow={onNoShow} onShowedUp={onShowedUp} onEditHandover={() => setEditHandover(r)} onReschedule={() => r.appointment_id && setRescheduling(r.appointment_id)} onRetrySms={async () => { if (!r.reschedule_event) return; try { const result = await retryRescheduleSms({data:{eventId:r.reschedule_event.id}}); if (result.status === "accepted") toast.success("Confirmation accepted for sending"); else toast.warning(result.error || "Check SMS status"); void load(); } catch(e) { toast.error(e instanceof Error ? e.message : "Could not send"); } }} busy={busy === r.id} />
                  ))}
                </div>
              )}
            </div>
          </>
        )}
        {!loading && filtered.length === 0 && <div style={{ ...cardStyle, padding: 32, textAlign: "center", color: COLOR.grey }}>{attention === "needs_call" ? "No appointments need a confirmation call." : "No appointments match these filters."}</div>}
      </div>


      {rescheduling && <BookingRescheduleDialog appointmentId={rescheduling} onClose={()=>setRescheduling(null)} onSaved={()=>{setRescheduling(null);void load();}} />}
      {/* Cancel confirmation */}
      {confirmCancel && (
        <div
          onClick={() => setConfirmCancel(null)}
          style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)",
            display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ ...cardStyle, padding: 24, maxWidth: 400, width: "90%" }}
          >
            <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>Cancel this appointment?</h3>
            <p style={{ fontSize: 13, color: COLOR.grey, marginBottom: 20 }}>
              This will stop any remaining SMS reminders.
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                onClick={() => setConfirmCancel(null)}
                style={{
                  fontSize: 13, padding: "8px 14px", borderRadius: 8,
                  background: COLOR.card, border: `0.5px solid ${COLOR.border}`, cursor: "pointer",
                }}
              >
                Keep
              </button>
              <button
                onClick={() => onCancel(confirmCancel)}
                disabled={busy === confirmCancel.id}
                style={{
                  fontSize: 13, fontWeight: 500, padding: "8px 14px", borderRadius: 8,
                  background: COLOR.coral, color: "#fff", border: "none",
                  cursor: busy === confirmCancel.id ? "wait" : "pointer",
                  opacity: busy === confirmCancel.id ? 0.6 : 1,
                }}
              >
                Cancel appointment
              </button>
            </div>
          </div>
        </div>
      )}

      {editHandover && (
        <EditHandoverModal
          reminder={editHandover}
          onClose={() => setEditHandover(null)}
          onSent={() => { setEditHandover(null); void load(); }}
        />
      )}
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div style={{ ...cardStyle, padding: "16px 18px" }}>
      <div style={{ fontSize: 10, fontWeight: 600, color: COLOR.muted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
        {label}
      </div>
      <div style={{ fontSize: 28, fontWeight: 600, color: accent ?? COLOR.text, letterSpacing: "-0.02em" }}>
        {value}
      </div>
    </div>
  );
}

function Section({ title, rows, renderCard }: { title: string; rows: Reminder[]; renderCard: (r: Reminder) => React.ReactNode }) {
  if (rows.length === 0) return null;
  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ fontSize: 10, fontWeight: 600, color: COLOR.muted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>
        {title}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map(renderCard)}
      </div>
    </div>
  );
}

function Card({
  r, today, onCall, onCancel, onNoShow, onShowedUp, onEditHandover, onReschedule, onRetrySms, busy, reminderSettings, deliveries, aiCalls, onRecordCall, canManage, canReschedule, ownerName,
}: {
  r: Reminder;
  canManage: boolean;
  canReschedule: boolean;
  ownerName: string | null;
  reminderSettings?: ClinicReminderSettings;
  deliveries: ReminderDelivery[];
  aiCalls: AiCall[];
  onRecordCall: (result: "confirmed" | "no_answer" | "voicemail") => void;
  today: Date;
  onCall: (r: Reminder) => void;
  onCancel: () => void;
  onNoShow: (r: Reminder) => void;
  onShowedUp: (r: Reminder) => void;
  onEditHandover: () => void;
  onReschedule: () => void;
  onRetrySms: () => void;
  busy: boolean;
}) {
  const [emailBusy,setEmailBusy]=useState(false);
  const [emailResult,setEmailResult]=useState<{status:string;error:string|null}|null>(null);
  useEffect(()=>setEmailResult(null),[r.reschedule_event?.id]);
  const emailEvent=r.reschedule_event ? {...r.reschedule_event,...(emailResult?{email_status:emailResult.status,email_error:emailResult.error}:{})} : undefined;
  const d = r.booking_date ? parseBookingDate(r.booking_date) : null;
  const diff = r.booking_date ? clinicDaysUntil(r.booking_date, new Date(), reminderSettings?.timezone || "Australia/Sydney") : null;

  let leftBorder = COLOR.green;
  let faded = false;
  if (r.status === "cancelled" || r.status === "no_show" || r.status === "showed_up") {
    leftBorder = COLOR.muted; faded = true;
  } else if (diff === 0) leftBorder = COLOR.coral;
  else if (diff === 1) leftBorder = COLOR.amber;

  let daysLabel = "";
  let daysColor = COLOR.green;
  if (diff !== null) {
    if (diff === 0) { daysLabel = "Today"; daysColor = COLOR.coral; }
    else if (diff === 1) { daysLabel = "Tomorrow"; daysColor = COLOR.amber; }
    else if (diff > 1) { daysLabel = `In ${diff} days`; daysColor = COLOR.green; }
    else { daysLabel = `${Math.abs(diff)} days ago`; daysColor = COLOR.grey; }
  }

  const statusBadge = (() => {
    if (r.status === "cancelled") return { label: "Cancelled", bg: COLOR.greyBg, fg: COLOR.grey };
    if (r.status === "no_show") return { label: "No Show", bg: COLOR.redBg, fg: COLOR.red };
    if (r.status === "showed_up") return { label: "Showed Up", bg: COLOR.greenBg, fg: COLOR.green };
    return { label: "Booked", bg: COLOR.greenBg, fg: COLOR.green };
  })();

  const isPastOrToday = diff !== null && diff <= 0;
  const isFinalised = r.status === "cancelled" || r.status === "no_show" || r.status === "showed_up";
  const showOutcomeButtons = isPastOrToday && r.status === "confirmed";

  const fullName = [r.patient_first_name, r.patient_last_name].filter(Boolean).join(" ") || "Unknown";

  return (
    <div id={`appointment-${r.appointment_id}`} style={{
      ...cardStyle,
      borderLeft: `3px solid ${leftBorder}`,
      padding: 16,
      opacity: faded ? 0.65 : 1,
    }}>
      <div className="appointment-card-layout" style={{ display: "flex", alignItems: "stretch", gap: 16 }}>
        {/* Date block */}
        <div style={{ minWidth: 72, textAlign: "center", paddingRight: 16, borderRight: `0.5px solid ${COLOR.border}` }}>
          {r.booking_date ? (
            <>
              <div style={{ fontSize: 28, fontWeight: 600, lineHeight: 1, letterSpacing: "-0.02em" }}>
                {fmtDay(r.booking_date)}
              </div>
              <div style={{ fontSize: 10, fontWeight: 600, color: COLOR.muted, letterSpacing: "0.08em", marginTop: 4 }}>
                {fmtMonth(r.booking_date)}
              </div>
              {r.booking_time && (
                <div style={{ fontSize: 12, fontWeight: 500, color: COLOR.coral, marginTop: 8 }}>
                  {fmtTime(r.booking_time)}
                  <div style={{ fontSize: 10, color: COLOR.grey, marginTop: 4 }}>{reminderSettings?.timezone.replace("Australia/", "") || "Clinic time"}</div>
                </div>
              )}
            </>
          ) : <div style={{ fontSize: 12, color: COLOR.muted }}>No date</div>}
        </div>

        {/* Middle */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>
            {fullName}
          </div>
          <div style={{ fontSize: 12, color: COLOR.grey, marginTop: 2 }}>
            {r.clinic_name || "Clinic not linked"} · {consultationName(r.doctor_name) ?? "—"}
          </div>
          <div style={{ fontSize: 12, color: COLOR.grey, marginTop: 2 }}>
            {r.patient_phone || "—"}
          </div>

          {/* Reminders row */}
          {reminderSettings?.mode !== "off" && <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <ReminderPill settings={reminderSettings}
              kind="3day"
              status={r.status}
              sent={r.three_day_sms_sent}
              bookingDate={r.booking_date}
              scheduleChangedAt={r.schedule_changed_at}
            />
            <ReminderPill settings={reminderSettings}
              kind="24h"
              status={r.status}
              sent={r.twentyfour_hour_sms_sent}
              bookingDate={r.booking_date}
              scheduleChangedAt={r.schedule_changed_at}
            />
          </div>}
          {!r.appointment_id && <p style={{ fontSize: 12, color: COLOR.amber }}>Not linked to an appointment — automatic reminders are paused.</p>}
          {reminderSettings && <AppointmentConfirmationStatus row={r} settings={reminderSettings} deliveries={deliveries} aiCalls={aiCalls} onRecordCall={onRecordCall} busy={busy} active={canManage && !isFinalised && diff !== null && diff >= 0} />}
        </div>

        {/* Right actions */}
        <div className="appointment-card-actions" style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
          {!isFinalised && (
            <button
              onClick={() => onCall(r)}
              style={{
                fontSize: 12, fontWeight: 500, color: "#fff",
                background: COLOR.coral, border: "none", borderRadius: 8,
                padding: "8px 14px", cursor: "pointer",
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              <PhoneIcon size={12} /> Call Now
            </button>
          )}

          {!canManage && <div style={{ fontSize: 11, color: COLOR.grey, textAlign: "right" }}>{ownerName ? `${ownerName}'s booking` : "Another rep's booking"}{canReschedule && !isFinalised ? "" : " · view only"}</div>}
          {canReschedule && !isFinalised && r.appointment_id && <button onClick={onReschedule} disabled={busy} style={{fontSize:12,fontWeight:600,color:COLOR.coral,background:COLOR.coralBg,border:`1px solid ${COLOR.coral}`,borderRadius:8,padding:"8px 14px"}}>Reschedule</button>}
          {!canManage ? null : showOutcomeButtons ? (
            <div style={{ display: "flex", gap: 6 }}>
              <button
                onClick={() => onShowedUp(r)}
                disabled={busy}
                style={{
                  fontSize: 11, fontWeight: 500, color: "#fff",
                  background: COLOR.green, border: "none", borderRadius: 8,
                  padding: "6px 12px", cursor: busy ? "wait" : "pointer",
                }}
              >
                ✓ Showed Up
              </button>
              <button
                onClick={() => onNoShow(r)}
                disabled={busy}
                style={{
                  fontSize: 11, fontWeight: 500, color: COLOR.red,
                  background: COLOR.card, border: `0.5px solid ${COLOR.red}`, borderRadius: 8,
                  padding: "6px 12px", cursor: busy ? "wait" : "pointer",
                }}
              >
                ✗ No Show
              </button>
            </div>
          ) : !isFinalised ? (
            <button
              onClick={onCancel}
              disabled={busy}
              style={{
                fontSize: 11, color: COLOR.grey,
                background: COLOR.card, border: `0.5px solid ${COLOR.border}`, borderRadius: 8,
                padding: "6px 12px", cursor: busy ? "wait" : "pointer",
                display: "inline-flex", alignItems: "center", gap: 4,
              }}
            >
              <X size={11} /> Cancel
            </button>
          ) : null}

          {canManage && <button
            onClick={onEditHandover}
            style={{
              fontSize: 11, color: COLOR.grey,
              background: COLOR.card, border: `0.5px solid ${COLOR.border}`, borderRadius: 8,
              padding: "6px 12px", cursor: "pointer",
            }}
          >
            ✎ Edit handover
          </button>}
        </div>
      </div>

      {emailEvent?.email_status && <div style={{fontSize:12,marginTop:12,padding:10,background:COLOR.greyBg,borderRadius:8}}>
        Clinic email to {emailEvent.email_to}: {emailEvent.email_status === "accepted" ? "accepted for sending" : emailEvent.email_status === "sending" ? "sending — check delivery if this persists" : emailEvent.email_status}.
        {emailEvent.email_error && <span> {emailEvent.email_error}</span>}
        {canReschedule && ["pending","failed"].includes(emailEvent.email_status) && r.status === "confirmed" && r.booking_date === emailEvent.new_date && r.booking_time?.slice(0,5) === emailEvent.new_time.slice(0,5) && <button disabled={emailBusy} onClick={async()=>{if(emailBusy||!emailEvent)return;setEmailBusy(true);try{const result=await retryRescheduleEmail({data:{eventId:emailEvent.id}});setEmailResult(result);if(result.status==="accepted")toast.success("Clinic email accepted for sending");else toast.warning(result.error||"Check email delivery");}catch(e){toast.error(e instanceof Error?e.message:"Could not send clinic email");}finally{setEmailBusy(false);}}} style={{marginLeft:8,textDecoration:"underline"}}>{emailBusy?"Sending…":"Send clinic email"}</button>}
      </div>}
      {r.reschedule_event && <div style={{fontSize:12,marginTop:12,padding:10,background:COLOR.greyBg,borderRadius:8}}>
        Rescheduled by {r.reschedule_event.actor_name} · Patient text: {r.reschedule_event.sms_status === "accepted" ? "accepted for sending" : r.reschedule_event.sms_status === "sending" ? "sending — check the inbox if this persists" : r.reschedule_event.sms_status}.
        {r.reschedule_event.sms_error && <span> {r.reschedule_event.sms_error}</span>}
        {canReschedule && ["pending","failed"].includes(r.reschedule_event.sms_status) && r.booking_date === r.reschedule_event.new_date && r.booking_time?.slice(0,5) === r.reschedule_event.new_time.slice(0,5) && <button onClick={onRetrySms} style={{marginLeft:8,textDecoration:"underline"}}>Send confirmation</button>}
      </div>}
      {/* Footer */}
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "center",
        marginTop: 12, paddingTop: 10, borderTop: `0.5px solid ${COLOR.border}`,
      }}>
        <div style={{ fontSize: 11, fontWeight: 500, color: daysColor }}>
          {daysLabel}
        </div>
        <div style={{
          fontSize: 10, fontWeight: 500, padding: "3px 9px", borderRadius: 999,
          background: statusBadge.bg, color: statusBadge.fg,
          textTransform: "uppercase", letterSpacing: "0.06em",
        }}>
          {statusBadge.label}
        </div>
      </div>
    </div>
  );
}

function ReminderPill({
  kind, status, sent, bookingDate, scheduleChangedAt, settings,
}: {
  kind: "3day" | "24h";
  settings?: ClinicReminderSettings;
  status: string;
  sent: boolean;
  bookingDate: string | null;
  scheduleChangedAt: string | null;
}) {
  const label = kind === "3day" ? "3-day SMS" : settings?.mode === "confirmation" ? "Confirmation SMS" : "Day-before SMS";
  if (status === "cancelled" || status === "no_show" || status === "showed_up") {
    return (
      <span style={{ fontSize: 11, color: COLOR.muted, background: COLOR.greyBg, padding: "3px 8px", borderRadius: 6 }}>
        — {label}
      </span>
    );
  }
  if (sent) {
    return (
      <span style={{ fontSize: 11, color: COLOR.green, background: COLOR.greenBg, padding: "3px 8px", borderRadius: 6 }}>
        ✓ {label} sent
      </span>
    );
  }
  const daysBefore = kind === "3day" ? 3 : 1;
  if (!bookingDate) {
    return (
      <span style={{ fontSize: 11, color: COLOR.muted, background: COLOR.greyBg, padding: "3px 8px", borderRadius: 6 }}>
        — {label}
      </span>
    );
  }
  const timezone = settings?.timezone || "Australia/Sydney";
  const dueDate = kind === "24h" && settings?.mode === "confirmation" ? confirmationDay(bookingDate, settings) : shiftDate(bookingDate, -daysBefore);
  if (kind === "3day" && settings?.mode === "confirmation" && confirmationDay(bookingDate, settings) === dueDate) return <span style={{ fontSize: 11, color: COLOR.grey }}>3-day reminder included in confirmation request</span>;
  const time = kind === "24h" && settings?.mode === "confirmation" ? "09:00" : settings?.normal_send_time.slice(0, 5) || "13:00";
  const clock = localClock(new Date(), timezone);
  const past = `${clock.date}T${String(Math.floor(clock.minute / 60)).padStart(2, "0")}:${String(clock.minute % 60).padStart(2, "0")}` >= `${dueDate}T${time}`;
  const sendDateStr = new Date(dueDate + "T12:00:00Z").toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "short" });
  return <span style={{ fontSize: 11, color: past ? COLOR.grey : COLOR.amber, background: past ? COLOR.greyBg : COLOR.amberBg, padding: "3px 8px", borderRadius: 6 }}>
    {past ? `${label} — not sent; check reminder history` : `${label} — ${sendDateStr}, ${fmtTime(time)} local`}
  </span>;

}

function EditHandoverModal({
  reminder,
  onClose,
  onSent,
}: {
  reminder: Reminder;
  onClose: () => void;
  onSent: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notes, setNotes] = useState("");
  const [depositPaid, setDepositPaid] = useState(false);
  const [clinicEmail, setClinicEmail] = useState<string>("");
  const [clinicName, setClinicName] = useState<string>("");
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [leadInfo, setLeadInfo] = useState<{
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    phone: string | null;
    funding_preference: string | null;
    finance_eligible: boolean | null;
    call_notes: string | null;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        if (!reminder.lead_id) {
          toast.error("This appointment isn't linked to a lead — can't resend.");
          onClose();
          return;
        }

        // Lead details
        const { data: lead } = await supabase
          .from("meta_leads")
          .select("first_name,last_name,email,phone,funding_preference,finance_eligible,call_notes,clinic_id,status,deposit_paid_at,stripe_payment_intent_id,square_payment_id")
          .eq("id", reminder.lead_id)
          .maybeSingle();

        // Clinic appointment snapshot (intel_notes is the exact text sent last time)
        const { data: appt } = await supabase
          .from("clinic_appointments")
          .select("id, clinic_id, intel_notes, stripe_payment_intent_id, square_payment_id, deposit_amount")
          .eq("lead_id", reminder.lead_id)
          .maybeSingle();

        const cId = (appt?.clinic_id as string | null) ?? (lead?.clinic_id as string | null) ?? null;

        let cName = "";
        let cEmail: string | null = null;
        if (cId) {
          const { data: clinic } = await supabase
            .from("partner_clinics")
            .select("clinic_name,email")
            .eq("id", cId)
            .maybeSingle();
          cName = (clinic?.clinic_name as string | null) ?? "";
          cEmail = (clinic?.email as string | null) ?? null;
        }

        if (!alive) return;
        setClinicId(cId);
        setClinicName(cName);
        setClinicEmail(cEmail ?? "");
        setLeadInfo({
          first_name: lead?.first_name ?? null,
          last_name: lead?.last_name ?? null,
          email: lead?.email ?? null,
          phone: lead?.phone ?? null,
          funding_preference: lead?.funding_preference ?? null,
          finance_eligible: lead?.finance_eligible ?? null,
          call_notes: lead?.call_notes ?? null,
        });
        setNotes((appt?.intel_notes as string | null) ?? lead?.call_notes ?? "");
        // Deposit is "paid" if Stripe has confirmed it (deposit_paid_at /
        // stripe_payment_intent_id on the lead or appointment) OR the rep
        // manually flagged it in the lead status. We must NOT rely on status
        // alone — the Stripe webhook deliberately does not touch status.
        const status = ((lead?.status as string | null) ?? "").toLowerCase();
        const paid =
          Boolean(lead?.deposit_paid_at) ||
          Boolean(lead?.stripe_payment_intent_id) ||
          Boolean(lead?.square_payment_id) ||
          Boolean(appt?.stripe_payment_intent_id) ||
          Boolean(appt?.square_payment_id) ||
          status.includes("deposit_paid");
        setDepositPaid(paid);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [reminder.lead_id, onClose]);

  const onResend = async () => {
    if (!reminder.lead_id || !leadInfo) return;
    if (!clinicEmail || !clinicEmail.trim()) {
      toast.error("Add a clinic email before resending.");
      return;
    }
    if (!notes.trim()) {
      toast.error("Patient Intel can't be empty.");
      return;
    }
    const emailTrim = clinicEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
      toast.error("That doesn't look like a valid clinic email.");
      return;
    }
    setSending(true);
    // Persist the clinic email back to partner_clinics so it's saved for next time.
    if (clinicId) {
      const { error: updErr } = await supabase
        .from("partner_clinics")
        .update({ email: emailTrim })
        .eq("id", clinicId);
      if (updErr) {
        setSending(false);
        toast.error(`Couldn't save clinic email: ${updErr.message}`);
        return;
      }
    }
    const r = await sendClinicHandoverEmail({
      data: {
        leadId: reminder.lead_id,
        clinicId,
        firstName: leadInfo.first_name ?? "",
        lastName: leadInfo.last_name ?? "",
        email: leadInfo.email,
        phone: leadInfo.phone,
        callNotes: notes,
        fundingPreference: leadInfo.funding_preference,
        financeEligible: leadInfo.finance_eligible,
        bookingDate: reminder.booking_date ?? "",
        bookingTime: reminder.booking_time ?? "",
        clinicName,
        clinicEmail,
        doctorName: reminder.doctor_name,
        depositPaid,
      },
    });
    setSending(false);
    if (r.success) {
      toast.success("Handover email re-sent ✓");
      onSent();
    } else {
      toast.error(`Resend failed: ${r.error ?? "unknown error"}`);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100,
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ ...cardStyle, padding: 24, maxWidth: 640, width: "100%", maxHeight: "90vh", overflowY: "auto" }}
      >
        <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>Edit & resend handover email</h3>
        <p style={{ fontSize: 12, color: COLOR.grey, marginBottom: 18 }}>
          Edits to Patient Intel will overwrite the saved snapshot and the clinic will receive a new email.
        </p>

        {loading ? (
          <div style={{ padding: 24, textAlign: "center", color: COLOR.muted }}>Loading…</div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: COLOR.grey, marginBottom: 14, lineHeight: 1.6 }}>
              <div><b>Patient:</b> {[leadInfo?.first_name, leadInfo?.last_name].filter(Boolean).join(" ") || "—"}</div>
              <div><b>Appointment:</b> {reminder.booking_date} {reminder.booking_time} {consultationName(reminder.doctor_name) ? `— ${consultationName(reminder.doctor_name)}` : ""}</div>
              <div><b>Clinic:</b> {clinicName || "—"}</div>
            </div>

            <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: COLOR.muted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>
              Send to (clinic email)
            </label>
            <input
              type="email"
              value={clinicEmail}
              onChange={(e) => setClinicEmail(e.target.value)}
              placeholder="clinic@example.com"
              style={{
                width: "100%", padding: "10px 12px", fontSize: 14,
                border: `0.5px solid ${COLOR.border}`, borderRadius: 8,
                background: "#fafafa", color: COLOR.text, marginBottom: 16,
                fontFamily: "inherit",
              }}
            />
            <div style={{ fontSize: 11, color: COLOR.grey, marginTop: -10, marginBottom: 14 }}>
              Saved back to Partner Clinics on resend.
            </div>

            <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: COLOR.muted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>
              Patient Intel
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={12}
              style={{
                width: "100%", padding: 12, fontSize: 14, lineHeight: 1.5,
                border: `0.5px solid ${COLOR.border}`, borderRadius: 8,
                background: "#fafafa", color: COLOR.text, resize: "vertical",
                fontFamily: "inherit",
              }}
            />

            <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, fontSize: 14, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={depositPaid}
                onChange={(e) => setDepositPaid(e.target.checked)}
              />
              <span>Deposit paid ($75)</span>
            </label>

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 24 }}>
              <button
                onClick={onClose}
                disabled={sending}
                style={{
                  fontSize: 13, padding: "8px 14px", borderRadius: 8,
                  background: COLOR.card, border: `0.5px solid ${COLOR.border}`,
                  cursor: sending ? "wait" : "pointer",
                }}
              >
                Cancel
              </button>
              <button
                onClick={onResend}
                disabled={sending || !clinicEmail.trim()}
                style={{
                  fontSize: 13, fontWeight: 500, padding: "8px 14px", borderRadius: 8,
                  background: COLOR.coral, color: "#fff", border: "none",
                  cursor: sending || !clinicEmail.trim() ? "wait" : "pointer",
                  opacity: sending || !clinicEmail.trim() ? 0.6 : 1,
                }}
              >
                {sending ? "Sending…" : "Resend handover email"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
