// Who turned up, and did Ruby ring them? Read-only rows for measuring whether
// Ruby lifts the show rate. No names, phone numbers, notes or transcripts.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabaseAdmin as any;
const PAGE = 500;

type Row = {
  id: string; appointment_date: string; appointment_time: string; booked_at: string; outcome: string | null;
  disqualified_at: string | null; is_free_trial: boolean; refund_status: string | null; patient_name: string | null;
  clinic: { clinic_name: string | null } | null;
};
type Reminder = {
  id: string; appointment_id: string; status: string; confirmation_state: string; confirmation_method: string | null;
  confirmation_reason: string | null; confirmation_requested_at: string | null; confirmation_confirmed_at: string | null;
};
type Call = { appointment_id: string; attempt: number; answered: boolean | null; outcome: string | null; duration_ms: number | null; created_at: string };
type Move = { appointment_id: string; actor_role: string; old_date: string; new_date: string; created_at: string };

async function byAppointment<T extends { appointment_id: string }>(table: string, columns: string, ids: string[]): Promise<Map<string, T[]>> {
  const out = new Map<string, T[]>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db().from(table).select(columns).in("appointment_id", ids.slice(i, i + 100)).order("created_at");
    if (error) throw error;
    for (const r of (data ?? []) as T[]) out.set(r.appointment_id, [...(out.get(r.appointment_id) ?? []), r]);
  }
  return out;
}

export async function rubyResults(from: string, to: string) {
  const appts: Row[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db().from("clinic_appointments")
      .select("id, appointment_date, appointment_time, booked_at, outcome, disqualified_at, is_free_trial, refund_status, patient_name, clinic:partner_clinics!clinic_appointments_clinic_id_fkey(clinic_name)")
      .gte("appointment_date", from).lte("appointment_date", to).order("appointment_date").order("id").range(offset, offset + PAGE - 1);
    if (error) throw error;
    appts.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < PAGE) break;
  }
  const ids = appts.map(a => a.id);
  const [reminders, calls, moves] = await Promise.all([
    byAppointment<Reminder>("appointment_reminders", "id, appointment_id, status, confirmation_state, confirmation_method, confirmation_reason, confirmation_requested_at, confirmation_confirmed_at, created_at", ids),
    byAppointment<Call>("appointment_ai_calls", "appointment_id, attempt, answered, outcome, duration_ms, created_at", ids),
    byAppointment<Move>("appointment_reschedules", "appointment_id, actor_role, old_date, new_date, created_at", ids),
  ]);
  return appts.map(a => {
    const r = (reminders.get(a.id) ?? []).at(-1);
    return {
      id: a.id, clinic: a.clinic?.clinic_name ?? null, date: a.appointment_date, time: a.appointment_time, booked_at: a.booked_at,
      outcome: a.outcome, disqualified: Boolean(a.disqualified_at), free_trial: a.is_free_trial, refund_status: a.refund_status,
      test: /\btest\b/i.test(a.patient_name ?? ""),
      reminder: r ? { status: r.status, state: r.confirmation_state, method: r.confirmation_method, reason: r.confirmation_reason, asked_at: r.confirmation_requested_at, confirmed_at: r.confirmation_confirmed_at } : null,
      ruby_calls: (calls.get(a.id) ?? []).map(c => ({ attempt: c.attempt, at: c.created_at, answered: c.answered, outcome: c.outcome, seconds: c.duration_ms == null ? null : Math.round(c.duration_ms / 1000) })),
      moves: (moves.get(a.id) ?? []).map(m => ({ by: m.actor_role, from: m.old_date, to: m.new_date, at: m.created_at })),
    };
  });
}
