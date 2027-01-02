import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import {
  ensureSmsConversation,
  getUserSmsSender,
} from "@/utils/sms-sender.server";
import { loadPatientConfirmation } from "@/utils/patient-confirmation.server";
import { normalizeSmsPhone } from "@/utils/sms-phone";
import { buildConfirmationSms } from "@/legal/lib/booking.server";
import {
  publicBaseUrl,
  twilioEnv,
  ensureThread,
} from "@/legal/lib/twilio.server";
import {
  digest,
  instruction,
  readBooking,
  type Booking,
  type Service,
} from "./booking.server";
import { reviewPass, sendPass, uncertain } from "./delivery.server";
import type { PassAction, PassResponse } from "./request";

const missing =
  "No successful confirmation text matches this booking and mobile. Check the inbox first.";
export async function confirmation(b: Booking) {
  const hair = b.service === "hair";
  const stopped = await db
    .from(hair ? "patient_sms_opt_outs" : "legal_appointment_sms_opt_outs")
    .select("phone")
    .eq("phone", b.phone)
    .maybeSingle();
  if (stopped.error || stopped.data)
    throw Error("Check this mobile’s messaging preferences before sending.");
  if (hair) {
    const draft = await loadPatientConfirmation(db, b.leadId);
    const { data: m } = await db
      .from("sms_messages")
      .select("twilio_message_sid,status,body,to_number,from_number")
      .eq("lead_id", b.leadId)
      .eq("direction", "outbound")
      .eq("to_number", b.phone)
      .gte("sent_at", b.paidAt)
      .ilike("body", "%consultation is confirmed%")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (
      !m?.twilio_message_sid ||
      !m.from_number ||
      !["accepted", "sent", "delivered", "queued", "sending"].includes(
        m.status ?? "",
      ) ||
      (m.body !== draft.body && m.body !== draft.previousBody && m.body !== draft.namedBody) ||
      normalizeSmsPhone(draft.phone) !== b.phone ||
      m.to_number !== b.phone
    )
      throw Error(missing);
    return { sid: m.twilio_message_sid, from: m.from_number };
  }
  const draft = await buildConfirmationSms(b.leadId);
  if (
    !draft.ok ||
    !draft.bookingKey ||
    draft.appointmentId !== b.id ||
    draft.bookingVersion !== b.revision ||
    normalizeSmsPhone(draft.phone) !== b.phone
  )
    throw Error(missing);
  const { data: guard } = await db
    .from("legal_app_settings")
    .select("value")
    .eq("key", draft.bookingKey)
    .maybeSingle();
  const value = guard?.value as
    | { sent_at?: string; bookingVersion?: string; bodyHash?: string }
    | undefined;
  if (
    !value?.sent_at ||
    (value.bookingVersion && value.bookingVersion !== b.revision)
  )
    throw Error(missing);
  const { data: messages } = await db
    .from("legal_sms_messages")
    .select("twilio_sid,phone,from_number,body,delivery_status")
    .eq("lead_id", b.leadId)
    .eq("direction", "outbound")
    .eq("phone", b.phone)
    .gte(
      "created_at",
      new Date(
        Math.max(Date.parse(value.sent_at) - 5000, Date.parse(b.paidAt)),
      ).toISOString(),
    )
    .order("created_at", { ascending: true })
    .limit(12);
  const m = messages?.find(
    (m) =>
      m.body &&
      (value.bodyHash
        ? digest(m.body) === value.bodyHash
        : m.body === draft.body),
  );
  if (
    !m?.twilio_sid ||
    !m.from_number ||
    m.phone !== b.phone ||
    !["accepted", "sent", "delivered", "queued", "sending"].includes(
      m.delivery_status ?? "",
    )
  )
    throw Error(missing);
  return { sid: m.twilio_sid, from: m.from_number };
}

// Bind the preview to both the confirmation receipt and the actual sending number.
function receiptKey(receipt: { sid: string; from: string }) {
  return JSON.stringify([receipt.sid, receipt.from]);
}

