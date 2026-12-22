import { localInstant } from "@/legal/lib/appointment-reminders";
import { deduplicateNoShows } from "@/legal/lib/firm-no-shows";
import { classifyVisits, type Visit } from "../owner-metrics";
import { showRate, type Biz } from "../owner-dashboard";
import { APP_TIMEZONE } from "../timezone";
import { addDays } from "../reporting-period";
import { quotes, type TextItem } from "../ad-doctor/visit-history";
import type { History } from "../ad-doctor/visit-messages.server";
import type { Miss } from "../ad-doctor/attendance";

export type Period =
  | "today"
  | "yesterday"
  | "month"
  | "last-month"
  | "week"
  | "30"
  | "60"
  | "90"
  | "custom";
export const startDate = (today: string, period: Period) =>
  reportRange(today, period).from;
export type DateRange = { from: string; through: string };
export function reportRange(
  today: string,
  period: Period,
  custom?: DateRange,
): DateRange {
  const month = today.slice(0, 7) + "-01";
  const lastMonth = addDays(month, -1);
  const range =
    period === "custom"
      ? custom
      : period === "today"
        ? { from: today, through: today }
        : period === "yesterday"
          ? { from: addDays(today, -1), through: addDays(today, -1) }
          : period === "last-month"
            ? { from: lastMonth.slice(0, 7) + "-01", through: lastMonth }
            : {
                from:
                  period === "month"
                    ? month
                    : addDays(
                        today,
                        1 - (period === "week" ? 7 : Number(period)),
                      ),
                through: today,
              };
  const valid = (day: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day;
  if (
    !range ||
    !valid(range.from) ||
    !valid(range.through) ||
    range.from > range.through ||
    range.through > today
  )
    throw new Error(
      "Choose a valid appointment date range ending today or earlier.",
    );
  if (Date.parse(range.through) - Date.parse(range.from) >= 366 * 86400000)
    throw new Error("Choose up to 366 days at a time.");
  return range;
}
export const hour = 3600000;
export type Booking = Visit & {
  name: string;
  place: string | null;
  location: string;
  rep: string;
  created_at: string;
};
export function appointmentAt(v: Visit) {
  if (!v.appointment_date || !v.appointment_time) return null;
  try {
    return localInstant(
      v.appointment_date,
      v.appointment_time,
      v.zone ?? APP_TIMEZONE,
    ).getTime();
  } catch {
    return null;
  }
}

export function selectBookings(
  rows: Booking[],
  biz: Biz,
  today: string,
  from: string,
  now: Date,
  through = today,
) {
  const map = new Map(rows.map((v) => [v.id, v]));
  const visits = classifyVisits(rows, today, now)
    .filter((v) => v.day && v.day >= from && v.state !== "excluded")
    .map((v) => ({ ...map.get(v.id)!, ...v, at: appointmentAt(v) }));
  const due = visits.filter(
    (v) => v.day! <= through && v.due && (v.at == null || v.at < +now),
  );
  const attended = due.filter((v) => v.state === "attended");
  const rawMissed = due.filter((v) => v.state === "missed");
  const missed = biz === "legal" ? deduplicateNoShows(rawMissed) : rawMissed;
  const upcoming = visits.filter(
    (v) =>
      v.upcoming && v.at !== null && v.at >= +now && v.at <= +now + 48 * hour,
  );
  const unmarked = due.filter((v) => v.state === "open");
  const uncertain = visits.filter(
    (v) => !v.due && v.at == null && v.day! <= through,
  );
  function later(v: Booking) {
    if (!v.lead_id) return null;
    const at = appointmentAt(v);
    const others = visits.filter(
      (o) =>
        o.lead_id === v.lead_id &&
        o.id !== v.id &&
        (biz === "hair" || o.place === v.place) &&
        (o.day! > v.appointment_date! ||
          (at != null && o.at != null && o.at > at)),
    );
    return others.some((o) => o.due && o.state === "attended")
      ? "Attended later"
      : others.some((o) => o.upcoming)
        ? "Booked again"
        : others.some((o) => o.due && o.state === "open")
          ? "Later visit unmarked"
          : others.some((o) => o.due && o.state === "missed")
            ? "Missed again"
            : null;
  }
  return { attended, missed, upcoming, unmarked, uncertain, later };
}

export const deliveryLabels = {
  failed: "Failed",
  delivered: "Delivered",
  unverified: "Delivery unknown",
  missing: "No SMS logged",
  unknown: "Records unavailable",
} as const;
export type Delivery = keyof typeof deliveryLabels;
export const inbound = (m: TextItem) =>
  m.kind === "reply" || m.kind === "inbound";
export function textStatus(m: TextItem) {
  if (
    m.kind === "failed" ||
    /^(failed|undelivered|rejected|blocked|cancell?ed|error)\b/i.test(
      m.status ?? "",
    )
  )
    return "failed";
  if (/^(delivered|read)$/i.test(m.status ?? "")) return "delivered";
  return "unverified";
}
export const groups = {
  restricted: "Contact issue",
  location: "Location raised",
  change: "Change or concern raised",
  confirmed: "Confirmed before missing",
  replied: "Reply to check",
  failed: "SMS failed",
  silent: "Delivered, no reply",
  unverified: "Delivery unknown",
  missing: "No reminder logged",
  unknown: "Records incomplete",
} as const;
export type Group = keyof typeof groups;
export type Talk = Miss["calls"][number];
export function inspect(
  history: History | undefined,
  visit: number | null,
  now: number,
  upcoming: boolean,
  later: string | null,
) {
  const limit = Math.min(now + 1, visit ?? 0);
  const valid = (at?: string | null) =>
    !!at && Date.parse(at) >= (history?.start ?? 0) && Date.parse(at) < limit;
  const all = history?.sms.items.filter((m) => Date.parse(m.at) <= now) ?? [];
  const prior = all.filter((m) => valid(m.at));
  const sent = prior.filter((m) => !inbound(m) && m.kind !== "ack");
  const replies = prior.filter(inbound);
  const last = replies.at(-1);
  const c = history?.confirmation;
  const confirmed = c?.state === "confirmed" && valid(c.at);
  const confirmation = confirmed
    ? ["ai_confirmed", "ai_rescheduled"].includes(c?.call ?? "")
      ? "Ruby"
      : c?.method === "phone"
        ? "Phone"
        : c?.method === "sms"
          ? "SMS"
          : "Recorded"
    : null;
  const delivered = sent.filter((m) => textStatus(m) === "delivered").length;
  const failed = sent.filter((m) => textStatus(m) === "failed").length;
  // An earlier failure stays visible when a later attempt succeeds.
  const delivery: Delivery =
    !history || visit == null
      ? "unknown"
      : delivered
        ? "delivered"
        : !sent.length
          ? "missing"
          : failed === sent.length
            ? "failed"
            : "unverified";
  const reason = c?.reason ?? "";
  const stop =
    /opt[_ -]?out|opted out|wrong[_ ]number|no valid phone/i.test(reason) ||
    all.some(
      (m) =>
        inbound(m) &&
        /^(stop|unsubscribe|opt out|wrong number)\b/i.test(m.body.trim()),
    );
  const flagged =
    /ai_cancel_request|ai_wants_person|ai_follow_up/.test(reason) ||
    c?.state === "review";
  const locationQuestion =
    /\b(?:clinic|office|location|branch|firm)s?\b.{0,40}\b(?:closer|nearer)\b|\b(?:closer|nearer)\b.{0,40}\b(?:clinic|office|location|branch|firm)s?\b/i;
  const request =
    /^(?:no[.!]?|cancel|reschedule)$|\b(?:can|could) (?:i|we) (?:please )?(?:reschedule|cancel|move|change)\b|\b(?:need to|have to|please|going to|gonna) cancel\b|\b(?:not (?:coming|attending|proceeding)|can['’]?t (?:attend|come|make it)|won['’]?t (?:attend|come|make it))\b/i;
  const concern = [...replies]
    .reverse()
    .find(
      (m) =>
        locationQuestion.test(m.body) ||
        request.test(m.body.trim()) ||
        quotes(m.body).length > 0,
    );
  const unresolved =
    !!concern && (!confirmed || Date.parse(concern.at) >= Date.parse(c!.at!));
  const location = unresolved && locationQuestion.test(concern.body);
  const group: Group = stop
    ? "restricted"
    : location
      ? "location"
      : flagged || unresolved
        ? "change"
        : confirmed
          ? "confirmed"
          : last
            ? "replied"
            : delivery === "delivered"
              ? "silent"
              : delivery;
  const wait =
    upcoming &&
    !stop &&
    !flagged &&
    !unresolved &&
    !last &&
    !failed &&
    c?.state !== "needs_call" &&
    delivery !== "unknown" &&
    visit !== null &&
    (visit - now > 24 * hour ||
      (visit - now > 2 * hour &&
        sent.length > 0 &&
        now - Date.parse(sent.at(-1)!.at) < 2 * hour));
  const postReply = all.find(
    (m) => inbound(m) && visit != null && Date.parse(m.at) >= visit,
  );
  function priority() {
    if (reason === "ai_wrong_number") return "Ruby flagged a wrong number";
    if (stop) return "Check contact details";
    if (reason === "ai_cancel_request") return "Asked Ruby to cancel";
    if (reason === "ai_wants_person") return "Asked Ruby for a team member";
    if (reason === "ai_follow_up") return "Ruby flagged a follow-up";
    if (location) return "Check the location";
    if (flagged || unresolved) return "Review their request";
    if (confirmed) return "Confirmed";
    if (last) return "Check their reply";
    if (delivery === "unknown") return "Check the record";
    if (failed) return "Check failed SMS";
    return wait ? "Monitor" : "Confirm attendance";
  }
  const risk = priority();
  const queue =
    confirmed && !stop && !flagged && !unresolved
      ? "confirmed"
      : wait
        ? "watch"
        : "action";
  function nextStep() {
    if (stop)
      return "Check contact preferences and the number before any follow-up. Do not text.";
    if (later)
      return "Review the later booking before taking any further action.";
    if (!upcoming && postReply)
      return "Read the follow-up before reopening this booking.";
    if (reason === "ai_cancel_request")
      return upcoming
        ? "The appointment is still open. Check the cancellation request before another reminder goes out."
        : "Check whether the cancellation request was handled before counting this as an unexplained absence.";
    if (reason === "ai_wants_person")
      return "Check the last conversation and whether a team member followed up.";
    if (location)
      return "Check whether a closer location was offered and which address they agreed to.";
    if (flagged || unresolved)
      return "Check whether the team resolved the request and updated the appointment.";
    if (upcoming && confirmed)
      return "Confirmation recorded. Check for later changes before contacting them.";
    if (last && !confirmed)
      return "Read their reply and check whether the time and location still work.";
    if (failed && !confirmed)
      return "Check the number and any later delivery. Use a permitted alternative if needed.";
    if (delivery === "unknown")
      return "Check reminder history in the enquiry before drawing a conclusion.";
    if (wait)
      return "Allow time for the reminder and reply before following up.";
    if (confirmed)
      return "Check what changed after confirmation. Ask what prevented attendance.";
    if (delivery === "missing")
      return "Check the reminder schedule and booking time before following up.";
    if (delivery === "unverified")
      return "Check the delivery status and confirm the appointment details directly.";
    return upcoming
      ? "Check for a scheduled callback, then confirm the time and location if still outstanding."
      : "Check for a later conversation and ask what got in the way.";
  }
  const action = nextStep();
  const highlight =
    (unresolved ? concern : undefined) ??
    [...all].reverse().find((m) => inbound(m) && quotes(m.body).length) ??
    postReply ??
    last;
  return {
    group,
    delivery,
    failed,
    delivered,
    sent: sent.length,
    replies: replies.length,
    confirmation,
    confirmedAt: confirmed ? c!.at : null,
    risk,
    queue,
    action,
    highlight,
    items: all,
    call:
      c?.call && c.calledAt && Date.parse(c.calledAt) <= now
        ? { result: c.call, at: c.calledAt }
        : null,
    flag: reason.startsWith("ai_") ? reason : null,
  };
}

export function summarise(attended: number, missed: number) {
  const total = attended + missed;
  const rate = showRate(attended, missed);
  const target = (percent: number) => {
    const required = Math.ceil((total * percent) / 100);
    return { percent, required, gap: Math.max(0, required - attended) };
  };
  return { attended, missed, total, rate, targets: [target(85), target(90)] };
}
