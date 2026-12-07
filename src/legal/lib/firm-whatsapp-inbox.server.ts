import { videoDb as db, result, WA_FROM } from "./firm-final-video.server";
import { syncFirmWhatsAppReplies } from "./firm-whatsapp.server";
import { toAuE164 } from "./twilio.server";

const recent = new Map<string, number>();

/**
 * Before a firm's thread loads, pull any new WhatsApp replies for that firm,
 * but only for firms we've actually WhatsApped (one Twilio call, at most every 20s).
 */
export async function syncWhatsAppForApplication(applicationId: string) {
  const last = recent.get(applicationId) ?? 0;
  if (Date.now() - last < 20_000) return;
  recent.set(applicationId, Date.now());
  const app = result(
    await db.from("legal_firm_applications").select("phone").eq("id", applicationId).single(),
  ) as { phone: string | null };
  const phone = toAuE164(app.phone);
  if (!phone) return;
  const [sent, enrolled] = await Promise.all([
    db
      .from("legal_firm_application_messages")
      .select("id")
      .eq("application_id", applicationId)
      .or(`local_number.eq."${WA_FROM}",body.like."WhatsApp video ·*"`)
      .limit(1),
    db.from("legal_firm_wa_contacts").select("application_id").eq("application_id", applicationId).limit(1),
  ]);
  if (!result(sent)?.length && !result(enrolled)?.length) return;
  await syncFirmWhatsAppReplies(phone);
}
