import { repCallDays, type LabourCall, type HourCorrection } from "@/legal/lib/rep-labour";
import type { Labour } from "./owner-finance";

// Dashboard costing only. Keep the original booking count and attribution.
export const excludeFromSalesCosts = (name: string | null) =>
  name?.trim().toLowerCase().replace(/\s+/g, " ") === "scott logan";

type Day = {
  rep_name: string;
  effective_hours: number;
  hourly_cost: number | null;
  bookings: number;
  bonus_cost: number | null;
};

export function hairLabour(days: Day[], bookings: number): Labour {
  let wages = 0,
    bonuses = 0,
    missingHours = 0,
    missingBonuses = 0,
    recorded = 0;
  for (const row of days) {
    recorded += row.bookings;
    if (excludeFromSalesCosts(row.rep_name)) continue;
    if (row.hourly_cost == null) missingHours += row.effective_hours;
    else wages += Math.round(row.hourly_cost * 100);
    if (row.bonus_cost == null) missingBonuses += row.bookings;
    else bonuses += Math.round(row.bonus_cost * 100);
  }
  // The hours report may not have a row for a booking without a rep-day.
  missingBonuses += Math.max(0, bookings - recorded);
  return {
    wages,
    bonuses,
    missingHours: Math.round(missingHours * 100) / 100,
    missingBonuses,
    unassignedCalls: 0,
  };
}

type Rate = { rep_id: string; hourly_rate: number | null; booking_bonus: number | null };
type Appointment = { booking_rep_id?: string | null; lead_id: string | null; booked_at: string };

export function legalLabour(
  calls: LabourCall[],
  corrections: HourCorrection[],
  rates: Rate[],
  bookings: Appointment[],
  excluded: ReadonlySet<string> = new Set(),
): Labour {
  const pay = new Map(rates.map((row) => [row.rep_id, row]));
  const total: Labour = { wages: 0, bonuses: 0, missingHours: 0, missingBonuses: 0, unassignedCalls: 0 };
  const finished = calls.filter(
    (c) =>
      !["pending", "queued", "initiated", "ringing", "in-progress", "skipped"].includes(c.call_status ?? ""),
  );
  total.unassignedCalls = finished.filter((c) => !c.rep_id).length;
  for (const day of repCallDays(finished, corrections)) {
    if (excluded.has(day.rep_id)) continue;
    const hourly = pay.get(day.rep_id)?.hourly_rate;
    if (hourly == null) total.missingHours += day.hours;
    else total.wages += Math.round(day.hours * hourly * 100);
  }
  total.missingHours = Math.round(total.missingHours * 100) / 100;
  const ordered = finished
    .filter((c) => c.rep_id && c.lead_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  for (const b of bookings) {
    const owner =
      b.booking_rep_id ?? ordered.find((c) => c.lead_id === b.lead_id && c.created_at <= b.booked_at)?.rep_id;
    if (owner && excluded.has(owner)) continue;
    const rate = owner ? pay.get(owner)?.booking_bonus : null;
    if (rate == null) total.missingBonuses++;
    else total.bonuses += Math.round(rate * 100);
  }
  return total;
}
