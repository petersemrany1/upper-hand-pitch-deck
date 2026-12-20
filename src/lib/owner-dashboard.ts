// Peter's morning page: the dashboard's "Both" view, for the owner only.
// Pure maths and wording; the data comes from owner-dashboard.functions.ts
// and the two Numbers headline reports (same figures as each Numbers page).

/** Logins that see the owner page. Everyone else keeps the stacked Hair + Legal view. */
export const OWNER_EMAILS = ["petersemrany1@gmail.com", "peter@gobold.com.au"];

export const isOwnerEmail = (email: string | null | undefined) =>
  !!email && OWNER_EMAILS.includes(email.trim().toLowerCase());

/** Legal shows goal, one number per month (January first). Set by Peter, Dec 2026. */
export const LEGAL_GOAL_YEAR = 2027;
export const LEGAL_SHOW_GOALS = [30, 40, 50, 60, 70, 90, 110, 130, 150, 160, 170, 180];
export const LEGAL_YEAR_GOAL = LEGAL_SHOW_GOALS.reduce((a, b) => a + b, 0);

/** Ad spend per show the business aims for, dollars (same targets as Ad Doctor). */
export const COST_PER_SHOW_GOAL = { hair: 160, legal: 370 } as const;

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const goalFor = (month: string): number | null => {
  const [y, m] = month.split("-").map(Number);
  return y === LEGAL_GOAL_YEAR ? LEGAL_SHOW_GOALS[m - 1] ?? null : null;
};

export const daysInMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1];

/** One Legal month: shows marked in the portal, shows still booked in, and packs bought that month. */
export type LegalMonth = {
  month: string; // YYYY-MM
  /** Consults dated this month marked show/signed in the portal. */
  shows: number;
  /** Consults dated this month from today on with no outcome yet. */
  bookedIn: number;
  /** Consults dated this month, already past, with no outcome saved yet. */
  awaiting: number;
  noShows: number;
  /** Shows bought in paid packs purchased this month (by purchase date). */
  soldShows: number;
  soldPacks: number;
  soldValue: number;
};

/** The month the goal card is about: this month in the goal year, else January of it. */
export function focusMonth(today: string): string {
  const y = Number(today.slice(0, 4));
  if (y < LEGAL_GOAL_YEAR) return `${LEGAL_GOAL_YEAR}-01`;
  if (y > LEGAL_GOAL_YEAR) return `${LEGAL_GOAL_YEAR}-12`;
  return today.slice(0, 7);
}

export type GoalPace = {
  month: string;
  goal: number;
  shows: number;
  /** Booked in for the rest of the month (plus past consults not marked yet). */
  booked: number;
  /** Shows still needed to hit the goal. */
  needed: number;
  /** Needed shows with nothing booked for them yet. 0 = the diary already covers the goal. */
  gap: number;
  /** Shows expected by today if the month ran evenly. */
  dueByToday: number;
  daysLeft: number;
  started: boolean;
  tone: "good" | "watch" | "behind";
  line: string;
};

/**
 * Where the Legal goal stands. Shows only count once marked in the portal;
 * consults already in the diary are what can still close the gap.
 */
export function goalPace(m: LegalMonth, today: string): GoalPace | null {
  const goal = goalFor(m.month);
  if (goal === null) return null;
  const days = daysInMonth(m.month);
  const started = today.slice(0, 7) >= m.month;
  const inMonth = today.slice(0, 7) === m.month;
  const dayOf = inMonth ? Number(today.slice(8, 10)) : started ? days : 0;
  const daysLeft = days - dayOf;
  const booked = m.bookedIn + m.awaiting;
  const needed = Math.max(0, goal - m.shows);
  const gap = Math.max(0, needed - booked);
  const dueByToday = Math.round((goal * dayOf) / days);
  let tone: GoalPace["tone"];
  let line: string;
  if (needed === 0) {
    tone = "good";
    line = `Goal hit: ${m.shows} shows.`;
  } else if (!started) {
    tone = gap === 0 ? "good" : "watch";
    line = gap === 0
      ? `Starts ${days} days of ${monthName(m.month)} with the goal already booked in.`
      : `${booked} booked in so far. Book ${gap} more to cover the goal.`;
  } else if (gap === 0) {
    tone = "good";
    line = `${needed} more needed and ${booked} already booked in.`;
  } else {
    tone = m.shows + booked >= dueByToday ? "watch" : "behind";
    line = `${needed} more needed in ${daysLeft} day${daysLeft === 1 ? "" : "s"}. Only ${booked} booked in: book ${gap} more.`;
  }
  return { month: m.month, goal, shows: m.shows, booked, needed, gap, dueByToday, daysLeft, started, tone, line };
}

/** Year so far against the yearly goal, counting months up to and including this one. */
export function yearToDate(months: LegalMonth[], today: string) {
  const current = today.slice(0, 7);
  let shows = 0, goal = 0, sold = 0;
  for (const m of months) {
    const g = goalFor(m.month);
    if (g === null || m.month > current) continue;
    shows += m.shows;
    sold += m.soldShows;
    goal += g;
  }
  return { shows, goal, sold, yearGoal: LEGAL_YEAR_GOAL };
}

/** Show rate from marked outcomes only: shows ÷ (shows + no-shows). */
export function showRate(showed: number, noShows: number): number | null {
  const d = showed + noShows;
  return d > 0 ? showed / d : null;
}

export const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

/** "1 in 5" from a ratio of successes; null when nothing to divide. */
export function oneIn(part: number, whole: number): string | null {
  if (part <= 0 || whole <= 0) return null;
  const n = Math.round(whole / part);
  return n <= 1 ? "nearly all" : `1 in ${n}`;
}

export const dollars = (n: number | null) =>
  n === null || !Number.isFinite(n) ? "—" : `$${Math.round(n).toLocaleString("en-AU")}`;

export const ratio = (n: number, d: number) => (d > 0 ? n / d : null);
