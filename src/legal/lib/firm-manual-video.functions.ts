import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
const base = z.object({ app: z.string().uuid() });
const master = z.enum(["walkthrough", "benefits"]);
const ticket = z.string().min(20).max(16000);
const action = z.discriminatedUnion("action", [
  base.extend({ action: z.literal("info") }),
  base.extend({ action: z.literal("source"), master }),
  base.extend({ action: z.literal("save-render"), ticket }),
  base.extend({ action: z.literal("message"), clip: z.string().uuid() }),
  base.extend({ action: z.literal("upload"), clip: z.string().uuid() }),
  base.extend({ action: z.literal("save"), clip: z.string().uuid() }),
  base.extend({
    action: z.literal("start"),
    approvedVoice: z.string().max(4096).optional(),
    master,
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[\p{L}\p{M}][\p{L}\p{M} ’'.-]*$/u),
    pronunciation: z
      .string()
      .trim()
      .max(100)
      .regex(/^[\p{L}\p{M} ’'.-]*$/u),
    attempt: z.string().uuid(),
  }),
  base.extend({
    action: z.literal("redo"),
    ticket,
    attempt: z.string().uuid(),
  }),
  base.extend({ action: z.literal("poll"), ticket }),
  base.extend({
    action: z.literal("generate"),
    ticket,
    price: z.number().nonnegative(),
    soundsLikeMe: z.literal(true).optional(),
    confirmedName: z.string().max(80).optional(),
  }),
]);
export type ManualAction = z.infer<typeof action>;
export const manualFirmVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: ManualAction) => action.parse(value))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const app = await context.supabase
      .from("firm_applications")
      .select("id")
      .eq("id", data.app)
      .maybeSingle();
    if (app.error || !app.data) throw Error("This firm is unavailable.");
    return (await import("./firm-manual-video.server")).manualVideo(
      context.userId,
      data,
    );
  });
