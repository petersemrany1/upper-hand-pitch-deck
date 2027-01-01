import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GOALS_SETTING_KEY, isOwnerEmail, cleanGoals } from "./owner-dashboard";

const ownerOnly = (context: { claims?: unknown }) => {
  const email = (context.claims as Record<string, unknown> | undefined)?.email as string | undefined;
  if (!isOwnerEmail(email)) throw new Error("Forbidden");
};

/** Peter sets a month's shows goal from his page. 0 clears it. */
export const saveOwnerGoal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) =>
    z
      .object({
        business: z.enum(["hair", "legal"]),
        month: z.string().regex(/^\d{4}-\d{2}$/),
        shows: z.number().int().min(0).max(100000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    ownerOnly(context);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: row, error: readError } = await db
      .from("app_settings")
      .select("value")
      .eq("key", GOALS_SETTING_KEY)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const goals = cleanGoals(row?.value);
    if (data.shows > 0) goals[data.business][data.month] = data.shows;
    else delete goals[data.business][data.month];
    const { error } = await db
      .from("app_settings")
      .upsert(
        { key: GOALS_SETTING_KEY, value: goals, updated_at: new Date().toISOString() },
        { onConflict: "key" },
      );
    if (error) throw new Error(error.message);
    return { goals };
  });

export const getOwnerOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ business: z.enum(["hair", "legal"]) }))
  .handler(async ({ data, context }) => {
    ownerOnly(context);
    const { data: allowed, error } = await context.supabase.rpc(
      data.business === "legal" ? "legal_is_admin_user" : "is_admin_user",
    );
    if (error || allowed !== true) throw new Error("Forbidden");
    const { ownerReport } = await import("./owner-dashboard.server");
    return ownerReport(data.business);
  });

export const getOwnerPeriod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ business: z.enum(["hair", "legal"]), from: z.iso.date(), through: z.iso.date() }))
  .handler(async ({ data, context }) => {
    ownerOnly(context);
    const { data: allowed, error } = await context.supabase.rpc(
      data.business === "legal" ? "legal_is_admin_user" : "is_admin_user",
    );
    if (error || allowed !== true) throw new Error("Forbidden");
    const { ownerPeriod } = await import("./owner-dashboard.server");
    return ownerPeriod(data.business, { from: data.from, through: data.through });
  });
