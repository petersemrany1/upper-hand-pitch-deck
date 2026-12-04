import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d, "Invalid date");
const range = z.object({ from: day.nullable(), to: day.nullable(), refresh: z.boolean().optional() }).refine(r => (!r.from && !r.to) || (!!r.from && !!r.to && r.from <= r.to), "Choose both dates in order");
async function admin(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc("legal_is_admin_user" as never);
  if (error || data !== true) throw new Error("Admins only");
}
export const getFirmAdReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(range).handler(async ({ data, context }) => {
  await admin(context.supabase);
  const { loadFirmAds } = await import("./firm-ads.server");
  return loadFirmAds({ from: data.from, to: data.to }, data.refresh);
});
export const getFirmLeadAlertStatus = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await admin(context.supabase);
  const { firmLeadAlertStatus } = await import("@/legal/lib/firm-lead-alert.server");
  return firmLeadAlertStatus();
});
export const testFirmLeadAlert = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await admin(context.supabase);
  const { sendFirmLeadAlertTest } = await import("@/legal/lib/firm-lead-alert.server");
  return sendFirmLeadAlertTest();
});
