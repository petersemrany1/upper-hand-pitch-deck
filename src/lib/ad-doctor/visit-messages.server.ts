import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages as pages } from "@/legal/lib/collect-pages";
import { appointmentTimeSeconds } from "@/legal/lib/firm-no-shows";
import { APP_TIMEZONE } from "@/legal/lib/timezone";
import { localInstant } from "@/legal/lib/appointment-reminders";
import { addDays } from "@/legal/lib/reporting-period";
import {
  delivery,
  smsHistory,
  type TextItem,
  type SmsHistory,
} from "./visit-history";

type Appointment = {
  id: string;
  lead_id: string | null;
  appointment_date: string | null;
  appointment_time: string | null;
  created_at: string;
  place: string | null;
};
type Sent = {
  sid: string | null;
  to: string | null;
  from?: string | null;
  at: string;
  body: string | null;
  status: string | null;
  ack?: boolean;
  purpose?: string;
  failed?: boolean;
};
export type Confirmation = {
  revision?: string;
  at: string | null;
  method: string | null;
  state: string;
  reason: string | null;
  call: string | null;
  calledAt: string | null;
  changed: string | null;
};
type Trail = {
  confirmation?: Confirmation;
  sent: Sent[];
  replies: TextItem[];
  confirmed: boolean;
  zone?: string;
};
const number = (s?: string | null) =>
  (s ?? "").replace(/\D/g, "").replace(/^61(?=\d{9}$)/, "0");
