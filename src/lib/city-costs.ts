import type { Feed } from "./ad-doctor/engine";
import { locationFromCampaign } from "@/legal/lib/numbers";

// A missed incoming call alone does not start a paid shift.
export function activeCall(c: {
  direction: string | null;
  duration_seconds: number | null;
  call_status: string | null;
}) {
  return (
    c.direction !== "inbound" ||
    ((c.duration_seconds ?? 0) > 0 &&
      !["no-answer", "busy", "failed", "canceled", "cancelled"].includes(
        c.call_status ?? "",
      ))
  );
}

export const reps = ["Nina", "Bec"] as const;
export type Rep = (typeof reps)[number];
export type Area = "hair" | "legal";
export type Basis = "work" | "leads";
export type PayPeriod = {
  rep: Rep;
  period_from: string;
  period_to: string;
  sales_hours: number;
  training_hours: number;
  hourly_cents: number;
  booking_count: number;
  bonus_cents: number;
  special_date: string | null;
  special_count: number;
  special_cents: number;
};
export type Place = { city: string; cohort: string };
export type Work = Place & { seconds: number; calls: number };
export type Day = {
  rep: Rep;
  date: string;
  hours: number;
  parts: Work[];
  bookings: Place[];
};
export type Ads = {
  source: "Meta" | "Verified import" | "Recorded only" | "Unavailable";
  rows: { city: string; cents: number }[];
};
export const other = "Unassigned";
export const cityOf = (value?: string | null) => {
  const city = value?.trim();
  if (!city || /^(other|unknown|\(unallocated\))$/i.test(city)) return other;
  if (/^website$/i.test(city)) return "Website";
  return locationFromCampaign(city) ?? city;
};
export function leadPlaces(feed: Feed) {
  const markets = new Map(feed.ads.map((a) => [a.key, a.city]));
  return new Map(
    [...feed.events, ...(feed.direct ?? [])].map((e) => [
      e.lead,
      { cohort: e.day, city: cityOf(markets.get(e.key) || e.city) },
    ]),
  );
}

// Apportion whole cents before filtering. No rounding remainder can disappear
// between adjoining date ranges, between cities or between lead cohorts.
export function split(total: number, weights: number[]) {
  if (
    !weights.length ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    weights.some((x) => !Number.isFinite(x) || x < 0)
  )
    throw Error("Invalid cost allocation");
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w, i) => {
    const exact = total * (sum ? w / sum : 1 / weights.length);
    return { i, n: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  const left = total - shares.reduce((s, r) => s + r.n, 0);
  const ordered = [...shares].sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let i = 0; i < left; i++) ordered[i].n++;
  return shares.map((s) => s.n);
}
const emptyPay = () => ({
  worked: 0,
  training: 0,
  talk: 0,
  wages: 0,
  trainingCost: 0,
  bonuses: 0,
  bookings: 0,
  pending: false,
  allocated: false,
});
type Pay = ReturnType<typeof emptyPay>;
export const labour = (p: Pay) => p.wages + p.trainingCost + p.bonuses;
const empty = (city: string) => ({
  city,
  ads: 0,
  shows: 0,
  missed: 0,
  open: 0,
  leads: 0,
  Nina: emptyPay(),
  Bec: emptyPay(),
});
export type City = ReturnType<typeof empty>;
export const wages = (row: City) => labour(row.Nina) + labour(row.Bec);
export const cost = (row: City) => row.ads + wages(row);
export const validPay = (row: City) => !row.Nina.pending && !row.Bec.pending;
export const perShow = (amount: number, shows: number) =>
  shows > 0 ? Math.round(amount / shows) : null;
