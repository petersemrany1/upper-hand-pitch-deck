// Portal-owned (not from the Legal app). Firm Google Meet meetings: booking,
// calendar sync and the reminder texts. Server only.
import { randomUUID, createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PORTAL_ORIGIN } from "@/lib/legal-host";
import { sendMeetingEmails, type EmailStatus } from "./firm-meeting-email.server";
import { CRM_ZONES, SYDNEY } from "./firm-deal";
import {
  externalGuests,
  matchFirm,
  isConfirmation,
  firmMeetingText,
  planFirmMeetingReminders,
  RETIRED_REMINDER_KINDS,
  phoneCallLocation,
  reminderStillUseful,
  type FirmCallType,
  type FirmMeetingReminderKind,
} from "./firm-meetings";
import {
  cancelEvent,
  createMeetEvent,
  getConnection,
  listEvents,
  meetLink,
  patchEvent,
  type GoogleConnection,
  type GoogleEvent,
} from "./google-calendar.server";

export const MEDIA_BUCKET = "firm-meeting-media";
const VIDEO_SETTING = "firm_meeting_video";

export type FirmMeetingRow = {
  id: string;
  owner_user_id: string;
  application_id: string | null;
  google_event_id: string | null;
  source: "portal" | "google";
  title: string;
  starts_at: string;
  ends_at: string;
  zone: string;
  contact_name: string | null;
  contact_email: string | null;
  meet_url: string | null;
  /** Missing until the 20261214 migration runs: treat as "meet". */
  call_type?: FirmCallType | null;
  call_phone?: string | null;
  status: "scheduled" | "cancelled" | "completed";
  version: number;
  version_changed_at: string;
  page_token: string;
  video_url: string | null;
  page_views: number;
  video_plays: number;
  last_viewed_at: string | null;
  reminders_paused: boolean;
  confirmed_at: string | null;
  latest_reply: string | null;
  latest_reply_at: string | null;
  needs_call: boolean;
  outcome: "showed" | "no_show" | null;
  outcome_at: string | null;
  created_at: string;
  updated_at: string;
};
export type FirmReminderRow = {
  id: string;
  meeting_id: string;
  version: number;
  kind: FirmMeetingReminderKind;
  due_at: string;
  state: "pending" | "sending" | "sent" | "failed" | "skipped" | "cancelled";
  message_id: string | null;
  body: string | null;
  sent_at: string | null;
  error: string | null;
};

async function db(): Promise<SupabaseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export function meetingPageUrl(token: string) {
  return `${PORTAL_ORIGIN}/meet/${token}`;
}

// ---------- settings: the pre-meeting video ----------

export type MeetingVideo = { url: string; name?: string | null } | null;

export async function getDefaultVideo(): Promise<MeetingVideo> {
  const { data } = await (await db()).from("legal_app_settings").select("value").eq("key", VIDEO_SETTING).maybeSingle();
  const v = (data?.value ?? null) as MeetingVideo;
  return v && typeof v.url === "string" && v.url ? v : null;
}

export async function setDefaultVideo(video: MeetingVideo) {
  const admin = await db();
  if (!video) {
    must(await admin.from("legal_app_settings").delete().eq("key", VIDEO_SETTING));
    return;
  }
  must(await admin.from("legal_app_settings").upsert({ key: VIDEO_SETTING, value: video }, { onConflict: "key" }));
}

/** A signed upload slot so big videos go straight from the browser to storage. */
export async function createVideoUpload(fileName: string) {
  const admin = await db();
  const { data: buckets } = await admin.storage.listBuckets();
  if (!buckets?.some((b) => b.name === MEDIA_BUCKET)) {
    const { error } = await admin.storage.createBucket(MEDIA_BUCKET, { public: true });
    if (error && !/exists/i.test(error.message)) throw new Error(error.message);
  }
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(fileName)?.[1] ?? "mp4").toLowerCase();
  const path = `videos/${randomUUID()}.${ext}`;
  const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not prepare the upload");
  const publicUrl = admin.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
  return { bucket: MEDIA_BUCKET, path, token: data.token, publicUrl };
}

// ---------- reading ----------

