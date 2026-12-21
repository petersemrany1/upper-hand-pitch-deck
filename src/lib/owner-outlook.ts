import { isPublicHoliday } from "@/data/au-public-holidays";
import { addDays } from "./reporting-period";
import { repNames } from "./sales-director/evidence";
import { PRICE_PER_SHOW, showRate, type Biz } from "./owner-dashboard";
import type { classifyVisits } from "./owner-metrics";
import type { Labour } from "./owner-finance";

export const BEC_TEST = "2026-12-22";
export const NINA_RETURN = "2027-01-11";
const PLAN_START = "2026-12-21";
const isHolidayPlan = (today: string) => today >= PLAN_START && today < NINA_RETURN;
export const historyEnd = (today: string) => (isHolidayPlan(today) ? PLAN_START : today);
export const historyStart = (today: string) => addDays(historyEnd(today), -59);
export function salesDay(day: string) {
  const weekday = new Date(day + "T12:00:00Z").getUTCDay();
  return weekday !== 0 && weekday !== 6 && !isPublicHoliday(day, "NSW");
}
export function monthCalendar(today: string) {
  const first = today.slice(0, 7) + "-01";
  const days: string[] = [];
  for (let date = first; date.startsWith(first.slice(0, 7)); date = addDays(date, 1)) days.push(date);
  return days;
}

type Visit = ReturnType<typeof classifyVisits>[number];
export type Shift = {
  rep_name: string;
  rep_id: string;
  work_date: string;
  effective_hours: number;
  hourly_rate: number | null;
  booking_bonus: number | null;
  bookings: number;
};
export type Capacity = Map<string, { price: number; slots: Map<string, number> }>;
export type Scenario = "weighted" | "continue" | "pause";
export type Projection = {
  bookings: number;
  inMonth: number;
  fees: number;
  ads: number;
  wages: number;
  bonuses: number;
};
export type Outlook = {
  weighted: Projection;
  pause?: Projection;
  continue?: Projection;
  decision: "pending" | "continue" | "pause" | "regular";
  days: string[];
  history: { days: number; booked: number; wins: number } | null;
  priorRate: number | null;
  adDaily: number;
  ninaDays: number;
};

type Inputs = {
  today: string;
  business: Biz;
  visits: Visit[];
  sales: Labour;
  spend: { day: string; spend: number }[];
  shifts: Shift[];
  capacity: Capacity | null;
};

const sum = <T>(rows: T[], field: (r: T) => number) => rows.reduce((n, r) => n + field(r), 0);
function repPace(shifts: Shift[], name: string, today: string) {
  const days = shifts.filter(
    (s) =>
      s.rep_name === name &&
      s.work_date >= historyStart(today) &&
      s.work_date <= historyEnd(today) &&
      salesDay(s.work_date) &&
      (s.effective_hours > 0 || s.bookings > 0),
  );
  const latest = days.at(-1);
  if (!latest || latest.hourly_rate == null || latest.booking_bonus == null) return null;
  const booked = sum(days, (s) => s.bookings);
  const wins = days.filter((s) => s.bookings > 0).length;
  return {
    id: latest.rep_id,
    days: new Set(days.map((d) => d.work_date)),
    history: { days: days.length, booked, wins },
    volume: booked / days.length,
    wages: (sum(days, (d) => d.effective_hours) * latest.hourly_rate * 100) / days.length,
    bonus: latest.booking_bonus * 100,
  };
}

// Split projected sales by the rep's observed clinic and booking-to-visit delay.
// An appointment can slide to a later free slot, but never into another month's earnings.
function allocate(
  samples: Visit[],
  sales: { day: string; count: number; samples: Visit[] }[],
  capacity: Capacity | null,
  last: string,
) {
  let inMonth = 0,
    fees = 0;
  const used = new Map<string, number>();
  for (const sale of sales) {
    const rows = sale.samples.length ? sale.samples : samples;
    if (!rows.length || !sale.count) continue;
    for (const row of rows) {
      if (!row.booked || !row.day || row.day < row.booked || row.free || row.state === "excluded") continue;
      const delay = Math.round((Date.parse(row.day) - Date.parse(row.booked)) / 86400000);
      const earliest = addDays(sale.day, delay);
      if (earliest > last) continue;
      let share = sale.count / rows.length;
      if (!capacity) {
        if (!salesDay(earliest)) continue;
        inMonth += share;
        fees += share * (row.feeCents ?? PRICE_PER_SHOW.legal * 100);
        continue;
      }
      const clinic = capacity.get(row.clinic_id ?? "");
      if (!clinic || !clinic.price) continue;
      for (const [day, slots] of clinic.slots) {
        if (day < earliest || day > last || share <= 0) continue;
        const key = row.clinic_id + day;
        const available = slots - (used.get(key) ?? 0);
        if (available <= 0) continue;
        const assigned = Math.min(available, share);
        used.set(key, (used.get(key) ?? 0) + assigned);
        share -= assigned;
        inMonth += assigned;
        fees += assigned * clinic.price;
      }
    }
  }
  return { inMonth, fees: Math.round(fees) };
}

