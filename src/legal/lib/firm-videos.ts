export const VIDEO_BUCKET = "firm-greeting-reviews";
export const MAX_CLIP_BYTES = 50 * 1024 * 1024;
export type Receipt = "unknown" | "received" | "not_received";
export type Template = "benefits-v1" | "walkthrough-v1";
export type ClipState = "review" | "approved" | "redo";
export type QueueRow = {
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
            : "Approved · sending paused",
        group: "waiting",
      };
  }
  if (row.next_step === "await_calls")
    return { label: "Waiting for call attempts", group: "waiting" };
  if (row.next_step === "check_delivery")
    return { label: "Check walkthrough receipt", group: "attention" };
  return { label: "Prepare greeting", group: "attention" };
}
