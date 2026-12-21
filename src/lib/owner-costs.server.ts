import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import { isExampleBooking } from "@/legal/lib/booking-performance";
import { collectPages } from "@/legal/lib/collect-pages";
import { costKey, validCost } from "./owner-finance";
import type { Biz } from "./owner-dashboard";

export async function extraCosts(biz: Biz, month: string) {
  const { data, error } = await db
    .from("legal_app_settings")
    .select("value")
    .eq("key", costKey(month, biz))
    .maybeSingle();
  if (error) throw error;
  if (!data) return 0;
  return validCost(data.value) ? data.value : null;
}

export async function hairPay(from: string, today: string) {
  return collectPages((a, b) =>
    db
      .rpc("rep_hours_report", { p_from: from, p_to: today })
      .select("rep_id,work_date,effective_hours,hourly_cost,bookings,bonus_cost")
      .order("work_date")
      .order("rep_id")
      .range(a, b),
  );
}

export async function legalPay(from: string, today: string, since: string, until: string) {
  const [calls, overrides, rates] = await Promise.all([
    collectPages((a, b) =>
      db
        .from("legal_call_records")
        .select(
          "id,rep_id,lead_id,created_at,duration_seconds,call_status,twilio_call_sid,lead:legal_client_leads(first_name,last_name,firm_id)",
        )
        .not("lead_id", "is", null)
        .or("direction.in.(inbound,outbound),direction.is.null")
        .gte("created_at", since)
        .lte("created_at", until)
        .order("id")
        .range(a, b),
    ),
    collectPages((a, b) =>
      db
        .from("legal_reporting_hour_overrides")
        .select("rep_id,work_date,hours,note")
        .gte("work_date", from)
        .lte("work_date", today)
        .order("work_date")
        .order("rep_id")
        .range(a, b),
    ),
    collectPages((a, b) =>
      db
        .from("legal_reporting_rep_rates")
        .select("rep_id,hourly_rate,booking_bonus")
        .order("rep_id")
        .range(a, b),
    ),
  ]);
  return {
    calls: calls.filter(
      ({ lead }) =>
        lead?.firm_id !== TEST_FIRM_ID && !isExampleBooking([lead?.first_name, lead?.last_name].join(" ")),
    ),
    overrides,
    rates,
  };
}
