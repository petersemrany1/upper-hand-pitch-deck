import { twilioEnv } from "./twilio.server";
import { result, videoDb } from "./firm-final-video.server";

const templateName = "bold_firm_personal_video_v1";
const mediaBase = "https://theboldportal.com/api/public/firm-video/";
type Approval = { status?: string };
type Content = {
  sid?: string;
  friendly_name?: string;
  types?: Record<string, { media?: string[]; body?: string }>;
  whatsapp?: Approval;
  contents?: Content[];
  meta?: { next_page_url?: string | null };
};
async function content(path: string, data?: unknown): Promise<Content> {
  const { accountSid, authToken } = twilioEnv();
  const url = new URL(path, "https://content.twilio.com");
  if (url.origin !== "https://content.twilio.com") throw Error("Invalid Content API URL.");
  const r = await fetch(url, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: "Basic " + Buffer.from(accountSid + ":" + authToken).toString("base64"),
      ...(data ? { "Content-Type": "application/json" } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error("Twilio template check returned HTTP " + r.status);
  return r.json();
}
async function findOrCreate() {
  let page: string | null = "/v1/Content?PageSize=100";
  const mediaURL = mediaBase + "{{2}}";
  while (page) {
    const list: Content = await content(page);
    const found = list.contents?.find((c) => c.friendly_name === templateName);
    if (found) {
      if (found.types?.["twilio/media"]?.media?.[0] !== mediaURL)
        throw Error("The existing WhatsApp template uses a different video URL.");
      return found.sid;
    }
    page = list.meta?.next_page_url ?? null;
  }
  // Meta reviews a neutral sample. Applicant media is accessible only after a dispatch is claimed.
  const created = await content("/v1/Content", {
    friendly_name: templateName,
    language: "en",
    variables: { "1": "Sam", "2": "sample.mp4" },
    types: {
      "twilio/media": {
        body: "Hi {{1}}, Peter from BOLD here. Here’s your video about the family law consults you applied for. Reply with a good time to call.",
        media: [mediaURL],
      },
    },
  });
  return created.sid;
}
export async function prepareWhatsAppTemplate() {
  const settings = () => videoDb.from("legal_firm_video_settings");
  const now = new Date(),
    later = new Date(now.getTime() + 30 * 60000).toISOString();
  const s = result(
    await settings()
      .update({ wa_check_at: later })
      .eq("singleton", true)
      .is("wa_template", null)
      .or("wa_check_at.is.null,wa_check_at.lte." + now.toISOString())
      .select("wa_candidate,wa_status")
      .maybeSingle(),
  );
  if (!s) return;
  try {
    // Submit only once the public release is serving the generic example to Meta.
    const preview = await fetch(mediaBase + "sample.mp4", {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!preview.ok || !preview.headers.get("content-type")?.startsWith("video/mp4"))
      throw Error("Waiting for the portal video sample.");
    const sid = s.wa_candidate ?? (await findOrCreate());
    if (!sid || !/^HX[0-9a-f]{32}$/i.test(sid))
      throw Error("Twilio did not return a template reference.");
    result(await settings().update({ wa_candidate: sid }).eq("singleton", true));
    const path = "/v1/Content/" + sid + "/ApprovalRequests";
    const current = await content(path);
    let status = current.whatsapp?.status?.toLowerCase();
    if (!status || status === "unsubmitted") {
      const receipt = await content(path + "/whatsapp", {
        name: templateName,
        category: "MARKETING",
      });
      status = receipt.whatsapp?.status?.toLowerCase() ?? "submitted";
    }
    result(
      await settings()
        .update({
          wa_status: status,
          wa_template: status === "approved" ? sid : null,
          wa_check_at: later,
        })
        .eq("singleton", true),
    );
  } catch (e) {
    result(
      await settings()
        .update({
          wa_status: e instanceof Error ? e.message : "Template check failed",
          wa_check_at: later,
        })
        .eq("singleton", true),
    );
  }
}
