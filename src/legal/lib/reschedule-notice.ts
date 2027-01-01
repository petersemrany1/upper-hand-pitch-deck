// Portal-owned (not from the Legal app). Same reschedule process as Hair:
// staff move a booking → the client gets a text and the firm gets an email.
import { shortSmsDate, shortSmsTime } from "../../../supabase/functions/_shared/patient-sms";
import { smsLine } from "./appointment-reminders";

export type RescheduleNoticeInput = {
  clientName: string;
  firmName: string;
  firmPhone?: string | null;
  lawyerName?: string | null;
  zoom: boolean;
  officeName?: string | null;
  officeAddress?: string | null;
  previousDate: string;
  previousTime: string;
  date: string;
  time: string;
};

function dayLabel(date: string, withYear: boolean): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

export function rescheduleEmailLabel(date: string, time: string): string {
  return `${dayLabel(date, true)} at ${time}`;
}

/** Discreet: never "family law" in a client text (others may see the phone). */
export function rescheduleClientText(input: RescheduleNoticeInput): string {
  const first = input.clientName.trim().split(/\s+/)[0] || "there";
  return [
    `Hi ${first}, your consultation has been moved.`,
    [
      `New time: ${shortSmsDate(dayLabel(input.date, false))}, ${shortSmsTime(input.time)}`,
      `${input.firmName}${input.lawyerName ? `, with ${input.lawyerName}` : ""}`,
      input.zoom ? "On Zoom. The firm will email your link." : smsLine(input.officeAddress),
    ]
      .filter(Boolean)
      .join("\n"),
    input.firmPhone ? `Need to change it? Call ${input.firmPhone}.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function rescheduleFirmEmail(input: RescheduleNoticeInput): { subject: string; text: string } {
  const where = input.zoom
    ? "Format: Zoom"
    : input.officeName || input.officeAddress
      ? `Office: ${[input.officeName, smsLine(input.officeAddress)].filter(Boolean).join(" — ")}`
      : "";
  return {
    subject: `Consultation rescheduled — ${input.clientName}`,
    text: [
      `Hi ${input.firmName} team,`,
      "",
      `${input.clientName} asked to reschedule their consultation. We’ve moved their appointment to:`,
      "",
      `Previous appointment: ${rescheduleEmailLabel(input.previousDate, input.previousTime)}`,
      `New appointment: ${rescheduleEmailLabel(input.date, input.time)}`,
      ...(input.lawyerName ? [`Lawyer: ${input.lawyerName}`] : []),
      ...(where ? [where] : []),
      "",
      "The client will receive a text confirming their new appointment details.",
    ].join("\n"),
  };
}

export type NoticeStatus = { status: "sent" | "already_sent" | "skipped" | "failed"; error?: string };
export type RescheduleNotices = { text: NoticeStatus; email: NoticeStatus };

/** Plain-English summary for a toast. */
export function noticeSummary(n: RescheduleNotices): { ok: boolean; message: string } {
  const part = (label: string, s: NoticeStatus) =>
    s.status === "sent" ? `${label} sent` : s.status === "already_sent" ? `${label} already sent` : `${label} NOT sent: ${s.error ?? "unknown"}`;
  return {
    ok: !["failed", "skipped"].includes(n.text.status) && !["failed", "skipped"].includes(n.email.status),
    message: `Rescheduled. ${part("Client text", n.text)}. ${part("Firm email", n.email)}.`,
  };
}
