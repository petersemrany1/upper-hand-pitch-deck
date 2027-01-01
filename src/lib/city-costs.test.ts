import { test, expect } from "bun:test";
import {
  activeCall,
  cityReport,
  split,
  cost,
  labour,
  validPay,
  perShow,
  wages,
  type Day,
  type PayPeriod,
} from "./city-costs";
import { emptyEvent } from "./ad-doctor/evidence";
import { readView } from "./ad-doctor/workspace";
import type { Feed } from "./ad-doctor/engine";
const first = "2025-02-28",
  second = "2025-03-01",
  today = "2025-03-02";
const a = { city: "Perth", cohort: first },
  b = { city: "Sydney", cohort: second };
const feed: Feed = {
  business: "hair",
  today,
  start: first,
  end: today,
  gaps: [],
  warnings: [],
  delivery: [],
  ads: [],
  events: [
    emptyEvent("1", first + "T00:00Z", "", "Perth"),
    emptyEvent("2", second + "T00:00Z", "", "Sydney"),
  ],
  appointments: [
    { lead: "1", state: "attended", day: second, booked: first },
    { lead: "2", state: "missed", day: second, booked: second },
    { lead: "2", state: "open", day: second, booked: second },
    { lead: "2", state: "attended", day: "2025-03-12", booked: second },
    { lead: "2", state: "excluded", day: second, booked: second },
  ],
};
const period: PayPeriod = {
  rep: "Nina",
  period_from: first,
  period_to: second,
  sales_hours: 6,
  training_hours: 1,
  hourly_cents: 3000,
  booking_count: 3,
  bonus_cents: 10000,
  special_date: second,
  special_count: 1,
  special_cents: 5000,
};
const days: Day[] = [
  {
    rep: "Nina",
    date: first,
    rate: 3000,
    bonus: 2500,
    hours: 2,
    parts: [{ ...a, seconds: 100, calls: 1 }],
    bookings: [a, a],
  },
  {
    rep: "Nina",
    date: second,
    rate: 3000,
    bonus: 2500,
    hours: 4,
    parts: [
      { ...a, seconds: 90, calls: 2 },
      { ...b, seconds: 30, calls: 1 },
    ],
    bookings: [b],
  },
  {
    rep: "Bec",
    date: second,
    rate: 4000,
    bonus: 2500,
    hours: 1,
    parts: [],
    bookings: [a],
  },
];
const base: Parameters<typeof cityReport>[0] = {
  from: first,
  to: second,
  basis: "work",
  feed,
  days,
  periods: [period],
  ads: {
    source: "Meta",
    rows: [
      { city: "PERTH", cents: 12345 },
      { city: "Sydney", cents: 100 },
    ],
  },
  unassigned: [],
};
test("one invoice replaces the estimate, including training and the special rate only once", () => {
  const { all, rows, used } = cityReport(base);
  expect(all.Nina.wages).toBe(18000);
  expect(all.Nina.trainingCost).toBe(3000);
  expect(all.Nina.bonuses).toBe(10000);
  expect(all.Nina.estimated).toBeFalse();
  expect(labour(all.Bec)).toBe(6500);
  expect(all.Bec.estimated).toBeTrue();
  expect(all.ads).toBe(12445);
  expect(cost(all)).toBe(49945);
  expect(used).toEqual([period]);
  expect(rows.find((x) => x.city === "Unassigned")?.Bec.wages).toBe(4000);
  expect(rows.find((x) => x.city === "Sydney")?.Nina.bonuses).toBe(5000);
  expect(rows.reduce((s, r) => s + cost(r), 0)).toBe(cost(all));
  expect(all.shows).toBe(1);
  expect(all.open).toBe(1);
});
test("neighbouring ranges reproduce the invoice cents and never include future or unmarked visits", () => {
  const left = cityReport({ ...base, to: first }).all,
    right = cityReport({ ...base, from: second }).all;
  expect(wages(left) + wages(right)).toBe(wages(cityReport(base).all));
  expect(left.shows).toBe(0);
  expect(right.shows).toBe(1);
  expect(right.Nina.allocated).toBeTrue();
  expect(right.Nina.bonuses).toBe(5000);
  expect(perShow(5500, 0)).toBeNull();
  expect(perShow(5500, 3)).toBe(1833);
});
test("lead-date mode includes later work and visits but excludes a different cohort", () => {
  const r = cityReport({ ...base, to: first, basis: "leads" }).all;
  expect(r.shows).toBe(1);
  expect(r.Nina.worked).toBe(500);
  expect(r.Nina.bonuses).toBe(5000);
  expect(r.leads).toBe(1);
});
test("no invoice or rate does not fabricate actual pay", () => {
  const r = cityReport({
    ...base,
    days: [{ ...days[2], rate: null }],
    periods: [],
  });
  expect(validPay(r.all)).toBeFalse();
  expect(r.notices.length).toBeGreaterThan(0);
});
test("zero talk uses call counts, unowned bookings are flagged and missing data is never silently allocated", () => {
  const d = {
    ...days[1],
    parts: days[1].parts.map((p) => ({ ...p, seconds: 0 })),
  };
  const r = cityReport({
    ...base,
    days: [d],
    periods: [],
    unassigned: [first],
  });
  expect(r.rows.find((x) => x.city === "Perth")?.Nina.wages).toBe(8000);
  expect(r.unknown).toBe(1);
  expect(r.notices.join()).toContain("call count");
});
test("mismatched invoice and bookings preserve invoice totals", () => {
  const r = cityReport({ ...base, periods: [{ ...period, booking_count: 4 }] });
  expect(r.all.Nina.bonuses).toBe(10000);
  expect(r.notices.join()).toContain("3 bonuses invoiced for 2");
  expect(() => cityReport({ ...base, periods: [period, period] })).toThrow(
    "Overlapping",
  );
});
test("no inbound missed call minimum, outbound activity retained", () => {
  expect(
    activeCall({
      direction: "inbound",
      duration_seconds: 0,
      call_status: "no-answer",
    }),
  ).toBeFalse();
  expect(
    activeCall({
      direction: "inbound",
      duration_seconds: 5,
      call_status: "completed",
    }),
  ).toBeTrue();
  expect(
    activeCall({
      direction: "outbound",
      duration_seconds: 0,
      call_status: "no-answer",
    }),
  ).toBeTrue();
});
test("money allocations conserve the full amount including remainders", () => {
  for (const w of [
    [0, 0, 0],
    [1, 3, 5, 10],
    [0, 9999, 1],
    [1, 1, 1],
    [9, 4, 8, 66],
  ]) {
    for (const n of [0, 1, 2, 13, 2000, 115501])
      expect(split(n, w).reduce((a, b) => a + b, 0)).toBe(n);
  }
});
test("city URL never turns into a payroll screen for the partner ad account", () => {
  expect(
    readView({ account: "legal", view: "cities", basis: "leads" }).view,
  ).toBe("cities");
  expect(readView({ account: "partners", view: "cities" }).view).toBe(
    "overview",
  );
});
