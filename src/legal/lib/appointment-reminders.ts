import { shortSmsDate, shortSmsTime } from "../../../supabase/functions/_shared/patient-sms";
import {
  localClock,
  confirmationDay,
  noContactAttempt,
  nextReminderAction,
} from "../../../supabase/functions/_shared/appointment-confirmation";
import type { ReminderAction } from "../../../supabase/functions/_shared/appointment-confirmation";

/** Appointment texts use firm time. Team call alerts use Sydney time. */
export type ReminderMode = "off" | "texts" | "confirmation";
export type AttendanceStatus =
  | "unrequested"
  | "awaiting"
  | "confirmed"
  | "needs_call"
  | "review";
export type ReminderKind =
  | "3d"
  | "1d"
  | "request"
  | "followup"
  | "call"
  | "ack";
export type ReminderSettings = {
  firm_id: string;
  mode: ReminderMode;
  timezone: string;
  reminder_time: string;
  alert_email: string;
  staffed_days: number[];
  closure_dates: string[];
  confirmation_enabled_at: string | null;
  updated_at?: string;
};
export type Attendance = {
  appointment_id: string;
  booking_version: string;
  booking_changed_at: string;
  status: AttendanceStatus;
  confirmed_at: string | null;
  latest_reply: string | null;
  latest_reply_at: string | null;
  call_outcome: string | null;
  called_at: string | null;
  reason: string | null;
};
export type ReminderJob = {
  id: string;
  appointment_id: string;
  booking_version: string;
  kind: ReminderKind;
  due_at: string;
  state: "pending" | "sending" | "sent" | "failed" | "uncertain" | "cancelled";
  claimed_at: string | null;
  sent_at: string | null;
  twilio_sid: string | null;
  from_phone: string | null;
  to_phone: string | null;
  delivery_status: string | null;
  last_error: string | null;
};

export function defaultReminderSettings(firmId: string): ReminderSettings {
  return {
    firm_id: firmId,
    mode: "confirmation",
    timezone: "Australia/Sydney",
    reminder_time: "15:00",
    alert_email: "peter@gobold.com.au",
    staffed_days: [1, 2, 3, 4, 5],
    closure_dates: [],
    confirmation_enabled_at: null,
  };
}

export function localDate(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const value = (key: string) => parts.find((p) => p.type === key)!.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

/** Converts a wall-clock appointment time without depending on the server timezone. */
export function localInstant(
  date: string,
  time: string,
  timezone: string,
): Date {
  const m = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/i.exec(time.trim());
  if (!m) throw new Error("Invalid appointment time");
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0),
    suffix = m[3]?.toLowerCase();
  if (minute > 59 || hour > 23 || (suffix && (hour < 1 || hour > 12)))
    throw new Error("Invalid appointment time");
  if (suffix) hour = (hour % 12) + (suffix === "pm" ? 12 : 0);
  const wall = Date.parse(
    `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`,
  );
  if (!Number.isFinite(wall)) throw new Error("Invalid appointment date");
  let result = wall;
  for (let i = 0; i < 3; i++) {
    const offset = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(new Date(result))
      .find((p) => p.type === "timeZoneName")!.value;
    const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(offset);
    const minutes = match
      ? (Number(match[2]) * 60 + Number(match[3] ?? 0)) *
        (match[1] === "-" ? -1 : 1)
      : 0;
    result = wall - minutes * 60000;
  }
  return new Date(result);
}

export function staffed(date: string, settings: ReminderSettings): boolean {
  return (
    settings.staffed_days.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) &&
    !settings.closure_dates.includes(date)
  );
}

export function previousStaffedDay(
  date: string,
  settings: ReminderSettings,
): string {
  for (let i = 1; i <= 370; i++) {
    const candidate = shiftDate(date, -i);
    if (staffed(candidate, settings)) return candidate;
  }
  throw new Error("No staffed day is available in the reminder calendar");
}

export type PlannedReminder = {
  kind: Exclude<ReminderKind, "ack">;
  due_at: string;
};

