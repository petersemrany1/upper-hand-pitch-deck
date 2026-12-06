import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
const scope = z.object({ app: z.string().uuid().optional() });
export const getWhatsAppDesk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: z.infer<typeof scope>) => scope.parse(v))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    return (await import("./firm-whatsapp.server")).waDashboard(data.app);
  });
const hours = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("now"),
    app: z.string().uuid(),
    id: z.string().uuid(),
  }),
  z.object({ action: z.literal("stop"), app: z.string().uuid() }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("hours"), opens: hours, closes: hours }),
]);
export const changeWhatsAppDesk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: z.infer<typeof input>) => input.parse(v))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    if (["pause", "resume", "hours"].includes(data.action)) {
      const a = await context.supabase.rpc("is_admin_user");
      if (a.error || a.data !== true)
        throw Error("Administrator access required");
    }
    if ("app" in data) {
      const a = await context.supabase
        .from("firm_applications")
        .select("id")
        .eq("id", data.app)
        .maybeSingle();
      if (a.error || !a.data) throw Error("Applicant unavailable");
    }
    if (data.action === "hours" && data.opens >= data.closes)
      throw Error("Closing time must be after opening time");
    await (
      await import("./firm-whatsapp.server")
    ).waAction(
      data.action,
      "app" in data ? data.app : undefined,
      "id" in data ? data.id : undefined,
      "opens" in data ? data.opens : undefined,
      "closes" in data ? data.closes : undefined,
    );
    return { ok: true };
  });