export type History = {
  confirmation?: Confirmation;
  sms: SmsHistory;
  end: number;
  start: number;
  visit: number | null;
};
async function collect(appointments: Appointment[], hair: boolean) {
  const ids = appointments.map((a) => a.id);
  const places = [
    ...new Set(
      appointments.map((v) => v.place).filter((s): s is string => !!s),
    ),
  ];
  const results = new Map<string, Trail>(
    ids.map((id) => [id, { sent: [], replies: [], confirmed: false }]),
  );
  if (hair) {
    const [reminders, manual, zones] = await Promise.all([
      pages((f, t) =>
        db
          .from("appointment_reminders")
          .select(
            "id,appointment_id,booking_date,booking_time,schedule_changed_at,confirmation_method,confirmation_state,confirmation_reason,confirmation_call_result,confirmation_last_call_at,confirmation_revision,confirmation_last_reply,confirmation_last_reply_at,confirmation_confirmed_at,confirmation_requested_at,confirmation_followup_at,three_day_sms_sent_at,twentyfour_hour_sms_sent_at,patient_phone",
          )
          .in("appointment_id", ids)
          .order("id")
          .range(f, t),
      ),
      pages((f, t) =>
        db
          .from("appointment_confirmation_events")
          .select(
            "id,appointment_id,sms_sid,sms_status,sms_phone,sms_body,created_at",
          )
          .in("appointment_id", ids)
          .not("sms_body", "is", null)
          .order("id")
          .range(f, t),
      ),
      places.length
        ? pages((f, t) =>
            db
              .from("clinic_reminder_settings")
              .select("clinic_id,timezone")
              .in("clinic_id", places)
              .order("clinic_id")
              .range(f, t),
          )
        : [],
    ]);
    const deliveries = reminders.length
      ? await pages((f, t) =>
          db
            .from("appointment_reminder_deliveries")
            .select(
              "id,reminder_id,revision,kind,body,destination,provider_id,status,created_at",
            )
            .in(
              "reminder_id",
              reminders.map((r) => r.id),
            )
            .in("kind", ["request", "followup", "ack", "3day", "24h"])
            .order("id")
            .range(f, t),
        )
      : [];
    for (const a of appointments) {
      const trail = results.get(a.id)!;
      trail.zone = zones.find((z) => z.clinic_id === a.place)?.timezone;
      for (const r of reminders.filter(
        (r) =>
          r.appointment_id === a.id &&
          (!r.booking_date || r.booking_date === a.appointment_date) &&
          (!r.booking_time ||
            !a.appointment_time ||
            appointmentTimeSeconds(r.booking_time) ===
              appointmentTimeSeconds(a.appointment_time)),
      )) {
        trail.confirmation = {
          revision: r.confirmation_revision,
          at: r.confirmation_confirmed_at,
          method: r.confirmation_method,
          state: r.confirmation_state,
          reason: r.confirmation_reason,
          call: r.confirmation_call_result,
          calledAt: r.confirmation_last_call_at,
          changed: r.schedule_changed_at,
        };
        const sent = deliveries.filter(
          (d) =>
            d.reminder_id === r.id && d.revision === r.confirmation_revision,
        );
        for (const d of sent)
          trail.sent.push({
            sid: d.provider_id,
            to: d.destination,
            at: d.created_at,
            body: d.body,
            status: d.status,
            ack: d.kind === "ack",
            purpose: d.kind,
          });
        for (const [kind, at] of [
          ["request", r.confirmation_requested_at],
          ["followup", r.confirmation_followup_at],
          ["3day", r.three_day_sms_sent_at],
          ["24h", r.twentyfour_hour_sms_sent_at],
        ]) {
          if (at && !sent.some((d) => d.kind === kind))
            trail.sent.push({
              sid: null,
              to: r.patient_phone,
              at,
              body: null,
              status: "sent",
              purpose: kind ?? undefined,
            });
        }
        if (r.confirmation_last_reply_at && r.confirmation_last_reply != null)
          trail.replies.push({
            at: r.confirmation_last_reply_at,
            body: r.confirmation_last_reply,
            kind: "reply",
          });
        if (r.confirmation_confirmed_at) trail.confirmed = true;
      }
      for (const m of manual.filter((m) => m.appointment_id === a.id))
        trail.sent.push({
          sid: m.sms_sid,
          purpose: "manual",
          at: m.created_at,
          status: m.sms_status,
          body: m.sms_body,
          to: m.sms_phone,
        });
    }
  } else {
    const [attendance, jobs, events, zones] = await Promise.all([
      pages((f, t) =>
        db
          .from("legal_appointment_attendance")
          .select(
            "appointment_id,booking_version,booking_changed_at,status,reason,call_outcome,called_at,confirmed_at,latest_reply_at,latest_reply",
          )
          .in("appointment_id", ids)
          .order("appointment_id")
          .range(f, t),
      ),
      pages((f, t) =>
        db
          .from("legal_appointment_reminder_jobs")
          .select(
            "id,appointment_id,booking_version,twilio_sid,kind,from_phone,to_phone,delivery_status,state,sent_at,claimed_at",
          )
          .in("appointment_id", ids)
          .in("state", ["sent", "failed", "uncertain"])
          .neq("kind", "call")
          .order("id")
          .range(f, t),
      ),
      pages((f, t) =>
        db
          .from("legal_appointment_attendance_events")
          .select("id,appointment_id,booking_version,detail,created_at")
          .in("appointment_id", ids)
          .eq("kind", "reply")
          .order("id")
          .range(f, t),
      ),
      places.length
        ? pages((f, t) =>
            db
              .from("legal_firm_reminder_settings")
              .select("firm_id,timezone")
              .in("firm_id", places)
              .order("firm_id")
              .range(f, t),
          )
        : [],
    ]);
    for (const a of appointments) {
      const trail = results.get(a.id)!;
      trail.zone = zones.find((z) => z.firm_id === a.place)?.timezone;
      const current = attendance.find((r) => r.appointment_id === a.id);
      if (!current) continue;
      trail.confirmed = !!current.confirmed_at;
      trail.confirmation = {
        at: current.confirmed_at,
        method: null,
        state: current.status,
        reason: current.reason,
        call: current.call_outcome,
        calledAt: current.called_at,
        changed: current.booking_changed_at,
      };
      for (const j of jobs.filter(
        (j) =>
          j.appointment_id === a.id &&
          j.booking_version === current.booking_version,
      )) {
        const at = j.sent_at ?? j.claimed_at;
        if (at)
          trail.sent.push({
            sid: j.twilio_sid,
            to: j.to_phone,
            from: j.from_phone,
            at,
            body: null,
            status: j.delivery_status ?? j.state,
            failed: j.state === "failed",
            ack: j.kind === "ack",
            purpose: j.kind,
          });
      }
      for (const e of events.filter(
        (e) =>
          e.appointment_id === a.id &&
          e.booking_version === current.booking_version,
      ))
        if (e.detail != null)
          trail.replies.push({
            at: e.created_at,
            body: e.detail,
            kind: "reply",
          });
      if (
        !trail.replies.length &&
        current.latest_reply_at &&
        current.latest_reply != null
      )
        trail.replies.push({
          at: current.latest_reply_at,
          body: current.latest_reply,
          kind: "reply",
        });
    }
  }
  return results;
}

