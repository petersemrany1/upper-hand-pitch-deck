// Checks Calendly's public booking page for open Discovery Call times and
// emails Peter (once per Sydney day) when fewer than 4 are left.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CALENDLY_EVENT_SLUG,
  CALENDLY_PROFILE,
  buildLowTimesEmail,
  isLow,
  openTimes,
  sydneyDate,
} from "./calendly-low-times";

const SETTING_KEY = "calendly_low_times_alert";

async function fetchJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Calendly ${res.status}`);
  return res.json();
}

/** Open future start times on the public Discovery Call page (next 21 days). */
export async function fetchOpenDiscoveryTimes(now = new Date()): Promise<string[]> {
  const lookup = await fetchJson(
    `https://calendly.com/api/booking/event_types/lookup?event_type_slug=${CALENDLY_EVENT_SLUG}&profile_slug=${CALENDLY_PROFILE}`,
  );
  const uuid = lookup?.uuid;
  if (typeof uuid !== "string") throw new Error("Calendly event not found");
  const start = sydneyDate(now);
  const end = sydneyDate(new Date(now.getTime() + 21 * 86400000));
  const range = await fetchJson(
    `https://calendly.com/api/booking/event_types/${uuid}/calendar/range?timezone=Australia/Sydney&diagnostics=false&range_start=${start}&range_end=${end}`,
  );
  return openTimes(range?.days ?? [], now);
}

export async function runCalendlyLowTimesCheck(now = new Date()) {
  const times = await fetchOpenDiscoveryTimes(now);
  if (!isLow(times)) return { open: times.length, alerted: false };

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;
  const today = sydneyDate(now);
  const { data } = await db.from("legal_app_settings").select("value").eq("key", SETTING_KEY).maybeSingle();
  if ((data?.value as { date?: string } | null)?.date === today) return { open: times.length, alerted: false, reason: "already today" };

  const { HANDOVER_FROM, INTERNAL_ALERT_TO, sendFirmHandover } = await import("./email.server");
  const mail = buildLowTimesEmail(times);
  const sent = await sendFirmHandover({
    from: HANDOVER_FROM,
    to: [INTERNAL_ALERT_TO],
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    idempotencyKey: `calendly-low-${today}`,
  });
  if (!sent.ok) return { open: times.length, alerted: false, error: sent.error };
  await db
    .from("legal_app_settings")
    .upsert({ key: SETTING_KEY, value: { date: today, open: times.length } }, { onConflict: "key" });
  return { open: times.length, alerted: true };
}
