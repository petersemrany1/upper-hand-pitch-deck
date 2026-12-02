// The four headline figures at the top of both Numbers pages and both
// dashboards (Hair and Legal). Pure maths and wording only.
//
// Bookings and Shows are the plain monthly counts (bookings MADE in the
// period; consults whose appointment falls in the period, see
// headline-counts.ts). Cost per lead and Lead → booking stay on the leads that
// arrived in the period, like the rest of the Numbers page.

export type HeadlineInput = {
  /** First and last day the figures cover, YYYY-MM-DD (Sydney). */
  from: string | null;
  to: string | null;
  /** Leads that arrived in the period. */
  leads: number;
  /** Of those leads, how many booked (Lead → booking only). */
  leadsBooked: number;
  /** Bookings made in the period, by the day they were booked (null: could not load). */
  bookingsMade: number | null;
  /** Appointments in the period marked attended (null: could not load). */
  showed: number | null;
  /** Appointments in the period from today on with no outcome yet. */
  stillToCome: number;
  /** Appointments in the period that already happened but have no outcome saved. */
  awaitingOutcome?: number;
  spend: number;
  /** False when the spend for the period is not all in yet. */
  spendComplete: boolean;
};

export type HeadlineTile = { key: "bookings" | "shows" | "cpl" | "conversion"; label: string; value: string; sub: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

const parts = (iso: string) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) });
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

/**
 * How many months the period covers, for per-month averages. A period inside
 * one calendar month (or about a month long) is 1. Whole calendar months count
 * exactly; anything else is days ÷ an average month.
 */
export function monthsInPeriod(from: string | null, to: string | null): number {
  if (!from || !to || to < from) return 1;
  const a = parts(from), b = parts(to);
  if (a.y === b.y && a.m === b.m) return 1;
  if (a.d === 1 && b.d === lastDayOf(b.y, b.m)) return (b.y - a.y) * 12 + (b.m - a.m) + 1;
  const months = dayCount(from, to) / (365.25 / 12);
  return months <= 1.05 ? 1 : months;
}

/** "November 2026", "3–29 Nov 2026", "September – November 2026", "1 Sep – 29 Nov 2026". */
export function periodLabel(from: string | null, to: string | null, today: string): string {
  if (!from && !to) return "All time";
  const start = from ?? to!, end = to ?? today;
  const a = parts(start), b = parts(end);
  const t = parts(today);
  const monthEnd = (p: { y: number; m: number; d: number }) =>
    p.d === lastDayOf(p.y, p.m) || (p.y === t.y && p.m === t.m && p.d === t.d);
  if (a.y === b.y && a.m === b.m) {
    if (a.d === 1 && monthEnd(b)) return `${MONTHS[a.m - 1]} ${a.y}`;
    return a.d === b.d ? `${a.d} ${SHORT[a.m - 1]} ${a.y}` : `${a.d}–${b.d} ${SHORT[a.m - 1]} ${a.y}`;
  }
  if (a.d === 1 && monthEnd(b))
    return a.y === b.y
      ? `${MONTHS[a.m - 1]} – ${MONTHS[b.m - 1]} ${b.y}`
      : `${MONTHS[a.m - 1]} ${a.y} – ${MONTHS[b.m - 1]} ${b.y}`;
  return a.y === b.y
    ? `${a.d} ${SHORT[a.m - 1]} – ${b.d} ${SHORT[b.m - 1]} ${b.y}`
    : `${a.d} ${SHORT[a.m - 1]} ${a.y} – ${b.d} ${SHORT[b.m - 1]} ${b.y}`;
}

const whole = (n: number) => Math.round(n).toLocaleString("en-AU");
const avg = (n: number) => (n > 0 && n < 10 ? n.toFixed(1).replace(/\.0$/, "") : whole(n));
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-AU")}`;
/** Same rounding as the rest of the page: one decimal only under 10%. */
const percent = (r: number) => {
  const v = r * 100;
  return `${v > 0 && v < 10 ? v.toFixed(1) : v.toFixed(0)}%`;
};

export function buildHeadline(i: HeadlineInput): HeadlineTile[] {
  const months = monthsInPeriod(i.from, i.to);
  const perMonth = months > 1;
  const count = (n: number) => (perMonth ? avg(n / months) : whole(n));
  const totalLine = (n: number) => (perMonth ? `avg/month · ${whole(n)} total` : "");

  const toCome = i.stillToCome > 0 ? `+${whole(i.stillToCome)} still to come` : "";
  const awaiting = (i.awaitingOutcome ?? 0) > 0 ? `${whole(i.awaitingOutcome ?? 0)} awaiting outcome` : "";
  const unavailable = { value: "—", sub: "could not load" };
  const bookings = i.bookingsMade === null ? unavailable : { value: count(i.bookingsMade), sub: totalLine(i.bookingsMade) };
  const shows = i.showed === null
    ? unavailable
    : { value: count(i.showed), sub: [totalLine(i.showed), toCome, awaiting].filter(Boolean).join(" · ") };

  let cpl: Pick<HeadlineTile, "value" | "sub">;
  if (!i.spendComplete) cpl = { value: "—", sub: "spend still coming in" };
  else if (i.leads === 0) cpl = { value: "—", sub: "no leads yet" };
  else if (i.spend <= 0) cpl = { value: "—", sub: "no ad spend recorded" };
  else cpl = { value: dollars(i.spend / i.leads), sub: `${dollars(i.spend)} ÷ ${whole(i.leads)} leads` };

  let conv: Pick<HeadlineTile, "value" | "sub">;
  if (i.leadsBooked === 0 || i.leads === 0) conv = { value: "—", sub: i.leads === 0 ? "no leads yet" : "no bookings yet" };
  else {
    const oneIn = Math.round(i.leads / i.leadsBooked);
    conv = {
      value: percent(i.leadsBooked / i.leads),
      sub: oneIn <= 1 ? "nearly every lead books" : `1 in ${oneIn} leads books`,
    };
  }

  return [
    { key: "bookings", label: "Bookings", ...bookings },
    { key: "shows", label: "Shows", ...shows },
    { key: "cpl", label: "Cost per lead", ...cpl },
    { key: "conversion", label: "Lead → booking", ...conv },
  ];
}

/** Placeholder tiles while the figures load. */
export const HEADLINE_LOADING: HeadlineTile[] = [
  { key: "bookings", label: "Bookings", value: "—", sub: "" },
  { key: "shows", label: "Shows", value: "—", sub: "" },
  { key: "cpl", label: "Cost per lead", value: "—", sub: "" },
  { key: "conversion", label: "Lead → booking", value: "—", sub: "" },
];
