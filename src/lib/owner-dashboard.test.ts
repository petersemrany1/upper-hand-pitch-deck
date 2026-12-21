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
    expect(a).toMatchObject({ shows: 1, missed: 1, upcoming: 1, awaiting: 1, bookings: 6 });
    expect(a.dailyBookings[0]).toBe(1);
    expect(a.dailyShows[10]).toBe(1);
    expect(a.dailyBookings.reduce((x, y) => x + y, 0)).toBe(a.bookings);
    expect(showRate(a.shows, a.missed)).toBe(0.5);
  });
  it("respects the clinic's time zone and keeps unknown times out today", () => {
    const rows = visits(
      visit("earlier", { appointment_date: today, appointment_time: "12:30pm" }),
      visit("perth", { appointment_date: today, appointment_time: "12:30:00", zone: "Australia/Perth" }),
      visit("missing", { appointment_date: today, appointment_time: null }),
    );
    expect(activity("hair", rows, today).activity).toMatchObject({ shows: 1, upcoming: 2 });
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
      upcoming: 1,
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

import { add, amounts, feesForMonth, clinicPrice, firmPrice, type Finance } from "./owner-finance";
import { hairLabour, legalLabour } from "./owner-labour";

describe("owner revenue and gross profit", () => {
  const a = { ...activity("hair", [], today).activity, bookings: 53, shows: 29, missed: 11 };
  const f: Finance = {
    earned: [{ count: 29, cents: 80000 }],
    booked: [{ count: 53, cents: 80000 }],
    freeShows: 0,
    freeBookings: 0,
    excludedBookings: 0,
    firmRateShows: 0,
    listRateShows: 0,
    standardRateShows: 0,
    unpricedShows: 0,
    wages: { wages: 239612, bonuses: 265000, missingHours: 0, missingBonuses: 0, unassignedCalls: 0 },
    ads: 657003,
  };
  it("models 53 bookings at 29/40 without rounding shows, adding delivered fees or double counting costs", () => {
    expect(amounts(f, a)).toMatchObject({
      rate: 0.725,
      earned: 2320000,
      expected: 3074000,
      costs: 1161615,
      profit: 1158385,
      expectedProfit: 1912385,
      partial: false,
    });
    expect(amounts(f, a, true)).toMatchObject({
      rate: 0.75,
      earned: 2320000,
      expected: 3180000,
      expectedProfit: 2018385,
    });
  });
  it("keeps day-of-visit revenue separate from booking-month volume, including across New Year", () => {
    const rows = visits(
      visit("a", { booked_at: "2026-11-20T00:00:00Z", feeCents: 100000 }),
      visit("b", { appointment_date: "2027-01-05", feeCents: 185000 }),
      visit("c", { appointment_date: today, appointment_time: "6pm", feeCents: 180000 }),
      visit("d", { outcome: "no_show", feeCents: 185000 }),
      visit("e", { outcome: null, feeCents: 185000 }),
      visit("f", { free: true }),
      visit("g", { disqualified_at: "2026-12-10T00:00:00Z" }),
      visit("h", { status: "cancelled" }),
      visit("i", { feeCents: 0 }),
      visit("j"),
      visit("j"),
    );
    expect(feesForMonth("legal", rows, today)).toEqual({
      earned: [
        { count: 1, cents: 100000 },
        { count: 1, cents: 185000 },
      ],
      freeShows: 2,
      freeBookings: 2,
      firmRateShows: 0,
      listRateShows: 0,
      standardRateShows: 1,
      unpricedShows: 0,
      excludedBookings: 2,
      booked: [
        { count: 4, cents: 185000 },
        { count: 1, cents: 180000 },
      ],
    });
  });
  it("keeps legitimate zeros, losses and missing inputs distinct", () => {
    expect(amounts({ ...f, earned: [] }, a).profit).toBe(-1161615);
    expect(amounts(f, { ...a, shows: 0 }).expected).toBe(0);
    expect(amounts(f, { ...a, shows: 0, missed: 0 }).expected).toBeNull();
    expect(amounts({ ...f, booked: [] }, { ...a, shows: 0, missed: 0 }).expected).toBe(0);
    expect(add(null, 1000)).toBeNull();
    for (const key of ["ads", "wages"] as const)
      expect(amounts({ ...f, [key]: null }, a)).toMatchObject({
        profit: null,
        expectedProfit: null,
        expected: 3074000,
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
      expected: Math.round(156667 * 0.725),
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
