import { legalEnv } from "@/legal/runtime/env";
import { videoDb as db, result, WA_FROM } from "./firm-final-video.server";
import { content } from "./firm-video-template.server";
import {
  calendlyOwner,
  hasCalendlyBooking,
} from "./firm-booking-follow-up.server";
import { firmTextBlocked, matchFirmPhone } from "./firm-conversations.server";
import { walkthroughRecipient } from "./firm-walkthrough.server";
import { toAuE164, twilioEnv, twilioForm } from "./twilio.server";
import {
  applicationState,
  classifyApplication,
  callAtOpening,
  media,
  mediaPath,
  type Variant,
} from "./firm-whatsapp";
import { alertFirmSetter } from "./firm-lead-alert.server";
import { normaliseState } from "@/legal/data/au-public-holidays";

const jobs = () => db.from("legal_firm_wa_jobs");
const contacts = () => db.from("legal_firm_wa_contacts");
const templates = () => db.from("legal_firm_wa_templates");
const settings = () => db.from("legal_firm_wa_settings");
const now = () => new Date().toISOString();
const origin = "https://theboldportal.com";
export async function enrolWhatsApp(input: unknown, app: string) {
  const dest = walkthroughRecipient(input);
  if (!dest) return "ineligible";
  const event = input as Record<string, unknown>;
  const enrolled = String(
    result(
      await db.rpc("legal_enrol_firm_wa", {
        p_app: app,
        p_lead: dest.leadId,
        p_phone: dest.phone,
        p_applied: event.meta_created_at,
        p_state: applicationState(event),
      }),
    ),
  );
  if (enrolled === "enrolled") {
    const config = result(await settings().select("opens,closes").single());
    const applied = new Date(String(event.meta_created_at));
    if (
      config &&
      classifyApplication(applied, applicationState(event), config) ===
        "business"
    ) {
      const job = result(
        await jobs()
          .update({ due_at: now() })
          .eq("application_id", app)
          .eq("phase", "application")
          .eq("status", "queued")
          .select("id")
          .maybeSingle(),
      );
      if (job) await processFirmWa(job.id);
    }
  }
  return enrolled;
}
async function prepareVariant(key: Variant) {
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
  const asset = media[key],
    url = origin + mediaPath(key),
    name = "bold_firm_" + key + "_v2";
  try {
    const head = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    if (
      !head.ok ||
      head.headers.get("content-type")?.split(";")[0] !== "video/mp4" ||
      Number(head.headers.get("content-length")) !== asset.bytes
    )
      throw Error("Waiting for the published MP4");
    let sid: string | undefined = lock.sid;
    if (!sid) {
      let page: string | null = "/v1/Content?PageSize=100";
      while (page) {
        const list = await content(page);
        const found = list.contents?.find((c) => c.friendly_name === name);
        if (found) {
          if (
            found.types?.["twilio/media"]?.body !== asset.caption ||
            found.types?.["twilio/media"]?.media?.[0] !== url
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
            types: { "twilio/media": { body: asset.caption, media: [url] } },
          })
        ).sid;
      if (!sid || !/^HX[0-9a-f]{32}$/i.test(sid))
        throw Error("Missing template reference");
      result(await templates().update({ sid }).eq("variant", key));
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
          status,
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
  variant: Variant | null;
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
  if (received && j.variant !== "booked_short") {
    result(
      await db
        .from("legal_firm_video_intake")
        .update({ walkthrough_status: "received", receipt_check_at: now() })
        .eq("application_id", j.application_id)
        .neq("walkthrough_status", "received"),
    );
  }
}
async function planJob(j: Job) {
  const appId = j.application_id;
  const [contactRow, appRow, settingsRow, prepRow, meetingRows] =
    await Promise.all([
      contacts().select("*").eq("application_id", appId).single(),
      db
        .from("legal_firm_applications")
        .select(
          "lead_id,email,calendly_booking_email,phone,stage,crm_meeting_at,crm_meeting_state,calendly_start_at,first_name,last_name",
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
        .from("legal_firm_meetings")
        .select("id")
        .eq("application_id", appId)
        .eq("status", "scheduled")
        .gte("starts_at", now())
        .limit(1),
    ]);
  const c = result(contactRow),
    a = result(appRow),
    s = result(settingsRow),
    prep = result(prepRow),
    meeting = result(meetingRows) ?? [];
  if (!a || !s || !c) throw Error("Application unavailable");
  const update = (
    status: string,
    reason: string,
    extra: Record<string, unknown> = {},
  ) =>
    jobs()
      .update({ status, reason, updated_at: now(), ...extra })
      .eq("id", j.id)
      .in("status", ["queued", "held"])
      .then(result);
  if (Date.parse(j.expires_at) <= Date.now())
    return update("expired", "The fresh-send window closed");
  if (
    !s.enabled ||
    c.stopped_at ||
    c.applied_at < s.activated_at ||
    appId === legalEnv["SYNC_TEST_APPLICATION_ID"]
  )
    return update("stopped", "Delivery paused");
  if (
    a.lead_id !== c.lead_id ||
    toAuE164(a.phone) !== c.phone ||
    (await matchFirmPhone(c.phone)) !== appId
  )
    return update("stopped", "Mobile or application identity changed");
  if (
    !prep ||
    ["completed", "hold_replied", "hold_contact"].includes(prep.next_step) ||
    (await firmTextBlocked(c.phone)) ||
    (await recentReplies(c.phone)).length > 0
  )
    return update("stopped", "Handled, replied or opted out");
  const token = legalEnv["CALENDLY_API_TOKEN"],
    email = a.calendly_booking_email || a.email;
  if (!token || !email)
    return update(
      "held",
      "Booking check needs the Calendly connection and applicant email",
    );
  const booked =
    (await hasCalendlyBooking(
      email,
      now(),
      await calendlyOwner(token),
      token,
    )) ||
    !!meeting.length ||
    [
      a.calendly_start_at,
      a.crm_meeting_state === "scheduled" ? a.crm_meeting_at : null,
    ].some((t) => t && Date.parse(t) > Date.now());
  if (booked && j.phase === "application") {
    result(await db.rpc("legal_queue_booked_wa", { p_app: appId }));
    return;
  }
  let variant: Variant = "after_hours";
  if (j.phase === "booking") {
    if (!booked) return update("stopped", "Booking is no longer active");
    const prior = result(
      await jobs()
        .select("status")
        .eq("application_id", appId)
        .eq("phase", "application")
        .maybeSingle(),
    );
    const intake = result(
      await db
        .from("legal_firm_video_intake")
        .select("walkthrough_status")
        .eq("application_id", appId)
        .maybeSingle(),
    );
    if (
      intake?.walkthrough_status === "received" ||
      ["delivered", "read"].includes(prior?.status)
    )
      variant = "booked_short";
    else if (["sending", "accepted", "sent", "unknown"].includes(prior?.status))
      return update("held", "Waiting for the first video's delivery receipt");
    else variant = "booked_full";
  } else {
    if (!["new", "no_answer"].includes(a.stage))
      return update("stopped", "Applicant moved on in the pipeline");
    const applied = new Date(c.applied_at),
      state = normaliseState(c.state_code);
    const time = classifyApplication(applied, state, s);
    if (time === "unknown")
      return update("held", "Set business hours or verify the firm’s state");
    if (time === "business") {
      result(
        await contacts()
          .update({ call_due_at: c.applied_at })
          .eq("application_id", appId)
          .is("call_due_at", null),
      );
      await update("call", "Business hours · call the applicant");
      await notifyDueSetter(appId);
      return;
    }
    const callDue = callAtOpening(applied, state, s);
    if (callDue)
      result(
        await contacts()
          .update({ call_due_at: callDue })
          .eq("application_id", appId)
          .is("call_due_at", null),
      );
  }
  const template = result(
    await templates().select("status").eq("variant", variant).single(),
  );
  if (template?.status !== "approved")
    return update(
      "held",
      "WhatsApp template · " + (template?.status ?? "missing"),
      { variant },
    );
  const sid = result(
    await db.rpc("legal_claim_firm_wa", { p_job: j.id, p_variant: variant }),
  );
  if (!sid) return;
  let outbound;
  try {
    outbound = await twilioForm(
      "/Messages.json",
      { From: WA_FROM, To: "whatsapp:" + c.phone, ContentSid: sid },
      true,
    );
  } catch {
    result(
      await jobs()
        .update({
          status: "unknown",
          reason: "Check Twilio before another send",
          updated_at: now(),
        })
        .eq("id", j.id)
        .eq("status", "sending"),
    );
    return;
  }
  const accepted =
    outbound.ok &&
    typeof outbound.json.sid === "string" &&
    /^(SM|MM)[a-f0-9]{32}$/i.test(outbound.json.sid);
  result(
    await jobs()
      .update({
        status: accepted
          ? "accepted"
          : outbound.status >= 500 || outbound.ok
            ? "unknown"
            : "failed",
        sid: accepted ? outbound.json.sid : null,
        submitted_at: accepted ? now() : null,
        updated_at: now(),
        reason: accepted ? null : "Twilio response " + outbound.status,
      })
      .eq("id", j.id)
      .eq("status", "sending"),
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
  if (!config?.enabled || c.applied_at < config.activated_at) return;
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
    (await matchFirmPhone(c.phone)) !== appId ||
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
    .in("status", ["queued", "held"])
    .lte("due_at", stamp)
    .order("due_at")
    .limit(20);
  if (id) query = query.eq("id", id);
  const pending = result(await query) as Job[];
  const checks = pending.map(async (j) => {
    try {
      await planJob(j);
    } catch {
      result(
        await jobs()
          .update({
            status: "held",
            reason:
              "Couldn’t verify booking, replies or delivery. Retrying within the send window.",
            updated_at: now(),
          })
          .eq("id", j.id)
          .in("status", ["queued", "held"]),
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
            .gte("applied_at", config.activated_at)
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
      ...Object.keys(media).map((v) => prepareVariant(v as Variant)),
    );
  }
  const outcomes = await Promise.allSettled(checks);
  return {
    checked: pending.length,
    errors: outcomes.filter((x) => x.status === "rejected").length,
  };
}
export async function waDashboard(app?: string) {
  let q = jobs()
    .select(
      "id,application_id,phase,status,variant,reason,due_at,submitted_at,updated_at,expires_at",
    )
    .order("due_at", { ascending: false })
    .limit(app ? 5 : 150);
  if (app) q = q.eq("application_id", app);
  const [config, library, list] = await Promise.all([
    settings().select("enabled,opens,closes").single(),
    templates().select("variant,status"),
    q,
  ]);
  const configData = result(config),
    rows = result(list) ?? [];
  if (!configData) throw Error("WhatsApp settings unavailable");
  const ids = [...new Set(rows.map((r) => r.application_id))];
  const names = ids.length
    ? (result(
        await db
          .from("legal_firm_applications")
          .select("id,first_name,last_name,firm_name")
          .in("id", ids),
      ) ?? [])
    : [];
  const byId = new Map(
    names.map((a) => [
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
    templates: result(library) ?? [],
    rows: rows.map((r) => ({
      ...r,
      applicant_name: byId.get(r.application_id),
    })),
  };
}
export async function waAction(
  action: string,
  app?: string,
  id?: string,
  opens?: string,
  closes?: string,
) {
  if (action === "hours") {
    result(await settings().update({ opens, closes }).eq("singleton", true));
    return;
  }
  if (action === "now") {
    const j = result(
      await jobs()
        .update({ due_at: now() })
        .eq("id", id!)
        .eq("application_id", app!)
        .in("status", ["queued", "held"])
        .gt("expires_at", now())
        .select("id")
        .maybeSingle(),
    );
    if (!j) throw Error("This message is no longer waiting to send.");
    await processFirmWa(j.id);
    return;
  }
  result(
    await db.rpc("legal_control_firm_wa", {
      p_action: action,
      p_app: app ?? null,
    }),
  );
}
