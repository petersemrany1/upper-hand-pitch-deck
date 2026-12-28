import {watchLink} from "./firm-watch.server";
import {watchBase} from "./firm-watch";
import { legalEnv } from "@/legal/runtime/env";
import { videoDb as db, result, WA_FROM } from "./firm-final-video.server";
import { content } from "./firm-video-template.server";
import {
  calendlyOwner,
  hasCalendlyBooking,
} from "./firm-booking-follow-up.server";
import { firmTextBlocked, matchFirmPhone, matchOnlyFirmPhone } from "./firm-conversations.server";
import { createHash } from "node:crypto";
import { getFinal, startFinal, videoSettings } from "./firm-final-video.server";
import { sendFirmText } from "./firm-conversations.server";
import { VIDEO_BUCKET } from "./firm-videos";
import {
  videos,
  templateBody,
  previewBody,
  portal,
  type OutreachVariant,
} from "./firm-outreach";
import { toAuE164, twilioEnv, twilioForm } from "./twilio.server";
import {
  applicationState,
  classifyApplication,
  callAtOpening,
} from "./firm-whatsapp";
import { alertFirmSetter, notifyVideoApproval } from "./firm-lead-alert.server";
import { normaliseState } from "@/legal/data/au-public-holidays";

const jobs = () => db.from("legal_firm_wa_jobs");
const contacts = () => db.from("legal_firm_wa_contacts");
const templates = () => db.from("legal_firm_outreach_templates");
const settings = () => db.from("legal_firm_wa_settings");
const now = () => new Date().toISOString();
const editable = ["queued", "review", "held", "call"];
export async function enrolWhatsApp(input: unknown, app: string) {
  const event = input as Record<string, unknown> | null;
  if (
    !event ||
    !["2025049588173008", "1742897453674050", "1878354043168698"].includes(
      String(event.form_id),
    )
  )
    return "ineligible";
  const c = result(
    await contacts().select("form_id").eq("application_id", app).maybeSingle(),
  );
  if (c?.form_id) {
    const j = result(
      await jobs()
        .select("id")
        .eq("application_id", app)
        .eq("phase", "application")
        .maybeSingle(),
    );
    if (j) await processFirmWa(j.id);
  }
  return c?.form_id ? "drafted" : "not_enrolled";
}
function templateVersion(key: OutreachVariant) {
  const variant = key === "personal_short" ? "personal_full" : key;
  return "bold_firm_" + variant + (videos[key].link ? "_walkthrough_v5" : "_peter_v4");
}
async function currentTemplate(variant: OutreachVariant) {
  const key = variant === "personal_short" ? "personal_full" : variant;
  const row = result(await templates().select("sid,status,template_version").eq("variant",key).single());
  if (!row) return {sid:null,status:"Template unavailable"};
  if (videos[key].link && row.template_version !== templateVersion(key))
    return {sid:null,status:"Preparing walkthrough link"};
  return row;
}
export async function refreshWatchTemplates() {
  await Promise.all((["business","booked","personal_full"] as const).map(prepareVariant));
  return Promise.all((["business","booked","personal_full"] as const).map(async key=>({key,status:(await currentTemplate(key)).status})));
}
async function prepareVariant(key: OutreachVariant) {
  const later = new Date(Date.now() + 5 * 60000).toISOString();
  const lock = result(
    await templates()
      .update({ check_at: later })
      .eq("variant", key)
      .lte("check_at", now())
      .select("sid")
      .maybeSingle(),
  );
  if (!lock) return;
  const asset = videos[key];
  const url = portal + asset.path;
  const name = templateVersion(key);
  const kind = asset.link ? "twilio/call-to-action" : "twilio/media";
  const body = templateBody(key);
  try {
    let sid: string | undefined = lock.sid ?? undefined;
    // An older template version is replaced (and re-approved) automatically.
    if (sid && (await content("/v1/Content/" + sid)).friendly_name !== name) sid = undefined;
    if (!sid) {
      let page: string | null = "/v1/Content?PageSize=100";
      while (page) {
        const list = await content(page);
        const found = list.contents?.find((c) => c.friendly_name === name);
        if (found) {
          if (
            found.types?.[kind]?.body !== body ||
            (asset.link ? found.types?.[kind]?.actions?.[0]?.url !== watchBase+"{{2}}" : found.types?.[kind]?.media?.[0] !== url)
          )
            throw Error("Template media or caption mismatch");
          sid = found.sid;
          break;
        }
        page = list.meta?.next_page_url ?? null;
      }
      if (!sid)
        sid = (
          await content("/v1/Content", {
            friendly_name: name,
            language: "en",
            variables: asset.link
              ? { "1": "Alex", "2": "sample" }
              : { "1": "Alex" },
            types: { [kind]: asset.link ? { body, actions:[{type:"URL",title:"Watch video",url:watchBase+"{{2}}"}] } : { body, media: [url] } },
          })
        ).sid;
      if (!sid || !/^HX[0-9a-f]{32}$/i.test(sid))
        throw Error("Missing template reference");
      result(await templates().update({ sid, status:"submitted",template_version:name }).eq("variant", key));
    }
    const path = "/v1/Content/" + sid + "/ApprovalRequests";
    const approval = await content(path);
    let status = approval.whatsapp?.status?.toLowerCase();
    if (!status || status === "unsubmitted") {
      const submitted = await content(path + "/whatsapp", {
        name,
        category: "MARKETING",
      });
      status = submitted.whatsapp?.status?.toLowerCase() ?? "submitted";
    }
    result(
      await templates()
        .update({
          status, template_version:name,
          check_at:
            status === "approved"
              ? new Date(Date.now() + 3600000).toISOString()
              : later,
        })
        .eq("variant", key),
    );
  } catch (e) {
    result(
      await templates()
        .update({
          status: e instanceof Error ? e.message : "Template unavailable",
        })
        .eq("variant", key),
    );
  }
}

