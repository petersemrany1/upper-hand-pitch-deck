import { watchLink } from "./firm-watch.server";
import { watchBase } from "./firm-watch";
import { legalEnv } from "@/legal/runtime/env";
import sampleVideo from "@/assets/firm-video-template-sample.mp4?inline";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { prepareWhatsAppTemplate } from "./firm-video-template.server";
import { verifyWalkthrough } from "./firm-videos.server";
import { VIDEO_BUCKET, type QueueRow, type Template } from "./firm-videos";
import { FIRM_ALERT_TO } from "./firm-lead-alert.server";
import { sendFirmHandover } from "./email.server";
import { firmTextBlocked, matchFirmPhone, sendFirmText } from "./firm-conversations.server";
import { twilioEnv, toAuE164, twilioForm } from "./twilio.server";
import { requireCompleteVideo } from "./firm-final-video-media";
import { advanceRender } from "./firm-final-render.server";

export const videoDb = supabaseAdmin as unknown as SupabaseClient;
export const finals = () => videoDb.from("legal_firm_final_videos");
const origin = "https://theboldportal.com";
export type FinalVideo = {
  id: string;
  application_id: string;
  first_name: string;
  phone_snapshot: string;
  template: Template;
  state: string;
  version: number;
  media_path: string | null;
  notes: string;
  media_token: string;
  approved_by: string | null;
  sms_permission: boolean;
  sms_id: string | null;
  message_sid: string | null;
  updated_at: string;
  render_job: string | null;
  render_phase: string | null;
  render_input: string | null;
  render_key: string;
  authorised_render_key?: string | null;
  review_email_at: string | null;
  email_error: string | null;
  last_error: string | null;
};
export function result<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw Error(r.error.message);
  return r.data;
}
const active = (id: string) =>
  finals().select("*").eq("application_id", id).neq("state", "replaced").maybeSingle();
