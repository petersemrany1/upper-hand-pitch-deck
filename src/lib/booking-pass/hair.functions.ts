import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { passRequest } from "./request";

export const hairPassFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(passRequest)
  .handler(async ({ context, data }) => {
    const { assertExistingBookingAccess } =
      await import("@/utils/booking-access.server");
    const { supabaseAdmin } =
      await import("@/integrations/supabase/client.server");
    const actor = await assertExistingBookingAccess(
      context.supabase,
      supabaseAdmin,
      data.leadId,
    );
    const { passAction } = await import("./actions.server");
    return passAction(
      "hair",
      context.userId,
      data,
      context.supabase,
      actor.role === "admin",
    );
  });
