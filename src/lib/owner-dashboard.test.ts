import { describe, expect, it } from "vitest";
import { focusMonth, goalPace, isOwnerEmail, LEGAL_YEAR_GOAL, oneIn, showRate, yearToDate, type LegalMonth } from "./owner-dashboard";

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
});
