// Attendance Manager: who may use it, and every read the page needs.
// The page's own access check runs first; only then is the service key used.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { collectPages } from "@/legal/lib/collect-pages";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import { isExampleBooking as legalExample } from "@/legal/lib/booking-performance";
import { isExampleBooking as hairExample } from "@/lib/booking-performance";
import { conversation } from "@/lib/ad-doctor/visit-history";
import { APP_TIMEZONE, sydneyTodayISO } from "@/lib/timezone";
import { CALENDAR_AHEAD, exactYes, isReview, REVIEW_GREEN, unanswered, type Confidence, type Request } from "./readiness";
import { latestRequest, sameSlot } from "./requests.server";
import { bookingActor } from "@/utils/booking-access.server";
import {
  addDay, byUrgency, callStatus, chaseStatus, dayIn, looksYes, maybeYes, pickCounts, score, tally, visitInstant, visitState,
  type Biz, type CallStatus, type Said, type Tally, type Try, type Visit,
} from "./model";

// The new table and Legal columns are not in the generated types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = () => supabaseAdmin as any;
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Query = { range(a: number, b: number): PromiseLike<{ data: Row[] | null; error: { message: string } | null }> };
const pages = (query: () => Query) => collectPages<Row>((a, b) => query().range(a, b));
async function batches(ids: readonly (string | null | undefined)[], query: (batch: string[]) => Query): Promise<Row[]> {
  const all = [...new Set(ids.filter((id): id is string => !!id))];
  const parts: string[][] = [];
  for (let i = 0; i < all.length; i += 80) parts.push(all.slice(i, i + 80));
  return (await Promise.all(parts.map((part) => pages(() => query(part))))).flat();
}

export type Actor = { id: string; name: string; admin: boolean; line: string | null; userId: string };
export type Context = { supabase: SupabaseClient<Database>; userId: string };
export async function attendanceActor(context: Context): Promise<Actor> {
  const actor = await bookingActor(context.supabase);
  const [{ data: rep, error }, { data: line, error: lineError }] = await Promise.all([
    db().from("sales_reps").select("id,name,allowed_tabs").eq("id", actor.id).single(),
    db().from("personal_phone_lines").select("number").eq("rep_id", actor.id).eq("enabled", true).maybeSingle(),
  ]);
  if (error || lineError) throw new Error("Could not check your access. Please try again.");
  const admin = actor.role === "admin";
  if (!admin && !(rep.allowed_tabs ?? []).includes("attendance_manager")) throw new Error("You don't have access to the Attendance Manager.");
  return { id: actor.id, name: rep.name || "Attendance", admin, line: line?.number ?? null, userId: context.userId };
}

export const phoneKey = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").slice(-9);
export function auMobile(phone: string | null | undefined): string | null {
  const key = phoneKey(phone);
  return key.length === 9 ? "+61" + key : null;
}

/** One booking plus the raw facts behind it. */
export type Loaded = Visit & {
  request?: Request;
  issue?: string;
  badNumber?: boolean;
  start?: number;
  replyLinked?: boolean;
  placeId: string | null;
  bookedAt: number;
  events: Row[];
  repliedAt: number | null;
  /** When they last rang the attendance number and nobody picked up. */
  missedAt: number | null;
  refunded: boolean;
  superseded: boolean;
  /** When a cancelled visit was cancelled. */
  cancelledAt: number | null;
};

const EVENT_COLUMNS = "id,business,appointment_id,lead_id,place_id,person_name,phone,appointment_date,appointment_time,said,kind,detail,callback_at,actor_name,created_at";
const ms = (at: string | null | undefined) => (at ? Date.parse(at) || 0 : 0);

