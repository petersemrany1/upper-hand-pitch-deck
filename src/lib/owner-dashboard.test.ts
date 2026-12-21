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
