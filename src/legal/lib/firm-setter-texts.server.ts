// Portal-owned (not from the Legal app). Runs every minute from the firm-meetings
// cron: (1) 5 minutes after a firm enquires, if they haven't booked on Calendly,
// one text + one email with the booking link, and if they still haven't booked or
// replied, a last text + email at 4:30pm Sydney 2 business days later; (2) reminder texts before a booked
// Calendly setter call (3 days before, day before, morning of).
// Texts go from the Bold firm number, so replies land in the firm's thread.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { legalEnv } from "@/legal/runtime/env";
import { CRM_ZONES, SYDNEY } from "./firm-deal";
import {
  bookingLink,
  callHowFromCalendly,
  enquiryDue,
  enquiryEmail,
  enquiryText,
  ENQUIRY_KEY,
  isEnquiryKey,
  LAST_KEY,
  lastEmail,
  lastMessageDueAt,
  lastMessageStillUseful,
  lastText,
  planSetterReminders,
  setterReminderStillUseful,
  setterReminderText,
  type SetterCallHow,
  type SetterReminderKind,
  type SetterTextKind,
} from "./firm-setter-texts";

export type SetterTextRow = {
  id: string;
  application_id: string;
  event_key: string;
  kind: SetterTextKind;
  due_at: string;
  starts_at: string | null;
  zone: string;
  how: SetterCallHow | null;
  host_name: string | null;
  state: "pending" | "sending" | "sent" | "failed" | "skipped" | "cancelled";
  body: string | null;
  message_id: string | null;
  sent_at: string | null;
  error: string | null;
  created_at: string;
};

type App = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  firm_name: string | null;
  email: string | null;
  phone: string | null;
  stage: string;
  created_at: string;
  calendly_event_uri: string | null;
  calendly_start_at: string | null;
  calendly_booking_email: string | null;
  crm_meeting_zone: string | null;
};
const APP_COLUMNS =
  "id,first_name,last_name,firm_name,email,phone,stage,created_at,calendly_event_uri,calendly_start_at,calendly_booking_email,crm_meeting_zone";
const TABLE = "legal_firm_setter_texts";
const ENQUIRY_STAGES = ["new", "no_answer"];