export async function messages(
  appointments: Appointment[],
  hair: boolean,
  bookings: {
    lead_id: string | null;
    id: string;
    created_at: string;
    appointment_date: string | null;
  }[],
) {
  const out = new Map<string, History>();
  for (let offset = 0; offset < appointments.length; offset += 30) {
    const batch = appointments.slice(offset, offset + 30);
    const result = await collect(batch, hair);
    const sids = [
      ...new Set(
        [...result.values()]
          .flatMap((x) => x.sent.map((s) => s.sid))
          .filter((v): v is string => !!v),
      ),
    ];
    // Hair replies can lack a lead_id. Start from the appointment's exact
    // provider ID, then match its thread and both directions of the route.
    const logged = !sids.length
      ? []
      : hair
        ? await pages((f, t) =>
            db
              .from("sms_messages")
              .select(
                "id,thread_id,sid:twilio_message_sid,lead_id,body,status,from_number,to_number",
              )
              .in("twilio_message_sid", sids)
              .eq("direction", "outbound")
              .order("id")
              .range(f, t),
          )
        : await pages((f, t) =>
            db
              .from("legal_sms_messages")
              .select(
                "id,thread_id,sid:twilio_sid,lead_id,body,status:delivery_status,from_number,to_number:phone",
              )
              .in("twilio_sid", sids)
              .eq("direction", "outbound")
              .order("id")
              .range(f, t),
          );
    const threads = [
      ...new Set(
        logged.map((s) => s.thread_id).filter((s): s is string => !!s),
      ),
    ];
    const replies = !threads.length
      ? []
      : hair
        ? await pages((f, t) =>
            db
              .from("sms_messages")
              .select(
                "id,thread_id,lead_id,body,created_at,from_number,to_number",
              )
              .in("thread_id", threads)
              .eq("direction", "inbound")
              .order("id")
              .range(f, t),
          )
        : (
            await pages((f, t) =>
              db
                .from("legal_sms_messages")
                .select("id,thread_id,lead_id,body,created_at,phone")
                .in("thread_id", threads)
                .eq("direction", "inbound")
                .order("id")
                .range(f, t),
            )
          ).map((m) => ({ ...m, from_number: m.phone, to_number: null }));
    for (const a of batch) {
      const trail = result.get(a.id)!,
        items: TextItem[] = [];
      const day = a.appointment_date!,
        zone = trail.zone ?? APP_TIMEZONE;
      const others = bookings.filter(
        (v) => !!a.lead_id && v.lead_id === a.lead_id && v.id !== a.id,
      );
      const start = Math.max(
        Date.parse(a.created_at),
        Date.parse(trail.confirmation?.changed ?? "") || 0,
        ...others
          .filter((v) => v.appointment_date && v.appointment_date < day)
          .map((v) =>
            localInstant(
              addDays(v.appointment_date!, 1),
              "00:00",
              zone,
            ).getTime(),
          ),
      );
      const end = Math.min(
        localInstant(addDays(day, 4), "00:00", zone).getTime(),
        ...others
          .filter((v) => v.created_at > a.created_at)
          .map((v) => Date.parse(v.created_at)),
      );
      let visit: number | null = null;
      if (trail.zone && a.appointment_time)
        try {
          visit = localInstant(day, a.appointment_time, zone).getTime();
        } catch {
          /* no hour-specific inferences */
        }
      const within = (at: string) =>
        Date.parse(at) >= start && Date.parse(at) < end;
      items.push(...trail.replies.filter((r) => within(r.at)));
      for (const m of trail.sent) {
        if (!within(m.at)) continue;
        const sent = m.sid
          ? logged.find(
              (s) => s.sid === m.sid && (!s.lead_id || s.lead_id === a.lead_id),
            )
          : undefined;
        const status = m.failed
          ? "failed"
          : ([m.status, sent?.status].find((s) =>
              /failed|undelivered/i.test(s ?? ""),
            ) ??
            [sent?.status, m.status].find((s) => s === "delivered") ??
            m.status ??
            sent?.status ??
            null);
        const kind = delivery(status, !!m.sid);
        items.push({
          kind: m.ack ? "ack" : kind,
          at: m.at,
          body: m.body ?? sent?.body ?? "",
          status: status ?? undefined,
          purpose: m.purpose,
        });
        if (m.ack || kind === "failed" || !sent?.thread_id) continue;
        for (const reply of replies) {
          if (
            reply.thread_id !== sent.thread_id ||
            !within(reply.created_at) ||
            Date.parse(reply.created_at) < Date.parse(m.at) ||
            (reply.lead_id && reply.lead_id !== a.lead_id)
          )
            continue;
          if (
            !number(reply.from_number) ||
            number(reply.from_number) !== number(m.to ?? sent.to_number)
          )
            continue;
          if (
            hair &&
            (!number(sent.from_number) ||
              number(sent.from_number) !== number(reply.to_number))
          )
            continue;
          if (!hair && reply.lead_id !== a.lead_id) continue;
          const body = reply.body ?? "";
          if (
            items.some(
              (x) =>
                (x.kind === "reply" || x.kind === "inbound") &&
                x.body === body &&
                Math.abs(Date.parse(x.at) - Date.parse(reply.created_at)) <
                  30000,
            )
          )
            continue;
          items.push({ kind: "inbound", body, at: reply.created_at });
        }
      }
      out.set(a.id, {
        confirmation: trail.confirmation,
        sms: smsHistory(
          items.map((m) => ({
            ...m,
            phase:
              visit != null && Date.parse(m.at) >= visit
                ? "After appointment time"
                : undefined,
          })),
          trail.confirmed,
        ),
        start,
        end,
        visit,
      });
    }
  }
  return out;
}