type Job = {
  id: string;
  application_id: string;
  phase: string;
  status: string;
  due_at: string;
  expires_at: string;
  variant: OutreachVariant | null;
  parent_id: string | null;
  first_name: string | null;
  final_id: string | null;
  media_url: string | null;
  draft_key: string | null;
  template_sid: string | null;
  body: string | null;
  submitted_at: string | null;
  notified_key: string | null;
  sid: string | null;
};
async function providerGet(path: string) {
  const { accountSid, authToken } = twilioEnv();
  const response = await fetch(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      encodeURIComponent(accountSid) +
      "/Messages" +
      path,
    {
      headers: {
        Authorization:
          "Basic " +
          Buffer.from(accountSid + ":" + authToken).toString("base64"),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) throw Error("WhatsApp connection unavailable");
  return response.json();
}
async function recentReplies(
  phone: string,
  pageSize = 1,
): Promise<{ id: string; body: string; at: string }[]> {
  const params = new URLSearchParams({
    From: "whatsapp:" + phone,
    To: WA_FROM,
    PageSize: String(pageSize),
  });
  const body = await providerGet(".json?" + params);
  if (!Array.isArray(body.messages))
    throw Error("WhatsApp reply history unavailable");
  return body.messages
    .filter(
      (m: { from: string; to: string }) =>
        m.from === "whatsapp:" + phone && m.to === WA_FROM,
    )
    .map((m: { sid: string; body: string; date_created: string }) => ({
      id: m.sid,
      body: m.body || "Media reply",
      at: new Date(m.date_created).toISOString(),
    }));
}
async function receipt(j: Job) {
  const c = result(
    await contacts()
      .select("phone")
      .eq("application_id", j.application_id)
      .single(),
  );
  async function markReceived() {
    if (!["after_hours", "business", "booked", "personal_full"].includes(j.variant ?? "")) return;
    result(await db.from("legal_firm_video_intake")
      .update({ walkthrough_status: "received", receipt_check_at: now() })
      .eq("application_id", j.application_id).neq("walkthrough_status", "received"));
  }
  if (j.parent_id) {
    const m = result(
      await db
        .from("legal_firm_application_messages")
        .select("status")
        .eq("id", j.id)
        .eq("application_id", j.application_id)
        .maybeSingle(),
    );
    const state = m?.status;
    const status = ["failed", "undelivered"].includes(state)
      ? "failed"
      : ["sent", "delivered"].includes(state)
        ? state
        : j.status;
    result(
      await jobs()
        .update({
          status,
          check_at: new Date(Date.now() + 600000).toISOString(),
        })
        .eq("id", j.id)
        .eq("status", j.status),
    );
    if (status === "delivered") await markReceived();
    return;
  }
  const m = await providerGet("/" + encodeURIComponent(j.sid!) + ".json");
  if (
    !c ||
    m.sid !== j.sid ||
    m.from !== WA_FROM ||
    m.to !== "whatsapp:" + c.phone
  )
    throw Error("Invalid receipt");
  const status = ["failed", "undelivered", "canceled"].includes(m.status)
    ? "failed"
    : ["delivered", "read", "sent"].includes(m.status)
      ? m.status
      : j.status;
  const received = ["delivered", "read"].includes(status);
  result(
    await jobs()
      .update({
        status,
        updated_at: now(),
        reason:
          status === "failed"
            ? "WhatsApp delivery failed (" + (m.error_code ?? m.status) + ")"
            : null,
        check_at: new Date(
          Date.now() + (received ? 3600000 : 60000),
        ).toISOString(),
      })
      .eq("id", j.id)
      .eq("status", j.status),
  );
  if (received) await markReceived();
}
async function prepareDraft(j: Job) {
  const appId = j.application_id;
  const [
    contact,
    application,
    config,
    prepResult,
    callsResult,
    meetingsResult,
  ] = await Promise.all([
    contacts().select("*").eq("application_id", appId).single(),
    db
      .from("legal_firm_applications")
      .select(
        "first_name,phone,lead_id,stage,email,calendly_booking_email,calendly_start_at,crm_meeting_at,crm_meeting_state,city,raw_payload",
      )
      .eq("id", appId)
      .single(),
    settings().select("*").single(),
    db
      .from("legal_firm_video_preparation")
      .select("next_step")
      .eq("application_id", appId)
      .maybeSingle(),
    db
      .from("legal_firm_application_calls")
      .select("id,twilio_call_sid,status,direction")
      .eq("application_id", appId)
      .eq("direction", "outbound"),
    db
      .from("legal_firm_meetings")
      .select("id")
      .eq("application_id", appId)
      .eq("status", "scheduled")
      .gte("starts_at", now())
      .limit(1),
  ]);
  const c = result(contact),
    a = result(application),
    s = result(config),
    prep = result(prepResult),
    calls = result(callsResult) ?? [],
    meetings = result(meetingsResult) ?? [];
  const change = async (
    status: string,
    reason: string,
    extra: Record<string, unknown> = {},
  ) => {
    result(
      await jobs()
        .update({
          status,
          reason,
          draft_key: null,
          updated_at: now(),
          check_at: new Date(Date.now() + 60000).toISOString(),
          ...extra,
        })
        .eq("id", j.id)
        .in("status", editable),
    );
    return null;
  };
  if (!c || !a || !s || !s.enabled) return null;
  if (
    !c.form_id ||
    c.stopped_at ||
    appId === legalEnv["SYNC_TEST_APPLICATION_ID"] ||
    a.lead_id !== c.lead_id ||
    toAuE164(a.phone) !== c.phone
  )
    return change("stopped", "Stopped or applicant details changed");
  if (Date.parse(j.expires_at) <= Date.now())
    return change("expired", "Fresh-send window closed");
  const name = a.first_name?.trim();
  if (!name || name.length > 60 || /[{}\p{C}]/u.test(name))
    return change("held", "Check the applicant’s first name");
  if (
    (await matchOnlyFirmPhone(c.phone)) !== appId ||
    (await firmTextBlocked(c.phone))
  )
    return change("stopped", "Duplicate mobile or opted out");
  const token = legalEnv["CALENDLY_API_TOKEN"],
    email = a.calendly_booking_email || a.email;
  if (!email || !token) return change("held", "Booking check unavailable");
  const booked =
    meetings.length > 0 ||
    [
      a.calendly_start_at,
      a.crm_meeting_state === "scheduled" ? a.crm_meeting_at : null,
    ].some((t) => t && Date.parse(t) > Date.now()) ||
    (await hasCalendlyBooking(email, now(), await calendlyOwner(token), token));
  if (booked && !["booking", "sms_booking"].includes(j.phase)) {
    result(await db.rpc("legal_queue_booked_wa", { p_app: appId }));
    return null;
  }
  if (!booked && ["booking", "sms_booking"].includes(j.phase))
    return change("stopped", "Booking is no longer active");
  if (!booked && !["new", "no_answer"].includes(a.stage))
    return change("stopped", "Applicant moved on");
  if (
    !prep ||
    prep.next_step === "completed" ||
    (!booked && ["hold_contact", "hold_replied"].includes(prep.next_step))
  )
    return change("stopped", "Handled, called or replied");
  const since = j.parent_id
    ? new Date(Date.parse(j.due_at) - 4 * 3600000).toISOString()
    : booked
      ? j.due_at
      : c.applied_at;
  const replies = await recentReplies(c.phone);
  if (replies.some((r) => Date.parse(r.at) >= Date.parse(since)))
    return change("stopped", "Applicant replied on WhatsApp");
  const inbound = result(
    await db
      .from("legal_firm_application_messages")
      .select("id")
      .eq("application_id", appId)
      .eq("direction", "inbound")
      .gte("created_at", since)
      .limit(1),
  );
  if (inbound?.length) return change("stopped", "Applicant replied by SMS");
  let variant: OutreachVariant = "booked",
    finalId: string | null = null,
    mediaUrl = "",
    expires = j.expires_at;
  if (j.parent_id) {
    const parent = result(
      await jobs()
        .select("*")
        .eq("id", j.parent_id)
        .eq("application_id", appId)
        .single(),
    );
    if (
      !parent?.submitted_at ||
      !parent.approved_by ||
      !parent.sid ||
      !parent.variant
    )
      return change("held", "Check WhatsApp submission");
    if (parent.status === "unknown")
      return change("held", "Check WhatsApp delivery before following up");
    if (parent.first_name !== name)
      return change(
        "held",
        "The applicant name changed after WhatsApp delivery",
      );
    variant = parent.variant;
    finalId = parent.final_id;
    mediaUrl = parent.media_url;
    if (Date.now() < Date.parse(parent.submitted_at) + 4 * 3600000) return null;
  } else if (j.phase === "missed") {
    const misses = new Set(
      calls
        .filter((r) => ["no-answer", "voicemail"].includes(r.status))
        .map((r) => r.twilio_call_sid || r.id),
    );
    if (misses.size < 3)
      return change("held", "Waiting for three unanswered calls");
    const intake = result(
      await db
        .from("legal_firm_video_intake")
        .select("walkthrough_status")
        .eq("application_id", appId)
        .single(),
    );
    if (intake?.walkthrough_status === "unknown") {
      const prior = result(
        await jobs()
          .select("status")
          .eq("application_id", appId)
          .eq("phase", "application")
          .maybeSingle(),
      );
      if (
        prior &&
        ["sending", "accepted", "sent", "unknown"].includes(prior.status)
      )
        return change("held", "Check the walkthrough delivery receipt");
      const known =
        prior && ["delivered", "read"].includes(prior.status)
          ? "received"
          : "not_received";
      result(
        await db
          .from("legal_firm_video_intake")
          .update({ walkthrough_status: known })
          .eq("application_id", appId)
          .eq("walkthrough_status", "unknown"),
      );
    }
    await startFinal(appId);
    const f = await getFinal(appId);
    if (
      !f ||
      f.first_name !== name ||
      f.state !== "review" ||
      !f.media_path ||
      f.render_phase !== "opening_approved"
    )
      return change(
        "held",
        "Personalised video · " +
          (f?.last_error ||
            "Prepare and check the spoken name in the applicant record"),
      );
    variant = f.template === "benefits-v1" ? "personal_short" : "personal_full";
    mediaUrl = portal + "/api/public/firm-video/" + f.media_token + ".mp4";
    finalId = f.id;
  } else if (j.phase === "application") {
    const applied = new Date(c.applied_at);
    const state =
      normaliseState(c.state_code) ??
      applicationState({
        ...a.raw_payload,
        city: a.city ?? a.raw_payload?.city,
      });
    const time = classifyApplication(applied, state, s);
    if (time === "unknown")
      return change("held", "Confirm the firm’s state for local office hours");
    const callDue =
      time === "business" ? c.applied_at : callAtOpening(applied, state, s);
    if (callDue && !c.call_due_at)
      result(
        await contacts()
          .update({ call_due_at: callDue })
          .eq("application_id", appId)
          .is("call_due_at", null),
      );
    if (time === "business") {
      if (!c.call_alerted_at) await notifyDueSetter(appId);
      if (calls.length)
        return change("stopped", "An outbound call was already made");
      const due = new Date(applied.getTime() + 15 * 60000).toISOString();
      if (Date.parse(due) > Date.now())
        return change(
          "call",
          "Call now · video review if no call in 15 minutes",
          { due_at: due },
        );
      variant = "business";
    } else {
      expires = new Date(applied.getTime() + 10 * 60000).toISOString();
      if (Date.parse(expires) <= Date.now())
        return change("expired", "After-hours introduction is no longer fresh");
      variant = "after_hours";
    }
  }
  if (!mediaUrl) mediaUrl = portal + videos[variant].path;
  if ((j.parent_id || videos[variant].link) && !mediaUrl.startsWith(watchBase)) {
    const path = new URL(mediaUrl).pathname;
    mediaUrl = await watchLink(appId,path,videos[variant].label);
  }
  const template = j.parent_id ? null : await currentTemplate(variant);
  if (!j.parent_id && (template?.status !== "approved" || !template?.sid))
    return change(
      "held",
      "WhatsApp template · " + (template?.status ?? "unavailable"),
      { variant },
    );
  const sid = j.parent_id ? null : String(template?.sid);
  const body = previewBody(variant, name, mediaUrl, !!j.parent_id);
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        j.id,
        c.phone,
        name,
        variant,
        body,
        mediaUrl,
        finalId,
        sid,
      ]),
    )
    .digest("hex");
  const row = result(
    await jobs()
      .update({
        status: "review",
        draft_key: key,
        body,
        variant,
        media_url: mediaUrl,
        final_id: finalId,
        first_name: name,
        template_sid: sid,
        reason: null,
        expires_at: expires,
        check_at: new Date(Date.now() + 120000).toISOString(),
        updated_at: now(),
      })
      .eq("id", j.id)
      .in("status", editable)
      .select("id")
      .maybeSingle(),
  );
  if (!row) return null;
  return {
    key,
    name,
    phone: c.phone,
    variant,
    url: mediaUrl,
    body,
    sid,
    finalId,
  };
}

