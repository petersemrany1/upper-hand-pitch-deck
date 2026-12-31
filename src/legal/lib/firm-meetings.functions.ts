// Portal-owned (not from the Legal app). Staff-facing calls for firm Google Meet
// meetings. Everyone here needs Firm Pipeline access.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { portalTimestamp } from "@/lib/portal-datetime";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
import { CRM_ZONES } from "./firm-deal";

const zone = z.string().refine((z) => !!CRM_ZONES[z], "Pick a time zone");
const uuid = z.guid();
const videoUrl = z
  .string()
  .trim()
  .max(1000)
  .url()
  .refine((u) => u.startsWith("https://"), "Use an https link");

export const getMeetingSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const [{ getConnection, googleConfigured }, { getDefaultVideo }] = await Promise.all([
      import("./google-calendar.server"),
      import("./firm-meetings.server"),
    ]);
    const conn = await getConnection(context.userId);
    return {
      googleReady: googleConfigured(),
      connection: conn
        ? { email: conn.google_email, name: conn.google_name, lastSyncAt: (conn as { last_sync_at?: string }).last_sync_at ?? null, lastError: (conn as { last_error?: string }).last_error ?? null }
        : null,
      video: await getDefaultVideo(),
    };
  });

export const startGoogleConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { returnTo: string }) => z.object({ returnTo: z.string().max(500) }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { consentUrl } = await import("./google-calendar.server");
    return { url: consentUrl(context.userId, data.returnTo) };
  });

export const disconnectGoogle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient)
      .from("legal_google_calendar_connections")
      .delete()
      .eq("user_id", context.userId);
    return { ok: true };
  });

export const syncMyCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const [{ getConnection }, { syncCalendar, sendDueReminders }] = await Promise.all([
      import("./google-calendar.server"),
      import("./firm-meetings.server"),
    ]);
    const conn = await getConnection(context.userId);
    if (!conn) throw new Error("Connect your Google Calendar first.");
    const result = await syncCalendar(conn);
    await sendDueReminders();
    return result;
  });

export const listUpcomingMeetings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { upcomingMeetings } = await import("./firm-meetings.server");
    return upcomingMeetings();
  });

export const listFirmMeetings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { applicationId: string }) => z.object({ applicationId: uuid }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { meetingsForApplication } = await import("./firm-meetings.server");
    return meetingsForApplication(data.applicationId);
  });

export const bookFirmMeeting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { requestId?: string; applicationId: string; title: string; startsAt: string; minutes: number; zone: string; email: string | null; extraEmails: string[]; agenda: string; callType?: "meet" | "phone" }) =>
      z
        .object({
          requestId: uuid.optional(),
          applicationId: uuid,
          title: z.string().trim().min(1).max(200),
          startsAt: portalTimestamp,
          minutes: z.number().int().min(10).max(180),
          zone,
          email: z.string().trim().email("Enter their email address to book the meeting."),
          extraEmails: z.array(z.string().trim().email()).max(10),
          agenda: z.string().max(2000),
          callType: z.enum(["meet", "phone"]).default("meet"),
        })
        .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { bookMeeting } = await import("./firm-meetings.server");
    return bookMeeting({ ...data, userId: context.userId });
  });

export const rescheduleFirmMeeting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { meetingId: string; startsAt: string; minutes: number; zone: string }) =>
    z.object({ meetingId: uuid, startsAt: portalTimestamp, minutes: z.number().int().min(10).max(180), zone }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { rescheduleMeeting } = await import("./firm-meetings.server");
    await rescheduleMeeting({ ...data, userId: context.userId });
    return { ok: true };
  });

export const cancelFirmMeeting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { meetingId: string; notifyGoogle: boolean }) => z.object({ meetingId: uuid, notifyGoogle: z.boolean() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { cancelMeeting } = await import("./firm-meetings.server");
    await cancelMeeting(data);
    return { ok: true };
  });

