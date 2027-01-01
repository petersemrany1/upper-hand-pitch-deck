import { describe, expect, it } from "bun:test";
import {
  COST_PER_SHOW_GOAL,
  goalForBiz,
  isOwnerEmail,
  legalYear,
  oneIn,
  overall,
  showRate,
} from "./owner-dashboard";
import { activity, classifyVisits, marketing, sales, type Dial, type Visit } from "./owner-metrics";
import type { Feed } from "./ad-doctor/engine";

const now = new Date("2026-12-21T03:00:00Z");
const today = "2026-12-21";
const visit = (id: string, overrides: Partial<Visit> = {}): Visit => ({
  id,
  lead_id: id,
  booked_at: "2026-12-02T00:00:00Z",
  appointment_date: "2026-12-11",
  appointment_time: "10:30am",
  status: "confirmed",
  outcome: "show",
  disqualified_at: null,
  ...overrides,
});
const visits = (...rows: Visit[]) => classifyVisits(rows, today, now);
const enq = (id: string) => ({ id, created: "2026-12-01T00:00:00Z", tracking: { snake: "123" } });
const dial = (id: string, overrides: Partial<Dial> = {}): Dial => ({
  lead_id: id,
  direction: "outbound",
  status: "no-answer",
  called_at: "2026-12-01T04:00:00Z",
  ...overrides,
});
function feed(cents = 100000): Feed {
  return {
    business: "hair",
    today,
    start: "2026-12-01",
    end: today,
    events: [],
    warnings: [],
    gaps: [],
    ads: [{ key: "ad", name: "A", id: "123", set: "A", city: "Sydney", campaign: "Hair" }],
    delivery: [{ key: "ad", day: "2026-12-01", spend: cents, impressions: 1000 }],
  };
}
describe("owner home", () => {
  it("protects owner-only data", () => {
    expect(isOwnerEmail("PeterSemrany1@gmail.com")).toBe(true);
    expect(isOwnerEmail("nina@gobold.com.au")).toBe(false);
    expect(isOwnerEmail(null)).toBe(false);
  });
  it("rolls saved monthly goals into the annual goal", () => {
    const saved = { legal: {}, hair: {} };
    expect(goalForBiz("hair", "2026-12", saved)).toBeNull();
    expect(goalForBiz("legal", "2026-12", saved)).toBeNull();
    expect(legalYear([], saved).reduce((n, r) => n + r.goal, 0)).toBe(1240);
    const rows = legalYear([18], { ...saved, legal: { "2027-01": 42 } });
    expect(rows[0]).toEqual({ month: "2027-01", goal: 42, shows: 18 });
    expect(rows.reduce((n, r) => n + r.goal, 0)).toBe(1252);
  });
  it("uses booking date for volume and due appointment date for attendance", () => {
    const rows = visits(
      visit("old", { booked_at: "2026-11-30T12:59:59Z" }),
      visit("edge", { booked_at: "2026-11-30T13:00:00Z", appointment_date: "2027-01-02" }),
      visit("markedEarly", { appointment_date: "2026-12-22", outcome: "noshow" }),
      visit("pending", { outcome: null }),
      visit("cancelled", { outcome: "cancelled" }),
      visit("disqualified", { disqualified_at: "2026-12-10T04:00:00Z" }),
      visit("no", { outcome: "no_show" }),
      visit("no", { outcome: "no_show" }),
      visit("futureBooking", { booked_at: "2026-12-21T03:01:00Z" }),
    );
    const { activity: a } = activity("hair", rows, today);
    expect(a).toMatchObject({ shows: 1, missed: 1, upcoming: 0, awaiting: 1, bookings: 6 });
    expect(a.dailyBookings[0]).toBe(1);
    expect(a.dailyShows[10]).toBe(1);
    expect(a.dailyBookings.reduce((x, y) => x + y, 0)).toBe(a.bookings);
    expect(showRate(a.shows, a.missed)).toBe(0.5);
  });
  it("respects the clinic's time zone and keeps unknown times out today", () => {
    const rows = visits(
      visit("earlier", { appointment_date: today, appointment_time: "12:30pm" }),
      visit("perth", {
        appointment_date: today,
        appointment_time: "12:30:00",
        zone: "Australia/Perth",
        outcome: null,
      }),
      visit("missing", { appointment_date: today, appointment_time: null }),
    );
    expect(activity("hair", rows, today).activity).toMatchObject({ shows: 1, upcoming: 1 });
  });
  it("deduplicates only eligible repeated Legal misses per firm and lead", () => {
    const miss = { firm_id: "f", lead_id: "l", outcome: null, status: "no_show" };
    const rows = visits(
      visit("1", miss),
      visit("2", miss),
      visit("3", { ...miss, appointment_date: "2026-12-28" }),
      visit("4", { ...miss, firm_id: "other" }),
      visit("5", { outcome: "signed" }),
      visit("6", { status: "cancelled" }),
    );
    expect(activity("legal", rows, today).activity).toMatchObject({
      bookings: 6,
      shows: 1,
      missed: 2,
      upcoming: 0,
    });
  });
  it("weights overall show rate by recorded outcomes", () => {
    const h = activity(
      "hair",
      visits(visit("1"), visit("2"), visit("3", { outcome: "noshow" })),
      today,
    ).activity;
    const l = activity("legal", visits(visit("4")), today).activity;
    expect(overall(h, l)).toEqual({ shows: 3, missed: 1, bookings: 4, rate: 0.75 });
    expect(showRate(0, 0)).toBeNull();
    expect(showRate(0, 4)).toBe(0);
  });
  it("counts a called lead once across dials and rebooks, without credit for earlier bookings", () => {
    const calls = [
      dial("a"),
      dial("a", { status: "completed" }),
      dial("b"),
      dial("c", { status: "skipped" }),
      dial("old"),
      dial("d", { direction: "inbound" }),
      dial("f", { status: "queued" }),
      dial("g", { status: "busy" }),
    ];
    const rows = visits(
      visit("a"),
      visit("a2", { lead_id: "a" }),
      visit("c"),
      visit("e"),
      visit("b", { booked_at: "2026-12-01T01:00:00Z" }),
    );
    expect(sales(["a", "b", "c", "d", "e", "f", "g"].map(enq), calls, rows)).toEqual({
      leads: 7,
      called: 3,
      converted: 1,
    });
    expect(oneIn(1, 3)).toBe("1 in 3");
    expect(oneIn(0, 5)).toBe("0 in 5");
    expect(oneIn(0, 0)).toBe("—");
    expect(oneIn(3, 10)).toBe("1 in 3.3");
  });
  it("matches Ad Doctor for 25 bookings, 10 due with results and 8 attended", () => {
    const ids = Array.from({ length: 25 }, (_, i) => String(i));
    const rows = visits(
      ...ids.map((id, i) =>
        visit(
          id,
          i < 8
            ? {}
            : i < 10
              ? { outcome: "noshow" }
              : i < 23
                ? { appointment_date: "2026-12-27" }
                : { outcome: null },
        ),
      ),
    );
    const result = marketing("hair", feed(655065), ids.map(enq), rows, today)!;
    expect(result).toMatchObject({ booked: 25, resolved: 10, attended: 8, billable: 8 });
    expect(result.cost).toBeCloseTo(((6550.65 / 25) * 10) / 8, 6);
    expect(result.share).toBeCloseTo(327.5325 / 800, 6);
    expect(result.roas).toBeCloseTo((8 * 800) / 6550.65, 6);
    expect(COST_PER_SHOW_GOAL).toEqual({ hair: 160, legal: 370 });
  });
  it("does not credit non-ad bookings, free shows, or repeat appointments with extra revenue", () => {
    const list = [
      enq("a"),
      enq("b"),
      { id: "c", created: enq("c").created, tracking: { source: "manual" } },
      { ...enq("d"), tracking: { snake: "000" } },
    ];
    const rows = visits(
      visit("a"),
      visit("b", { free: true }),
      visit("c"),
      visit("d"),
      visit("repeat", { lead_id: "a" }),
    );
    expect(marketing("legal", feed(), list, rows, today)).toMatchObject({
      matched: 2,
      unmatched: 1,
      booked: 2,
      billable: 1,
      cost: 500,
      roas: 1.85,
    });
  });
  it("holds figures back for pending outcomes, zero spend, stale imports and zero shows", () => {
    const pending = visits(visit("a", { appointment_date: "2026-12-25" }));
    expect(marketing("hair", feed(), [enq("a")], pending, today)).toMatchObject({
      roas: null,
      cost: null,
      resolved: 0,
    });
    expect(
      marketing("hair", feed(), [enq("a")], visits(visit("a", { outcome: "noshow" })), today),
    ).toMatchObject({ cost: null, roas: 0 });
    expect(marketing("hair", feed(0), [enq("a")], visits(visit("a")), today)).toMatchObject({
      cost: null,
      roas: null,
    });
    expect(marketing("legal", { ...feed(), unreliableSpend: true }, [], [], today)).toBeNull();
    expect(marketing("legal", feed(), [], [], "2026-11-30")).toBeNull();
  });
});