/** Every Hair and Legal visit dated from..through, with what each person told us. */
export async function loadVisits(from: string, through: string, options: { evidence: "none" | "desk" | "full"; now?: number }): Promise<Loaded[]> {
  const now = options.now ?? Date.now();
  const evidence = options.evidence !== "none";
  const today = sydneyTodayISO(new Date(now));
  const [hair, legal, clinics, firms, reps, legalReps, hairZones, legalZones, dayEvents, oldCancelled] = await Promise.all([
    pages(() => db().from("clinic_appointments").select("id,lead_id,clinic_id,booking_rep_id,patient_name,patient_phone,appointment_date,appointment_time,outcome,disqualified_at,refund_processed_at,booked_at,created_at").gte("appointment_date", from).lte("appointment_date", through).order("id")),
    pages(() => db().from("legal_firm_appointments").select("id,lead_id,firm_id,booking_rep_id,client_name,client_phone,appointment_date,appointment_time,outcome,status,disqualified_at,refund_processed_at,created_at,updated_at").gte("appointment_date", from).lte("appointment_date", through).order("id")),
    pages(() => db().from("partner_clinics").select("id,clinic_name").order("id")),
    pages(() => db().from("legal_firms").select("id,firm_name").order("id")),
    pages(() => db().from("sales_reps").select("id,name").order("id")),
    pages(() => db().from("legal_sales_reps").select("id,name").order("id")),
    pages(() => db().from("clinic_reminder_settings").select("clinic_id,timezone").order("clinic_id")),
    pages(() => db().from("legal_firm_reminder_settings").select("firm_id,timezone").order("firm_id")),
    pages(() => db().from("attendance_events").select(EVENT_COLUMNS).in("kind", ["cancelled", "rebooked"]).gte("appointment_date", from).lte("appointment_date", through).order("id")),
    // Hair cancellations from before the attendance record existed.
    pages(() => db().from("appointment_reminders").select("id,lead_id,patient_first_name,patient_last_name,patient_phone,booking_date,booking_time,confirmation_state,confirmation_method,confirmation_last_reply_at,booked_at,updated_at").eq("status", "cancelled").is("appointment_id", null).gte("booking_date", from).lte("booking_date", through).order("id")),
  ]);
  const map = (rows: Row[], id: string, value: string) => new Map<string, string>(rows.map((r) => [r[id], r[value]]));
  const clinicName = map(clinics, "id", "clinic_name"), firmName = map(firms, "id", "firm_name");
  const repName = map(reps, "id", "name"), legalRepName = map(legalReps, "id", "name");
  const hairZone = map(hairZones, "clinic_id", "timezone"), legalZone = map(legalZones, "firm_id", "timezone");

  const hairRows = hair.filter((r) => !hairExample(r.patient_name ?? ""));
  const legalRows = legal.filter((r) => r.firm_id !== TEST_FIRM_ID && !legalExample(r.client_name ?? ""));
  const hairIds = hairRows.map((r) => r.id), legalIds = legalRows.map((r) => r.id);
  const hairLeads = [...hairRows, ...dayEvents.filter((e) => e.business === "hair"), ...oldCancelled].map((r) => r.lead_id);
  const legalLeads = legalRows.map((r) => r.lead_id);

  const [hairOther, legalOther, reminders, attendance, bookingEvents, marks] = await Promise.all([
    // Another booking for the same person means a cancelled one was really a move.
    batches(hairLeads, (ids) => db().from("clinic_appointments").select("id,lead_id,created_at,outcome").in("lead_id", ids).is("disqualified_at", null).order("id")),
    batches(legalLeads, (ids) => db().from("legal_firm_appointments").select("id,lead_id,created_at,outcome,status").in("lead_id", ids).neq("status", "cancelled").is("disqualified_at", null).order("id")),
    evidence ? batches(hairIds, (ids) => db().from("appointment_reminders").select("id,appointment_id,patient_phone,booking_date,booking_time,confirmation_revision,confirmation_requested_at,confirmation_followup_at,confirmation_reason,schedule_changed_at,confirmation_state,confirmation_method,confirmation_call_result,confirmation_confirmed_at,confirmation_last_reply,confirmation_last_reply_at").in("appointment_id", ids).order("id")) : [],
    evidence ? batches(legalIds, (ids) => db().from("legal_appointment_attendance").select("appointment_id,booking_version,booking_changed_at,status,reason,call_outcome,called_at,confirmed_at,latest_reply,latest_reply_at").in("appointment_id", ids).order("appointment_id")) : [],
    evidence ? batches([...hairIds, ...legalIds, ...dayEvents.map((e) => e.appointment_id)], (ids) => db().from("attendance_events").select(EVENT_COLUMNS).in("appointment_id", ids).order("id")) : [],
    // Who pressed "confirmed" on Booked Appointments.
    evidence ? batches(hairIds, (ids) => db().from("appointment_confirmation_events").select("id,appointment_id,actor_name,created_at").eq("kind", "confirmed").in("appointment_id", ids).order("id")) : [],
  ]);

  const base = (business: Biz, r: Row): Loaded => {
    const isHair = business === "hair";
    const placeId = isHair ? r.clinic_id : r.firm_id;
    const zone = (isHair ? hairZone : legalZone).get(placeId) || APP_TIMEZONE;
    const at = visitInstant(r.appointment_date, r.appointment_time, zone);
    return {
      key: `${business}:${r.id}`, business, appointmentId: r.id, leadId: r.lead_id ?? null,
      name: (isHair ? r.patient_name : r.client_name)?.trim() || "Name missing", phone: (isHair ? r.patient_phone : r.client_phone) ?? null,
      placeId, place: (isHair ? clinicName : firmName).get(placeId) || (isHair ? "Clinic missing" : "Firm missing"),
      rep: (isHair ? repName : legalRepName).get(r.booking_rep_id) || null,
      date: r.appointment_date, time: r.appointment_time, zone, at,
      state: visitState({ outcome: r.outcome, status: r.status, disqualified_at: r.disqualified_at }, at, r.appointment_date, today, now),
      said: "nothing", lastReply: null, bookedAt: ms(r.booked_at ?? r.created_at), events: [], repliedAt: null, missedAt: null,
      refunded: !!r.refund_processed_at, superseded: false, cancelledAt: null,
    };
  };
  const newer = (rows: Row[], lead: string | null, id: string, since: number) =>
    !!lead && rows.some((o) => o.lead_id === lead && o.id !== id && ms(o.created_at) >= since);

  const out: Loaded[] = [];
  for (const r of hairRows) {
    const v = base("hair", r);
    v.superseded = newer(hairOther, v.leadId, v.appointmentId, v.bookedAt);
    out.push(v);
  }
  for (const r of legalRows) {
    const v = base("legal", r);
    v.superseded = newer(legalOther, v.leadId, v.appointmentId, v.bookedAt);
    if (v.state === "cancelled") {
      if (v.superseded) continue;
      const event = dayEvents.find((e) => e.appointment_id === r.id && e.kind === "cancelled");
      v.cancelledAt = ms(event?.created_at ?? r.updated_at);
    }
    out.push(v);
  }
  // Hair cancellations and rebooked no-shows leave no booking row behind.
  const gone = new Set<string>();
  const fromEvent = (e: Row, state: "cancelled" | "noshow") => {
    const v = base("hair", { ...e, id: e.appointment_id, clinic_id: e.place_id, patient_name: e.person_name, patient_phone: e.phone, outcome: null, disqualified_at: null, created_at: null });
    out.push({ ...v, key: `${v.key}:${e.id}`, state, said: (e.said as Said) ?? "nothing", superseded: state === "noshow", cancelledAt: state === "cancelled" ? ms(e.created_at) : null });
  };
  for (const e of dayEvents) {
    if (e.business !== "hair" || hairExample(e.person_name ?? "")) continue;
    if (e.kind === "rebooked") fromEvent(e, "noshow");
    else {
      gone.add(`${e.lead_id}:${e.appointment_date}`);
      if (!newer(hairOther, e.lead_id, e.appointment_id, ms(e.created_at))) fromEvent(e, "cancelled");
    }
  }
  for (const r of oldCancelled) {
    const name = [r.patient_first_name, r.patient_last_name].filter(Boolean).join(" ");
    if (hairExample(name) || gone.has(`${r.lead_id}:${r.booking_date}`) || hairOther.some((o) => r.lead_id && o.lead_id === r.lead_id)) continue;
    gone.add(`${r.lead_id}:${r.booking_date}`);
    const v = base("hair", { id: r.id, lead_id: r.lead_id, patient_name: name, patient_phone: r.patient_phone, appointment_date: r.booking_date, appointment_time: r.booking_time, booked_at: r.booked_at, outcome: null, disqualified_at: null });
    out.push({ ...v, key: `old:${r.id}`, place: "Clinic not recorded", state: "cancelled", cancelledAt: ms(r.updated_at),
      said: r.confirmation_state === "confirmed" ? (r.confirmation_method === "sms" ? "yes_text" : "yes_phone") : r.confirmation_last_reply_at ? "text_only" : "nothing" });
  }
  if (!evidence) return out;

  const phones = [...new Set(out.map((v) => auMobile(v.phone)).filter((p): p is string => !!p))];
  const since = new Date(Math.min(now, ...out.map((v) => v.bookedAt).filter(Boolean))).toISOString();
  const full = options.evidence === "full";
  const upcoming = new Set(out.filter(v => v.state === "upcoming" && !full).map(v => v.appointmentId));
  const [texts, legalTexts, inbound, ruby, talks, legalTalks, deliveries, jobs, manual, outbound] = await Promise.all([
    batches(phones, (ids) => db().from("sms_messages").select("id,lead_id,from_number,body,created_at").eq("direction", "inbound").in("from_number", ids).gte("created_at", since).order("id")),
    batches(legalLeads, (ids) => db().from("legal_sms_messages").select("id,lead_id,body,created_at").eq("direction", "inbound").in("lead_id", ids).gte("created_at", since).order("id")),
    batches(phones, (ids) => db().from("call_records").select("id,phone,status,called_at").eq("is_attendance", true).eq("direction", "inbound").in("phone", ids).order("id")),
    batches(hairIds, (ids) => db().from("appointment_ai_calls").select("id,appointment_id,answered,created_at").in("appointment_id", ids).order("id")),
    full ? batches(hairLeads, (ids) => db().from("call_records").select("id,lead_id,status,outcome,duration_seconds,duration,called_at,transcript:call_analysis->>transcript").in("lead_id", ids).gte("called_at", since).order("id")) : [],
    full ? batches(legalLeads, (ids) => db().from("legal_call_records").select("id,lead_id,status:call_status,duration_seconds,called_at:created_at,transcript").in("lead_id", ids).gte("created_at", since).order("id")) : [],
    batches(reminders.filter(r => upcoming.has(r.appointment_id)).map(r => r.id), ids => db().from("appointment_reminder_deliveries").select("id,reminder_id,revision,kind,destination,status,created_at,updated_at,delivered_at").in("reminder_id", ids).in("kind", ["request", "followup"]).order("id")),
    batches(legalIds.filter(id => upcoming.has(id)), ids => db().from("legal_appointment_reminder_jobs").select("id,appointment_id,booking_version,kind,to_phone,state,delivery_status,sent_at,claimed_at,delivered_at").in("appointment_id", ids).in("kind", ["request", "followup"]).order("id")),
    batches(hairIds.filter(id => upcoming.has(id)), ids => db().from("appointment_confirmation_events").select("id,appointment_id,sms_phone,sms_status,sms_body,created_at").in("appointment_id", ids).not("sms_body", "is", null).order("id")),
    batches(bookingEvents.filter(e => e.kind === "text" && upcoming.has(e.appointment_id)).map(e => auMobile(e.phone)), ids => db().from("sms_messages").select("id,to_number,status,body,created_at").eq("direction", "outbound").in("to_number", ids).gte("created_at", since).order("id")),
  ]);
  const group = (rows: Row[], key: (r: Row) => string) => {
    const m = new Map<string, Row[]>();
    for (const r of rows) { const k = key(r); if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(r); }
    return m;
  };
  const textsBy = group(texts, (r) => phoneKey(r.from_number)), legalTextsBy = group(legalTexts, (r) => r.lead_id ?? "");
  const inboundBy = group(inbound, (r) => phoneKey(r.phone)), rubyBy = group(ruby, (r) => r.appointment_id);
  const talksBy = group([...talks, ...legalTalks], (r) => r.lead_id ?? "");
  const eventsBy = group(bookingEvents, (r) => `${r.business}:${r.appointment_id}`);
  const reminderBy = new Map(reminders.map((r) => [r.appointment_id, r]));
  const marksBy = group(marks, (r) => r.appointment_id);
  const attendanceBy = new Map(attendance.map((r) => [r.appointment_id, r]));

  const upcomingByPhone = group(out.filter(v => v.state === "upcoming"), v => phoneKey(v.phone));
  for (const v of out) {
    const live = v.key === `${v.business}:${v.appointmentId}`;
    const saved = live ? (v.business === "hair" ? reminderBy : attendanceBy).get(v.appointmentId) : undefined;
    const r = saved && v.business === "hair" && !sameSlot(v, saved.booking_date, saved.booking_time) ? undefined : saved;
    v.events = (eventsBy.get(`${v.business}:${v.appointmentId}`) ?? []).sort((a, b) => ms(a.created_at) - ms(b.created_at));
    // A move or a rebook starts the "are you coming?" question again.
    const reset = v.events.filter((e) => e.kind === "moved" || e.kind === "rebooked").at(-1);
    const start = live ? Math.max(v.bookedAt, ms(r?.schedule_changed_at ?? r?.booking_changed_at), ms(reset?.created_at)) : v.bookedAt;
    if (upcoming.has(v.appointmentId)) {
      v.start = start;
      v.request = latestRequest(v, r, start, now, deliveries, jobs, manual, outbound);
      const reason = r?.confirmation_reason ?? r?.reason;
      v.badNumber = reason === "ai_wrong_number";
      v.issue = ({
        ai_cancel_request: "Told Ruby they want to cancel.", ai_wrong_number: "Ruby reported a wrong number.",
        ai_wants_person: "Asked Ruby to speak with the team.", ai_follow_up: "Ruby flagged this call for review.",
        opt_out: "Opted out of texts.", delivery_failed: "A reminder failed. Check the message history.",
      } as Record<string, string>)[reason];
    }
    const end = v.at && v.state !== "upcoming" && v.state !== "cancelled" ? v.at : now;
    const replies = [...(textsBy.get(phoneKey(v.phone)) ?? []), ...(v.business === "legal" ? (legalTextsBy.get(v.leadId ?? "") ?? []) : [])]
      .map((t) => ({ at: ms(t.created_at), body: (t.body ?? "") as string,
        linked: (!t.lead_id || t.lead_id === v.leadId) && upcomingByPhone.get(phoneKey(v.phone))?.length === 1 }))
      .filter((t) => t.at > start && t.at <= (v.state === "noshow" ? now : end));
    if (r) {
      const at = ms(r.confirmation_last_reply_at ?? r.latest_reply_at);
      if (at > start && at <= now) replies.push({ at, body: r.confirmation_last_reply ?? r.latest_reply ?? "", linked: true });
    }
    replies.sort((a, b) => a.at - b.at);
    if (v.start) v.replyLinked = replies.at(-1)?.linked ?? false;
    v.repliedAt = replies.at(-1)?.at ?? null;
    v.lastReply = replies.at(-1)?.body ?? null;
    v.missedAt = (inboundBy.get(phoneKey(v.phone)) ?? []).filter((c) => ms(c.called_at) > start && c.status !== "in-progress" && c.status !== "ringing").reduce((t, c) => Math.max(t, ms(c.called_at)), 0) || null;
    if (!live) continue;
    const said = v.events.filter((e) => ms(e.created_at) >= start);
    const confirmed = said.filter((e) => e.kind === "confirmed").at(-1);
    const hair = v.business === "hair", marked = hair ? r?.confirmation_state === "confirmed" : r?.status === "confirmed";
    // Ruby's moves are saved as confirmed. That is them choosing a time, not saying they're coming.
    const picked = hair && marked && !confirmed && r?.confirmation_call_result === "ai_rescheduled"
      && !pickCounts(v.date, dayIn(APP_TIMEZONE, ms(r.confirmation_confirmed_at) || start));
    const laterYes = picked ? replies.filter((t) => t.at <= end && looksYes(t.body)).at(-1) : undefined;
    const yes = marked && (!picked || !!laterYes);
    const byText = !!laterYes || (hair ? r?.confirmation_method === "sms" : r?.call_outcome !== "confirmed");
    v.picked = picked && !laterYes;
    const before = replies.some((t) => t.at <= end);
    const spoke = v.picked || said.some((e) => (e.kind === "callback" || e.kind === "declined") && ms(e.created_at) <= end)
      || (rubyBy.get(v.appointmentId) ?? []).some((c) => c.answered && ms(c.created_at) >= start)
      || (talksBy.get(v.leadId ?? "") ?? []).some((c) => ms(c.called_at) > start && ms(c.called_at) < end
        && conversation({ text: c.transcript ?? "", seconds: c.duration_seconds ?? c.duration ?? 0, status: c.status ?? null, outcome: c.outcome ?? null, disposition: null }));
    v.said = yes ? (confirmed ? (confirmed.detail === "text" ? "yes_text" : "yes_phone") : byText ? "yes_text" : "yes_phone")
      : spoke ? "answered_no_yes" : before ? "text_only" : "nothing";
    if (yes) {
      const mark = (marksBy.get(v.appointmentId) ?? []).filter((m) => ms(m.created_at) >= start).sort((a, b) => ms(a.created_at) - ms(b.created_at)).at(-1);
      const when = hair ? r?.confirmation_confirmed_at : byText ? r?.confirmed_at ?? r?.latest_reply_at : r?.called_at;
      v.yes = confirmed ? { how: confirmed.detail === "text" ? "text" : "marked", who: confirmed.actor_name ?? null, at: ms(confirmed.created_at) }
        : byText ? { how: "text", who: null, at: laterYes?.at ?? (ms(when) || null) }
        : String(r?.confirmation_call_result ?? "").startsWith("ai_") ? { how: "ruby", who: null, at: ms(when) || null }
        : { how: "marked", who: mark?.actor_name ?? null, at: ms(when) || null };
    }
  }
  return out;
}

