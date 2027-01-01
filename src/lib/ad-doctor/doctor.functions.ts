import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

import { addDays } from "@/legal/lib/reporting-period";
import { sydneyTodayISO } from "@/legal/lib/timezone";
const through = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (d) =>
      Number.isFinite(Date.parse(d)) &&
      addDays(d, 0) === d &&
      d <= sydneyTodayISO() &&
      d >= "2000-01-01",
  )
  .optional();
const duration = z.number().int().min(0).max(36525);
const business = z.enum(["hair", "legal", "partners"]);
const admin = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ context, next }) => {
    const { data, error } = await context.supabase.rpc("is_admin_user");
    if (error || data !== true)
      throw Error("Numbers requires administrator access.");
    return next();
  });
export const getLeaderboard = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(z.object({ business }))
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { loadFeed } = await import("./feeds.server");
    return loadFeed(data.business, true);
  });
// Optional Meta requests must never block CRM totals or the no-show review.
export const getBoardAssets = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(z.object({ business }))
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { inventory } = await import("./meta.server");
    const { attachPosters } = await import("./captured.server");
    const ads = [...(await inventory(data.business))].map(([id, info]) => ({
      id,
      ...info,
    }));
    attachPosters(data.business, ads);
    return ads;
  });
const metaId = z.string().regex(/^\d{1,30}$/);
export const getCovers = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({
      business,
      keys: z
        .array(
          z.object({
            video: metaId.optional(),
            hash: z
              .string()
              .regex(/^[a-f0-9]{32}$/i)
              .optional(),
          }),
        )
        .min(1)
        .max(100),
    }),
  )
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { covers } = await import("./meta.server");
    return covers(data.business, data.keys);
  });
export const getAdPreview = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({
      business,
      id: metaId,
      creative: metaId,
      video: metaId.optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { savedClip } = await import("./captured.server");
    return { src: savedClip(data.business, data) };
  });
export const getWatchStats = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(z.object({ business, days: duration, through }))
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { watchStats } = await import("./meta.server");
    return watchStats(data.business, data.days, data.through);
  });
export const getDoctorFeed = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(z.object({ business }))
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { loadFeed } = await import("./feeds.server");
    const feed = await loadFeed(data.business);
    const { snapshot } = await import("./reviews.server");
    try {
      await snapshot(feed, true);
    } catch {
      feed.reviewError = true;
    }
    return feed;
  });
export const getDoctorVideo = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({
      business,
      id: z.string().regex(/^\d{1,30}$/),
      expectedVideo: metaId.optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { source } = await import("./meta.server");
    return source(data.business, data.id, data.expectedVideo);
  });
export const reviewDoctorCall = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({
      business,
      id: z.guid(),
      lead: z.guid(),
      analyse: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { checkArea, call } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const result = await call(data);
    if (result.assessment) {
      const { saveCall } = await import("./reviews.server");
      await saveCall(data.business, data.id, result.assessment);
    }
    return result;
  });
export const askDoctor = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({
      business,
      id: z.string().min(1).max(500),
      days: duration,
      through,
      goal: z.enum(["auto", "volume", "margin", "retention"]),
      question: z.string().trim().min(1).max(2000),
      notes: z.array(z.string().max(2200)).max(12),
      script: z.boolean(),
      watch: z.boolean().optional(),
      scope: z.enum(["business", "ad"]).optional(),
      market: z.string().max(100).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { checkArea, advise } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    return advise(data);
  });
export const analyseDoctorVideo = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({
      business,
      mime: z.enum(["video/mp4", "video/webm", "video/quicktime"]),
      duration: z.number().positive().max(1800),
      content: z
        .string()
        .regex(/^[a-zA-Z0-9+/]+={0,2}$/)
        .max(17500000),
    }),
  )
  .handler(async ({ data, context }) => {
    const { checkArea, watch } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    return watch(data);
  });

import { approval } from "./approval";
export const inspectAd = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(z.object({ business, id: z.string().regex(/^\d{1,30}$/) }))
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { inspect } = await import("./meta.server");
    return inspect(data.business, data.id);
  });
export const approveAd = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(approval)
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { applyApproved } = await import("./meta.server");
    return applyApproved(data);
  });

export const voiceTake = createServerFn({ method: "POST" })
  .middleware([admin])
  .inputValidator(
    z.object({ business, copy: z.string().trim().min(1).max(1200) }),
  )
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const key = process.env.AD_DOCTOR_ELEVENLABS_KEY,
      voice = process.env.AD_DOCTOR_APPROVED_VOICE_ID;
    if (!key || !voice || !/^\w{5,64}$/.test(voice))
      throw Error("Your approved voice has not been configured.");
    const result = await fetch(
      "https://api.elevenlabs.io/v1/text-to-speech/" +
        voice +
        "?output_format=mp3_44100_128",
      {
        method: "POST",
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          text: data.copy,
          model_id: "eleven_multilingual_v2",
        }),
        signal: AbortSignal.timeout(65000),
      },
    );
    if (!result.ok || !result.headers.get("content-type")?.startsWith("audio/"))
      throw Error(
        "No audio was returned. Check the voice and provider balance.",
      );
    return (
      "data:audio/mpeg;base64," +
      Buffer.from(await result.arrayBuffer()).toString("base64")
    );
  });

import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
const privateVisits = createMiddleware({ type: "function" })
  .middleware([admin])
  .server(async ({ context, next }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { authorize } = await import("../sales-director/review.server");
    await authorize(
      context.userId,
      getRequest().headers.get("authorization")?.slice(7) ?? "",
    );
    return next();
  });
const visitsInput = z.object({
  business: z.enum(["hair", "legal"]),
  days: duration,
  through,
});
export const getMissedVisits = createServerFn({ method: "POST" })
  .middleware([privateVisits])
  .inputValidator(visitsInput)
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { visits } = await import("./attendance.server");
    return visits(data.business, data.days, data.through);
  });
export const reviewMissedVisits = createServerFn({ method: "POST" })
  .middleware([privateVisits])
  .inputValidator(visitsInput.extend({ ids: z.array(z.guid()).min(1).max(30) }))
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { askManager } = await import("./attendance.server");
    return askManager(data.business, data.days, data.ids, data.through);
  });

export const creativeData = createServerFn({ method: "POST" })
  .middleware([admin])
  .validator(
    z.object({
      business: z.enum(["legal", "hair"]),
      days: z.number().int().min(1).max(365),
    }),
  )
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { checkArea } = await import("./advisor.server");
    await checkArea(context.supabase, data.business);
    const { loadFeed } = await import("./feeds.server");
    const { retention, watchStats } = await import("./meta.server");
    const end = sydneyTodayISO();
    const [feed, video, curves] = await Promise.all([
      loadFeed(data.business),
      watchStats(data.business, data.days, end).catch(() => null),
      retention(data.business, data.days, end).catch(() => null),
    ]);
    if (end !== feed.today)
      throw Error("The day changed during the refresh. Reload your ads.");
    return { feed, video: video?.values ?? null, curves };
  });
