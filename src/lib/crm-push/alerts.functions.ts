import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("status"),
    endpoint: z.string().max(4096).optional(),
  }),
  z.object({ action: z.literal("test"), endpoint: z.string().url().max(4096) }),
  z.object({
    action: z.literal("change"),
    enabled: z.boolean(),
    endpoint: z.string().url().max(4096),
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth_key: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
]);
export const manageCrmCallAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof requestSchema>) =>
    requestSchema.parse(input),
  )
  .handler(async ({ context, data }) => {
    const sessionId = z.guid().parse(context.claims.session_id);
    const api = await import("./alerts.server");
    await api.requireCallAlertStaff(context.userId);
    if (data.action === "status")
      return api.phoneAlertSettings(context.userId, sessionId, data.endpoint);
    if (data.action === "test") {
      await api.testPhoneAlert(context.userId, sessionId, data.endpoint);
    } else {
      await api.changePhoneAlerts(
        context.userId,
        sessionId,
        {
          endpoint: data.endpoint,
          p256dh: data.p256dh,
          auth_key: data.auth_key,
        },
        data.enabled,
      );
    }
    return { enabled: data.action === "test" || data.enabled, key: "" };
  });

export const manageReplyAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof requestSchema>) =>
    requestSchema.parse(input),
  )
  .handler(async ({ context, data }) => {
    const { attendanceActor } = await import("../attendance/desk.server");
    await attendanceActor(context);
    const sessionId = z.guid().parse(context.claims.session_id);
    const api = await import("./alerts.server");
    if (data.action === "status")
      return api.phoneAlertSettings(
        context.userId,
        sessionId,
        data.endpoint,
        "attendance",
      );
    if (data.action === "test") {
      await api.testPhoneAlert(
        context.userId,
        sessionId,
        data.endpoint,
        "attendance",
      );
    } else {
      const { endpoint, p256dh, auth_key } = data;
      await api.changePhoneAlerts(
        context.userId,
        sessionId,
        { endpoint, p256dh, auth_key },
        data.enabled,
        "attendance",
      );
    }
    return { enabled: data.action === "test" || data.enabled, key: "" };
  });
