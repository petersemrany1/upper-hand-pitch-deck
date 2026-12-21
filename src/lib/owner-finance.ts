import { ALLOWED_SHOW_RATE, PRICE_PER_SHOW, showRate, type Biz, type MonthActivity } from "./owner-dashboard";
import type { Outlook, Scenario } from "./owner-outlook";
import type { classifyVisits } from "./owner-metrics";
import { isCountedPack } from "@/legal/lib/firm-portal-credits";

// Values crossing the dashboard boundary are AUD cents. Only aggregate fee
// groups and costs leave the server, never rep, patient or partner records.
export type Labour = {
  wages: number;
  bonuses: number;
  missingHours: number;
  missingBonuses: number;
  unassignedCalls: number;
};
export type FeeGroup = { cents: number; count: number };
export type Finance = {
  earned: FeeGroup[];
  outlook: Outlook | null;
  remaining: FeeGroup[];
  firmRateShows: number;
  listRateShows: number;
  standardRateShows: number;
  unpricedShows: number;
  freeShows: number;
  freeUpcoming: number;
  wages: Labour | null;
  ads: number | null;
};
export type Amount = number | null;
const validCost = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
export const add = (...values: Amount[]): Amount =>
  values.reduce<Amount>((sum, v) => (sum === null || v === null ? null : sum + v), 0);
const valueOf = (fees: FeeGroup[]) => fees.reduce((total, row) => total + row.count * row.cents, 0);
export const units = (fees: FeeGroup[]) => fees.reduce((total, row) => total + row.count, 0);

export function monthDays(today: string) {
  // Use the report's Sydney date, independent of the viewer's time zone.
  const [year, month, elapsed] = today.split("-").map(Number);
  const total = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { elapsed, total, left: total - elapsed };
}

export function amounts(f: Finance, a: MonthActivity, useTarget = false, scenario: Scenario = "weighted") {
  const plan = f.outlook?.[scenario] ?? f.outlook?.weighted;
  const rate = useTarget ? ALLOWED_SHOW_RATE : (showRate(a.shows, a.missed) ?? f.outlook?.priorRate ?? null);
  const earned = f.unpricedShows ? null : valueOf(f.earned);
  const openFees = valueOf(f.remaining);
  // Weight only the remaining billable visits. Do not round expected attendees.
  const additionalRevenue = !openFees ? 0 : rate === null ? null : Math.round(openFees * rate);
  const newRevenue = !plan ? null : !plan.fees ? 0 : rate === null ? null : Math.round(plan.fees * rate);
  const forecastRevenue = add(earned, additionalRevenue, newRevenue);
  const costs = add(f.ads, f.wages?.wages ?? null, f.wages?.bonuses ?? null);
  const partial = !!f.wages && !!(f.wages.missingHours || f.wages.missingBonuses || f.wages.unassignedCalls);
  const additionalCosts = !plan || costs === null || partial ? null : plan.ads + plan.wages + plan.bonuses;
  const forecastCosts = add(costs, additionalCosts);
  return {
    rate,
    plan,
    newRevenue,
    earned,
    additionalRevenue,
    forecastRevenue,
    costs,
    additionalCosts,
    forecastCosts,
    partial,
    profit: costs === null || earned === null || partial ? null : earned - costs,
    forecastProfit:
      forecastCosts === null || forecastRevenue === null ? null : forecastRevenue - forecastCosts,
  };
}

