export const VIDEO_BUCKET = "firm-greeting-reviews";
export const MAX_CLIP_BYTES = 50 * 1024 * 1024;
export type Receipt = "unknown" | "received" | "not_received";
export type Template = "benefits-v1" | "walkthrough-v1";
export type ClipState = "review" | "approved" | "redo";
export type QueueRow = {
  missed_calls?: number; due_at?: string|null; final_id?: string|null; final_state?: FinalState|null; final_template?: Template|null;
  final_version?: number|null; review_email_at?: string|null; email_error?: string|null; final_error?: string|null; change_request?: string|null; final_updated_at?: string|null;
  application_id: string;
  enrolled_at: string;
  walkthrough_status: Receipt;
  revision: number;
  first_name: string | null;
  next_step: string;
  clip_id: string | null;
  clip_name: string | null;
  template: Template | null;
  clip_state: ClipState | null;
};
export type Clip = {
  id: string;
  first_name: string;
  pronunciation: string;
  template: Template;
  state: ClipState;
  feedback: string;
  reviewed_at: string | null;
  reusable: boolean;
  url: string;
};
export type ReviewAction = "delivery" | "handled" | "approve" | "redo" | "reuse";
export const receiptLabels: Record<Receipt, string> = {
  unknown: "Needs checking",
  received: "Received",
  not_received: "Not received",
};
export function videoTemplate(receipt: Receipt): Template | null {
  return receipt === "received"
    ? "benefits-v1"
    : receipt === "not_received"
      ? "walkthrough-v1"
      : null;
}
export function templateLabel(template: Template) {
  return template === "benefits-v1" ? "Benefits selfie" : "Walkthrough selfie";
}
const holdLabels: Record<string, string> = {
  hold_progressed: "On hold · stage or booking changed",
  hold_replied: "On hold · applicant replied",
  hold_contact: "On hold · call contact recorded",
  completed: "Already handled",
};
export function reviewSummary(row: QueueRow): {
  label: string;
  group: "attention" | "waiting" | "finished";
} {
  if (row.final_state) {
    const finished = ["accepted","sent","delivered","read","sms_sent","sms_delivered"].includes(row.final_state) || !!holdLabels[row.next_step];
    const attention = ["review","blocked","failed","unknown","changes"].includes(row.final_state);
    return {label:nextVideoAction(row), group:finished?"finished":attention?"attention":"waiting"};
  }
  if (holdLabels[row.next_step]) return { label: holdLabels[row.next_step], group: "finished" };
  if (row.next_step === "check_name") return { label: "Check first name", group: "attention" };
  if (
    row.clip_id &&
    row.clip_name?.trim().toLowerCase() === row.first_name?.trim().toLowerCase() &&
    row.template === videoTemplate(row.walkthrough_status)
  ) {
    if (row.clip_state === "review") return { label: "Review greeting", group: "attention" };
    if (row.clip_state === "redo") return { label: "New take needed", group: "attention" };
    if (row.clip_state === "approved")
      return {
        label:
          row.next_step === "await_calls"
            ? "Approved · waiting for calls"
            : "Greeting approved · full video still needed",
        group: "waiting",
      };
  }
  if (row.next_step === "await_calls")
    return { label: "Waiting for call attempts", group: "waiting" };
  if (row.next_step === "check_delivery")
    return { label: "Check walkthrough receipt", group: "attention" };
  return { label: "Prepare greeting", group: "attention" };
}

export type FinalState = "preparing" | "rendering" | "review" | "changes" | "approved" | "sending" | "accepted" | "sent" | "delivered" | "read" | "failed" | "unknown" | "blocked" | "sms_pending" | "sms_sending" | "sms_sent" | "sms_delivered";
export function nextVideoAction(r: QueueRow, now = Date.now()): string {
  const state = r.final_state;
  const template = r.final_template ?? videoTemplate(r.walkthrough_status);
  const name = template ? templateLabel(template) : "Personalised follow-up";
  const when = r.due_at ? new Intl.DateTimeFormat("en-AU",{ timeZone:"Australia/Sydney",weekday:"short",hour:"numeric",minute:"2-digit",day:"numeric",month:"short" }).format(new Date(r.due_at)) + " Sydney" : "";
  const labels: Partial<Record<FinalState,string>> = {
    sending:"Submitting to WhatsApp", accepted:"Accepted by WhatsApp · checking delivery", sent:"Sent on WhatsApp",delivered:"Delivered on WhatsApp",read:"Read on WhatsApp",
    unknown:"Delivery unconfirmed · check before resending",failed:"Delivery failed · open record",sms_pending:"WhatsApp unavailable · one SMS link queued",sms_sending:"Submitting SMS link",sms_sent:"SMS link sent",sms_delivered:"SMS link delivered",
  };
  if(state && labels[state]) return name + " · " + labels[state];
  if(holdLabels[r.next_step]) return holdLabels[r.next_step];
  if(state==="review") return name + (r.email_error ? " · review ready; email needs attention" : r.review_email_at ? " · waiting for Peter’s approval" : " · ready for Peter’s review");
  if(state==="blocked") return name + " · " + (r.final_error || "check setup");
  if(state==="changes") return name + " · changes requested";
  if(state==="rendering") return name + " · creating video";
  if(state==="preparing") return name + " · " + (r.final_error ? "preparation needs attention" : "queued for preparation");
  if(state==="approved" && r.next_step!=="await_calls") return name + " · " + (r.final_error || "approved, queued to send");
  if(r.next_step==="await_calls"){
    if(!r.missed_calls) return "Call applicant · video follows two unanswered calls";
    if(r.missed_calls===1) return "One unanswered call · try again" + (when ? " · earliest video " + when : "");
    if(r.due_at && Date.parse(r.due_at)>now) return (state==="approved" ? "Approved · send after " : "Prepare video after ") + when;
    return "Waiting for call attempts";
  }
  if(r.next_step==="check_delivery") return "Check walkthrough receipt to choose the next video";
  if(r.next_step==="check_name") return "Add applicant’s first name";
  return name + " · preparation due";
}
