import { localInstant } from "./appointment-reminders";

export const CRM_ZONES: Record<string, string> = {
  "Australia/Sydney": "Sydney",
  "Australia/Brisbane": "Brisbane",
  "Australia/Melbourne": "Melbourne",
  "Australia/Adelaide": "Adelaide",
  "Australia/Perth": "Perth",
  "Australia/Hobart": "Hobart",
  "Australia/Darwin": "Darwin",
};
export const SYDNEY = "Australia/Sydney";
export type MeetingState = "scheduled" | "completed" | "cancelled";
export type DealFields = {
  crm_video_next?: string;
  crm_latest_note?: string | null;
  crm_last_contact_at?: string | null;
  crm_last_contact_preview?: string | null;
  crm_ready?: boolean;
  crm_owner_id?: string | null;
  crm_owner_name?: string | null;
  crm_meeting_state?: MeetingState | null;
  crm_meeting_at?: string | null;
  crm_meeting_zone?: string | null;
  crm_pin_id?: string | null;
  crm_pin_preview?: string | null;
  crm_task_id?: string | null;
  crm_task_title?: string | null;
  crm_task_due?: string | null;
  crm_task_owner?: string | null;
  /** Their last word was theirs (texted / rang since we last did). Portal-only, filled on the page. */
  /** They signed the proposal and it's waiting on Peter's countersignature. */
  crm_countersign?: boolean;
  /** Where collecting their money is up to, once they've signed (see HALF_DONE in src/lib/crm/model.ts). */
  crm_money?: "signed_unpaid" | "payment_link_sent" | "payment_link_opened" | "bank_connected" | "payment_processing" | "payment_failed" | null;
  crm_waiting?: { at: string; kind: "text" | "whatsapp" | "call" | "missed" | "voicemail"; preview: string; count: number; unseen: number } | null;
};
export type Meeting = {
  at: string;
  zone: string;
  state: MeetingState;
  source: "CRM" | "Calendly";
};
export function dealMeeting(
  app: DealFields & { calendly_start_at?: string | null },
): Meeting | null {
  const at = app.crm_meeting_at ?? app.calendly_start_at;
  if (!at) return null;
  return {
    at,
    zone: app.crm_meeting_zone || SYDNEY,
    state: app.crm_meeting_state || "scheduled",
    source: app.crm_meeting_state ? "CRM" : "Calendly",
  };
}
export function meetingLabel(m: Meeting, now = Date.now()) {
  if (m.state === "cancelled") return "Cancelled meeting";
  if (m.state === "completed") return "Completed meeting";
  return Date.parse(m.at) < now ? "Past meeting" : "Next meeting";
}
export function dealTime(at: string, zone = SYDNEY, includeDay = true) {
  const time = new Intl.DateTimeFormat("en-AU", {
    timeZone: zone,
    ...(includeDay
      ? ({ weekday: "short", day: "numeric", month: "short" } as const)
      : {}),
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(at));
  return time + " " + (CRM_ZONES[zone] ?? zone);
}
export function wallTime(at: string, zone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at));
  const take = (type: string) => parts.find((p) => p.type === type)!.value;
  return (
    take("year") +
    "-" +
    take("month") +
    "-" +
    take("day") +
    "T" +
    take("hour") +
    ":" +
    take("minute")
  );
}
export function crmInstant(input: string, zone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input) || !CRM_ZONES[zone])
    throw new Error("Choose a date, time and time zone.");
  const [date, time] = input.split("T");
  const iso = localInstant(date, time, zone).toISOString();
  if (wallTime(iso, zone) !== input)
    throw new Error("That local time does not exist. Choose another time.");
  return iso;
}