it("keeps inbound calls, unknown call states and failed or queued dials out of the booking ratio", () => {
  const invalid = [
    dial("a", { direction: null }),
    dial("b", { status: null }),
    dial("c", { status: "failed" }),
    dial("d", { status: "queued" }),
  ];
  expect(sales(["a", "b", "c", "d"].map(enq), invalid, visits(visit("b")))).toEqual({
    leads: 4,
    called: 0,
    converted: 0,
  });
});

import { monthCalendar, project, salesDay, type Shift, type Outlook } from "./owner-outlook";
import { add, amounts, feesForMonth, clinicPrice, firmPrice, type Finance } from "./owner-finance";
import { hairLabour, legalLabour } from "./owner-labour";

describe("owner revenue and gross profit", () => {
  const a = { ...activity("hair", [], today).activity, bookings: 53, shows: 29, missed: 11, upcoming: 13 };
  const outlook = (wages: number): Outlook => ({
    decision: "regular",
    history: null,
    days: [],
    adDaily: 0,
    ninaDays: 0,
    priorRate: null,
    weighted: { fees: 0, bookings: 0, inMonth: 0, ads: 0, wages, bonuses: 0 },
  });
  const f: Finance = {
    outlook: outlook(553150),
    earned: [{ count: 29, cents: 80000 }],
    remaining: [{ count: 13, cents: 80000 }],
    freeShows: 0,
    freeUpcoming: 0,
    firmRateShows: 0,
    listRateShows: 0,
    standardRateShows: 0,
    unpricedShows: 0,
    wages: { wages: 239612, bonuses: 265000, missingHours: 0, missingBonuses: 0, unassignedCalls: 0 },
    ads: 657003,
  };
  it("adds only remaining appointment revenue to confirmed shows and forecasts costs to month end", () => {
    const hair = amounts(f, a);
    expect(hair).toMatchObject({
      rate: 0.725,
      earned: 2320000,
      additionalRevenue: 754000,
      forecastRevenue: 3074000,
      costs: 1161615,
      additionalCosts: 553150,
      forecastCosts: 1714765,
      profit: 1158385,
      forecastProfit: 1359235,
      partial: false,
    });
    expect(amounts(f, { ...a, bookings: 90 })).toEqual(hair);
    expect(amounts(f, a, true)).toMatchObject({
      rate: 0.75,
      earned: 2320000,
      forecastRevenue: 3100000,
      forecastProfit: 1385235,
    });
    const legal = amounts(
      {
        ...f,
        outlook: outlook(200),
        earned: [{ count: 4, cents: 185000 }],
        remaining: [],
        ads: 0,
        wages: { ...f.wages!, wages: 420, bonuses: 0 },
      },
      { ...a, shows: 4, missed: 0, bookings: 0, upcoming: 0 },
    );
    expect(legal.forecastRevenue).toBe(740000);
    expect(add(hair.earned, legal.earned)).toBe(3060000);
    expect(add(hair.forecastRevenue, legal.forecastRevenue)).toBe(3814000);
    expect(add(hair.forecastProfit, legal.forecastProfit)).toBe(2098615);
  });
  it("only prices open, future visits this month regardless of when they were booked", () => {
    const later = { appointment_date: "2026-12-29", outcome: null };
    const rows = visits(
      visit("a", { booked_at: "2026-11-20T00:00:00Z", feeCents: 100000 }),
      visit("b", { ...later, appointment_date: "2027-01-05", feeCents: 185000 }),
      visit("c", { appointment_date: today, appointment_time: "6pm", outcome: null, feeCents: 180000 }),
      visit("d", { outcome: "no_show", feeCents: 185000 }),
      visit("e", { outcome: null, feeCents: 185000 }),
      visit("f", { free: true }),
      visit("g", { ...later, disqualified_at: "2026-12-10T00:00:00Z" }),
      visit("h", { ...later, status: "cancelled" }),
      visit("i", { feeCents: 0 }),
      visit("j"),
      visit("j"),
      visit("old-booking", { ...later, booked_at: "2026-11-20T00:00:00Z", feeCents: 185000 }),
      visit("old-booking", { ...later, booked_at: "2026-11-20T00:00:00Z", feeCents: 185000 }),
      visit("free", { ...later, free: true }),
      visit("early-miss", { ...later, outcome: "no_show" }),
      visit("early-show", { ...later, outcome: "show" }),
      visit("no-time", { ...later, appointment_date: today, appointment_time: null }),
      visit("bad-time", { ...later, appointment_date: today, appointment_time: "invalid" }),
      visit("earlier", { ...later, appointment_date: today, appointment_time: "10:30am" }),
      visit("no-day", { ...later, appointment_date: null }),
    );
    expect(feesForMonth("legal", rows, today)).toEqual({
      earned: [
        { count: 1, cents: 100000 },
        { count: 1, cents: 185000 },
      ],
      freeShows: 2,
      freeUpcoming: 1,
      firmRateShows: 0,
      listRateShows: 0,
      standardRateShows: 1,
      unpricedShows: 0,
      remaining: [
        { count: 1, cents: 180000 },
        { count: 1, cents: 185000 },
      ],
    });
    expect(activity("legal", rows, today).activity).toMatchObject({ upcoming: 3, awaiting: 2 });
  });
  it("moves a visit out of the forecast exactly once when its result is recorded", () => {
    const total = (day: string, outcome: string | null) => {
      const rows = visits(
        visit("served"),
        visit("miss", { outcome: "no_show" }),
        visit("next", { appointment_date: day, outcome }),
      );
      return amounts({ ...f, ...feesForMonth("hair", rows, today) }, activity("hair", rows, today).activity);
    };
    expect(total("2026-12-24", null)).toMatchObject({ earned: 80000, forecastRevenue: 120000 });
    expect(total("2026-12-20", null)).toMatchObject({ earned: 80000, forecastRevenue: 80000 });
    expect(total("2026-12-20", "show")).toMatchObject({ earned: 160000, forecastRevenue: 160000 });
    expect(total("2026-12-20", "no_show")).toMatchObject({ earned: 80000, forecastRevenue: 80000 });
  });
  it("uses the Sydney calendar including leap years and stops extending costs at month end", () => {
    expect(monthCalendar("2028-02-28").length).toBe(29);
    for (const date of ["2026-12-31", "2027-04-30", "2028-02-29"]) {
      const plan = project({
        business: "legal",
        today: date,
        visits: [],
        sales: f.wages!,
        spend: [],
        shifts: [],
        capacity: null,
      });
      const actual = amounts({ ...f, remaining: [], outlook: plan }, a);
      expect(actual.additionalCosts).toBe(0);
      expect(actual.forecastProfit).toBe(actual.profit);
    }
  });
  it("keeps actuals visible if the forecast source fails", () => {
    expect(amounts({ ...f, outlook: null }, a)).toMatchObject({
      earned: 2320000,
      profit: 1158385,
      forecastRevenue: null,
      forecastProfit: null,
    });
  });
  it("keeps legitimate zeros, losses and missing inputs distinct", () => {
    const empty = { ...f, earned: [] };
    expect(amounts(empty, a).profit).toBe(-1161615);
    expect(amounts(empty, { ...a, shows: 0 }).forecastRevenue).toBe(0);
    expect(amounts(empty, { ...a, shows: 0, missed: 0 }).forecastRevenue).toBeNull();
    expect(amounts({ ...empty, remaining: [] }, { ...a, shows: 0, missed: 0 }).forecastRevenue).toBe(0);
    expect(add(null, 1000)).toBeNull();
    for (const key of ["ads", "wages"] as const)
      expect(amounts({ ...f, [key]: null }, a)).toMatchObject({
        profit: null,
        forecastProfit: null,
        forecastRevenue: 3074000,
      });
  });
  it("finds paid clinic slots after free trials and falls back to the listed rate", () => {
    const pack = {
      clinic_id: "h",
      pack_size: 2,
      pack_type: "paid",
      date_paid: null,
      purchased_at: "2026-12-01",
      created_at: "2026-12-01",
      amount_paid_ex_gst: 1500,
    };
    const lookup = clinicPrice(
      [pack, { ...pack, pack_type: "goodwill", date_paid: "2026-11-30" }],
      [{ id: "h", price_per_booking: 800 }],
    );
    expect(lookup("h", 3)).toEqual({ feeCents: 75000, feeSource: "pack" });
    expect(lookup("h", 5)).toEqual({ feeCents: 80000, feeSource: "list" });
  });
  it("uses a consistent firm fee for confirmed shows even if the booking predates this month", () => {
    const pack = {
      id: "a",
      firm_id: "f",
      status: "completed",
      pack_size: 10,
      price_per_show: 1850,
      price_per_show_cents: 185000,
    };
    const price = firmPrice([
      pack,
      { ...pack, id: "b", status: "active" },
      { ...pack, id: "other", firm_id: "other", price_per_show_cents: 100000 },
    ]);
    const fee = price("f", null);
    expect(fee).toEqual({ feeCents: 185000, feeSource: "firm" });
    expect(price("f", "other")).toEqual(fee);
    const rows = visits(
      visit("show", { ...fee, booked_at: "2026-11-20T00:00:00Z" }),
      visit("later", { ...fee, appointment_date: "2026-12-29" }),
      visit("miss", { ...fee, outcome: "no_show" }),
      visit("pending", { ...fee, outcome: null }),
      visit("trial", { ...fee, free: true }),
    );
    const fees = feesForMonth("legal", rows, today);
    expect(fees.firmRateShows).toBe(1);
    expect(amounts({ ...f, ...fees }, a).earned).toBe(185000);
  });
  it("uses linked pack fees including zero, then the firm's own weighted price", () => {
    const pack = {
      id: "p",
      firm_id: "f",
      status: "completed",
      pack_size: 10,
      price_per_show: 1800,
      price_per_show_cents: 185000,
    };
    const lookup = firmPrice([
      pack,
      { ...pack, id: "early", pack_size: 5, price_per_show: 1000, price_per_show_cents: null },
      { ...pack, id: "gift", price_per_show_cents: 0, firm_id: "other" },
      { ...pack, id: "x", status: "draft" },
    ]);
    expect(lookup("f", "p")).toEqual({ feeCents: 185000, feeSource: "pack" });
    expect(lookup("f", "early").feeCents).toBe(100000);
    expect(lookup("other", "gift").feeCents).toBe(0);
    expect(lookup("f", "gift")).toEqual({ feeCents: 156667, feeSource: "mixed" });
    expect(lookup("unknown", "p").feeCents).toBeUndefined();
    const rows = visits(visit("no-link", lookup("f", null)));
    const fees = feesForMonth("legal", rows, today);
    expect(fees.unpricedShows).toBe(1);
    expect(amounts({ ...f, ...fees }, a)).toMatchObject({
      earned: null,
      profit: null,
      forecastRevenue: null,
    });
  });
  it("prices recorded Hair shifts only once and flags missing hours and unmatched bonuses", () => {
    const wages = hairLabour(
      [
        { rep_name: "Rep", effective_hours: 2, hourly_cost: 70, bookings: 2, bonus_cost: 100 },
        { rep_name: "Rep", effective_hours: 0.4, hourly_cost: null, bookings: 0, bonus_cost: null },
      ],
      3,
    );
    expect(wages).toMatchObject({ wages: 7000, bonuses: 10000, missingHours: 0.4, missingBonuses: 1 });
    expect(amounts({ ...f, wages }, a).partial).toBe(true);
  });
  it("uses corrected Legal hours and explicit rep ownership before call attribution", () => {
    const call = {
      id: "c1",
      rep_id: "r",
      lead_id: "l",
      created_at: "2026-12-05T01:00:00Z",
      duration_seconds: 600,
      call_status: "completed",
      twilio_call_sid: "s",
    };
    const b = { lead_id: "l", booked_at: "2026-12-07T01:00:00Z" };
    expect(
      legalLabour(
        [call, call, { ...call, id: "c2", rep_id: null, twilio_call_sid: "s2" }],
        [{ rep_id: "r", work_date: "2026-12-05", hours: 2.5, note: "corrected" }],
        [
          { rep_id: "r", hourly_rate: 35, booking_bonus: 50 },
          { rep_id: "t", hourly_rate: 25, booking_bonus: 75 },
        ],
        [b, { ...b, booking_rep_id: "t" }, { ...b, lead_id: "missing" }],
      ),
    ).toEqual({
      wages: 8750,
      bonuses: 12500,
      missingHours: 0,
      missingBonuses: 1,
      unassignedCalls: 1,
    });
  });
});

