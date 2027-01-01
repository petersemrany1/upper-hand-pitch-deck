/** Owner access is checked by the server as well as the dashboard switch. */
export const OWNER_EMAILS = ["petersemrany1@gmail.com", "peter@gobold.com.au"];
export const isOwnerEmail = (email: string | null | undefined) =>
  !!email && OWNER_EMAILS.includes(email.trim().toLowerCase());

export type Biz = "hair" | "legal";
export const PRICE_PER_SHOW: Record<Biz, number> = { hair: 800, legal: 1850 };
export const MARKETING_SHARE = 0.2;
export const COST_PER_SHOW_GOAL: Record<Biz, number> = {
  hair: PRICE_PER_SHOW.hair * MARKETING_SHARE,
  legal: PRICE_PER_SHOW.legal * MARKETING_SHARE,
};
export const LEAD_BOOKING_GOAL = 1 / 3;
export const ALLOWED_SHOW_RATE = 0.75;

export const LEGAL_GOAL_YEAR = 2027;
export const LEGAL_SHOW_GOALS = [30, 40, 50, 60, 70, 90, 110, 130, 150, 160, 170, 180];
export type SavedGoals = Record<Biz, Record<string, number>>;
export const GOALS_SETTING_KEY = "owner_show_goals";
export const cleanGoals = (v: unknown): SavedGoals => {
  const out: SavedGoals = { hair: {}, legal: {} };
  const src = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  for (const biz of ["hair", "legal"] as const) {
    const m = (src[biz] && typeof src[biz] === "object" ? src[biz] : {}) as Record<string, unknown>;
    for (const [k, n] of Object.entries(m))
      if (/^\d{4}-\d{2}$/.test(k) && typeof n === "number" && n > 0) out[biz][k] = Math.round(n);
  }
  return out;
};

export function goalForBiz(biz: Biz, month: string, saved?: SavedGoals | null): number | null {
  const v = saved?.[biz]?.[month];
  if (v && v > 0) return v;
  const [y, m] = month.split("-").map(Number);
  return biz === "legal" && y === LEGAL_GOAL_YEAR ? (LEGAL_SHOW_GOALS[m - 1] ?? null) : null;
}

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1];
export const ratio = (n: number, d: number) => (d > 0 ? n / d : null);
export const showRate = (shows: number, missed: number) => ratio(shows, shows + missed);

// Compare unrounded values to the target. Avoid displaying "1 in 3" for a near miss.
export function oneIn(booked: number, called: number) {
  if (!called) return "—";
  if (!booked) return "0 in " + called;
  const n = called / booked;
  const digits = n !== 3 && Math.abs(n - 3) < 0.05 ? 3 : 1;
  return "1 in " + n.toLocaleString("en-AU", { maximumFractionDigits: digits });
}

export type MonthActivity = {
  bookings: number;
  shows: number;
  missed: number;
  awaiting: number;
  upcoming: number;
  dailyShows: number[];
  dailyBookings: number[];
};
export type Sales = { leads: number; called: number; converted: number };
export type Marketing = {
  through: string;
  spend: number;
  matched: number;
  unmatched: number;
  booked: number;
  resolved: number;
  attended: number;
  billable: number;
  cost: number | null;
  share: number | null;
  roas: number | null;
};
export type BusinessPeriod = Pick<OwnerReport, "sales" | "marketing" | "activity">;
export type OwnerReport = {
  today: string;
  activity: MonthActivity;
  finance: import("./owner-finance").Finance;
  sales: Sales | null;
  marketing: Marketing | null;
  legalShows: number[];
  goals: SavedGoals | null;
};
export function overall(hair: MonthActivity, legal: MonthActivity) {
  return {
    shows: hair.shows + legal.shows,
    bookings: hair.bookings + legal.bookings,
    missed: hair.missed + legal.missed,
    rate: showRate(hair.shows + legal.shows, hair.missed + legal.missed),
  };
}

export function legalYear(shows: number[], goals: SavedGoals) {
  return LEGAL_SHOW_GOALS.map((_, i) => {
    const month = LEGAL_GOAL_YEAR + "-" + String(i + 1).padStart(2, "0");
    return { month, goal: goalForBiz("legal", month, goals)!, shows: shows[i] ?? 0 };
  });
}