export async function meetingsForApplication(applicationId: string) {
  const admin = await db();
  const meetings = must(
    await admin
      .from("legal_firm_meetings")
      .select("*")
      .eq("application_id", applicationId)
      .order("starts_at", { ascending: false })
      .limit(20),
  ) as FirmMeetingRow[];
  return withReminders(meetings);
}

export async function upcomingMeetings() {
  const admin = await db();
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const meetings = must(
    await admin
      .from("legal_firm_meetings")
      .select("*")
      .gte("starts_at", since)
      .order("starts_at")
      .limit(200),
  ) as FirmMeetingRow[];
  const apps = await applicationsById(meetings.map((m) => m.application_id).filter(Boolean) as string[]);
  const rows = await withReminders(meetings);
  return rows.map((m) => ({ ...m, firm: m.application_id ? apps.get(m.application_id) ?? null : null }));
}

async function withReminders(meetings: FirmMeetingRow[]) {
  if (!meetings.length) return [];
  const reminders = must(
    await (await db())
      .from("legal_firm_meeting_reminders")
      .select("*")
      .in("meeting_id", meetings.map((m) => m.id))
      .order("due_at"),
  ) as FirmReminderRow[];
  const emails = must(await (await db()).from("legal_firm_meeting_emails")
    .select("meeting_id,recipient,starts_at,state,sent_at")
    .in("meeting_id", meetings.map((m) => m.id))) as EmailStatus[];
  return meetings.map((m) => ({
    emails: emails.filter((e) => e.meeting_id === m.id && Date.parse(e.starts_at) === Date.parse(m.starts_at)),
    ...m,
    page_url: meetingPageUrl(m.page_token),
    reminders: reminders.filter((r) => r.meeting_id === m.id && r.version === m.version),
  }));
}

type AppLite = { id: string; firm_name: string | null; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; crm_meeting_zone: string | null; created_at: string };
async function applicationsById(ids: string[]) {
  const map = new Map<string, AppLite>();
  if (!ids.length) return map;
  const rows = must(
    await (await db())
      .from("legal_firm_applications")
      .select("id,firm_name,first_name,last_name,email,phone,crm_meeting_zone,created_at")
      .in("id", [...new Set(ids)]),
  ) as AppLite[];
  for (const r of rows) map.set(r.id, r);
  return map;
}

// ---------- booking from the portal ----------