export async function getFinal(id: string) {
  return result(await active(id)) as FinalVideo | null;
}
export async function videoSettings() {
  return result(
    await videoDb.from("legal_firm_video_settings").select("*").eq("singleton", true).single(),
  )!;
}
export async function finalDetails(id: string, actor: string) {
  const [f, settings] = await Promise.all([getFinal(id), videoSettings()]);
  const signed = f?.media_path
    ? result(await videoDb.storage.from(VIDEO_BUCKET).createSignedUrl(f.media_path, 900))
    : null;
  return {
    final: f
      ? {
          id: f.id,
          version: f.version,
          state: f.state,
          notes: f.notes,
          emailAt: f.review_email_at,
          emailError: f.email_error,
          error: f.last_error,
          url: signed?.signedUrl ?? null,
          openingApproved: f.render_phase === "opening_approved",
        }
      : null,
    reviewer: actor === settings.reviewer,
    privateTest: id === legalEnv["SYNC_TEST_APPLICATION_ID"] && actor === settings.reviewer,
  };
}
// Check an existing Studio result under the scoped key. This path cannot create a billable job.
export async function privateSyncOpening(app: string, actor: string) {
  const settings = await videoSettings();
  if (app !== legalEnv["SYNC_TEST_APPLICATION_ID"] || actor !== settings.reviewer)
    throw Error("Private video test unavailable.");
  const id = legalEnv["SYNC_TEST_GENERATION_ID"], key = legalEnv["SYNC_TEST_API_KEY"];
  if (!key || !id) throw Error("The private test connection is incomplete.");
  const response = await fetch("https://api.sync.so/v2/generate/" + encodeURIComponent(id), {
    headers: { "x-api-key": key }, redirect: "manual", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Sync could not open this private render (HTTP " + response.status + ").");
  const job = await response.json() as {id?: string; status?: string; outputUrl?: string};
  if (job.id !== id || job.status !== "COMPLETED" || !job.outputUrl || new URL(job.outputUrl).protocol !== "https:")
    throw Error("Sync has not returned a completed video for this private test.");
  return { url: job.outputUrl };
}
export async function startFinal(app: string) {
  return result(await videoDb.rpc("legal_start_final_video", { p_app: app })) as string;
}
export async function finalUploadSlot(app: string) {
  const id = await startFinal(app);
  const f = await getFinal(app);
  if (!f || f.id !== id || !["preparing", "changes", "blocked", "rendering"].includes(f.state))
    throw Error("This version is already in review or delivery.");
  const asset = randomUUID(),
    path = "finished/" + app + "/" + id + "/" + asset + ".mp4";
  const slot = result(await videoDb.storage.from(VIDEO_BUCKET).createSignedUploadUrl(path));
  if (!slot) throw Error("Cannot open upload.");
  return { id, asset, path, token: slot.token };
}
export async function reviewEmail(f: FinalVideo) {
  if (f.render_phase !== "opening_approved" || !f.media_path) return;
  const before = new Date(Date.now() - 15 * 60000).toISOString();
  const claim = result(
    await finals()
      .update({ email_attempt_at: new Date().toISOString() })
      .eq("id", f.id)
      .eq("state", "review")
      .eq("render_phase", "opening_approved")
      .eq("media_path", f.media_path)
      .is("review_email_at", null)
      .or("email_attempt_at.is.null,email_attempt_at.lt." + before)
      .select("id")
      .maybeSingle(),
  );
  if (!claim) return;
  const link = origin + "/crm?biz=legal&firm=" + f.application_id + "&video=" + f.id;
  const name = f.first_name.replace(/[\r\n]/g, " ");
  const note = await sendFirmHandover({
    from: "Bold Alerts <alerts@bold-patients.com>",
    to: [FIRM_ALERT_TO],
    subject: "Watch " + name + "’s video · BOLD review",
    text:
      "Hi Peter,\n\n" +
      name +
      "’s " +
      (f.template === "benefits-v1" ? "benefits selfie" : "walkthrough selfie") +
      " (version " + f.version + ") is ready for your review. Listen for “" + name +
      "” in the opening. If the greeting sounds right, you can approve delivery. Otherwise choose Request changes.\n\nWatch the video:\n" +
      link +
      "\n\nOpening this link does not send a message.\nBOLD",
    idempotencyKey: "firm-final-review/" + f.id,
  });
  result(
    await finals()
      .update(
        note.ok
          ? { review_email_at: new Date().toISOString(), email_error: null }
          : { email_error: note.error ?? "Email needs attention" },
      )
      .eq("id", f.id),
  );
}
export async function finishFinal(app: string, id: string, asset: string, heardName: string) {
  const f = await getFinal(app);
  if (!f || f.id !== id) throw Error("The applicant’s version changed. Refresh the record.");
  if (!heardName.trim() || heardName.trim().normalize("NFC").toLowerCase() !== f.first_name.trim().normalize("NFC").toLowerCase())
    throw Error("The spoken name must match the applicant before this video can go to review.");
  const path = "finished/" + app + "/" + id + "/" + asset + ".mp4";
  if (f.state === "review" && f.media_path === path) {
    await reviewEmail(f);
    return;
  }
  if (!["preparing", "changes", "blocked", "rendering"].includes(f.state))
    throw Error("The finished video has already been reviewed.");
  const file = result(await videoDb.storage.from(VIDEO_BUCKET).info(path));
  if (!file || Number(file.size ?? file.metadata?.size) > 16_000_000)
    throw Error("Use a WhatsApp-ready MP4 under 16 MB.");
  const data = result(await videoDb.storage.from(VIDEO_BUCKET).download(path));
  if (!data) throw Error("Video upload is incomplete.");
  requireCompleteVideo(new Uint8Array(await data.arrayBuffer()));
  const saved = result(
    await finals()
      .update({
        media_path: path,
        state: "review",
        render_phase: "opening_review",
        render_input: asset === f.render_key ? f.render_input : null,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .in("state", ["preparing", "changes", "rendering", "blocked"])
      .select("*")
      .maybeSingle(),
  ) as FinalVideo | null;
  if (!saved) throw Error("Another version was attached. Refresh the record.");
}
export async function approveFinalOpening(app: string, id: string, actor: string, heardName: string) {
  const [f, settings] = await Promise.all([getFinal(app), videoSettings()]);
  if (actor !== settings.reviewer) throw Error("Only Peter can approve this opening.");
  if (!f || f.id !== id || f.state !== "review" || !f.media_path)
    throw Error("This take has changed. Open the current video.");
  if (heardName.trim().normalize("NFC").toLowerCase() !== f.first_name.trim().normalize("NFC").toLowerCase())
    throw Error("The spoken name must match this applicant.");
  // Each version has one immutable asset. A replacement starts a fresh version.
  const row = result(await finals()
    .update({ render_phase: "opening_approved", updated_at: new Date().toISOString() })
    .eq("id", id).eq("application_id", app).eq("media_path", f.media_path)
    .eq("state", "review").select("*").maybeSingle()) as FinalVideo | null;
  if (!row) throw Error("This take has changed. Open the current video.");
  await reviewEmail(row);
}
export async function decideFinal(
  app: string,
  id: string,
  actor: string,
  approve: boolean,
  notes: string,
  wa: boolean,
  sms: boolean,
) {
  if (approve) throw Error("Open WhatsApp approvals to approve this exact message and send it now.");
  result(
    await videoDb.rpc("legal_decide_final_video", {
      p_app: app,
      p_video: id,
      p_actor: actor,
      p_approve: approve,
      p_notes: notes,
      p_wa: wa,
      p_sms: sms,
    }),
  );
}
async function writeState(f: FinalVideo, from: string, fields: Record<string, unknown>) {
  return result(
    await finals()
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", f.id)
      .eq("state", from)
      .select("id")
      .maybeSingle(),
  );
}
function transportError(f: FinalVideo, from: string, reason: string) {
  return writeState(f, from, { state: "failed", last_error: reason });
}
export const WA_FROM = "whatsapp:+61495051956";
async function sendApproved(f: FinalVideo) {
  if (f.application_id === legalEnv["SYNC_TEST_APPLICATION_ID"]) {
    await transportError(f, f.state, "Private test only. Applicant delivery is paused.");
    return;
  }
  const sms = f.state === "sms_pending";
  const phone = toAuE164(f.phone_snapshot);
  if (
    !phone?.startsWith("+614") ||
    (await matchFirmPhone(phone)) !== f.application_id ||
    (await firmTextBlocked(phone))
  ) {
    await transportError(
      f,
      f.state,
      "Check the applicant’s mobile, duplicate records and communication preferences.",
    );
    return;
  }
  let template: string | null = null;
  if (!sms) {
    const linked = result(await videoDb.from("legal_firm_outreach_templates").select("status,sid,template_version")
      .eq("variant","personal_full").single());
    template = linked?.status === "approved" && linked.template_version === "bold_firm_personal_full_walkthrough_v5" ? linked.sid : null;
    if (!template) {
      if (!f.last_error)
        await writeState(f, "approved", {
          last_error: "Waiting for the approved personalised WhatsApp template.",
        });
      return;
    }
  }
  const link = await watchLink(f.application_id,"/api/public/firm-video/" + f.media_token + ".mp4",
    f.template === "benefits-v1" ? "Personalised benefits video" : "Personalised walkthrough");
  const claimed = result(
    await videoDb.rpc("legal_claim_final_video_send", { p_id: f.id, p_sms: sms }),
  );
  if (!claimed) return;
  const current = await getFinal(f.application_id);
  if (!current || current.id !== f.id) return;
  if (sms) {
    try {
      const out = await sendFirmText({
        applicationId: f.application_id,
        id: current.sms_id!,
        userId: f.approved_by!,
        body:
          "Hi " +
          f.first_name +
          ", Peter from BOLD here. Here’s the video for you: " +
          link,
      });
      const status = String(out.status);
      await writeState(f, "sms_sending", {
        state: ["failed", "rejected", "undelivered"].includes(status)
          ? "failed"
          : status === "unknown"
            ? "unknown"
            : status === "delivered"
              ? "sms_delivered"
              : status === "sent"
                ? "sms_sent"
                : "sms_sending",
        last_error: status === "rejected" ? "SMS was blocked by the CRM." : null,
      });
    } catch {
      await writeState(f, "sms_sending", {
        state: "unknown",
        last_error: "Check the SMS inbox before retrying.",
      });
    }
    return;
  }
  try {
    const rsp = await twilioForm(
      "/Messages.json",
      {
        From: WA_FROM,
        To: "whatsapp:" + phone,
        ContentSid: template!,
        ContentVariables: JSON.stringify({ "1": f.first_name, "2": link.slice(watchBase.length) }),
      },
      true,
    );
    if (rsp.ok && typeof rsp.json.sid === "string" && /^(SM|MM)[a-f0-9]{32}$/i.test(rsp.json.sid)) {
      await writeState(f, "sending", {
        state: "accepted",
        message_sid: rsp.json.sid,
        last_error: null,
        next_check_at: new Date().toISOString(),
      });
    } else if (Number(rsp.json.code) === 63003 && f.sms_permission) {
      await writeState(f, "sending", { state: "sms_pending", last_error: null });
    } else {
      await writeState(f, "sending", {
        state: rsp.status >= 500 || rsp.ok ? "unknown" : "failed",
        last_error:
          "Twilio response " + (rsp.json.code ?? rsp.status) + " · check the message log.",
      });
    }
  } catch {
    await writeState(f, "sending", {
      state: "unknown",
      last_error: "Twilio submission unconfirmed. Check the provider before retrying.",
    });
  }
}
async function updateReceipt(f: FinalVideo) {
  const { accountSid, authToken } = twilioEnv();
  const response = await fetch(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      encodeURIComponent(accountSid) +
      "/Messages/" +
      encodeURIComponent(f.message_sid!) +
      ".json",
    {
      headers: {
        Authorization: "Basic " + Buffer.from(accountSid + ":" + authToken).toString("base64"),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) return;
  const m = (await response.json()) as {
    sid: string;
    to: string;
    from: string;
    status: string;
    error_code: number | null;
  };
  if (
    m.sid !== f.message_sid ||
    m.from !== WA_FROM ||
    m.to !== "whatsapp:" + toAuE164(f.phone_snapshot)
  )
    return;
  const failure = ["undelivered", "failed"].includes(m.status);
  const state = failure
    ? m.error_code === 63003 && f.sms_permission
      ? "sms_pending"
      : "failed"
    : ["read", "delivered", "sent"].includes(m.status)
      ? m.status
      : f.state;
  await writeState(f, f.state, {
    state,
    last_error: failure ? "Twilio delivery code " + m.error_code : null,
    next_check_at: new Date(
      Date.now() + (state === "delivered" ? 6 * 3600000 : 5 * 60000),
    ).toISOString(),
  });
}
export async function runFinalWorkflow() {
  const now = new Date().toISOString(),
    stale = new Date(Date.now() - 15 * 60000).toISOString();
  await prepareWhatsAppTemplate();
  const receipts =
    result(
      await videoDb
        .from("legal_firm_video_intake")
        .select("application_id,revision")
        .eq("walkthrough_status", "unknown")
        .is("completed_at", null)
        .or("receipt_check_at.is.null,receipt_check_at.lte." + now)
        .order("receipt_check_at", { nullsFirst: true })
        .limit(5),
    ) ?? [];
  await Promise.allSettled(
    receipts.map(async (r) => {
      const lock = result(
        await videoDb
          .from("legal_firm_video_intake")
          .update({ receipt_check_at: new Date(Date.now() + 30 * 60000).toISOString() })
          .eq("application_id", r.application_id)
          .eq("revision", r.revision)
          .or("receipt_check_at.is.null,receipt_check_at.lte." + now)
          .select("application_id")
          .maybeSingle(),
      );
      if (lock) await verifyWalkthrough(r.application_id, r.revision, null);
    }),
  );
  // Expired requests are reconciled rather than replayed. An accepted submission may already have reached the phone.
  result(
    await finals()
      .update({ state: "unknown", last_error: "Submission unconfirmed. Check provider history." })
      .eq("state", "sending")
      .lt("updated_at", stale),
  );
  const groups = await Promise.all([
    Promise.resolve({data:[],error:null}),
    finals()
      .select("*")
      .eq("state", "review")
      .eq("render_phase", "opening_approved")
      .is("review_email_at", null)
      .or("email_attempt_at.is.null,email_attempt_at.lt." + stale)
      .limit(10),
    finals()
      .select("*")
      .in("state", ["accepted", "sent", "delivered"])
      .lte("next_check_at", now)
      .order("next_check_at")
      .limit(20),
    finals()
      .select("*")
      .in("state", ["preparing", "rendering"])
      .or("next_check_at.is.null,next_check_at.lte." + now)
      .order("created_at")
      .limit(3),
    finals()
      .select("*")
      .in("state", ["sms_sending", "sms_sent"])
      .lt("updated_at", stale)
      .order("updated_at")
      .limit(15),
  ]);
  for (const g of groups) if (g.error) throw Error(g.error.message);
  const work = groups.flatMap((g, i) =>
    (g.data ?? []).map(async (row) => {
      const f = row as FinalVideo;
      if (i === 0) return sendApproved(f);
      if (i === 1) return reviewEmail(f);
      if (i === 2) return updateReceipt(f);
      if (i === 3) {
        const eligible=result(await videoDb.from("legal_firm_wa_jobs").select("id").eq("application_id",f.application_id).eq("phase","missed").in("status",["queued","held","review"]).maybeSingle());
        if(eligible) return advanceRender(f);
        return;
      }
      const m = result(
        await videoDb
          .from("legal_firm_application_messages")
          .select("status")
          .eq("id", f.sms_id)
          .eq("application_id", f.application_id)
          .maybeSingle(),
      );
      if (m && ["sent", "delivered", "failed", "undelivered"].includes(m.status))
        await writeState(f, f.state, {
          state:
            m.status === "delivered"
              ? "sms_delivered"
              : m.status === "sent"
                ? "sms_sent"
                : "failed",
          last_error: ["failed", "undelivered"].includes(m.status) ? m.status : null,
        });
      else if (!m || m.status === "unknown")
        await writeState(f, "sms_sending", {
          state: "unknown",
          last_error: "Check the SMS inbox before retrying.",
        });
    }),
  );
  const completed = await Promise.allSettled(work);
  return {
    processed: work.length,
    errors: completed.filter((x) => x.status === "rejected").length,
  };
}
export async function finalMedia(token: string, request: Request) {
  if (token === "sample.mp4") {
    const data = Uint8Array.from(Buffer.from(sampleVideo.split(",")[1], "base64"));
    return new Response(request.method === "HEAD" ? null : data, {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(data.length),
        "Cache-Control": "public, max-age=3600",
      },
    });
  }
  let path: string;
  const manual = /^manual-([a-f0-9-]{36}\.mp4)$/i.exec(token);
  if (manual) {
    // Only an explicit "Use in WhatsApp" on a reviewed file creates this row.
    const link = result(await videoDb.from("legal_firm_watch_links").select("application_id")
      .eq("media_path", "/api/public/firm-video/" + token).maybeSingle());
    if (!link) return new Response(null, {status: 404});
    path = "manual/" + link.application_id + "/" + manual[1];
  } else {
    if (!/^[a-f0-9-]{36}\.mp4$/i.test(token)) return new Response(null, { status: 404 });
    const f=result(await finals().select("id,media_path,state,media_expires_at").eq("media_token",token.slice(0,-4)).maybeSingle());
    if(!f || !f.media_expires_at || Date.parse(f.media_expires_at)<=Date.now()) return new Response(null,{status:404});
    if(f.state==="review"){
      const allowed=result(await videoDb.from("legal_firm_wa_jobs").select("id").eq("final_id",f.id).not("approved_by","is",null).in("status",["sending","accepted","sent","delivered","read","unknown"]).limit(1));
      if(!allowed?.length) return new Response(null,{status:404});
    }else if(!["sending","accepted","sent","delivered","read","sms_pending","sms_sending","sms_sent","sms_delivered","unknown"].includes(f.state)) return new Response(null,{status:404});
    if (!f?.media_path) return new Response(null, { status: 404 });
    path = f.media_path;
  }
  const signed = result(
    await videoDb.storage.from(VIDEO_BUCKET).createSignedUrl(path, 120),
  );
  if (!signed) return new Response(null, { status: 404 });
  const range = request.headers.get("range");
  const response = await fetch(signed.signedUrl, {
    method: request.method,
    redirect: "manual",
    headers: range ? { Range: range } : {},
  });
  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Cache-Control": "private, max-age=60",
    "Referrer-Policy": "no-referrer",
    "Accept-Ranges": "bytes",
  });
  for (const h of ["Content-Length", "Content-Range"])
    if (response.headers.has(h)) headers.set(h, response.headers.get(h)!);
  return new Response(response.body, { status: response.status, headers });
}
