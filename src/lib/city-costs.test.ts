import { test, expect } from "bun:test";
import {
  activeCall,
  cityReport,
  reportSummary,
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
    hours: 2,
    parts: [{ ...a, seconds: 100, calls: 1 }],
    bookings: [a, a],
  },
  {
    rep: "Nina",
    date: second,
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
};
test("invoices include training and the special bonus once and exclude uninvoiced work", () => {
  const { all, rows, used } = cityReport(base);
  expect(all.Nina.wages).toBe(18000);
  expect(all.Nina.trainingCost).toBe(3000);
  expect(all.Nina.bonuses).toBe(10000);
  expect(all.Nina.pending).toBeFalse();
  expect(labour(all.Bec)).toBe(0);
  expect(all.Bec.pending).toBeTrue();
  expect(all.ads).toBe(12445);
  expect(cost(all)).toBe(43445);
  expect(used).toEqual([period]);
  expect(rows.find((x) => x.city === "Unassigned")?.Bec.pending).toBeTrue();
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
test("pending invoice never adds a default wage or bonus to the cost per show", () => {
  const r = cityReport({ ...base, days: [days[2]], periods: [] });
  expect(validPay(r.all)).toBeFalse();
  expect(wages(r.all)).toBe(0);
  expect(reportSummary(r).all).toMatchObject({
    marketing: 12445,
    labour: null,
    total: null,
    showRate: 0.5,
  });
  expect(reportSummary(cityReport(base)).all.total).toBeNull();
});
test("no talk time divides the invoice across actual call counts", () => {
  const d = {
    ...days[1],
    parts: days[1].parts.map((p) => ({ ...p, seconds: 0 })),
  };
  const r = cityReport({ ...base, days: [d] });
  expect(r.rows.find((x) => x.city === "Perth")?.Nina.wages).toBe(12000);
  expect(r.rows.find((x) => x.city === "Sydney")?.Nina.wages).toBe(6000);
});
test("the invoice wins when booked counts differ and no payroll details get sent", () => {
  const r = cityReport({
    ...base,
    days: days.slice(0, 2),
    periods: [{ ...period, booking_count: 4 }],
  });
  expect(r.all.Nina.bonuses).toBe(10000);
  const result = reportSummary(r);
  expect(result.all).toMatchObject({
    marketing: 12445,
    labour: 31000,
    total: 43445,
    showRate: 0.5,
  });
  for (const hidden of [
    "Nina",
    "Bec",
    "notices",
    "used",
    "training_hours",
    "bonus_cents",
  ])
    expect(JSON.stringify(result)).not.toContain(hidden);
  expect(() => cityReport({ ...base, periods: [period, period] })).toThrow(
    "Overlapping",
  );
});
test("show rates count only resolved appointments for the chosen dates and city", () => {
  const firstDay = reportSummary(cityReport({ ...base, to: first }));
  expect(firstDay.all.showRate).toBeNull();
  const right = reportSummary(cityReport({ ...base, from: second }));
  expect(right.all.showRate).toBe(0.5);
  expect(right.rows.find((r) => r.city === "Perth")?.showRate).toBe(1);
  expect(right.rows.find((r) => r.city === "Sydney")).toMatchObject({
    showRate: 0,
    marketing: null,
    labour: null,
    total: null,
  });
  expect(
    reportSummary(cityReport({ ...base, to: first, basis: "leads" })).all
      .showRate,
  ).toBe(1);
  expect(
    reportSummary(cityReport({ ...base, from: second, basis: "leads" })).all
      .showRate,
  ).toBe(0);
});
test("all cities uses total outcomes and unrounded costs before dividing", () => {
  const feedWithVisits = {
    ...feed,
    appointments: [
      ...feed.appointments!,
      { lead: "1", state: "attended" as const, day: second, booked: first },
    ],
  };
  const r = reportSummary(
    cityReport({
      ...base,
      feed: feedWithVisits,
      days: days.slice(0, 2),
      periods: [{ ...period, bonus_cents: 10001 }],
    }),
  );
  expect(r.all).toMatchObject({
    marketing: 6223,
    labour: 15501,
    total: 21723,
    showRate: 2 / 3,
  });
  const unverified = reportSummary(
    cityReport({
      ...base,
      ads: { ...base.ads, source: "Recorded only" },
      days: days.slice(0, 2),
    }),
  );
  expect(unverified.all).toMatchObject({
    marketing: null,
    labour: 31000,
    total: null,
    showRate: 0.5,
  });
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

import { cityMarketing, verifiedDays } from "./city-marketing";
import {
  LEGAL_AD_ACCOUNT,
  LEGAL_AD_CAMPAIGNS,
} from "@/legal/lib/legal-spend-import";
test("only the right Meta account and exact campaign list can verify a zero-spend day", () => {
  const d = {
    date: "2026-12-24",
    synced_at: "2026-12-25T01:00:00Z",
    account_id: "act_" + LEGAL_AD_ACCOUNT,
    campaign_ids: [...LEGAL_AD_CAMPAIGNS],
  };
  const today = "2027-01-01";
  for (const account_id of [LEGAL_AD_ACCOUNT, d.account_id]) {
    const get = cityMarketing(
      { ...feed, business: "legal", today },
      [{ ...d, account_id }],
      null,
    );
    expect(get(d.date, d.date)).toEqual({
      source: "Verified import",
      rows: [],
    });
    expect(get("2026-12-23", d.date).source).toBe("Unavailable");
  }
  expect(verifiedDays([{ ...d, account_id: "act_x" }], today).size).toBe(0);
  expect(
    verifiedDays([{ ...d, synced_at: "2026-12-24T01:00:00Z" }], today).size,
  ).toBe(0);
  const historical = { ...d, campaign_ids: d.campaign_ids.slice(0, 5) };
  expect(verifiedDays([historical], today).size).toBe(0);
  expect(
    verifiedDays([{ ...historical, date: "2026-10-13" }], today).size,
  ).toBe(1);
});
test("historical campaigns and direct daily spend are filtered by exact dates without double counting", () => {
  const ads = cityMarketing(
    feed,
    [],
    [
      { day: first, campaign: "Melbourne", cents: 5000 },
      { day: second, campaign: "Perth", cents: 6000 },
    ],
  );
  expect(ads(second, second).rows.map((r) => r.cents)).toEqual([6000]);
  expect(ads(first, second).rows.map((r) => r.cents)).toEqual([5000, 6000]);
});
test("unmatched work cannot erase invoices or promote a subtotal to the full cost", () => {
  const row = reportSummary(cityReport(base)).all;
  expect(row.recordedLabour).toBe(31000);
  expect(row.subtotal).toBe(43445);
  expect(row.total).toBeNull();
  const noPay = reportSummary(cityReport({ ...base, periods: [] })).all;
  expect(noPay.recordedLabour).toBeNull();
  expect(noPay.subtotal).toBe(12445);
  expect(noPay.total).toBeNull();
});
