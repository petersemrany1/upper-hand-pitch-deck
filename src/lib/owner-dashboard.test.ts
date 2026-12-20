import { describe, expect, it } from "vitest";
import { adCheck, COST_PER_BOOKING_GOAL, COST_PER_SHOW_GOAL, focusMonth, goalForBiz, goalPace, isOwnerEmail, LEGAL_YEAR_GOAL, oneIn, showRate, trend, yearToDate, type LegalMonth } from "./owner-dashboard";

const month = (m: string, p: Partial<LegalMonth> = {}): LegalMonth =>
  ({ month: m, shows: 0, bookedIn: 0, awaiting: 0, noShows: 0, soldShows: 0, soldPacks: 0, soldValue: 0, ...p });

describe("owner dashboard", () => {
  it("is Peter's alone", () => {
    expect(isOwnerEmail("PeterSemrany1@gmail.com")).toBe(true);
    expect(isOwnerEmail("nina@gobold.com.au")).toBe(false);
    expect(isOwnerEmail(null)).toBe(false);
  });
  it("adds the monthly goals to 1,240", () => expect(LEGAL_YEAR_GOAL).toBe(1240));
  it("looks at January before the year starts", () => {
    expect(focusMonth("2026-12-20")).toBe("2027-01");
    expect(focusMonth("2027-03-04")).toBe("2027-03");
  });
  it("says how many more to book when the diary is short", () => {
    const p = goalPace(month("2027-02", { shows: 10, bookedIn: 12, awaiting: 3 }), "2027-02-14")!;
    expect(p.goal).toBe(40);
    expect(p.needed).toBe(30);
    expect(p.gap).toBe(15);
    expect(p.daysLeft).toBe(14);
    expect(p.line).toContain("book 15 more");
  });
  it("is good once the booked diary covers the goal", () => {
    expect(goalPace(month("2027-01", { shows: 20, bookedIn: 10 }), "2027-01-20")!.tone).toBe("good");
    expect(goalPace(month("2027-01", { shows: 31 }), "2027-01-31")!.line).toBe("Goal hit: 31 shows.");
  });
  it("counts the year only up to this month", () => {
    const y = yearToDate([month("2026-12", { shows: 9 }), month("2027-01", { shows: 25, soldShows: 40 }), month("2027-02", { shows: 4 })], "2027-01-30");
    expect(y).toEqual({ shows: 25, goal: 30, sold: 40, yearGoal: 1240 });
  });
  it("show rate uses marked outcomes only", () => {
    expect(showRate(8, 2)).toBe(0.8);
    expect(showRate(0, 0)).toBeNull();
    expect(oneIn(2, 10)).toBe("1 in 5");
  });
  it("budgets 20% of the price, allowing a 75% show rate", () => {
    expect(COST_PER_SHOW_GOAL).toEqual({ hair: 160, legal: 370 });
    expect(COST_PER_BOOKING_GOAL).toEqual({ hair: 120, legal: 277.5 });
  });
  it("flags ads over budget per show", () => {
    const over = adCheck("hair", 3000, 20, 0.6); // $150 a booking ÷ 60% = $250 a show
    expect(over.costPerShow).toBe(250);
    expect(over.tone).toBe("behind");
    expect(over.line).toBe("Over budget by $90 a show.");
    const under = adCheck("hair", 2400, 20, null); // $120 a booking at 75% = $160
    expect(under.costPerShow).toBe(160);
    expect(under.shareOfSales).toBe(0.2);
    expect(under.tone).toBe("good");
    expect(adCheck("legal", 500, 0, null).tone).toBe("behind");
  });
  it("uses Peter's saved goal, else the Legal plan", () => {
    expect(goalForBiz("hair", "2026-12", null)).toBeNull();
    expect(goalForBiz("hair", "2026-12", { hair: { "2026-12": 35 }, legal: {} })).toBe(35);
    expect(goalForBiz("legal", "2027-02", null)).toBe(40);
    expect(goalForBiz("legal", "2027-02", { hair: {}, legal: { "2027-02": 45 } })).toBe(45);
  });
  it("only calls a move a drop past 3 points", () => {
    expect(trend(0.3, 0.32)).toBe("flat");
    expect(trend(0.25, 0.33)).toBe("down");
    expect(trend(null, 0.3)).toBeNull();
  });
});
