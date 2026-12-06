import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";

const id = z.string().uuid();
const app = z.object({ applicationId: id });
const version = app.extend({ revision: z.number().int().nonnegative() });
async function access(db: SupabaseClient, applicationId: string) {
  await assertFirmPipelineAccess(db as never);
  const { data, error } = await db
    .from("firm_applications")
    .select("id")
    .eq("id", applicationId)
    .maybeSingle();
  if (error || !data) throw new Error("This applicant is unavailable.");
}
export const listFirmVideoReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    return (await import("./firm-videos.server")).listVideoQueue();
  });
export const getFirmVideoReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof app>) => app.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    return (await import("./firm-videos.server")).videoDetails(data.applicationId);
  });
const change = version.extend({
  action: z.enum(["delivery", "handled", "approve", "redo", "reuse"]),
  clipId: id.optional(),
  value: z.string().max(300).optional(),
  reusable: z.boolean().optional(),
});
export const editFirmVideoReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof change>) => change.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    if (data.action === "approve" || data.action === "redo") {
      const admin = await context.supabase.rpc("is_admin_user");
      if (admin.error || admin.data !== true)
        throw new Error("An administrator needs to review this greeting.");
    }
    await (await import("./firm-videos.server")).saveVideoEdit(data, context.userId);
    return { ok: true };
  });
export const openFirmVideoUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof version>) => version.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    return (await import("./firm-videos.server")).videoUploadSlot(
      data.applicationId,
      data.revision,
    );
  });
const upload = version.extend({
  clipId: id,
  firstName: z.string().trim().min(1).max(120),
  template: z.enum(["benefits-v1", "walkthrough-v1"]),
  value: z.string().trim().max(120),
});
export const attachFirmVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof upload>) => upload.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    await (
      await import("./firm-videos.server")
    ).finishVideoUpload({ ...data, action: "attach" }, context.userId);
    return { ok: true };
  });
export const checkFirmVideoReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof version>) => version.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    return (await import("./firm-videos.server")).verifyWalkthrough(
      data.applicationId,
      data.revision,
      context.userId,
    );
  });

async function voiceAdmin(db: SupabaseClient) {
  await assertFirmPipelineAccess(db as never);
  const admin = await db.rpc("is_admin_user");
  if (admin.error || admin.data !== true)
    throw new Error("Voice checks require administrator access.");
}
export const getVoiceChecks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFirmPipelineAccess(context.supabase);
    return (await import("./firm-videos.server")).listVoiceChecks();
  });
export const startVoiceCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await voiceAdmin(context.supabase as SupabaseClient);
    return (await import("./firm-videos.server")).openVoiceCheckUpload(context.userId);
  });
const voiceFile = z.object({ id, title: z.string().trim().min(1).max(100) });
export const finishVoiceCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof voiceFile>) => voiceFile.parse(d))
  .handler(async ({ context, data }) => {
    await voiceAdmin(context.supabase as SupabaseClient);
    await (
      await import("./firm-videos.server")
    ).attachVoiceCheck(data.id, data.title, context.userId);
    return { ok: true };
  });
const decision = z.object({ id, decision: z.enum(["approved", "keep_testing"]) });
export const reviewVoiceCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof decision>) => decision.parse(d))
  .handler(async ({ context, data }) => {
    await voiceAdmin(context.supabase as SupabaseClient);
    await (
      await import("./firm-videos.server")
    ).decideVoiceCheck(data.id, data.decision, context.userId);
    return { ok: true };
  });
export const getFinalVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof app>) => app.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    return (await import("./firm-final-video.server")).finalDetails(
      data.applicationId,
      context.userId,
    );
  });
export const checkPrivateSyncOpening = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof app>) => app.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    return (await import("./firm-final-video.server")).privateSyncOpening(data.applicationId, context.userId);
  });
export const openFinalUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof app>) => app.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    return (await import("./firm-final-video.server")).finalUploadSlot(data.applicationId);
  });
const finalUpload = app.extend({ video: id, asset: id, heardName: z.string().trim().min(1).max(120) });
export const attachFinalVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof finalUpload>) => finalUpload.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    await (
      await import("./firm-final-video.server")
    ).finishFinal(data.applicationId, data.video, data.asset, data.heardName);
    return { ok: true };
  });
const opening = app.extend({ video: id, heardName: z.string().trim().min(1).max(120) });
export const confirmFinalOpening = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof opening>) => opening.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    await (await import("./firm-final-video.server")).approveFinalOpening(
      data.applicationId, data.video, context.userId, data.heardName,
    );
    return { ok: true };
  });
const decide = app.extend({
  video: id,
  approve: z.boolean(),
  notes: z.string().max(600),
  wa: z.boolean(),
  sms: z.boolean(),
});
export const decideFinalVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.infer<typeof decide>) => decide.parse(d))
  .handler(async ({ context, data }) => {
    await access(context.supabase as SupabaseClient, data.applicationId);
    await (
      await import("./firm-final-video.server")
    ).decideFinal(
      data.applicationId,
      data.video,
      context.userId,
      data.approve,
      data.notes,
      data.wa,
      data.sms,
    );
    return { ok: true };
  });
