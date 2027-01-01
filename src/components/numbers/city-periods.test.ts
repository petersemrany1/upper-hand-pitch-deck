import { expect, test } from "bun:test";
import { cityMonths } from "@/lib/city-periods";

const starts = (today: string) => cityMonths(today).map((p) => p.start);
test("rolling months include today and cross a year boundary", () => {
  expect(starts("2027-01-01")).toEqual([
    "2026-12-02",
    "2026-10-02",
    "2026-07-02",
    "2026-01-02",
  ]);
  expect(starts("2026-12-15")[1]).toBe("2026-09-16");
});
test("month ends use full months, including leap days", () => {
  expect(starts("2024-02-29")).toEqual([
    "2024-02-01",
    "2023-12-01",
    "2023-09-01",
    "2023-03-01",
  ]);
  expect(starts("2027-02-28")[0]).toBe("2027-02-01");
  expect(starts("2027-03-30")[0]).toBe("2027-03-01");
  expect(starts("2024-03-28")[0]).toBe("2024-02-29");
  expect(starts("2026-09-30")[2]).toBe("2026-04-01");
});
import { cityPeriods } from "@/lib/city-periods";
test("calendar years stay distinct from rolling months, even on New Year's Day", () => {
  const choices = cityPeriods("2027-01-01");
  expect(choices.find((p) => p.label === "This year")).toMatchObject({
    start: "2027-01-01",
    end: "2027-01-01",
  });
  expect(choices.find((p) => p.label === "Last year")).toMatchObject({
    start: "2026-01-01",
    end: "2026-12-31",
  });
  expect(choices.find((p) => p.label === "All time")?.start).toBeUndefined();
  expect(choices.find((p) => p.label === "Last month")).toMatchObject({
    start: "2026-12-01",
    end: "2026-12-31",
  });
  expect(choices.find((p) => p.label === "Past week")?.start).toBe(
    "2026-12-26",
  );
});