async function submitWhatsAppTemplate(phone: string, name: string, sid: string, linkSuffix?: string) {
  const vars: Record<string, string> = { "1": name };
  if (linkSuffix) vars["2"] = linkSuffix;
  return twilioForm("/Messages.json", {
    From: WA_FROM, To: "whatsapp:" + phone, ContentSid: sid, ContentVariables: JSON.stringify(vars),
  }, true);
}

const privateTests = () => db.from("legal_firm_private_wa_tests");
async function privateTestPreview() {
  const app = legalEnv["SYNC_TEST_APPLICATION_ID"];
  if (!app) return null;
  const row = result(await privateTests().select("*").eq("application_id", app)
    .order("created_at", { ascending: false }).limit(1).maybeSingle());
  if (!row) return null;
  const media = portal + videos.business.path;
  const link = await watchLink(app,videos.business.path);
  const body = previewBody("business", row.first_name, link, false);
  const tpl=await currentTemplate("business");
  const key = createHash("sha256").update(JSON.stringify([row.id, app, row.phone, tpl.sid, body, media])).digest("hex");
  const status = row.status === "ready" && Date.parse(row.expires_at) <= Date.now() ? "expired" : row.status;
  return { id: String(row.id), key, phone: String(row.phone), name: String(row.first_name), body, media, link, template:tpl.sid, status: String(status) };
}

