import type { SupabaseClient } from "@supabase/supabase-js";
import { bookingEmail } from "./firm-meeting-email";
import { HANDOVER_FROM, INTERNAL_ALERT_TO, sendFirmHandover } from "./email.server";

type Mail = NonNullable<ReturnType<typeof bookingEmail>>;
export type EmailStatus = { meeting_id: string; recipient: string; starts_at: string; state: "queued" | "sending" | "sent" | "review" | "cancelled"; sent_at: string | null };
type EmailJob = EmailStatus & {
  id: string; attempts: number; first_attempt_at: string | null; next_attempt_at: string; mail: Mail | null;
  meeting: { contact_email: string | null; contact_name: string | null; title: string; starts_at: string; status: string;
    meet_url: string | null; zone: string; owner_user_id: string };
};
const TABLE = "legal_firm_meeting_emails";
export async function sendMeetingEmails(admin: SupabaseClient, meetingId?: string) {
  const now = new Date().toISOString();
  let q = admin.from(TABLE).select("*,meeting:legal_firm_meetings!inner(contact_email,contact_name,title,starts_at,status,meet_url,zone,owner_user_id)")
    .in("state", ["queued", "sending"]).lte("next_attempt_at", now).order("next_attempt_at").limit(meetingId ? 11 : 25);
  if (meetingId) q = q.eq("meeting_id", meetingId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = data as EmailJob[];
  for (const job of rows) {
    const m = job.meeting;
    // The attempt counter and lease are compared on every write, including the receipt.
    const current = (patch: Record<string, unknown>) => admin.from(TABLE).update(patch)
      .eq("id", job.id).eq("state", job.state).eq("attempts", job.attempts).eq("next_attempt_at", job.next_attempt_at).throwOnError();
    if (m.status !== "scheduled" || Date.parse(m.starts_at) !== Date.parse(job.starts_at) || Date.parse(m.starts_at) <= Date.now()) {
      await current({ state: "cancelled" });
      continue;
    }
    if (job.first_attempt_at && Date.now() - Date.parse(job.first_attempt_at) >= 23 * 3600_000) {
      await current({ state: "review", error: "Check the email provider before attempting another send." });
      continue;
    }
    let mail = job.mail;
    if (!mail) {
      const { data: owner, error: lookupError } = await admin.from("legal_google_calendar_connections")
        .select("google_email").eq("user_id", m.owner_user_id).maybeSingle();
      if (lookupError) throw new Error(lookupError.message);
      mail = bookingEmail(m, job.recipient, HANDOVER_FROM, owner?.google_email || INTERNAL_ALERT_TO);
    }
    if (!mail) {
      // Google can still be creating the conference. Calendar sync fills the link in.
      await current({ next_attempt_at: new Date(Date.now() + 60_000).toISOString(), error: "Waiting for the Google Meet link." });
      continue;
    }
    const attempts = job.attempts + 1;
    const claim = await admin.from(TABLE).update({
      state: "sending", attempts, mail, first_attempt_at: job.first_attempt_at ?? new Date().toISOString(),
      next_attempt_at: new Date(Date.now() + 120_000).toISOString(),
    }).eq("id", job.id).eq("state", job.state).eq("attempts", job.attempts).eq("next_attempt_at", job.next_attempt_at).select("id").throwOnError();
    if (!claim.data?.length) continue;
    const result = await sendFirmHandover({ ...mail, idempotencyKey: `firm-meeting-email/${job.id}` });
    const permanent = result.status && [400, 401, 403, 404, 422].includes(result.status);
    const patch = result.ok && result.receipt ? { state: "sent", receipt: result.receipt, sent_at: new Date().toISOString(), error: null }
      : { state: permanent ? "review" : "queued", error: result.error, next_attempt_at: new Date(Date.now() + Math.min(30, 2 ** Math.min(5, attempts - 1)) * 60_000).toISOString() };
    await admin.from(TABLE).update(patch).eq("id", job.id).eq("state", "sending").eq("attempts", attempts).throwOnError();
  }
  return { checked: rows.length };
}