it("excludes only Scott Logan from hourly and bonus costs without flagging his bookings as missing", () => {
  const scott = {
    rep_name: "  SCOTT  Logan ",
    effective_hours: 1,
    hourly_cost: 50,
    bookings: 1,
    bonus_cost: 75,
  };
  const hair = hairLabour(
    [scott, { ...scott, hourly_cost: null, bonus_cost: null }, { ...scott, rep_name: "Scott Jones" }],
    3,
  );
  expect(hair).toEqual({
    wages: 5000,
    bonuses: 7500,
    missingHours: 0,
    missingBonuses: 0,
    unassignedCalls: 0,
  });
  const b = { lead_id: "l", booked_at: "2026-12-10T00:00:00Z" };
  const c = {
    lead_id: "l",
    created_at: "2026-12-06T01:00:00Z",
    id: "x",
    rep_id: "s",
    duration_seconds: 60,
    call_status: "completed",
    twilio_call_sid: "sid",
  };
  const legal = legalLabour(
    [c],
    [{ rep_id: "s", work_date: "2026-12-06", hours: 2, note: "override" }],
    [
      { rep_id: "s", hourly_rate: 30, booking_bonus: 50 },
      { rep_id: "b", hourly_rate: 20, booking_bonus: 70 },
    ],
    [b, { ...b, booking_rep_id: "s" }, { ...b, booking_rep_id: "b" }],
    new Set(["s"]),
  );
  expect(legal).toEqual({ wages: 0, bonuses: 7000, missingHours: 0, missingBonuses: 0, unassignedCalls: 0 });
});