export async function decidePrivateTest(actor: string, id: string, key: string, stop: boolean) {
  const profile = await videoSettings();
  if (!actor || profile.reviewer !== actor) throw Error("Only Peter can approve his private test.");
  const view = await privateTestPreview();
  if (!view || view.id !== id || view.key !== key || view.status !== "ready") throw Error("Refresh the private test preview.");
  if (stop) {
    result(await privateTests().update({status:"stopped"}).eq("id",id).eq("status","ready"));
    return;
  }
  const app = legalEnv["SYNC_TEST_APPLICATION_ID"]!;
  const [person, template, config] = await Promise.all([
    db.from("legal_firm_applications").select("phone,first_name").eq("id",app).single().then(result),
    currentTemplate("business"),
    settings().select("enabled").single().then(result),
  ]);
  if (!config?.enabled || !person || person.first_name !== view.name || toAuE164(person.phone) !== view.phone ||
      template?.status !== "approved" || !template.sid || template.sid !== view.template || await firmTextBlocked(view.phone))
    throw Error("Private test recipient, template or sending settings need review.");
  const claim = result(await privateTests().update({status:"sending",approved_by:actor,approved_at:now(),template_sid:template.sid})
    .eq("id",id).eq("application_id",app).eq("phone",view.phone).eq("first_name",view.name)
    .eq("status","ready").gt("expires_at",now()).select("id").maybeSingle());
  if (!claim) throw Error("This private test has already been handled.");
  let status = "unknown", sid: string | null = null;
  try {
    const out = await submitWhatsAppTemplate(view.phone,view.name,template.sid,view.link.slice(watchBase.length));
    if (out.ok && /^(SM|MM)[0-9a-f]{32}$/i.test(String(out.json.sid))) { status = "accepted"; sid = String(out.json.sid); }
    else if (!out.ok && out.status >= 400 && out.status < 500) status = "failed";
  } finally {
    result(await privateTests().update({status,sid}).eq("id",id).eq("status","sending"));
  }
  if (status !== "accepted") throw Error("Check the provider receipt before another test.");
}