export async function bookMeeting(input: {
  requestId?: string;
  userId: string;
  applicationId: string;
  title: string;
  startsAt: string;
  minutes: number;
  zone: string;
  email: string | null;
  extraEmails: string[];
  agenda: string;
  callType?: FirmCallType;
}) {
  const conn = await getConnection(input.userId);
  if (!conn) throw new Error("Connect your Google Calendar first (Meetings tab).");
  const apps = await applicationsById([input.applicationId]);
  const app = apps.get(input.applicationId);
  if (!app) throw new Error("Firm not found");
  const start = Date.parse(input.startsAt);
  if (!(start > Date.now())) throw new Error("Pick a time in the future.");
  const endsAt = new Date(start + input.minutes * 60_000).toISOString();
  const attendees = [...new Set([input.email, ...input.extraEmails].map((e) => e?.trim().toLowerCase()).filter(Boolean) as string[])];
  const contactName = [app.first_name, app.last_name].filter(Boolean).join(" ").trim() || null;
  if (!input.email?.trim()) throw new Error("Enter their email address to book the meeting.");
  const phoneCall = input.callType === "phone";
  const callPhone = app.phone?.trim() || null;
  if (phoneCall && !callPhone) throw new Error("Add their mobile number first, so you know where to call and the texts can go out.");
  const admin = await db();
  const seed = JSON.stringify([input.userId, app.id, input.requestId ?? randomUUID(), new Date(start).toISOString(), input.minutes, input.zone, input.title, attendees, input.agenda, phoneCall ? "phone" : "meet"]);
  const digest = (purpose: string) => createHash("sha256").update(purpose + seed).digest("hex").slice(0, 32);
  const hex = digest("event");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
  const token = digest("page");
  const existing = must(await admin.from("legal_firm_meetings").select("id").eq("owner_user_id", input.userId).eq("source", "portal").eq("google_event_id", id.replace(/-/g, "")).maybeSingle());
  if (existing) return (await withReminders([await loadMeeting(existing.id)]))[0];
  const host = await hostName(input.userId);
  const description = [
    input.agenda.trim(),
    // No intro video in the invite (Peter, 2026-12-17): Google adds the Meet link itself.
    phoneCall ? `${phoneCallLocation(host, callPhone)}.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const event = await createMeetEvent(conn, {
    title: input.title,
    startsAt: new Date(start).toISOString(),
    endsAt,
    zone: input.zone,
    attendees,
    description,
    requestId: id,
    ...(phoneCall ? { phoneLocation: phoneCallLocation(host, callPhone) } : {}),
  });
  const row = {
    id,
    owner_user_id: input.userId,
    application_id: app.id,
    google_event_id: event.id,
    source: "portal",
    title: input.title,
    starts_at: new Date(start).toISOString(),
    ends_at: endsAt,
    zone: input.zone,
    contact_name: contactName,
    contact_email: attendees[0],
    booking_email_guests: attendees,
    meet_url: phoneCall ? null : meetLink(event),
    page_token: token,
    // Only written for phone calls, so Meet bookings still work before the column exists.
    ...(phoneCall ? { call_type: "phone", call_phone: callPhone } : {}),
  };
  const { error } = await admin.from("legal_firm_meetings").upsert(row, { onConflict: "id", ignoreDuplicates: true });
  if (error?.code === "23505") {
    const recovered = must(await admin.from("legal_firm_meetings").update({ source: "portal", application_id: app.id, booking_email_guests: attendees, contact_email: attendees[0], contact_name: contactName, page_token: token })
      .eq("source", "google").eq("owner_user_id", input.userId).eq("google_event_id", event.id).select("id").maybeSingle());
    if (recovered) {
      await sendMeetingEmails(admin, recovered.id);
      return (await withReminders([await loadMeeting(recovered.id)]))[0];
    }
  }
  if (error) throw new Error("Google saved the invite. Retry this booking to finish saving its confirmation.");
  await Promise.allSettled([
    sendMeetingEmails(admin, id),
    (async () => {
      await syncCrmMeeting(app.id);
      await ensurePlan(id);
      await sendDueReminders({ meetingId: id });
    })(),
  ]).then((results) => {
    for (const r of results) if (r.status === "rejected") console.error("[firm-meetings] Booking follow-up deferred", (r.reason as Error)?.message);
  });
  return (await withReminders([await loadMeeting(id)]))[0];
}

async function loadMeeting(id: string) {
  const row = must(await (await db()).from("legal_firm_meetings").select("*").eq("id", id).maybeSingle()) as FirmMeetingRow | null;
  if (!row) throw new Error("Meeting not found");
  return row;
}

export async function rescheduleMeeting(input: { userId: string; meetingId: string; startsAt: string; minutes: number; zone: string }) {
  const m = await loadMeeting(input.meetingId);
  const start = Date.parse(input.startsAt);
  if (!(start > Date.now())) throw new Error("Pick a time in the future.");
  const endsAt = new Date(start + input.minutes * 60_000).toISOString();
  if (m.google_event_id) {
    const conn = await getConnection(m.owner_user_id);
    if (!conn) throw new Error("The calendar this meeting is in isn't connected any more.");
    await patchEvent(conn, m.google_event_id, {
      start: { dateTime: new Date(start).toISOString(), timeZone: input.zone },
      end: { dateTime: endsAt, timeZone: input.zone },
    });
  }
  await applyTimeChange(m, new Date(start).toISOString(), endsAt, input.zone);
  await sendDueReminders({ meetingId: m.id });
}

/** Did they turn up? Only once the meeting has started. Null clears it. */
export async function setMeetingOutcome(input: { meetingId: string; outcome: "showed" | "no_show" | null; userId: string }) {
  const m = await loadMeeting(input.meetingId);
  if (m.status === "cancelled") throw new Error("This meeting was cancelled.");
  if (Date.parse(m.starts_at) > Date.now() + 10 * 60_000) throw new Error("You can mark this once the meeting has started.");
  const patch: Record<string, unknown> = {
    outcome: input.outcome,
    outcome_at: input.outcome ? new Date().toISOString() : null,
    outcome_by: input.outcome ? input.userId : null,
    updated_at: new Date().toISOString(),
  };
  if (input.outcome) {
    patch.status = "completed";
    patch.needs_call = false;
  }
  must(await (await db()).from("legal_firm_meetings").update(patch).eq("id", m.id));
  if (input.outcome) await cancelOldReminders(m.id, null);
  if (m.application_id) await syncCrmMeeting(m.application_id);
}

export async function cancelMeeting(input: { meetingId: string; notifyGoogle: boolean }) {
  const m = await loadMeeting(input.meetingId);
  if (input.notifyGoogle && m.google_event_id) {
    const conn = await getConnection(m.owner_user_id);
    if (conn) await cancelEvent(conn, m.google_event_id);
  }
  await setStatus(m, "cancelled");
}

export async function updateMeetingOptions(input: { meetingId: string; paused?: boolean; videoUrl?: string | null; applicationId?: string | null; needsCall?: boolean; confirmed?: boolean }) {
  const m = await loadMeeting(input.meetingId);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.paused !== undefined) patch.reminders_paused = input.paused;
  if (input.videoUrl !== undefined) patch.video_url = input.videoUrl;
  if (input.needsCall !== undefined) patch.needs_call = input.needsCall;
  if (input.confirmed !== undefined) {
    patch.confirmed_at = input.confirmed ? new Date().toISOString() : null;
    if (input.confirmed) patch.needs_call = false;
  }
  if (input.applicationId !== undefined && input.applicationId !== m.application_id) {
    patch.application_id = input.applicationId;
    // Linking a firm starts the reminder clock now, so nothing is sent late.
    patch.version_changed_at = new Date().toISOString();
    patch.version = m.version + 1;
  }
  must(await (await db()).from("legal_firm_meetings").update(patch).eq("id", m.id));
  if (patch.version) await cancelOldReminders(m.id, m.version + 1);
  if (input.applicationId) await syncCrmMeeting(input.applicationId);
  if (m.application_id && input.applicationId !== undefined && input.applicationId !== m.application_id)
    await syncCrmMeeting(m.application_id);
  await ensurePlan(m.id);
}

async function applyTimeChange(m: FirmMeetingRow, startsAt: string, endsAt: string, zone: string, force = false) {
  const moved = force || Date.parse(startsAt) !== Date.parse(m.starts_at) || zone !== m.zone;
  const patch: Record<string, unknown> = { starts_at: startsAt, ends_at: endsAt, zone, updated_at: new Date().toISOString() };
  if (moved) {
    patch.version = m.version + 1;
    patch.version_changed_at = new Date().toISOString();
    patch.status = "scheduled";
  }
  must(await (await db()).from("legal_firm_meetings").update(patch).eq("id", m.id).eq("version", m.version));
  if (moved) await cancelOldReminders(m.id, m.version + 1);
  if (m.application_id) await syncCrmMeeting(m.application_id);
  await ensurePlan(m.id);
}

async function setStatus(m: FirmMeetingRow, status: FirmMeetingRow["status"]) {
  must(await (await db()).from("legal_firm_meetings").update({ status, updated_at: new Date().toISOString() }).eq("id", m.id));
  if (status !== "scheduled") await cancelOldReminders(m.id, null);
  if (m.application_id) await syncCrmMeeting(m.application_id);
}

/** Cancel pending reminders older than keepVersion, or all of them when null.
 *  (version is a Postgres integer: never pass Number.MAX_SAFE_INTEGER.) */
async function cancelOldReminders(meetingId: string, keepVersion: number | null) {
  let query = (await db())
    .from("legal_firm_meeting_reminders")
    .update({ state: "cancelled" })
    .eq("meeting_id", meetingId)
    .eq("state", "pending");
  if (keepVersion !== null) query = query.lt("version", keepVersion);
  must(await query);
}

/** Mirror the firm's next Google Meet into the CRM "Next meeting" card. */
async function syncCrmMeeting(applicationId: string) {
  const admin = await db();
  const rows = must(
    await admin
      .from("legal_firm_meetings")
      .select("starts_at,zone,status")
      .eq("application_id", applicationId)
      .in("status", ["scheduled", "completed"])
      .order("starts_at", { ascending: false })
      .limit(10),
  ) as Pick<FirmMeetingRow, "starts_at" | "zone" | "status">[];
  const upcoming = rows.filter((r) => r.status === "scheduled" && Date.parse(r.starts_at) > Date.now() - 2 * 3_600_000).at(-1);
  const pick = upcoming ?? rows[0];
  if (!pick) return;
  const zone = CRM_ZONES[pick.zone] ? pick.zone : SYDNEY;
  await admin
    .from("legal_firm_applications")
    .update({ crm_meeting_at: pick.starts_at, crm_meeting_zone: zone, crm_meeting_state: pick.status })
    .eq("id", applicationId);
  // A booked Google Meet is the closer call: a firm still at an earlier stage
  // moves to "Closer call booked" (Yazbeck Law stayed on "Setter call booked",
  // 2026-12-10). Later stages (proposal, signed, lost) are never moved back.
  if (upcoming) await moveToCloserCallBooked(applicationId);
}

/** Stages before the closer call; only these move to zoom_booked. */
export const BEFORE_CLOSER_CALL = ["new", "no_answer", "follow_up", "calendly_booked"] as const;

async function moveToCloserCallBooked(applicationId: string) {
  const admin = await db();
  const { data, error } = await admin
    .from("legal_firm_applications")
    .update({ stage: "zoom_booked" })
    .eq("id", applicationId)
    .in("stage", [...BEFORE_CLOSER_CALL])
    .select("id");
  if (error) { console.error("[firm-meetings] stage move failed", error.message); return; }
  if (!data?.length) return;
  const note = await admin.from("legal_firm_application_notes")
    .insert({ application_id: applicationId, body: "Moved to Closer call booked", kind: "system" });
  if (note.error) console.error("[firm-meetings] stage note failed", note.error.message);
}

// ---------- calendar sync ----------

function eventZone(event: GoogleEvent, fallback: string) {
  const tz = event.start?.timeZone;
  return tz && CRM_ZONES[tz] ? tz : fallback;
}

async function allFirms() {
  return must(
    await (await db())
      .from("legal_firm_applications")
      .select("id,firm_name,first_name,last_name,email,phone,crm_meeting_zone,created_at")
      .order("created_at", { ascending: false })
      .limit(5000),
  ) as AppLite[];
}

export async function syncCalendar(conn: GoogleConnection) {
  const admin = await db();
  const now = Date.now();
  // 60 days back so meetings already held show on the firm too; 60 days ahead.
  const events = await listEvents(conn, new Date(now - 60 * 86_400_000).toISOString(), new Date(now + 60 * 86_400_000).toISOString());
  const firms = await allFirms();
  const existing = must(
    await admin.from("legal_firm_meetings").select("*").eq("owner_user_id", conn.user_id).not("google_event_id", "is", null),
  ) as FirmMeetingRow[];
  const byEvent = new Map(existing.map((m) => [m.google_event_id, m]));
  let added = 0,
    changed = 0,
    cancelled = 0,
    removed = 0;
  for (const event of events) {
    const m = byEvent.get(event.id);
    if (event.status === "cancelled") {
      if (m && m.status === "scheduled") {
        await setStatus(m, "cancelled");
        cancelled++;
      }
      continue;
    }
    const startsAt = event.start?.dateTime;
    const endsAt = event.end?.dateTime;
    if (!startsAt || !endsAt) continue; // all-day events
    const link = meetLink(event);
    const guests = externalGuests(
      (event.attendees ?? []).filter((a) => a.email && !a.self).map((a) => ({ email: a.email!, name: a.displayName ?? null })),
      conn.google_email,
    );
    const firm = guests.length ? (matchFirm(event.summary ?? "", guests, firms) as AppLite | null) : null;
    if (!m) {
      // Only meetings with a firm in the CRM are tracked; internal and unrelated ones are ignored.
      if (!link || !firm) continue;
      const guest = guests.find((g) => g.email.toLowerCase() === firm.email?.toLowerCase()) ?? guests[0];
      const zone = firm.crm_meeting_zone && CRM_ZONES[firm.crm_meeting_zone] ? firm.crm_meeting_zone : eventZone(event, SYDNEY);
      const past = Date.parse(endsAt) < now;
      const { data, error } = await admin
        .from("legal_firm_meetings")
        .insert({
          owner_user_id: conn.user_id,
          application_id: firm.id,
          google_event_id: event.id,
          source: "google",
          title: (event.summary ?? "Google Meet").slice(0, 200) || "Google Meet",
          starts_at: new Date(startsAt).toISOString(),
          ends_at: new Date(endsAt).toISOString(),
          zone,
          contact_name: [firm.first_name, firm.last_name].filter(Boolean).join(" ") || guest.name || null,
          contact_email: guest.email.toLowerCase(),
          meet_url: link,
          status: past ? "completed" : "scheduled",
        })
        .select("id")
        .single();
      if (error) {
        if (error.code !== "23505") throw new Error(error.message);
        continue;
      }
      added++;
      await syncCrmMeeting(firm.id);
      if (!past) await ensurePlan(data.id as string);
      continue;
    }
    // Saved earlier without a firm (or the guest list changed): link it now, or drop it.
    if (!m.application_id) {
      if (firm) await updateMeetingOptions({ meetingId: m.id, applicationId: firm.id });
      else {
        must(await admin.from("legal_firm_meetings").delete().eq("id", m.id));
        removed++;
        continue;
      }
    }
    const patch: Record<string, unknown> = {};
    if ((event.summary ?? m.title) !== m.title) patch.title = (event.summary ?? m.title).slice(0, 200);
    if (link && link !== m.meet_url && m.call_type !== "phone") patch.meet_url = link;
    if (Object.keys(patch).length)
      must(await admin.from("legal_firm_meetings").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", m.id));
    if (Date.parse(startsAt) !== Date.parse(m.starts_at) || Date.parse(endsAt) !== Date.parse(m.ends_at) || m.status === "cancelled") {
      if (Date.parse(endsAt) > now) {
        // A meeting put back on after being cancelled gets a fresh reminder run.
        await applyTimeChange(m, new Date(startsAt).toISOString(), new Date(endsAt).toISOString(), m.zone, m.status === "cancelled");
        changed++;
      }
    }
  }
  // Anything still saved with no firm (from before this rule) is internal: remove it.
  const orphans = existing.filter((m) => !m.application_id && !events.some((e) => e.id === m.google_event_id));
  for (const o of orphans) {
    must(await admin.from("legal_firm_meetings").delete().eq("id", o.id));
    removed++;
  }
  // Meetings that have finished.
  must(
    await admin
      .from("legal_firm_meetings")
      .update({ status: "completed" })
      .eq("owner_user_id", conn.user_id)
      .eq("status", "scheduled")
      .lt("ends_at", new Date(now - 3_600_000).toISOString()),
  );
  must(
    await admin
      .from("legal_google_calendar_connections")
      .update({ last_sync_at: new Date().toISOString(), last_error: null })
      .eq("user_id", conn.user_id),
  );
  return { events: events.length, added, changed, cancelled, removed };
}

/** Per firm: the next booked Google Meet and the last one held (for the CRM cards). */
export async function meetingSummaryByFirm() {
  const rows = must(
    await (await db())
      .from("legal_firm_meetings")
      .select("application_id,starts_at,ends_at,zone,status,confirmed_at,needs_call,outcome")
      .not("application_id", "is", null)
      .neq("status", "cancelled")
      .gte("starts_at", new Date(Date.now() - 180 * 86_400_000).toISOString())
      .order("starts_at"),
  ) as Pick<FirmMeetingRow, "application_id" | "starts_at" | "ends_at" | "zone" | "status" | "confirmed_at" | "needs_call" | "outcome">[];
  const out: Record<
    string,
    { next?: { at: string; zone: string; confirmed: boolean; needsCall: boolean }; last?: { at: string; zone: string; outcome: "showed" | "no_show" | null } }
  > = {};
  const now = Date.now();
  for (const r of rows) {
    const s = (out[r.application_id!] ??= {});
    if (Date.parse(r.ends_at) > now && r.status === "scheduled") {
      if (!s.next) s.next = { at: r.starts_at, zone: r.zone, confirmed: !!r.confirmed_at, needsCall: r.needs_call };
    } else if (Date.parse(r.starts_at) <= now) s.last = { at: r.starts_at, zone: r.zone, outcome: r.outcome };
  }
  return out;
}

export async function syncAllCalendars() {
  const conns = must(await (await db()).from("legal_google_calendar_connections").select("*")) as GoogleConnection[];
  const results: Record<string, unknown> = {};
  for (const conn of conns) {
    try {
      results[conn.google_email] = await syncCalendar(conn);
    } catch (e) {
      results[conn.google_email] = { error: (e as Error).message };
      await (await db())
        .from("legal_google_calendar_connections")
        .update({ last_error: (e as Error).message.slice(0, 500) })
        .eq("user_id", conn.user_id);
    }
  }
  return results;
}

// ---------- reminders ----------

/**
 * Reads the firm's replies (they land in the firm's message thread). A YES marks
 * the meeting confirmed; anything else is flagged so someone calls them.
 */
export async function checkReplies() {
  const admin = await db();
  const meetings = must(
    await admin
      .from("legal_firm_meetings")
      .select("*")
      .eq("status", "scheduled")
      .not("application_id", "is", null)
      .gt("ends_at", new Date().toISOString()),
  ) as FirmMeetingRow[];
  let confirmed = 0,
    flagged = 0;
  for (const m of meetings) {
    const since = m.latest_reply_at && m.latest_reply_at > m.version_changed_at ? m.latest_reply_at : m.version_changed_at;
    const replies = must(
      await admin
        .from("legal_firm_application_messages")
        .select("body,created_at")
        .eq("application_id", m.application_id!)
        .eq("direction", "inbound")
        .gt("created_at", since)
        .order("created_at", { ascending: true })
        .limit(20),
    ) as { body: string; created_at: string }[];
    if (!replies.length) continue;
    const latest = replies[replies.length - 1];
    const yes = replies.find((r) => isConfirmation(r.body));
    const patch: Record<string, unknown> = { latest_reply: latest.body.slice(0, 500), latest_reply_at: latest.created_at };
    if (yes && !m.confirmed_at) {
      patch.confirmed_at = yes.created_at;
      confirmed++;
    }
    // Anything that isn't a plain YES (a question, "can we move it") needs a person.
    const other = replies.some((r) => !isConfirmation(r.body));
    patch.needs_call = other ? true : yes ? false : m.needs_call;
    if (other) flagged++;
    must(await admin.from("legal_firm_meetings").update(patch).eq("id", m.id));
  }
  return { confirmed, flagged };
}

export async function ensurePlan(meetingId: string) {
  const m = await loadMeeting(meetingId);
  if (m.status !== "scheduled" || !m.application_id) return;
  const plan = planFirmMeetingReminders({ startsAt: m.starts_at, zone: m.zone, bookedAt: m.version_changed_at });
  if (!plan.length) return;
  must(
    await (await db())
      .from("legal_firm_meeting_reminders")
      .upsert(
        plan.map((p) => ({ meeting_id: m.id, version: m.version, kind: p.kind, due_at: p.due_at })),
        { onConflict: "meeting_id,version,kind", ignoreDuplicates: true },
      ),
  );
}

async function hostName(userId: string) {
  const conn = await getConnection(userId).catch(() => null);
  return conn?.google_name || "Peter";
}

export async function sendDueReminders(filter: { meetingId?: string } = {}) {
  const admin = await db();
  let q = admin
    .from("legal_firm_meeting_reminders")
    .select("*")
    .eq("state", "pending")
    .lte("due_at", new Date().toISOString())
    .order("due_at")
    .limit(50);
  if (filter.meetingId) q = q.eq("meeting_id", filter.meetingId);
  const replies = await checkReplies().catch((e) => ({ error: (e as Error).message }));
  const due = must(await q) as FirmReminderRow[];
  // Closer-call texts come from the setter line under the setter's name (Peter,
  // 2026-12-17). Until it's set up they wait; stale ones are then skipped as usual.
  const { sendFirmText, setterLine } = await import("./firm-conversations.server");
  const line = due.length ? await setterLine() : null;
  let sent = 0,
    skipped = 0,
    failed = 0;
  for (const r of due) {
    if (!line) {
      await admin.from("legal_firm_meeting_reminders")
        .update({ due_at: new Date(Date.now() + 2 * 60_000).toISOString(), error: "Waiting: setter line not set up" })
        .eq("id", r.id).eq("state", "pending");
      skipped++;
      continue;
    }
    const claimed = must(await admin.rpc("legal_claim_firm_meeting_reminder", { p_id: r.id }));
    if (claimed !== true) continue;
    const finish = (patch: Partial<FirmReminderRow>) =>
      admin.from("legal_firm_meeting_reminders").update(patch).eq("id", r.id);
    try {
      const m = await loadMeeting(r.meeting_id);
      const now = Date.now();
      const reason =
        RETIRED_REMINDER_KINDS.includes(r.kind)
          ? "No longer sent (3 reminders only)"
          : m.status !== "scheduled"
          ? "Meeting is not scheduled"
          : m.version !== r.version
            ? "Meeting time changed"
            : m.reminders_paused
              ? "Reminders paused"
              : !m.application_id
                ? "No firm linked"
                : !reminderStillUseful(r.kind, r.due_at, m.starts_at, now)
                  ? "Too late to send"
                  : r.kind === "nudge" && (m.confirmed_at || (m.latest_reply_at && m.latest_reply_at > m.version_changed_at))
                    ? "They already replied"
                    : null;
      if (reason) {
        await finish({ state: r.version === m.version && m.status === "scheduled" ? "skipped" : "cancelled", error: reason });
        skipped++;
        continue;
      }
      const body = firmMeetingText(r.kind, {
        contactName: m.contact_name,
        senderName: line.name,
        startsAt: m.starts_at,
        zone: m.zone,
        pageUrl: meetingPageUrl(m.page_token),
        meetUrl: m.meet_url,
        now,
        callType: m.call_type === "phone" ? "phone" : "meet",
      });
      const messageId = randomUUID();
      const result = (await sendFirmText({ applicationId: m.application_id!, id: messageId, body, userId: m.owner_user_id, channel: "setter" })) as {
        status?: string;
        rejectionReason?: string;
      };
      if (result.status === "rejected" || result.status === "failed") {
        await finish({ state: "failed", body, error: result.rejectionReason ?? "Text failed" });
        failed++;
      } else {
        await finish({ state: "sent", body, message_id: messageId, sent_at: new Date().toISOString() });
        // No YES by the afternoon before: flag it so someone rings them.
        if (r.kind === "nudge") await admin.from("legal_firm_meetings").update({ needs_call: true }).eq("id", m.id);
        sent++;
      }
    } catch (e) {
      // Unknown outcome: never resend automatically.
      await finish({ state: "failed", error: (e as Error).message.slice(0, 500) });
      failed++;
    }
  }
  return { due: due.length, sent, skipped, failed, replies };
}

// ---------- the page the firm opens ----------

export async function meetingPage(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  const admin = await db();
  const m = must(await admin.from("legal_firm_meetings").select("*").eq("page_token", token).maybeSingle()) as FirmMeetingRow | null;
  if (!m) return null;
  const app = m.application_id ? (await applicationsById([m.application_id])).get(m.application_id) : undefined;
  const video = m.video_url ? { url: m.video_url } : await getDefaultVideo();
  return {
    title: m.title,
    status: m.status,
    startsAt: m.starts_at,
    endsAt: m.ends_at,
    zone: m.zone,
    meetUrl: m.call_type === "phone" ? null : m.meet_url,
    callType: (m.call_type === "phone" ? "phone" : "meet") as FirmCallType,
    callPhone: m.call_type === "phone" ? m.call_phone ?? null : null,
    firmName: app?.firm_name ?? null,
    contactName: m.contact_name,
    host: await hostName(m.owner_user_id),
    videoUrl: video?.url ?? null,
  };
}

export async function recordPageEvent(token: string, kind: "view" | "play") {
  if (!/^[0-9a-f]{32}$/.test(token)) return;
  const admin = await db();
  const m = must(await admin.from("legal_firm_meetings").select("id,page_views,video_plays").eq("page_token", token).maybeSingle()) as
    | Pick<FirmMeetingRow, "id" | "page_views" | "video_plays">
    | null;
  if (!m) return;
  await admin
    .from("legal_firm_meetings")
    .update(
      kind === "view"
        ? { page_views: m.page_views + 1, last_viewed_at: new Date().toISOString() }
        : { video_plays: m.video_plays + 1 },
    )
    .eq("id", m.id);
}