type Visits = ReturnType<typeof classifyVisits>;
export function feesForMonth(biz: Biz, rows: Visits, today: string) {
  const month = today.slice(0, 7);
  const earned: FeeGroup[] = [],
    remaining: FeeGroup[] = [];
  const include = (groups: FeeGroup[], cents: number) => {
    const row = groups.find((g) => g.cents === cents);
    if (row) row.count++;
    else groups.push({ cents, count: 1 });
  };
  let firmRateShows = 0,
    listRateShows = 0,
    standardRateShows = 0,
    unpricedShows = 0,
    freeShows = 0,
    freeUpcoming = 0;
  for (const v of rows) {
    // Both groups use the appointment date. Booking creation only drives sales volume.
    if (!v.day?.startsWith(month)) continue;
    const fee = v.free ? 0 : (v.feeCents ?? PRICE_PER_SHOW[biz] * 100);
    if (v.due && v.state === "attended") {
      // A weighted pack price is useful for a forecast, never for a delivered show.
      if (!v.free && v.feeSource === "mixed") unpricedShows++;
      else if (fee === 0) freeShows++;
      else {
        include(earned, fee);
        if (v.feeCents == null || v.feeSource === "standard") standardRateShows++;
        else if (v.feeSource === "firm") firmRateShows++;
        else if (v.feeSource === "list") listRateShows++;
      }
    } else if (v.upcoming) {
      if (fee === 0) freeUpcoming++;
      else include(remaining, fee);
    }
  }
  return {
    earned,
    remaining,
    firmRateShows,
    listRateShows,
    standardRateShows,
    unpricedShows,
    freeShows,
    freeUpcoming,
  };
}

type FirmPack = {
  id: string;
  firm_id: string;
  status: string;
  pack_size: number;
  price_per_show: number;
  price_per_show_cents: number | null;
};
export function firmPrice(packs: FirmPack[]) {
  const prices = new Map<string, { firm: string; fee: number }>();
  const averages = new Map<string, { cents: number; slots: number; uniform: number | null }>();
  for (const p of packs) {
    const fee = p.price_per_show_cents ?? Math.round(p.price_per_show * 100);
    if (!validCost(fee)) continue;
    prices.set(p.id, { firm: p.firm_id, fee });
    if (!isCountedPack(p) || p.pack_size <= 0) continue;
    const row = averages.get(p.firm_id) ?? { cents: 0, slots: 0, uniform: fee };
    if (row.uniform !== fee) row.uniform = null;
    row.cents += p.pack_size * fee;
    row.slots += p.pack_size;
    averages.set(p.firm_id, row);
  }
  return (firm: string | null, pack: string | null) => {
    const exact = pack && prices.get(pack);
    if (exact && exact.firm === firm) return { feeCents: exact.fee, feeSource: "pack" as const };
    const avg = firm && averages.get(firm);
    if (!avg) return { feeCents: undefined, feeSource: "standard" as const };
    if (avg.uniform !== null) return { feeCents: avg.uniform, feeSource: "firm" as const };
    return { feeCents: Math.round(avg.cents / avg.slots), feeSource: "mixed" as const };
  };
}

type ClinicPack = {
  clinic_id: string;
  pack_size: number;
  pack_type: string;
  amount_paid_ex_gst: number | null;
  purchased_at: string;
  date_paid: string | null;
  created_at: string;
};
// Match the ordinal of the attended show in clinic_show_slots, including
// free packs in the sequence. Unallocated visits use the clinic list fee.
export function clinicPrice(packs: ClinicPack[], clinics: { id: string; price_per_booking: number }[]) {
  const list = new Map(clinics.map((c) => [c.id, Math.round(c.price_per_booking * 100)]));
  const ordered = new Map<string, ClinicPack[]>();
  const day = (p: ClinicPack) => p.date_paid ?? p.purchased_at.slice(0, 10);
  for (const p of [...packs].sort(
    (a, b) => day(a).localeCompare(day(b)) || a.created_at.localeCompare(b.created_at),
  )) {
    if (!(p.pack_size > 0)) continue;
    const rows = ordered.get(p.clinic_id) ?? [];
    rows.push(p);
    ordered.set(p.clinic_id, rows);
  }
  return (clinic: string, slot?: number | null) => {
    if (slot && slot > 0) {
      let n = slot;
      for (const p of ordered.get(clinic) ?? []) {
        if (n <= p.pack_size) {
          if (p.pack_type === "paid" && p.amount_paid_ex_gst != null && p.amount_paid_ex_gst >= 0)
            return {
              feeCents: Math.round((p.amount_paid_ex_gst * 100) / p.pack_size),
              feeSource: "pack" as const,
            };
          break;
        }
        n -= p.pack_size;
      }
    }
    return {
      feeCents: list.get(clinic),
      feeSource: list.has(clinic) ? ("list" as const) : ("standard" as const),
    };
  };
}