async function refreshPrivateTestReceipt() {
  const app = legalEnv["SYNC_TEST_APPLICATION_ID"];
  if (!app) return;
  const row = result(await privateTests().select("id,sid,phone,status").eq("application_id",app)
    .in("status",["accepted","sent","delivered"]).order("created_at",{ascending:false}).limit(1).maybeSingle());
  if (!row?.sid) return;
  const m = await providerGet("/"+encodeURIComponent(row.sid)+".json");
  if (m.sid!==row.sid || m.to!=="whatsapp:"+row.phone || m.from!==WA_FROM) return;
  const state = ["failed","undelivered","canceled"].includes(m.status) ? "failed" : m.status;
  if (["sent","delivered","read","failed"].includes(state) && state!==row.status)
    result(await privateTests().update({status:state}).eq("id",row.id).eq("status",row.status));
}

export async function approveOutreach(
  app: string,
  id: string,
  key: string,
  actor: string,
  permission: string,
) {
  if ((await videoSettings()).reviewer !== actor)
    throw Error("Only Peter can approve a send.");
  const job = result(
    await jobs().select("*").eq("id", id).eq("application_id", app).single(),
  ) as Job;
  if (job.status !== "review" || job.draft_key !== key)
    throw Error("This draft changed. Open the latest preview.");
  const draft = await prepareDraft(job);
  if (!draft || draft.key !== key)
    throw Error("The applicant or message changed. Refresh the preview.");
  const ok = result(
    await db.rpc("legal_approve_outreach", {
      p_app: app,
      p_id: id,
      p_key: key,
      p_actor: actor,
      p_permission: permission,
    }),
  );
  if (!ok)
    throw Error(
      "This draft is no longer available to send. Refresh the queue.",
    );
  let status = "unknown",
    providerSid: string | null = null,
    reason: string | null = null;
  try {
    if (job.parent_id) {
      const m = await sendFirmText({
        applicationId: app,
        id,
        body: draft.body,
        userId: actor,
      });
      providerSid = m?.twilio_sid ?? null;
      status = ["failed", "undelivered"].includes(m?.status ?? "")
        ? "failed"
        : providerSid
          ? "accepted"
          : "unknown";
    } else {
      const out = await submitWhatsAppTemplate(draft.phone, draft.name, draft.sid!, draft.url.startsWith(watchBase) ? draft.url.slice(watchBase.length) : undefined);
      if (out.ok && /^(SM|MM)[0-9a-f]{32}$/i.test(String(out.json.sid))) {
        status = "accepted";
        providerSid = String(out.json.sid);
      } else {
        status = out.status >= 500 || out.ok ? "unknown" : "failed";
        reason = "Twilio response " + out.status;
      }
    }
  } catch {
    reason = "Check the provider log before another send";
  }
  result(
    await jobs()
      .update({
        status,
        sid: providerSid,
        submitted_at: providerSid ? now() : null,
        updated_at: now(),
        check_at: now(),
        reason,
      })
      .eq("id", id)
      .eq("status", "sending"),
  );
  if (status !== "accepted")
    throw Error(
      status === "failed"
        ? "The provider declined this message. See history."
        : "Delivery is unconfirmed. Check history before another send.",
    );
}
async function notifyDueSetter(appId: string) {
  const c = result(
    await contacts()
      .select(
        "application_id,phone,call_due_at,applied_at,stopped_at,call_alerted_at",
      )
      .eq("application_id", appId)
      .single(),
  );
  if (
    !c ||
    !c.call_due_at ||
    c.call_alerted_at ||
    c.stopped_at ||
    Date.parse(c.call_due_at) > Date.now()
  )
    return;
  const config = result(
    await settings().select("enabled,activated_at").single(),
  );
  if (!config?.enabled) return;
  const a = result(
    await db
      .from("legal_firm_applications")
      .select(
        "id,first_name,last_name,firm_name,phone,stage,email,calendly_booking_email,crm_owner_id,crm_meeting_at,crm_meeting_state,calendly_start_at",
      )
      .eq("id", appId)
      .single(),
  );
  if (!a) throw Error("Applicant unavailable");
  const cancel = () =>
    contacts()
      .update({ call_due_at: null })
      .eq("application_id", appId)
      .then(result);
  if (
    !["new", "no_answer"].includes(a.stage) ||
    toAuE164(a.phone) !== c.phone ||
    (await matchOnlyFirmPhone(c.phone)) !== appId ||
    (await firmTextBlocked(c.phone))
  )
    return cancel();
  const prep = result(
    await db
      .from("legal_firm_video_preparation")
      .select("next_step")
      .eq("application_id", appId)
      .maybeSingle(),
  );
  if (
    !prep ||
    ["completed", "hold_contact", "hold_replied", "hold_progressed"].includes(
      prep.next_step,
    ) ||
    (await recentReplies(c.phone)).length
  )
    return cancel();
  const email = a.calendly_booking_email || a.email,
    token = legalEnv["CALENDLY_API_TOKEN"];
  if (!email || !token) return;
  if (await hasCalendlyBooking(email, now(), await calendlyOwner(token), token))
    return cancel();
  const rep = a.crm_owner_id
    ? result(
        await db
          .from("legal_sales_reps")
          .select("email")
          .eq("id", a.crm_owner_id)
          .eq("is_active", true)
          .or("can_manage_firm_pipeline.eq.true,role.eq.admin")
          .maybeSingle(),
      )
    : null;
  const current = result(
    await contacts()
      .select("stopped_at,call_due_at,call_alerted_at")
      .eq("application_id", appId)
      .single(),
  );
  if (!current?.call_due_at || current.stopped_at || current.call_alerted_at)
    return;
  result(
    await db.from("legal_crm_firm_tasks").upsert(
      {
        id: appId,
        application_id: appId,
        title: "Call about the Facebook application",
        due_at: c.call_due_at,
        assignee_id: a.crm_owner_id,
      },
      { onConflict: "id", ignoreDuplicates: true },
    ),
  );
  const sent = await alertFirmSetter(
    appId,
    [a.first_name, a.last_name].filter(Boolean).join(" ") ||
      a.firm_name ||
      "the applicant",
    rep?.email,
  );
  if (sent.ok)
    result(
      await contacts()
        .update({ call_alerted_at: now() })
        .eq("application_id", appId)
        .is("call_alerted_at", null),
    );
}
export async function processFirmWa(id?: string) {
  const stamp = now();
  result(
    await jobs()
      .update({
        status: "expired",
        reason: "The fresh-send window closed",
        updated_at: stamp,
      })
      .in("status", ["queued", "held"])
      .lte("expires_at", stamp),
  );
  result(
    await jobs()
      .update({
        status: "unknown",
        reason: "Submission interrupted. Check the Twilio log.",
        updated_at: stamp,
      })
      .eq("status", "sending")
      .lte("claimed_at", new Date(Date.now() - 120000).toISOString()),
  );
  let query = jobs()
    .select("*")
    .in("status", editable)
    .lte("due_at", stamp)
    .order("check_at")
    .limit(35);
  query = id ? query.eq("id", id) : query.lte("check_at", stamp);
  const pending = result(await query) as Job[];
  const checks: Promise<unknown>[] = pending.map(async (j) => {
    try {
      const draft = await prepareDraft(j);
      if (draft && j.notified_key !== draft.key) {
        const emailed = await notifyVideoApproval(
          j.id,
          draft.key,
          draft.name,
          !!j.parent_id,
          videos[draft.variant].label,
        );
        if (emailed.ok)
          result(
            await jobs()
              .update({ notified_key: draft.key })
              .eq("id", j.id)
              .eq("draft_key", draft.key),
          );
      }
    } catch {
      result(
        await jobs()
          .update({
            status: "held",
            draft_key: null,
            reason: "Could not verify booking, replies or video. Retrying.",
            check_at: new Date(Date.now() + 60000).toISOString(),
          })
          .eq("id", j.id)
          .in("status", editable),
      );
    }
  });
  if (!id) {
    const config = result(
      await settings().select("enabled,activated_at").single(),
    );
    const due = config?.enabled
      ? result(
          await contacts()
            .select("application_id")
            .is("stopped_at", null)
            .is("call_alerted_at", null)
            .not("form_id", "is", null)
            .lte("call_due_at", stamp)
            .order("call_due_at")
            .limit(20),
        )
      : null;
    for (const c of due ?? [])
      checks.push(notifyDueSetter(c.application_id).then(() => undefined));
    const receipts = result(
      await jobs()
        .select("*")
        .in("status", ["accepted", "sent", "delivered"])
        .lte("check_at", stamp)
        .order("check_at")
        .limit(20),
    ) as Job[];
    checks.push(
      ...receipts.map(receipt),
      refreshPrivateTestReceipt(),
      syncFirmWhatsAppReplies(),
      ...Object.keys(videos)
        .filter((v) => v !== "personal_short")
        .map((v) => prepareVariant(v as OutreachVariant)),
    );
  }
  const outcomes = await Promise.allSettled(checks);
  return {
    checked: pending.length,
    errors: outcomes.filter((x) => x.status === "rejected").length,
  };
}
export async function waDashboard(app?: string, actor?: string) {
  let q = jobs()
    .select(
      "id,application_id,phase,status,variant,reason,due_at,submitted_at,updated_at,expires_at,draft_key,body,first_name,media_url,final_id,parent_id",
    )
    .order("due_at", { ascending: false })
    .limit(app ? 5 : 150);
  if (app) q = q.eq("application_id", app);
  const [config, library, list] = await Promise.all([
    settings().select("enabled,opens,closes").single(),
    templates().select("variant,status,template_version"),
    q,
  ]);
  const configData = result(config),
    rows = result(list) ?? [];
  if (!configData) throw Error("WhatsApp settings unavailable");
  const ids = [...new Set(rows.map((r) => r.application_id))];
  const [names, people] = ids.length
    ? await Promise.all([
        db
          .from("legal_firm_applications")
          .select("id,first_name,last_name,firm_name")
          .in("id", ids)
          .then(result),
        contacts()
          .select("application_id,phone,state_code,form_id")
          .in("application_id", ids)
          .then(result),
      ])
    : [[], []];
  const profile = await videoSettings();
  const byContact = new Map((people ?? []).map((c) => [c.application_id, c]));
  const byId = new Map(
    (names ?? []).map((a) => [
      a.id,
      [a.first_name, a.last_name].filter(Boolean).join(" ") ||
        a.firm_name ||
        "Applicant",
    ]),
  );
  const contact = app
    ? result(
        await contacts()
          .select("phone,stopped_at,applied_at,call_due_at,call_alerted_at")
          .eq("application_id", app)
          .maybeSingle(),
      )
    : null;
  let replies: Awaited<ReturnType<typeof recentReplies>> = [],
    replyUnavailable = false;
  if (contact && app && (await matchFirmPhone(contact.phone)) === app) {
    try {
      replies = (await recentReplies(contact.phone, 10)).filter(
        (r) => Date.parse(r.at) >= Date.parse(contact.applied_at),
      );
    } catch {
      replyUnavailable = true;
    }
  }
  return {
    privateTest: !app && actor && actor === profile.reviewer ? await privateTestPreview() : null,
    reviewer: !!actor && actor === profile.reviewer,
    quotesConnected: !!(legalEnv["SYNC_TEST_API_KEY"] || legalEnv["SYNC_API_KEY"]),
    renderSources: !!profile.benefits_source && !!profile.walkthrough_source,
    settings: configData,
    contact: contact
      ? {
          stopped: !!contact.stopped_at,
          callDue: contact.call_due_at,
          alerted: contact.call_alerted_at,
        }
      : null,
    replies,
    replyUnavailable,
    templates: (result(library) ?? []).map(row => ({variant:row.variant,
      status: videos[row.variant as OutreachVariant]?.link && row.template_version !== templateVersion(row.variant as OutreachVariant)
        ? "Preparing walkthrough link" : row.status})),
    rows: await Promise.all(
      rows.map(async (r) => {
        const contact = byContact.get(r.application_id);
        let preview = r.media_url?.startsWith(watchBase) && r.variant ? portal + videos[r.variant as OutreachVariant].path : r.media_url;
        if (r.final_id) {
          const final = await getFinal(r.application_id);
          preview =
            final && final.id === r.final_id && final.media_path
              ? result(
                  await db.storage
                    .from(VIDEO_BUCKET)
                    .createSignedUrl(final.media_path, 900),
                )?.signedUrl
              : null;
        }
        return {
          ...r,
          applicant_name: byId.get(r.application_id),
          phone: contact?.phone,
          form_id: contact?.form_id,
          state_code: contact?.state_code,
          preview,
        };
      }),
    ),
  };
}
export async function setFirmState(app: string, state: string) {
  result(
    await contacts().update({ state_code: state }).eq("application_id", app),
  );
  result(
    await jobs()
      .update({ check_at: now() })
      .eq("application_id", app)
      .in("status", editable),
  );
}
/** Peter picks a walkthrough on the firm card and sends it on WhatsApp straight away. */
/**
 * Copy WhatsApp replies into the firm's Messages & calls thread (marked by
 * local_number = the WhatsApp sender), so they sit beside texts, show as unread
 * in the Inbox and can be answered. Twilio is the source; re-runs are no-ops.
 */
