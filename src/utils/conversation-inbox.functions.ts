import { createServerFn } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const readConversationInbox = createServerFn({ method: "POST" })
  .middleware([attachSupabaseAuth, requireSupabaseAuth])
  .inputValidator(
    z.object({
      mine: z.boolean(),
      search: z.string().max(300),
      offset: z.number().int().nonnegative(),
      source: z.enum(["hair", "firm", "client"]).optional(),
      id: z.string().uuid().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { readInbox } = await import("./conversation-inbox.server");
    return readInbox(
      context.supabase,
      context.userId,
      String(context.claims.email ?? ""),
      data,
    );
  });