async function requireConfirmationLine(
  service: Service,
  from: string,
  hairAuth?: SupabaseClient<Database>,
) {
  const unavailable =
    "The confirmation number is unavailable for this pass. Check the sending line with an admin. No pass was sent.";
  if (service === "hair") {
    // Still respect personal-line permissions and retirement. A replacement is not the same conversation.
    if (!hairAuth || (await getUserSmsSender(hairAuth, from, true)) !== from)
      throw Error(unavailable);
    return;
  }
  // The client's current call route may have changed since the text. Do not allocate a new number.
  const { data, error } = await db
    .from("legal_phone_numbers")
    .select("number")
    .eq("number", from)
    .eq("status", "active")
    .maybeSingle();
  if (error || data?.number !== from) throw Error(unavailable);
}

export async function passAction(
  service: Service,
  actor: string,
  data: PassAction,
  hairAuth?: SupabaseClient<Database>,
  admin = false,
): Promise<PassResponse> {
  const hair = service === "hair",
    leadId = data.leadId;
  const checkedConfirmation = (booking: Booking) => {
    if (booking.sandbox && !admin)
      throw Error("Only an administrator can review or send a test pass.");
    return confirmation(booking);
  };
  const input = {
    service,
    actor,
    leadId,
    confirmation: async (b: Booking) =>
      receiptKey(await checkedConfirmation(b)),
  };
  try {
    if (data.action === "review")
      return { state: "review", draft: await reviewPass(db, input) };
    const booking = await readBooking(db, service, leadId);
    const receipt = await checkedConfirmation(booking);
    const { from } = receipt;
    await requireConfirmationLine(service, from, hairAuth);
    const auth = hair
      ? {
          accountSid: process.env.TWILIO_ACCOUNT_SID,
          authToken: process.env.TWILIO_AUTH_TOKEN,
        }
      : twilioEnv();
    if (!auth.accountSid || !auth.authToken)
      throw Error("The messaging service is unavailable.");
    const callback = hair
      ? "https://hairtransplantgroup.lovable.app/api/public/hooks/twilio-message-status"
      : publicBaseUrl() + "/api/public/hooks/twilio-sms-status";
    const result = await sendPass(db, {
      ...input,
      from,
      auth: { accountSid: auth.accountSid, authToken: auth.authToken },
      callback,
      proof: data.proof,
      confirmation: async (b) => {
        const checked = await checkedConfirmation(b);
        if (
          checked.sid !== receipt.sid ||
          checked.from !== from ||
          b.phone !== booking.phone
        )
          throw Error(missing);
        return receiptKey(checked);
      },
    });
    if (!result.ok || !result.sid)
      return { state: "error", error: result.error || uncertain };
    try {
      const to = booking.phone;
      const thread = hair
        ? await ensureSmsConversation(to, from)
        : await ensureThread(leadId, to);
      if (!thread) throw Error();
      const log = {
        thread_id: thread,
        sender_user_id: actor,
        lead_id: leadId,
        phone: to,
        from_number: from,
        direction: "outbound",
        body: instruction,
      };
      const logged = hair
        ? await db.from("sms_messages").insert({
            ...log,
            to_number: to,
            twilio_message_sid: result.sid,
            status: "queued",
            sent_at: new Date().toISOString(),
            media_urls: [],
          })
        : await db.from("legal_sms_messages").insert({
            ...log,
            twilio_sid: result.sid,
            delivery_status: "queued",
          });
      if (logged.error) throw Error();
      return { state: "sent" };
    } catch {
      return {
        state: "sent",
        warning:
          "Accepted for sending. The inbox copy could not be saved. Do not resend.",
      };
    }
  } catch (e) {
    return {
      state: "error",
      error:
        e instanceof Error &&
        e.message.length < 145 &&
        !/http|token|sql|key|password/i.test(e.message)
          ? e.message
          : "Could not check the pass. Check the booking and inbox.",
    };
  }
}