export async function syncFirmWhatsAppReplies(phone?: string) {
  const params = new URLSearchParams({ To: WA_FROM, PageSize: phone ? "20" : "50" });
  if (phone) params.set("From", "whatsapp:" + phone);
  const body = await providerGet(".json?" + params);
  if (!Array.isArray(body.messages)) throw Error("WhatsApp reply history unavailable");
  let added = 0;
  for (const m of body.messages as {
    sid: string;
    from: string;
    to: string;
    body: string | null;
    num_media?: string;
    date_created: string;
  }[]) {
    if (m.to !== WA_FROM || !m.from?.startsWith("whatsapp:")) continue;
    const from = toAuE164(m.from.slice("whatsapp:".length));
    if (!from) continue;
    const app = await matchFirmPhone(from);
    if (!app) continue;
    const text =
      m.body?.trim() || (Number(m.num_media) > 0 ? "Sent a photo, video or file on WhatsApp" : "");
    if (!text) continue;
    const { data, error } = await db
      .from("legal_firm_application_messages")
      .upsert(
        {
          application_id: app,
          direction: "inbound",
          phone: from,
          local_number: WA_FROM,
          body: text,
          status: "received",
          twilio_sid: m.sid,
          created_at: new Date(m.date_created).toISOString(),
        },
        { onConflict: "twilio_sid", ignoreDuplicates: true },
      )
      .select("id");
    if (error) throw Error(error.message);
    added += data?.length ?? 0;
  }
  return { added };
}
export async function sendWhatsAppVideoNow(
  app: string,
  variant: "business" | "after_hours" | "booked",
  actor: string,
) {
  if ((await videoSettings()).reviewer !== actor)
    throw Error("Only Peter can send WhatsApp videos.");
  const tpl = await currentTemplate(variant);
  if (!tpl?.sid || tpl.status !== "approved")
    throw Error(
      `WhatsApp hasn’t approved the “${videos[variant].label}” message yet (${tpl?.status ?? "not set up"}). Send it by text instead.`,
    );
  const a = result(
    await db
      .from("legal_firm_applications")
      .select("first_name,phone")
      .eq("id", app)
      .single(),
  ) as { first_name: string | null; phone: string | null };
  const phone = toAuE164(a.phone);
  if (!phone) throw Error("This firm has no mobile number.");
  if (await firmTextBlocked(phone)) throw Error("This contact has opted out of messages.");
  const name = a.first_name?.trim() || "there";
  const url = videos[variant].link ? await watchLink(app,videos[variant].path) : portal + videos[variant].path;
  const out = await submitWhatsAppTemplate(phone, name, tpl.sid, videos[variant].link ? url.slice(watchBase.length) : undefined);
  const sid = out.ok && /^(SM|MM)[0-9a-f]{32}$/i.test(String(out.json.sid)) ? String(out.json.sid) : null;
  result(
    await db.from("legal_firm_application_messages").insert({
      application_id: app,
      direction: "outbound",
      phone,
      local_number: WA_FROM,
      body:
        `WhatsApp video · ${videos[variant].label}\n` +
        previewBody(variant, name, url, false),
      status: sid ? "sent" : "failed",
      twilio_sid: sid,
      created_by: actor,
    }),
  );
  if (!sid)
    throw Error(
      out.status >= 500 ? "WhatsApp didn’t confirm the send. Check before sending again." : "WhatsApp declined this message.",
    );
  return { sent: true };
}
export async function waAction(
  action: string,
  app?: string,
  opens?: string,
  closes?: string,
) {
  if (action === "hours") {
    result(await settings().update({ opens, closes }).eq("singleton", true));
    return;
  }
  result(
    await db.rpc("legal_control_firm_wa", {
      p_action: action,
      p_app: app ?? null,
    }),
  );
}