async function db(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
const bookingKey = (app: Pick<App, "calendly_event_uri" | "calendly_start_at">) =>
  `${app.calendly_event_uri}@${new Date(app.calendly_start_at!).toISOString()}`;
const isMobile = (phone: string | null) => {
  const d = (phone ?? "").replace(/\D/g, "");
  return /^(?:61)?0?4\d{8}$/.test(d);
};

/** Peter's portal user: texts are recorded in the thread as sent by him. */
async function senderUserId(admin: SupabaseClient): Promise<string> {
  const settings = await admin.from("legal_firm_video_settings").select("reviewer").eq("singleton", true).maybeSingle();
  const reviewer = (settings.data as { reviewer?: string | null } | null)?.reviewer;
  if (reviewer) return reviewer;
  const conn = must(await admin.from("legal_google_calendar_connections").select("user_id").limit(1)) as { user_id: string }[];
  if (conn[0]?.user_id) return conn[0].user_id;
  throw new Error("No sender set up for firm texts");
}

// ---------- Calendly (read only) ----------

async function calendlyGet(url: string, token: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Calendly read failed (${res.status})`);
  return res.json();
}

/** How/where the setter call happens, the host's name and the invitee's time zone. */
async function calendlyDetails(app: App): Promise<{ how: SetterCallHow; host: string | null; zone: string | null }> {
  const token = legalEnv["CALENDLY_API_TOKEN"];
  const uri = app.calendly_event_uri;
  if (!token || !uri || !/^https:\/\/api\.calendly\.com\/scheduled_events\/[a-zA-Z0-9-]+$/.test(uri))
    return { how: { type: "unknown" }, host: null, zone: null };
  const event = (await calendlyGet(uri, token)) as {
    resource?: { location?: unknown; event_memberships?: { user_name?: string }[] };
  };
  let zone: string | null = null;
  const email = (app.calendly_booking_email || app.email || "").trim().toLowerCase();
  if (email) {
    const q = new URLSearchParams({ email, count: "10" });
    const invitees = (await calendlyGet(`${uri}/invitees?${q}`, token).catch(() => null)) as {
      collection?: { timezone?: string; status?: string }[];
    } | null;
    const tz = invitees?.collection?.find((i) => i.status === "active")?.timezone ?? null;
    if (tz && CRM_ZONES[tz]) zone = tz;
  }
  return {
    how: callHowFromCalendly(event.resource?.location),
    host: event.resource?.event_memberships?.[0]?.user_name?.trim() || null,
    zone,
  };
}

async function hasLiveCalendlyBooking(app: App): Promise<boolean> {
  const token = legalEnv["CALENDLY_API_TOKEN"];
  const email = app.calendly_booking_email || app.email;
  if (!token || !email) return false;
  const { calendlyOwner, hasCalendlyBooking } = await import("./firm-booking-follow-up.server");
  return hasCalendlyBooking(email, app.created_at, await calendlyOwner(token), token);
}

// ---------- planning ----------

async function planEnquiries(admin: SupabaseClient, now: number) {
  const apps = must(
    await admin
      .from("legal_firm_applications")
      .select(APP_COLUMNS)
      .in("stage", ENQUIRY_STAGES)
      .is("calendly_start_at", null)
      .gte("created_at", new Date(now - 60 * 60_000).toISOString())
      .lte("created_at", new Date(now - 5 * 60_000).toISOString())
      .limit(50),
  ) as App[];
  let planned = 0;
  for (const app of apps) {
    const rows: Partial<SetterTextRow>[] = [];
    if (isMobile(app.phone)) rows.push({ kind: "enquiry_text" });
    if (app.email?.includes("@")) rows.push({ kind: "enquiry_email" });
    if (!rows.length) continue;
    const r = await admin.from(TABLE).upsert(
      rows.map((row) => ({
        ...row,
        application_id: app.id,
        event_key: ENQUIRY_KEY,
        due_at: new Date(Date.parse(app.created_at) + 5 * 60_000).toISOString(),
        zone: SYDNEY,
      })),
      { onConflict: "application_id,event_key,kind", ignoreDuplicates: true },
    );
    if (r.error) throw new Error(r.error.message);
    planned++;
  }
  return planned;
}

/** The last message: only for firms whose first message went out and who are still New / No answer. */
async function planLastMessages(admin: SupabaseClient, now: number) {
  const apps = must(
    await admin
      .from("legal_firm_applications")
      .select(APP_COLUMNS)
      .in("stage", ENQUIRY_STAGES)
      .is("calendly_start_at", null)
      .gte("created_at", new Date(now - 7 * 86_400_000).toISOString())
      .lte("created_at", new Date(now - 60 * 60_000).toISOString())
      .limit(200),
  ) as App[];
  if (!apps.length) return 0;
  const existing = must(
    await admin
      .from(TABLE)
      .select("application_id,event_key,state")
      .in("application_id", apps.map((a) => a.id))
      .in("event_key", [ENQUIRY_KEY, LAST_KEY]),
  ) as { application_id: string; event_key: string; state: string }[];
  let planned = 0;
  for (const app of apps) {
    const mine = existing.filter((e) => e.application_id === app.id);
    if (mine.some((e) => e.event_key === LAST_KEY)) continue;
    if (!mine.some((e) => e.event_key === ENQUIRY_KEY && e.state === "sent")) continue;
    const dueAt = lastMessageDueAt(app.created_at);
    // Its 4:30pm has already been and gone (e.g. switched on later): never send it late.
    if (Date.parse(dueAt) < now - 60 * 60_000) continue;
    const rows: Partial<SetterTextRow>[] = [];
    if (isMobile(app.phone)) rows.push({ kind: "enquiry_text" });
    if (app.email?.includes("@")) rows.push({ kind: "enquiry_email" });
    if (!rows.length) continue;
    const r = await admin.from(TABLE).upsert(
      rows.map((row) => ({ ...row, application_id: app.id, event_key: LAST_KEY, due_at: dueAt, zone: SYDNEY })),
      { onConflict: "application_id,event_key,kind", ignoreDuplicates: true },
    );
    if (r.error) throw new Error(r.error.message);
    planned++;
  }
  return planned;
}

async function planBookings(admin: SupabaseClient, now: number) {
  const apps = must(
    await admin
      .from("legal_firm_applications")
      .select(APP_COLUMNS)
      .eq("stage", "calendly_booked")
      .not("calendly_event_uri", "is", null)
      .gt("calendly_start_at", new Date(now).toISOString())
      .order("calendly_start_at")
      .limit(100),
  ) as App[];
  if (!apps.length) return 0;
  const existing = must(
    await admin
      .from(TABLE)
      .select("event_key")
      .in("application_id", apps.map((a) => a.id))
      .not("event_key", "in", `(${ENQUIRY_KEY},${LAST_KEY})`),
  ) as { event_key: string }[];
  const done = new Set(existing.map((e) => e.event_key));
  let planned = 0;
  for (const app of apps) {
    const key = bookingKey(app);
    if (done.has(key)) continue;
    // A moved booking: the old run stops; the new one is planned below.
    must(
      await admin
        .from(TABLE)
        .update({ state: "cancelled", error: "Setter call moved or rebooked" })
        .eq("application_id", app.id)
        .not("event_key", "in", `(${ENQUIRY_KEY},${LAST_KEY})`)
        .eq("state", "pending"),
    );
    const details = await calendlyDetails(app).catch(() => ({ how: { type: "unknown" } as SetterCallHow, host: null, zone: null }));
    const zone = details.zone ?? (app.crm_meeting_zone && CRM_ZONES[app.crm_meeting_zone] ? app.crm_meeting_zone : SYDNEY);
    const plan = planSetterReminders({ startsAt: app.calendly_start_at!, zone, bookedAt: new Date(now).toISOString() });
    // A marker row (state skipped) so a booking with nothing to send isn't re-read every minute.
    const rows = plan.length
      ? plan.map((p) => ({ kind: p.kind, due_at: p.due_at, state: "pending" }))
      : [{ kind: "thirty", due_at: app.calendly_start_at!, state: "skipped", error: "Booked too close to the call" }];
    const r = await admin.from(TABLE).upsert(
      rows.map((row) => ({
        ...row,
        application_id: app.id,
        event_key: key,
        starts_at: app.calendly_start_at,
        zone,
        how: details.how,
        host_name: details.host,
      })),
      { onConflict: "application_id,event_key,kind", ignoreDuplicates: true },
    );
    if (r.error) throw new Error(r.error.message);
    planned++;
  }
  return planned;
}

// ---------- sending ----------

async function hasInbound(admin: SupabaseClient, applicationId: string, since: string) {
  const rows = must(
    await admin
      .from("legal_firm_application_messages")
      .select("id")
      .eq("application_id", applicationId)
      .eq("direction", "inbound")
      .gte("created_at", since)
      .limit(1),
  ) as unknown[];
  return rows.length > 0;
}

async function hasCloserMeeting(admin: SupabaseClient, applicationId: string) {
  const rows = must(
    await admin
      .from("legal_firm_meetings")
      .select("id")
      .eq("application_id", applicationId)
      .eq("status", "scheduled")
      .limit(1),
  ) as unknown[];
  return rows.length > 0;
}

/** Why this row should not go out now, or null to send it. Throws to retry later. */
async function holdReason(admin: SupabaseClient, row: SetterTextRow, app: App, now: number): Promise<string | null> {
  if (isEnquiryKey(row.event_key)) {
    if (!ENQUIRY_STAGES.includes(app.stage)) return "They've moved on in the pipeline";
    if (app.calendly_start_at) return "They booked on Calendly";
    if (row.event_key === LAST_KEY ? !lastMessageStillUseful(row.due_at, now) : !enquiryDue(app.created_at, now))
      return "Too late to send";
    if (await hasInbound(admin, app.id, app.created_at)) return "They already replied";
    if (await hasCloserMeeting(admin, app.id)) return "A call is already booked";
    // Read Calendly right before sending: a booking made in the last minute counts.
    if (await hasLiveCalendlyBooking(app)) return "They booked on Calendly";
    return null;
  }
  if (app.stage !== "calendly_booked" || !app.calendly_start_at || bookingKey(app) !== row.event_key)
    return app.stage !== "calendly_booked" ? "No longer at Setter call booked" : "Setter call moved or rebooked";
  if (!setterReminderStillUseful(row.kind as SetterReminderKind, row.due_at, row.starts_at!, now)) return "Too late to send";
  // Setter calls no longer ask for YES or send a follow-up (2026-12-15).
  if (row.kind === "nudge") return "Setter calls have no YES follow-up";
  // Three reminders only, no 30-minute text (Sam, 2026-12-17).
  if (row.kind === "thirty") return "No longer sent (3 reminders only)";
  return null;
}

export async function runSetterTexts() {
  const admin = await db();
  const now = Date.now();
  const enquiries = await planEnquiries(admin, now);
  const last = await planLastMessages(admin, now);
  const bookings = await planBookings(admin, now);
  const due = must(
    await admin.from(TABLE).select("*").eq("state", "pending").lte("due_at", new Date(now).toISOString()).order("due_at").limit(30),
  ) as SetterTextRow[];
  let sent = 0,
    skipped = 0,
    failed = 0,
    held = 0;
  let sender: string | null = null;
  const { setterLine } = await import("./firm-conversations.server");
  const line = due.length ? await setterLine() : null;
  for (const row of due) {
    // Texts only ever go from the setter line; until it's set up they wait. Once it
    // is, anything that went stale meanwhile is skipped by the normal checks.
    if (!line && row.kind !== "enquiry_email") {
      await admin.from(TABLE)
        .update({ due_at: new Date(now + 2 * 60_000).toISOString(), error: "Waiting: setter line not set up" })
        .eq("id", row.id).eq("state", "pending");
      held++;
      continue;
    }
    const claimed = must(await admin.rpc("legal_claim_firm_setter_text", { p_id: row.id }));
    if (claimed !== true) continue;
    const finish = (patch: Partial<SetterTextRow>) =>
      admin.from(TABLE).update(patch).eq("id", row.id).eq("state", "sending").throwOnError();
    let reason: string | null;
    let app: App;
    try {
      app = must(await admin.from("legal_firm_applications").select(APP_COLUMNS).eq("id", row.application_id).single()) as App;
      reason = await holdReason(admin, row, app, now);
    } catch (e) {
      // Couldn't check (database or Calendly down): never guess. Try again in 2 minutes.
      await finish({ state: "pending", due_at: new Date(now + 2 * 60_000).toISOString(), error: (e as Error).message.slice(0, 300) });
      held++;
      continue;
    }
    if (reason) {
      await finish({ state: "skipped", error: reason });
      // Booked or replied: the other half of the enquiry message stops too.
      if (isEnquiryKey(row.event_key))
        await admin.from(TABLE).update({ state: "skipped", error: reason })
          .eq("application_id", row.application_id).eq("event_key", row.event_key).eq("state", "pending");
      skipped++;
      continue;
    }
    try {
      const name = line?.name ?? "";
      if (row.kind === "enquiry_email") {
        const { HANDOVER_FROM, INTERNAL_ALERT_TO, sendFirmHandover } = await import("./email.server");
        const link = bookingLink({ email: app.email });
        const mail =
          row.event_key === LAST_KEY
            ? lastEmail({ firstName: app.first_name, senderName: name, link })
            : enquiryEmail({ firstName: app.first_name, firmName: app.firm_name, senderName: name, link });
        const result = await sendFirmHandover({
          from: HANDOVER_FROM,
          to: [app.email!.trim()],
          replyTo: INTERNAL_ALERT_TO,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          idempotencyKey: `firm-setter-text/${row.id}`,
        });
        if (result.ok) {
          await finish({ state: "sent", body: mail.text, sent_at: new Date().toISOString(), error: null });
          sent++;
        } else {
          await finish({ state: "failed", body: mail.text, error: result.error ?? "Email failed" });
          failed++;
        }
        continue;
      }
      const body =
        row.kind === "enquiry_text"
          ? (row.event_key === LAST_KEY ? lastText : enquiryText)({ firstName: app.first_name, senderName: name, link: bookingLink({ email: app.email }) })
          : setterReminderText(row.kind as SetterReminderKind, {
              contactName: app.first_name,
              senderName: name,
              startsAt: row.starts_at!,
              zone: row.zone,
              how: row.how ?? { type: "unknown" },
              now,
            });
      sender ??= await senderUserId(admin);
      const messageId = randomUUID();
      const { sendFirmText } = await import("./firm-conversations.server");
      const result = (await sendFirmText({ applicationId: app.id, id: messageId, body, userId: sender, channel: "setter" })) as {
        status?: string;
        rejectionReason?: string;
      };
      if (result.status === "rejected" || result.status === "failed") {
        await finish({ state: "failed", body, error: result.rejectionReason ?? "Text failed" });
        failed++;
      } else {
        await finish({ state: "sent", body, message_id: messageId, sent_at: new Date().toISOString(), error: null });
        sent++;
      }
    } catch (e) {
      // Unknown outcome: never resend automatically.
      await Promise.resolve(finish({ state: "failed", error: (e as Error).message.slice(0, 500) })).catch(() => {});
      failed++;
    }
  }
  return { planned: { enquiries, last, bookings }, due: due.length, sent, skipped, failed, held };
}

/** Every setter text for one firm (newest booking first), for the firm card. */
export async function setterTextsFor(applicationId: string) {
  const admin = await db();
  return must(
    await admin
      .from(TABLE)
      .select("id,event_key,kind,due_at,starts_at,zone,state,body,sent_at,error,created_at")
      .eq("application_id", applicationId)
      .order("due_at"),
  ) as Pick<SetterTextRow, "id" | "event_key" | "kind" | "due_at" | "starts_at" | "zone" | "state" | "body" | "sent_at" | "error" | "created_at">[];
}

// ---------- the setter line (settings) ----------

type TwilioNumber = { phone_number: string; friendly_name?: string; capabilities?: { sms?: boolean } };

/** The current setter line, and the Bold mobiles in Twilio that could be it. */
export async function setterLineSetup() {
  const { setterLine, firmSender } = await import("./firm-conversations.server");
  const { twilioEnv } = await import("./twilio.server");
  const { FIRM_WHATSAPP_FROM } = await import("./firm-conversations");
  const { accountSid, authToken } = twilioEnv();
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json?PageSize=200`,
    {
      headers: { Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) throw new Error(`Could not read the Twilio numbers (${res.status})`);
  const all = ((await res.json()).incoming_phone_numbers ?? []) as TwilioNumber[];
  const admin = await db();
  const { supabaseAdmin: legalAdmin } = await import("@/legal/integrations/supabase/client.server");
  const [hairPool, legalPool, personal] = await Promise.all([
    admin.from("phone_numbers").select("number"),
    (legalAdmin as unknown as SupabaseClient).from("phone_numbers").select("number"),
    admin.from("personal_phone_lines").select("number"),
  ]);
  const used = new Map<string, string>();
  for (const r of (hairPool.data ?? []) as { number: string }[]) used.set(r.number, "Sales Call pool");
  for (const r of (legalPool.data ?? []) as { number: string }[]) used.set(r.number, "Legal call pool");
  for (const r of (personal.data ?? []) as { number: string }[]) used.set(r.number, "Someone's direct number");
  try {
    used.set(firmSender(), "Your Bold number");
  } catch {
    /* not configured */
  }
  used.set(FIRM_WHATSAPP_FROM.replace("whatsapp:", ""), "WhatsApp number");
  const line = await setterLine();
  return {
    line,
    numbers: all
      .filter((n) => n.phone_number.startsWith("+614") && n.capabilities?.sms)
      .map((n) => ({ number: n.phone_number, inUse: n.phone_number === line?.number ? null : (used.get(n.phone_number) ?? null) })),
  };
}

export async function saveSetterLine(input: { number: string; name: string }) {
  const { verifyFirmSender, SETTER_LINE_SETTING } = await import("./firm-conversations.server");
  const setup = await setterLineSetup();
  const pick = setup.numbers.find((n) => n.number === input.number);
  if (!pick) throw new Error("That number isn't a Bold mobile in Twilio.");
  if (pick.inUse) throw new Error(`That number is already used as: ${pick.inUse}.`);
  // Points its texts and calls at the portal, so replies land in the firm's thread.
  await verifyFirmSender({ repair: true }, input.number);
  const admin = await db();
  must(
    await admin
      .from("legal_app_settings")
      .upsert({ key: SETTER_LINE_SETTING, value: { number: input.number, name: input.name.trim() } }, { onConflict: "key" }),
  );
  return setterLineSetup();
}

/** Buys a new Australian mobile in Twilio and makes it the setter line (admin, with a confirm in the UI). */
export async function buySetterLine(name: string) {
  const { buyAuMobileNumber } = await import("./phone-numbers.server");
  const bought = await buyAuMobileNumber(`Bold-SetterLine-${Date.now()}`);
  return saveSetterLine({ number: bought.number, name });
}

/**
 * Sends the real 5-minute enquiry email (same wording, sender and email path) to
 * one staff address, with "[Test]" on the subject. Admin only, from the Setter line card.
 */
export async function sendSetterTestEmail(to: string, firstName: string) {
  const { setterLine } = await import("./firm-conversations.server");
  const { HANDOVER_FROM, INTERNAL_ALERT_TO, sendFirmHandover } = await import("./email.server");
  const line = await setterLine();
  const link = bookingLink({ email: to });
  const mail = enquiryEmail({ firstName, firmName: null, senderName: line?.name ?? "", link });
  const result = await sendFirmHandover({
    from: HANDOVER_FROM,
    to: [to],
    replyTo: INTERNAL_ALERT_TO,
    subject: `[Test] ${mail.subject}`,
    text: mail.text,
    html: mail.html,
    idempotencyKey: `firm-setter-test/${randomUUID()}`,
  });
  return { ok: result.ok, error: result.error ?? null, receipt: result.receipt ?? null, from: HANDOVER_FROM, replyTo: INTERNAL_ALERT_TO };
}