export type DeskRow = Visit & {
  request?: Request;
  issue?: string;
  confidence?: Confidence;
  clearReply?: boolean;
  answeredRequest?: boolean;
  urgent?: boolean;
  list: "call" | "noshow" | "wrote_back" | "unmarked" | "coming";
  call: CallStatus;
  tries: number;
  wrongNumber: boolean;
  textedYes: boolean;
  /** When they asked to be called, if that call is still to be made. */
  callbackAt: number | null;
};
export type Desk = {
  me: { name: string; admin: boolean; line: string | null };
  today: string;
  rows: DeskRow[];
  month: { both: Tally; hair: Tally; legal: Tally };
};
const NOTHING: CallStatus = { reason: "waiting", callNow: false, triesToday: 0, note: "" };
/** No-shows stay in their folder four weeks, so they can be left a while before a call. */
export const WIN_BACK_DAYS = 28;
/** Someone who cancelled and then got in touch comes back up for this long. */
const WROTE_BACK_DAYS = 14;

export function toDeskRow(v: Loaded, now: number): DeskRow | null {
  const { placeId: _p, bookedAt: _b, start, replyLinked, badNumber, events, repliedAt, missedAt, refunded, superseded, cancelledAt, ...visit } = v;
  const latest = (...kinds: string[]) => events.filter((e) => kinds.includes(e.kind)).at(-1);
  // Anything the person did after a reply or a ring-back means it was dealt with.
  const handled = ms(latest("called", "confirmed", "no_answer", "voicemail", "callback", "wrong_number", "text", "declined")?.created_at);
  const moved = Math.max(start ?? 0, ms(latest("moved", "rebooked")?.created_at));
  const visited = v.state === "noshow" ? (v.at ?? 0) : moved;
  const tries: Try[] = events.filter((e) => e.kind === "called" && ms(e.created_at) > visited).map((e) => ({ at: ms(e.created_at), answered: false }));
  const callback = latest("callback");
  const extra = {
    callbackAt: callback && ms(callback.created_at) >= visited && ms(callback.created_at) >= handled ? ms(callback.callback_at) || null : null,
    rangBackAt: missedAt && missedAt > Math.max(handled, visited, v.yes?.at ?? 0) ? missedAt : null,
    repliedAt: repliedAt && repliedAt > Math.max(handled, visited, v.yes?.at ?? 0) ? repliedAt : null,
  };
  const wrong = latest("wrong_number");
  const wrongNumber = !!badNumber || (!!wrong && phoneKey(wrong.phone) === phoneKey(v.phone));
  const lastTry = tries.reduce((t, c) => Math.max(t, c.at), 0);
  const row = { ...visit, callbackAt: extra.callbackAt && extra.callbackAt > lastTry ? extra.callbackAt : null, tries: tries.length, wrongNumber, textedYes: v.said !== "yes_text" && v.said !== "yes_phone" && !!extra.repliedAt && maybeYes(v.lastReply) };
  const stop = (call: CallStatus): CallStatus => (wrongNumber ? { ...call, callNow: false, note: "Wrong number. Ask the sales rep for the right one" } : call);
  if (v.state === "upcoming") {
    const review = events.filter(e => (isReview(e.kind, e.detail) || (e.kind === "confirmed" && e.detail === REVIEW_GREEN)) && ms(e.created_at) >= moved &&
      sameSlot(v, e.appointment_date, e.appointment_time) && phoneKey(e.phone) === phoneKey(v.phone)).at(-1);
    const checked = ms(review?.created_at);
    const confidence = review?.detail === REVIEW_GREEN && !wrongNumber &&
      checked >= Math.max(repliedAt ?? 0, missedAt ?? 0, ms(callback?.created_at), ms(latest("no_answer", "voicemail")?.created_at))
      ? { who: review.actor_name || "the team", at: checked } : undefined;
    const answeredRequest = !!v.request && !!repliedAt && repliedAt >= v.request.sent;
    const clearReply = !!repliedAt && replyLinked !== false && exactYes(v.lastReply) && repliedAt >= moved
      && (!v.request || answeredRequest) && repliedAt >= ms(latest("no_answer", "voicemail")?.created_at);
    const confirmed = clearReply || v.said === "yes_text" || v.said === "yes_phone";
    const urgent = !!v.request && !confirmed && !confidence && !wrongNumber && !v.issue
      && dayIn(v.zone, v.request.at) === dayIn(v.zone, now) && dayIn(v.zone, now) < v.date
      && v.request.sent >= moved && unanswered(v.request, repliedAt, now);
    const current = { ...row, confidence, clearReply, answeredRequest, textedYes: row.textedYes && !clearReply };
    // Explicit callbacks and inbound messages have their own folders. A prior
    // reply remains evidence even after a team member has handled that reply.
    const open = { ...extra, repliedAt: clearReply || urgent ? null : extra.repliedAt };
    if (confidence || (confirmed && !open.repliedAt && !open.rangBackAt)) return { ...current, callbackAt: null, list: "coming", call: NOTHING };
    if (open.rangBackAt || open.callbackAt || open.repliedAt) {
      const follow = callStatus({ ...v, said: "nothing" }, tries, open, now);
      if (follow && ["callback", "rang_back", "replied"].includes(follow.reason))
        return { ...current, list: "call", call: stop(follow) };
    }
    const call = urgent ? callStatus(v, tries, open, now, true) : null;
    if (call) return { ...current, list: "call", urgent: true, call };
    return { ...current, list: "coming", call: NOTHING };
  }
  if (v.state === "unmarked") return { ...row, list: "unmarked", call: NOTHING };
  if (v.state === "noshow") {
    if (refunded || superseded || latest("declined") || !v.at || now - v.at > WIN_BACK_DAYS * 86400_000) return null;
    const call = stop(chaseStatus(v.zone, tries, extra, now));
    // A clinic can mark someone a no-show before the day, when it already knows.
    const early = v.at !== null && v.at > now && call.reason === "due" && call.callNow;
    return { ...row, list: "noshow", call: early ? { ...call, note: "Marked a no-show before the day. Ring and check" } : call };
  }
  if (v.state === "cancelled" && cancelledAt && now - cancelledAt < WROTE_BACK_DAYS * 86400_000) {
    const back = Math.max(repliedAt ?? 0, missedAt ?? 0);
    if (back > Math.max(cancelledAt, handled)) return { ...row, list: "wrote_back", call: { reason: "replied", callNow: true, triesToday: 0, note: "Got in touch after cancelling" } };
  }
  return null;
}

