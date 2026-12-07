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
    return (await import("./firm-whatsapp.server")).waDashboard(
      data.app,
      context.userId,
    );
  });
const estimateInput = z.object({ seconds: z.number().min(1 / 30).max(600) });
export const estimateNameEdit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: z.infer<typeof estimateInput>) => estimateInput.parse(v))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    return (await import("./firm-name-quote.server")).estimateNameEditForPeter(context.userId, data.seconds);
  });
const hours = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const input = z.discriminatedUnion("action", [
  z.object({action:z.literal("refresh-templates")}),
  z.object({action:z.literal("private-test"), id:z.string().uuid(), key:z.string().regex(/^[a-f0-9]{64}$/), stop:z.boolean()}),
  z.object({
    action: z.literal("approve"),
    key: z.string().regex(/^[a-f0-9]{64}$/),
    permission: z.string().trim().min(1).max(400),
    app: z.string().uuid(),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("state"),
    app: z.string().uuid(),
    state: z.enum(["ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"]),
  }),
  z.object({ action: z.literal("stop"), app: z.string().uuid() }),
  z.object({
    action: z.literal("send-video"),
    app: z.string().uuid(),
    variant: z.enum(["business", "after_hours", "booked"]),
  }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("hours"), opens: hours, closes: hours }),
]);
export const changeWhatsAppDesk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: z.infer<typeof input>) => input.parse(v))
  .handler(async ({ context, data }) => {
    await assertFirmPipelineAccess(context.supabase);
    if (["pause", "resume", "hours", "refresh-templates"].includes(data.action)) {
      const a = await context.supabase.rpc("is_admin_user");
      if (a.error || a.data !== true)
        throw Error("Administrator access required");
    }
    if(data.action==="refresh-templates") {
      await (await import("./firm-whatsapp.server")).refreshWatchTemplates();
      return {ok:true};
    }
    if ("app" in data) {
      const a = await context.supabase
        .from("firm_applications")
        .select("id")
        .eq("id", data.app)
        .maybeSingle();
      if (a.error || !a.data) throw Error("Applicant unavailable");
    }
    if (data.action === "private-test") {
      await (await import("./firm-whatsapp.server")).decidePrivateTest(context.userId,data.id,data.key,data.stop);
      return {ok:true};
    }
    if (data.action === "approve") {
      await (
        await import("./firm-whatsapp.server")
      ).approveOutreach(
        data.app,
        data.id,
        data.key,
        context.userId,
        data.permission,
      );
      return { ok: true };
    }
    if (data.action === "send-video") {
      return (await import("./firm-whatsapp.server")).sendWhatsAppVideoNow(
        data.app,
        data.variant,
        context.userId,
      );
    }
    if (data.action === "state") {
      await (
        await import("./firm-whatsapp.server")
      ).setFirmState(data.app, data.state);
      return { ok: true };
    }
    if (data.action === "hours" && data.opens >= data.closes)
      throw Error("Closing time must be after opening time");
    await (
      await import("./firm-whatsapp.server")
    ).waAction(
      data.action,
      "app" in data ? data.app : undefined,
      "opens" in data ? data.opens : undefined,
      "closes" in data ? data.closes : undefined,
    );
    return { ok: true };
  });
