import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canReview } from "./sales-director/evidence";
import { addDays } from "./reporting-period";
import { sydneyTodayISO } from "@/legal/lib/timezone";

const owner = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ context, next }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    if (!canReview(context.userId, "admin"))
      throw Error("Owner access required");
    const { data, error } = await context.supabase.rpc("is_admin_user");
    if (error || data !== true) throw Error("Admin access required");
    return next();
  });
const date = z.iso
  .date()
  .refine((d) => d >= "2000-01-01" && d <= sydneyTodayISO());
const business = z.enum(["hair", "legal"]);
export const getCityCosts = createServerFn({ method: "POST" })
  .middleware([owner])
  .inputValidator(
    z
      .object({
        business,
        from: date.optional(),
        to: date,
        basis: z.enum(["work", "leads"]),
      })
      .refine((s) => !s.from || s.from <= s.to),
  )
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./ad-doctor/advisor.server");
    await checkArea(context.supabase, "legal");
    const { readCityReport } = await import("./city-costs.server");
    return readCityReport(data.business, data.from, data.to, data.basis);
  });

const decimal = z
  .number()
  .finite()
  .min(0)
  .max(336)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001);
export const recordReportPay = createServerFn({ method: "POST" })
  .middleware([owner])
  .inputValidator(
    z
      .object({
        business,
        rep: z.enum(["Nina", "Bec"]),
        period_from: date,
        period_to: date,
        sales_hours: decimal,
        training_hours: decimal,
        hourly_cents: z.number().int().positive().max(100000),
        booking_count: z.number().int().min(0).max(10000),
        bonus_cents: z.number().int().min(0).max(100000000),
      })
      .strict()
      .refine(
        (r) =>
          r.period_from <= r.period_to &&
          addDays(r.period_from, 13) >= r.period_to &&
          (r.booking_count > 0 || r.bonus_cents === 0),
      ),
  )
  .handler(async ({ data, context }) => {
    const { checkArea } = await import("./ad-doctor/advisor.server");
    await checkArea(context.supabase, "legal");
    const { recordPay } = await import("./city-costs.server");
    return recordPay(data);
  });
