import { appointmentTimeSeconds } from "@/legal/lib/firm-no-shows";
import { asksYes, request, type Request } from "./readiness";
import type { Loaded } from "./desk.server";

type RecordRow = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ms = (stamp: string) => Date.parse(stamp) || 0;
const digits = (number: string) =>
  String(number ?? "")
    .replace(/\D/g, "")
    .slice(-9);
export function sameSlot(v: Loaded, date: string, time: string) {
  return (
    v.date === date &&
    (v.time === time ||
      (appointmentTimeSeconds(v.time) !== null && appointmentTimeSeconds(v.time) === appointmentTimeSeconds(time)))
  );
}

// Never count the booking receipt, day reminders or the thank-you SMS as a YES request.
export function latestRequest(
  v: Loaded,
  current: RecordRow | undefined,
  start: number,
  now: number,
  deliveries: RecordRow[],
  jobs: RecordRow[],
  manual: RecordRow[],
  outbound: RecordRow[],
): Request | undefined {
  const list: Request[] = [];
  const matches = (number: string) => !!v.phone && digits(v.phone).length === 9 && digits(v.phone) === digits(number);
  const add = (q: Request) => {
    if (q.sent && q.sent >= start && q.sent <= now) list.push(q);
  };
  if (v.business === "hair") {
    if (current && sameSlot(v, current.booking_date, current.booking_time)) {
      for (const d of deliveries) {
        if (
          d.reminder_id !== current.id ||
          d.revision !== current.confirmation_revision ||
          !matches(d.destination) ||
          !["request", "followup"].includes(d.kind)
        )
          continue;
        const logged = ms(d.kind === "request" ? current.confirmation_requested_at : current.confirmation_followup_at);
        add(request(logged || ms(d.created_at), d.status, ms(d.delivered_at || d.updated_at)));
      }
      // An old send timestamp without a delivery receipt can never trigger Urgent.
      if (matches(current.patient_phone)) {
        for (const t of [current.confirmation_requested_at, current.confirmation_followup_at]) {
          if (ms(t) && !list.some((q) => q.sent === ms(t))) add(request(ms(t), null));
        }
      }
    }
    for (const e of manual) {
      if (e.appointment_id === v.appointmentId && matches(e.sms_phone) && asksYes(e.sms_body))
        add(request(ms(e.created_at), e.sms_status));
    }
  } else if (current) {
    for (const j of jobs) {
      if (
        j.appointment_id !== v.appointmentId ||
        j.booking_version !== current.booking_version ||
        !matches(j.to_phone) ||
        !["request", "followup"].includes(j.kind) ||
        !["sent", "failed", "uncertain"].includes(j.state)
      )
        continue;
      add(request(ms(j.sent_at || j.claimed_at), j.state === "failed" ? "failed" : j.delivery_status, ms(j.delivered_at)));
    }
  }
  for (const e of v.events) {
    if (
      e.kind !== "text" ||
      !asksYes(e.detail) ||
      !sameSlot(v, e.appointment_date, e.appointment_time) ||
      !matches(e.phone)
    )
      continue;
    const logs = outbound.filter(
      (t) => matches(t.to_number) && t.body === e.detail && Math.abs(ms(e.created_at) - ms(t.created_at)) < 60_000,
    );
    const log = logs.length === 1 ? logs[0] : undefined;
    add(request(ms(log?.created_at || e.created_at), log?.status));
  }
  return list.sort((a, b) => b.sent - a.sent)[0];
}