describe("Holiday forecast", () => {
  const shift = (work_date: string, bookings: number, name = "Bec Oconnell"): Shift => ({
    rep_name: name,
    rep_id: name,
    work_date,
    effective_hours: 3,
    hourly_rate: 35,
    booking_bonus: 50,
    bookings,
  });
  const shifts = [
    shift("2026-12-01", 2),
    shift("2026-12-02", 0),
    shift("2026-12-05", 5),
    shift("2026-12-03", 10, "Nina Sinclair"),
    shift("2026-12-03", 30, "Scott Logan"),
  ];
  const sales = { wages: 10000, bonuses: 20000, missingHours: 0, missingBonuses: 0, unassignedCalls: 0 };
  const sample = visits(
    visit("rep", {
      clinic_id: "h",
      booking_rep_id: "Bec Oconnell",
      booked_at: "2026-12-01T00:00:00Z",
      appointment_date: "2026-12-03",
    }),
  );
  const capacity = new Map([
    [
      "h",
      {
        price: 80000,
        slots: new Map([
          ["2026-12-24", 5],
          ["2026-12-30", 10],
        ]),
      },
    ],
  ]);
  const inputs = {
    today,
    business: "hair" as const,
    visits: sample,
    shifts,
    capacity,
    sales,
    spend: [
      { day: "2026-12-20", spend: 70000 },
      { day: today, spend: 80000 },
    ],
  };
  it("weights a zero day with a positive day, never uses Nina's December rate or pays for a holiday", () => {
    const model = project(inputs)!;
    expect(model.decision).toBe("pending");
    expect(model.days.map((x) => x.slice(-2))).toEqual(["22", "23", "24", "29", "30", "31"]);
    expect(model.history).toEqual({ days: 2, booked: 2, wins: 1 });
    expect(model.continue).toMatchObject({
      ads: 100000,
      wages: 63000,
      bonuses: 35000,
      bookings: 7,
      inMonth: 4,
      fees: 320000,
    });
    expect(model.pause).toMatchObject({ ads: 10000, wages: 10500, bonuses: 0, bookings: 0, fees: 0 });
    expect(model.weighted).toMatchObject({
      ads: 55000,
      wages: 36750,
      bonuses: 17500,
      bookings: 3.5,
      fees: 160000,
    });
    expect(salesDay("2027-01-01")).toBe(false);
  });
  it("respects slot capacity, actual dates, and never creates revenue for sold out clinics", () => {
    expect(project({ ...inputs, capacity: new Map() })?.weighted.fees).toBe(0);
    expect(
      project({
        ...inputs,
        capacity: new Map([["h", { price: 80000, slots: new Map([["2026-12-24", 1]]) }]]),
      })?.continue?.fees,
    ).toBe(80000);
  });
  it("only a real Bec booking on 22 December keeps the forecast running and actuals replace the trial day", () => {
    const on = "2026-12-22";
    const after = "2026-12-23";
    const result = (rep: string) =>
      classifyVisits(
        [
          visit("x", {
            booked_at: on + "T00:00:00Z",
            booking_rep_id: rep,
            appointment_date: "2027-01-07",
            outcome: null,
          }),
        ],
        after,
        new Date(after + "T02:00Z"),
      );
    expect(project({ ...inputs, today: on })?.decision).toBe("pending");
    expect(project({ ...inputs, today: after, visits: result("Nina Sinclair") })?.decision).toBe("pause");
    expect(project({ ...inputs, today: after })?.weighted).toMatchObject({ bookings: 0, ads: 0, wages: 0 });
    expect(project({ ...inputs, today: after, visits: result("Bec Oconnell") })?.weighted.bookings).toBe(4);
    const jan = project({ ...inputs, today: "2027-01-03" })!;
    expect(jan.decision).toBe("pause");
    expect(jan.ninaDays).toBe(14);
    expect(jan.weighted.bookings).toBe(140);
    const restart = project({ ...inputs, today: "2027-01-11" })!;
    expect(restart.adDaily).toBe(Math.round(150000 / 7));
    expect(restart.weighted.ads).toBe(Math.round((150000 * 20) / 7));
  });
});

it("filters the sales and ad breakdown across month boundaries", () => {
  const rows=visits(visit("old",{booked_at:"2026-11-20T00:00:00Z",appointment_date:"2026-11-25"}),visit("in",{booked_at:"2026-11-30T00:00:00Z",appointment_date:"2026-12-03"}));
  const result=activity("hair",rows,today,"2026-11-30").activity;
  expect(result.bookings).toBe(1);
  expect(result.shows).toBe(1);
  expect(result.dailyShows[3]).toBe(1);
  expect(marketing("hair",feed(),[],rows,today,"2026-12-02")?.spend).toBe(0);
});
