import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
import { watchAsset } from "./firm-watch";

const input = z.object({
  app: z.string().uuid(),
  path: z.string().max(160).optional(),
});
export const firmWatchInfo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: z.infer<typeof input>) => input.parse(v))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    const a = await context.supabase
      .from("firm_applications")
      .select("id")
      .eq("id", data.app)
      .maybeSingle();
    if (a.error || !a.data) throw new Error("Firm unavailable.");
    const { watchLink, watchActivity } = await import("./firm-watch.server");
    if (data.path && !watchAsset(data.path))
      throw new Error("Unknown walkthrough.");
    const url = data.path ? await watchLink(data.app, data.path) : null;
    return { url, rows: await watchActivity(data.app) };
  });