type Input = {
  feed: Feed;
  places?: ReturnType<typeof leadPlaces>;
  ads: Ads;
  days: Day[];
  periods: PayPeriod[];
  from: string;
  to: string;
  basis: Basis;
};
const hundred = (n: number) => Math.round(n * 100);
export function cityReport({
  feed,
  places = leadPlaces(feed),
  ads,
  days,
  periods,
  from,
  to,
  basis,
}: Input) {
  const all = empty("All cities"),
    cities = new Map<string, City>();
  const apply = (city: string, fn: (r: City) => void) => {
    const key = cityOf(city),
      id = key.toLowerCase();
    if (!cities.has(id)) cities.set(id, empty(key));
    fn(cities.get(id)!);
    fn(all);
  };
  const inRange = (s?: string | null) => !!s && s >= from && s <= to;
  for (const row of ads.rows) apply(row.city, (c) => (c.ads += row.cents));
  for (const lead of places.values())
    if (inRange(lead.cohort)) apply(lead.city, (c) => c.leads++);
  for (const v of feed.appointments ?? []) {
    if (v.state === "excluded" || !v.day) continue;
    const lead = places.get(v.lead ?? "");
    if (!inRange(basis === "leads" ? lead?.cohort : v.day)) continue;
    if (v.state === "attended" && v.day <= feed.today)
      apply(lead?.city ?? other, (c) => c.shows++);
    else if (v.state === "missed" && v.day <= feed.today)
      apply(lead?.city ?? other, (c) => c.missed++);
    else if (v.state === "open" || v.day > feed.today)
      apply(lead?.city ?? other, (c) => c.open++);
  }
  const paid = new Set<Day>();
  const used: PayPeriod[] = [];
  function hours(
    d: Day,
    worked: number,
    training: number,
    amount: number,
    trainingCost: number,
    partial: boolean,
  ) {
    const grouped = new Map<string, Work>();
    for (const part of d.parts) {
      const key = JSON.stringify([part.city, part.cohort]);
      const row = grouped.get(key) ?? { ...part, seconds: 0, calls: 0 };
      row.seconds += part.seconds;
      row.calls += part.calls;
      grouped.set(key, row);
    }
    const parts = grouped.size
      ? [...grouped.values()]
      : [{ city: other, cohort: d.date, seconds: 0, calls: 0 }];
    const byTalk = parts.some((p) => p.seconds > 0),
      weights = parts.map((p) => (byTalk ? p.seconds : p.calls));
    const [work, train, wage, extra] = [
      worked,
      training,
      amount,
      trainingCost,
    ].map((n) => split(n, weights));
    let included = false;
    parts.forEach((part, i) => {
      if (!inRange(basis === "leads" ? part.cohort : d.date)) return;
      included = true;
      apply(part.city, (c) => {
        const p = c[d.rep];
        p.talk += part.seconds;
        p.worked += work[i];
        p.training += train[i];
        p.wages += wage[i];
        p.trainingCost += extra[i];
        p.allocated ||=
          partial || basis === "leads" || (c !== all && grouped.size > 1);
      });
    });
    return included;
  }
  type Booking = Place & { date: string };
  function bonuses(
    rep: Rep,
    bookings: Booking[],
    amount: number,
    expected: number,
    date: string,
  ) {
    if (!bookings.length && !expected && !amount) return false;
    const items = bookings.length
      ? bookings
      : [{ city: other, cohort: date, date }];
    const values = split(
      amount,
      items.map(() => 1),
    );
    let included = false;
    items.forEach((b, i) => {
      if (!inRange(basis === "leads" ? b.cohort : b.date)) return;
      included = true;
      apply(b.city, (c) => {
        const p = c[rep];
        p.bonuses += values[i];
        p.bookings += Number(!!bookings.length);
        p.allocated ||= expected !== bookings.length;
      });
    });
    return included;
  }
  const booked = (d: Day) => d.bookings.map((b) => ({ ...b, date: d.date }));
  for (const invoice of periods) {
    const {
      rep,
      period_from: first,
      period_to: last,
      hourly_cents: rate,
    } = invoice;
    const group = days.filter(
      (d) => d.rep === rep && d.date >= first && d.date <= last,
    );
    if (group.some((d) => paid.has(d))) throw Error("Overlapping pay periods");
    if (!group.length)
      group.push({
        rep,
        date: last,
        hours: 0,
        bookings: [],
        parts: [],
      });
    const weights = group.map((d) => hundred(d.hours));
    const work = hundred(invoice.sales_hours),
      training = hundred(invoice.training_hours);
    const [sales, train, wage, extra] = [
      work,
      training,
      Math.round((work * rate) / 100),
      Math.round(((work + training) * rate) / 100) -
        Math.round((work * rate) / 100),
    ].map((n) => split(n, weights));
    let included = false;
    group.forEach((d, i) => {
      paid.add(d);
      const hit = hours(
        d,
        sales[i],
        train[i],
        wage[i],
        extra[i],
        first < from || last > to,
      );
      included ||= hit;
    });
    const list = group.flatMap(booked);
    const special = invoice.special_date;
    const regular = bonuses(
      rep,
      list.filter((b) => b.date !== special),
      invoice.bonus_cents - invoice.special_cents,
      invoice.booking_count - invoice.special_count,
      first,
    );
    const exceptional =
      special &&
      bonuses(
        rep,
        list.filter((b) => b.date === special),
        invoice.special_cents,
        invoice.special_count,
        special,
      );
    if (included || regular || exceptional) used.push(invoice);
  }
  // Only invoices create dollars. Work without an invoice can never turn
  // into a fabricated wage or bonus, even if the CRM has a default rate.
  for (const d of days) {
    if (paid.has(d)) continue;
    const places = [...d.bookings];
    if (d.hours > 0) {
      if (d.parts.length) places.push(...d.parts);
      else places.push({ city: other, cohort: d.date });
    }
    for (const place of places) {
      if (inRange(basis === "leads" ? place.cohort : d.date))
        apply(place.city, (c) => {
          c[d.rep].pending = true;
        });
    }
  }
  const rows = [...cities.values()].sort(
    (a, b) =>
      b.shows - a.shows || cost(b) - cost(a) || a.city.localeCompare(b.city),
  );
  return {
    all,
    rows,
    used,
    source: ads.source,
    from,
    to,
    basis,
  };
}
// Keep invoice lines, phone activity and individual pay off the client.
export function reportSummary(data: ReturnType<typeof cityReport>) {
  const verified = data.source === "Meta" || data.source === "Verified import";
  const row = (c: City) => {
    const resolved = c.shows + c.missed;
    const invoiced = data.used.length > 0 && validPay(c);
    // Separate the recorded components from a fully reconciled cost.
    // Never substitute zero for an unrecorded cost or hide a known amount.
    const hasAds = verified || (data.source === "Recorded only" && c.ads > 0);
    const hasPay = invoiced || wages(c) > 0;
    return {
      city: c.city,
      marketing: verified ? perShow(c.ads, c.shows) : null,
      labour: invoiced ? perShow(wages(c), c.shows) : null,
      total: verified && invoiced ? perShow(cost(c), c.shows) : null,
      recordedMarketing: hasAds ? perShow(c.ads, c.shows) : null,
      recordedLabour: hasPay ? perShow(wages(c), c.shows) : null,
      subtotal:
        hasAds || hasPay
          ? perShow((hasAds ? c.ads : 0) + (hasPay ? wages(c) : 0), c.shows)
          : null,
      showRate: resolved ? c.shows / resolved : null,
      hasShows: c.shows > 0,
      allocated: invoiced && (c.Nina.allocated || c.Bec.allocated),
    };
  };
  return {
    all: row(data.all),
    rows: data.rows
      .filter((c) => c.city !== other || c.shows || c.missed)
      .map(row),
  };
}
export type Report = ReturnType<typeof reportSummary>;