export const updateFirmMeeting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { meetingId: string; paused?: boolean; videoUrl?: string | null; applicationId?: string | null; needsCall?: boolean; confirmed?: boolean }) =>
    z
      .object({
        meetingId: uuid,
        paused: z.boolean().optional(),
        videoUrl: videoUrl.nullable().optional(),
        applicationId: uuid.nullable().optional(),
        needsCall: z.boolean().optional(),
        confirmed: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { updateMeetingOptions } = await import("./firm-meetings.server");
    await updateMeetingOptions(data);
    return { ok: true };
  });

export const prepareVideoUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { fileName: string }) => z.object({ fileName: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { createVideoUpload } = await import("./firm-meetings.server");
    return createVideoUpload(data.fileName);
  });

export const saveDefaultVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { url: string | null; name?: string | null }) =>
    z.object({ url: videoUrl.nullable(), name: z.string().max(200).nullable().optional() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { setDefaultVideo } = await import("./firm-meetings.server");
    await setDefaultVideo(data.url ? { url: data.url, name: data.name ?? null } : null);
    return { ok: true };
  });

export const searchFirmsForMeeting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { query: string }) => z.object({ query: z.string().trim().min(2).max(100) }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const q = data.query.replace(/[%,()]/g, " ");
    const { data: rows, error } = await (supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient)
      .from("legal_firm_applications")
      .select("id,firm_name,first_name,last_name,email,phone")
      .or(`firm_name.ilike.%${q}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%`)
      .order("created_at", { ascending: false })
      .limit(10);
    if (error) throw new Error(error.message);
    return rows as { id: string; firm_name: string | null; first_name: string | null; last_name: string | null; email: string | null; phone: string | null }[];
  });

export const getFirmMeetingSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { meetingSummaryByFirm } = await import("./firm-meetings.server");
    return meetingSummaryByFirm();
  });

export const setFirmMeetingOutcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { meetingId: string; outcome: "showed" | "no_show" | null }) =>
    z.object({ meetingId: uuid, outcome: z.enum(["showed", "no_show"]).nullable() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { setMeetingOutcome } = await import("./firm-meetings.server");
    await setMeetingOutcome({ ...data, userId: context.userId });
    return { ok: true };
  });

/** The Calendly setter-call texts for one firm (5-minute booking message + reminders). */
export const listSetterTexts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { applicationId: string }) => z.object({ applicationId: uuid }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { setterTextsFor } = await import("./firm-setter-texts.server");
    return setterTextsFor(data.applicationId);
  });

async function assertAdmin(db: import("@supabase/supabase-js").SupabaseClient) {
  const { data, error } = await db.rpc("is_admin_user");
  if (error || data !== true) throw new Error("Admins only");
}

/** The setter line: the number + name the automatic setter-call texts come from. */
export const getSetterLineSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    const { setterLineSetup } = await import("./firm-setter-texts.server");
    return setterLineSetup();
  });

export const setSetterLine = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { number: string; name: string }) =>
    z.object({ number: z.string().regex(/^\+614\d{8}$/), name: z.string().trim().min(2).max(30) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    await assertAdmin(context.supabase as unknown as import("@supabase/supabase-js").SupabaseClient);
    const { saveSetterLine } = await import("./firm-setter-texts.server");
    return saveSetterLine(data);
  });

export const buyNewSetterLine = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { name: string }) => z.object({ name: z.string().trim().min(2).max(30) }).parse(d))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    await assertAdmin(context.supabase as unknown as import("@supabase/supabase-js").SupabaseClient);
    const { buySetterLine } = await import("./firm-setter-texts.server");
    return buySetterLine(data.name);
  });

export const sendSetterTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { to: string; firstName: string }) =>
    z.object({ to: z.string().trim().email(), firstName: z.string().trim().min(1).max(40) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    await assertAdmin(context.supabase as unknown as import("@supabase/supabase-js").SupabaseClient);
    const { sendSetterTestEmail } = await import("./firm-setter-texts.server");
    return sendSetterTestEmail(data.to, data.firstName);
  });