/** Materialise the upcoming schedule for the portal. Delivery also checks the shared Hair rules. */
export function planReminders({
  date,
  time,
  changedAt,
  settings,
  state,
  sentRequest,
}: {
  date: string;
  time: string;
  changedAt: string;
  state?: Attendance;
  sentRequest?: string | null;
  settings: ReminderSettings;
}): PlannedReminder[] {
  if (settings.mode === "off") return [];
  const start = localInstant(date, time, settings.timezone).getTime();
  const earliest = Date.parse(changedAt) + 10 * 60000;
  const plan: PlannedReminder[] = [];
  function add(kind: PlannedReminder["kind"], at: number) {
    if (at >= earliest && at < start)
      plan.push({ kind, due_at: new Date(at).toISOString() });
  }
  const dayBefore = shiftDate(date, -1);
  if (settings.mode === "confirmation") {
    const changed = Math.max(Date.parse(changedAt), Date.parse(settings.confirmation_enabled_at ?? "") || 0);
    const first = confirmationDay(date, {
      timezone: settings.timezone, call_days: settings.staffed_days, closed_dates: settings.closure_dates,
    }, new Date(changed).toISOString());
    const morning = (day: string) => localInstant(day, "09:00", settings.timezone).getTime();
    const ready = changed + 600000;
    if (state?.status === "confirmed") {
      if (state.confirmed_at && Date.parse(state.confirmed_at) < morning(dayBefore) &&
          localDate(new Date(state.confirmed_at), settings.timezone) < dayBefore &&
          (!sentRequest || localDate(new Date(sentRequest), settings.timezone) < dayBefore)) add("1d", morning(dayBefore));
    } else if (sentRequest) {
      if (localDate(new Date(sentRequest), settings.timezone) < dayBefore)
        add("followup", morning(dayBefore));
    } else {
      const at = Math.max(ready, morning(first));
      if (at < localInstant(first, "15:00", settings.timezone).getTime()) add("request", at);
    }
    return plan;
  }
  for (const [kind, day] of [["3d", shiftDate(date, -3)], ["1d", dayBefore]] as const) {
    const at = Math.max(earliest, localInstant(day, settings.reminder_time, settings.timezone).getTime());
    const local = localClock(new Date(at), settings.timezone);
    if (local.date === day && local.minute < 19 * 60) add(kind, at);
  }
  return plan.sort((a, b) => a.due_at.localeCompare(b.due_at));
}

export function reminderWindowEnded(
  kind: ReminderKind,
  due: string,
  now: Date,
  settings: ReminderSettings,
) {
  const zone = kind === "call" ? "Australia/Sydney" : settings.timezone;
  const cutoff =
    kind === "call"
      ? 17 * 60
      : kind === "request"
        ? 15 * 60
        : kind === "followup"
          ? 15 * 60 + 1
          : 19 * 60;
  const local = localClock(now, zone);
  return (
    local.date > localDate(new Date(due), zone) ||
    (local.minute >= cutoff && local.date === localDate(new Date(due), zone))
  );
}

const jobKinds: Record<ReminderAction, PlannedReminder["kind"] | null> = {
  "3day": "3d",
  "24h": "1d",
  request: "request",
  followup: "followup",
  call_email: "call",
};

export function canSchedule(s: Attendance) {
  if (s.status === "confirmed") return Boolean(s.confirmed_at);
  if (s.status === "review" || s.latest_reply_at) return false;
  if (s.status === "needs_call" || s.called_at) return noContactAttempt(s.call_outcome);
  return true;
}

export function nextLegalReminder(
  date: string,
  time: string,
  state: Attendance,
  settings: ReminderSettings,
  jobs: ReminderJob[],
  now: Date,
): PlannedReminder["kind"] | null {
  if (!canSchedule(state)) return null;
  const current = jobs.filter(
    (j) => j.booking_version === state.booking_version,
  );
  const sent = (kind: ReminderKind) =>
    current.find((j) => j.kind === kind && j.state === "sent")?.sent_at ?? null;
  const start = localInstant(date, time, settings.timezone);
  const minute = localClock(start, settings.timezone).minute;
  const changed = Math.max(
    Date.parse(state.booking_changed_at),
    settings.mode === "confirmation" && settings.confirmation_enabled_at
      ? Date.parse(settings.confirmation_enabled_at)
      : 0,
  );
  const action = nextReminderAction(
    {
      id: state.appointment_id,
      booking_date: date,
      booking_time: [Math.floor(minute / 60), minute % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":"),
      status: "confirmed", // Hair's booking status; attendance is tracked separately below.
      schedule_changed_at: new Date(changed).toISOString(),
      confirmation_revision: state.booking_version,
      confirmation_state:
        state.status === "confirmed" ? "confirmed" : state.status === "awaiting" ? "awaiting_reply" : "not_requested",
      confirmation_requested_at: sent("request"),
      confirmation_followup_at: sent("followup"),
      confirmation_email_at: sent("call"),
      confirmation_ack_at: null,
      confirmation_method: null,
      confirmation_confirmed_at: state.confirmed_at,
      confirmation_reason: state.reason,
      confirmation_last_reply: state.latest_reply,
      confirmation_last_reply_at: state.latest_reply_at,
      confirmation_call_result: state.call_outcome,
      confirmation_last_call_at: state.called_at,
      three_day_sms_sent: Boolean(sent("3d")),
      twentyfour_hour_sms_sent: Boolean(sent("1d")),
    },
    {
      clinic_id: settings.firm_id,
      mode: settings.mode === "texts" ? "reminders" : settings.mode,
      timezone: settings.timezone,
      normal_send_time: settings.reminder_time,
      alert_email: settings.alert_email,
      call_days: settings.staffed_days,
      closed_dates: settings.closure_dates,
      updated_at: settings.updated_at ?? "",
    },
    now,
  );
  return action ? jobKinds[action] : null;
}

