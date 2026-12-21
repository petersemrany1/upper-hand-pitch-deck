import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages } from "@/legal/lib/collect-pages";
import { generateSlots, hhmmToMin, type BlockedSlot } from "./slot-generation";
import { monthCalendar, type Capacity } from "./owner-outlook";
import type { Visit } from "./owner-metrics";

// Read the same closure, holiday, duration and buffer rules used in the booking flow.
// No contacts or appointment notes are needed for this calculation.
export async function readCalendar(today: string) {
  const [clinics, hours, blocks, overrides] = await Promise.all([
    collectPages((a, b) =>
      db
        .from("partner_clinics")
        .select("id,state,price_per_booking,buffer_minutes,consultation_duration_minutes")
        .eq("is_active", true)
        .order("id")
        .range(a, b),
    ),
    collectPages((a, b) =>
      db
        .from("clinic_trading_hours")
        .select("clinic_id,open_time,close_time,day_of_week,is_closed,consult_duration_mins")
        .order("id")
        .range(a, b),
    ),
    collectPages((a, b) =>
      db
        .from("clinic_blocked_slots")
        .select(
          "clinic_id,slot_date,slot_start,slot_end,is_recurring,recur_day_of_week,recur_pattern,recur_days_of_week,recur_day_of_month,recur_nth_week,recur_until,excluded_dates",
        )
        .or(`is_recurring.eq.true,slot_date.gte.${today}`)
        .order("id")
        .range(a, b),
    ),
    collectPages((a, b) =>
      db
        .from("clinic_availability")
        .select("clinic_id,override_date,override_type,start_time,end_time")
        .gte("override_date", today)
        .order("id")
        .range(a, b),
    ),
  ]);
  return (visits: Visit[]) => {
    const days = monthCalendar(today).filter((day) => day >= today);
    const capacity: Capacity = new Map();
    for (const c of clinics) {
      const busy = visits.flatMap((v) =>
        v.clinic_id === c.id &&
        v.appointment_date &&
        v.appointment_date >= today &&
        v.appointment_time &&
        !v.disqualified_at &&
        v.outcome !== "cancelled" &&
        v.outcome !== "disqualified"
          ? [
              {
                appointment_date: v.appointment_date,
                appointment_time: v.appointment_time,
                consultation_duration_minutes: v.consultation_duration_minutes,
              },
            ]
          : [],
      );
      const trading = hours.filter((h) => h.clinic_id === c.id);
      const blocked = blocks.filter((h) => h.clinic_id === c.id) as BlockedSlot[];
      const exceptions = overrides.filter((h) => h.clinic_id === c.id);
      const slots = new Map<string, number>();
      for (const day of days) {
        const options = generateSlots(
          new Date(day + "T12:00:00"),
          trading,
          blocked,
          busy,
          exceptions,
          c.state,
          c.buffer_minutes,
          c.consultation_duration_minutes,
        );
        // Overlapping start times for the same consultation are one opportunity.
        let next = 0,
          count = 0;
        for (const option of options) {
          const start = hhmmToMin(option.time);
          if (!option.available || start < next) continue;
          count++;
          next = start + c.consultation_duration_minutes + c.buffer_minutes;
        }
        if (count) slots.set(day, count);
      }
      capacity.set(c.id, { price: Math.round(100 * c.price_per_booking), slots });
    }
    return capacity;
  };
}
