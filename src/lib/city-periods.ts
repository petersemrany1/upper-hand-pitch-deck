import { addDays } from "@/legal/lib/reporting-period";

// Work in Sydney date strings. UTC arithmetic keeps DST out of the day count.
export function cityMonths(today: string) {
  const [year, month, day] = today.split("-").map(Number);
  const currentEnd = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [1, 3, 6, 12].map((count) => {
    // Include today. At month end take complete months, otherwise begin
    // after the corresponding day, clamping to the shorter month's end.
    const priorEnd = new Date(Date.UTC(year, month - count, 0)).getUTCDate();
    const boundary = day === currentEnd ? priorEnd : Math.min(day, priorEnd);
    const start = new Date(Date.UTC(year, month - count - 1, boundary + 1))
      .toISOString()
      .slice(0, 10);
    return {
      key: count + "m",
      label: count === 1 ? "Past month" : "Past " + count + " months",
      start,
    };
  });
}

export type CityPeriod = {
  key: string;
  label: string;
  start?: string;
  end: string;
};
export function cityPeriods(today: string): CityPeriod[] {
  const month = today.slice(0, 7) + "-01",
    previous = addDays(month, -1);
  const year = today.slice(0, 4) + "-01-01",
    lastYear = addDays(year, -1);
  const yesterday = addDays(today, -1);
  return [
    { key: "week", label: "Past week", start: addDays(today, -6), end: today },
    {
      key: "fortnight",
      label: "Past 2 weeks",
      start: addDays(today, -13),
      end: today,
    },
    ...cityMonths(today).map((p) => ({ ...p, end: today })),
    { key: "today", label: "Today", start: today, end: today },
    { key: "yesterday", label: "Yesterday", start: yesterday, end: yesterday },
    { key: "month", label: "This month", start: month, end: today },
    {
      key: "last",
      label: "Last month",
      start: previous.slice(0, 7) + "-01",
      end: previous,
    },
    { key: "year", label: "This year", start: year, end: today },
    {
      key: "last-year",
      label: "Last year",
      start: lastYear.slice(0, 4) + "-01-01",
      end: lastYear,
    },
    { key: "all", label: "All time", end: today },
  ];
}
