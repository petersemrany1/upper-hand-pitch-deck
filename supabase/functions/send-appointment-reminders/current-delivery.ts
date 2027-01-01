import type { SendResult } from "./reminders.ts";

// Fail closed if a reschedule happened after this worker loaded/claimed its
// message. Never silently send the previously rendered date and time.
export async function sendCurrentReminder(deps: {
  isCurrent(): Promise<boolean>;
  send(): Promise<SendResult>;
}): Promise<SendResult> {
  try {
    if (!await deps.isCurrent()) return { ok: false, error: "Appointment changed or reminder is no longer due. Outdated text was not sent." };
  } catch {
    return { ok: false, error: "Could not verify the latest appointment. Text was not sent." };
  }
  return deps.send();
}