const monthEnd = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10); };

export async function loadDesk(actor: Actor, now = Date.now()): Promise<Desk> {
  const today = sydneyTodayISO(new Date(now)), month = today.slice(0, 7);
  const first = [addDay(today, -30), `${month}-01`].sort()[0]!, last = [addDay(today, CALENDAR_AHEAD), monthEnd(month)].sort()[1]!;
  const visits = await loadVisits(first, last, { evidence: "desk", now });
  const soon = addDay(today, CALENDAR_AHEAD);
  const rows = visits.filter((v) => v.date <= soon).map((v) => toDeskRow(v, now)).filter((r): r is DeskRow => !!r).sort(byUrgency);
  const mine = visits.filter((v) => v.date.startsWith(month));
  return {
    me: { name: actor.name, admin: actor.admin, line: actor.line }, today, rows,
    month: { both: tally(mine), hair: tally(mine.filter((v) => v.business === "hair")), legal: tally(mine.filter((v) => v.business === "legal")) },
  };
}

export type Results = {
  month: string;
  rows: Visit[];
  saved: Record<Biz, { rebooked: number; showed: number }>;
  calls: Record<Biz, { made: number; answered: number }>;
  /** The five months before, just enough to work out rates. */
  history: Pick<Visit, "date" | "business" | "state">[];
};
export async function loadResults(month: string, now = Date.now()): Promise<Results> {
  const shift = (by: number) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y!, m! - 1 + by, 1)).toISOString().slice(0, 7); };
  const start = `${month}-01`, end = monthEnd(month);
  // One day either side covers Sydney's offset; the filter below is exact.
  const [visits, earlier, events] = await Promise.all([
    loadVisits(start, end, { evidence: "full", now }),
    loadVisits(`${shift(-5)}-01`, monthEnd(shift(-1)), { evidence: "none", now }),
    pages(() => db().from("attendance_events").select("id,business,appointment_id,kind,created_at").in("kind", ["rebooked", "called", "confirmed", "callback", "declined"]).gte("created_at", `${addDay(start, -1)}T00:00:00Z`).lte("created_at", `${addDay(end, 1)}T23:59:59Z`).order("id")),
  ]);
  const mine = events.filter((e) => sydneyTodayISO(new Date(e.created_at)).startsWith(month));
  const rebooked = mine.filter((e) => e.kind === "rebooked");
  const [hairBack, legalBack] = await Promise.all([
    batches(rebooked.filter((e) => e.business === "hair").map((e) => e.appointment_id), (ids) => db().from("clinic_appointments").select("id,outcome").in("id", ids).order("id")),
    batches(rebooked.filter((e) => e.business === "legal").map((e) => e.appointment_id), (ids) => db().from("legal_firm_appointments").select("id,outcome").in("rebooked_from", ids).order("id")),
  ]);
  const rows: Visit[] = visits.filter((v) => v.state !== "excluded").map(({ placeId: _p, bookedAt: _b, events: _e, repliedAt: _r, missedAt: _m, refunded: _f, superseded: _s, cancelledAt: _c, ...v }) => v);
  const saves = (b: Biz, back: Row[]) => ({ rebooked: new Set(rebooked.filter((e) => e.business === b).map((e) => e.appointment_id)).size, showed: back.filter((r) => ["show", "proceeded", "signed"].includes(r.outcome)).length });
  const calls = (b: Biz) => ({ made: mine.filter((e) => e.business === b && e.kind === "called").length, answered: mine.filter((e) => e.business === b && ["confirmed", "callback", "declined"].includes(e.kind)).length });
  return {
    month, rows,
    history: earlier.filter((v) => v.state !== "excluded").map(({ date, business, state }) => ({ date, business, state })),
    saved: { hair: saves("hair", hairBack), legal: saves("legal", legalBack) },
    calls: { hair: calls("hair"), legal: calls("legal") },
  };
}