export function project({ today, business, visits, sales, spend, shifts, capacity }: Inputs): Outlook | null {
  const calendar = monthCalendar(today),
    last = calendar[calendar.length - 1];
  const hair = business === "hair";
  const holiday = hair && isHolidayPlan(today);
  const bec = holiday ? repPace(shifts, repNames.Bec, today) : null;
  const nina = hair && today.startsWith("2027-01") ? repPace(shifts, repNames.Nina, today) : null;
  if (holiday && !bec) return null;
  const result =
    bec && visits.some((v) => v.booked === BEC_TEST && v.booking_rep_id === bec.id && v.state !== "excluded");
  const decision = !holiday ? "regular" : result ? "continue" : today <= BEC_TEST ? "pending" : "pause";
  // Work out tomorrow's outcome only after the Sydney day ends, or a booking is recorded.
  const pendingToday = decision === "pending" && today === BEC_TEST;
  const remaining = calendar.filter((d) => d > today || (pendingToday && d === today));
  const days = remaining.filter(salesDay);
  const elapsed = calendar.filter((d) => d <= today && salesDay(d)).length;
  const monthVisits = visits.filter(
    (v) => v.booked && v.booked >= calendar[0] && v.booked <= today && salesDay(v.booked),
  );
  const start = historyStart(today),
    end = historyEnd(today);
  const history = visits.filter(
    (v) => v.booked && v.booked >= start && v.booked <= end && salesDay(v.booked),
  );
  const resolved = history.filter((v) => v.due && v.day && v.day < today);
  const priorRate = showRate(
    resolved.filter((v) => v.state === "attended").length,
    resolved.filter((v) => v.state === "missed").length,
  );
  const forRep = (rep: NonNullable<typeof bec>) =>
    history.filter((v) => v.booking_rep_id === rep.id && rep.days.has(v.booked!));
  const lastWeek = addDays(today, -7);
  const recentDaily =
    sum(
      spend.filter((d) => d.day >= lastWeek && d.day < today),
      (d) => d.spend,
    ) / 7;
  const beforeBreak = addDays(BEC_TEST, -7);
  const preBreakDaily =
    sum(
      spend.filter((d) => d.day >= beforeBreak && d.day < BEC_TEST),
      (d) => d.spend,
    ) / 7;
  // Immediately after the planned return, don't read a paused week as a zero daily budget.
  const restarting = hair && today >= NINA_RETURN && today < addDays(NINA_RETURN, 7);
  const activeDays = (Date.parse(today) - Date.parse(NINA_RETURN)) / 86400000;
  const resumedSpend = sum(
    spend.filter((d) => d.day >= NINA_RETURN && d.day < today),
    (d) => d.spend,
  );
  const adDaily = restarting
    ? activeDays
      ? resumedSpend / activeDays
      : recentDaily || preBreakDaily
    : recentDaily;
  const todaySpend = sum(
    spend.filter((d) => d.day === today),
    (d) => d.spend,
  );
  const trialWages = sum(
    shifts.filter((d) => d.work_date === BEC_TEST && d.rep_id === bec?.id),
    (d) => d.effective_hours * (d.hourly_rate ?? 0) * 100,
  );
  function run(pause: boolean): Projection {
    let ads = 0,
      wages = 0,
      bonuses = 0;
    const newSales: { day: string; count: number; samples: Visit[] }[] = [];
    for (const day of remaining) {
      if (pause && day > BEC_TEST && day < NINA_RETURN) continue;
      // Ads continue on non-working days until the modelled pause.
      const restart = hair && day >= NINA_RETURN && today < NINA_RETURN && pause;
      ads += Math.max(0, (restart ? preBreakDaily : adDaily) - (day === today ? todaySpend : 0));
      if (!salesDay(day)) continue;
      const rep = day < NINA_RETURN ? bec : nina;
      if (rep) {
        const trial = day === BEC_TEST;
        const count = trial ? (pause ? 0 : rep.history.booked / Math.max(1, rep.history.wins)) : rep.volume;
        wages += Math.max(0, rep.wages - (trial ? trialWages : 0));
        bonuses += count * rep.bonus;
        newSales.push({ day, count, samples: forRep(rep) });
      } else if (elapsed) {
        wages += sales.wages / elapsed;
        bonuses += sales.bonuses / elapsed;
        newSales.push({ day, count: monthVisits.length / elapsed, samples: monthVisits });
      }
    }
    return {
      bookings: sum(newSales, (d) => d.count),
      ...allocate(history, newSales, capacity, last),
      ads: Math.round(ads),
      wages: Math.round(wages),
      bonuses: Math.round(bonuses),
    };
  }
  const info = {
    decision,
    days,
    history: bec?.history ?? null,
    priorRate,
    adDaily: Math.round(adDaily),
    ninaDays: nina ? days.filter((d) => d >= NINA_RETURN).length : 0,
  } as const;
  if (decision !== "pending" || !bec) return { ...info, weighted: run(decision === "pause") };
  const keep = run(false),
    pause = run(true),
    p = bec.history.wins / bec.history.days;
  const mix = (key: keyof Projection) => keep[key] * p + pause[key] * (1 - p);
  return {
    ...info,
    pause,
    continue: keep,
    weighted: {
      bookings: mix("bookings"),
      inMonth: mix("inMonth"),
      fees: Math.round(mix("fees")),
      ads: Math.round(mix("ads")),
      wages: Math.round(mix("wages")),
      bonuses: Math.round(mix("bonuses")),
    },
  };
}