/** One line of client-text detail: firm notes often hold line breaks. */
export function smsLine(text: string | null | undefined): string {
  return (text ?? "")
    .split(/\n+/)
    .map((part) => part.trim().replace(/[.;,]+$/, ""))
    .filter(Boolean)
    .join("; ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The text a client gets once booked. No parking or directions: short enough to read at a glance. */
export function bookedText(input: {
  firstName: string;
  firmName: string;
  lawyerName?: string | null;
  date: string;
  time: string;
  address?: string | null;
  phone?: string | null;
  zoom?: boolean;
}): string {
  const date = new Date(`${input.date}T12:00:00Z`).toLocaleDateString("en-AU", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return [
    `Hi ${input.firstName}, your free consultation is confirmed.`,
    [
      `${shortSmsDate(date)}, ${shortSmsTime(input.time)}`,
      input.firmName,
      input.zoom ? "On Zoom. The firm will email your link." : smsLine(input.address),
    ]
      .filter(Boolean)
      .join("\n"),
    input.phone ? `Need to change it? Call ${input.phone}.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Client reminder texts. Short on purpose: no parking or directions. Times are shown exactly as booked (the firm's
 * own office time) with no zone label, so a Brisbane client never reads a
 * Sydney zone. Clients confirm with YES; there is no "change" option (any
 * other reply goes to the team).
 */
export function reminderText(
  kind: Exclude<ReminderKind, "call" | "ack">,
  input: {
    firstName: string;
    firmName: string;
    date: string;
    time: string;
    /** Today in the firm's time zone (YYYY-MM-DD), for "tomorrow". */
    today?: string;
    address?: string | null;
    zoom?: boolean;
  },
): string {
  const longDate = new Date(`${input.date}T12:00:00Z`).toLocaleDateString("en-AU", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = input.time.trim().replace(/\s+(am|pm)$/i, "$1").toLowerCase();
  const when =
    input.today && shiftDate(input.today, 1) === input.date
      ? `tomorrow at ${time}`
      : input.today === input.date
        ? `today at ${time}`
        : `on ${longDate} at ${time}`;
  // The YES request spells the day out in full; the rest use "Tue 12 Jan".
  const shortWhen = shortSmsDate(when);
  const place = [
    input.firmName,
    input.zoom ? "On Zoom. The firm will email your link." : smsLine(input.address),
  ]
    .filter(Boolean)
    .join("\n");
  const hi = `Hi ${input.firstName},`;
  if (kind === "3d") return `${hi} a reminder of your consultation ${shortWhen}.\n\n${place}`;
  if (kind === "1d") return [
    `${hi} we look forward to seeing you ${shortWhen}.`,
    place,
    input.zoom ? "" : "Please remember to bring your booking pass with you.",
  ].filter(Boolean).join("\n\n");
  if (kind === "request") {
    const welcome = input.zoom ? `your Zoom consultation with ${input.firmName}` : `your consultation at ${input.firmName}`;
    return `${hi} we're looking forward to ${welcome} ${shortWhen}.\n\nPlease reply YES to confirm your attendance.`;
  }
  return `${hi} we're finalising tomorrow's appointments at ${input.firmName} and have you scheduled at ${time}${input.zoom ? " by Zoom" : ""}.\n\nPlease reply YES to confirm you're still attending.`;
}

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  unrequested: "Confirmation not requested",
  awaiting: "Awaiting YES",
  confirmed: "Attendance confirmed",
  needs_call: "Needs a call",
  review: "Reply needs review",
};
