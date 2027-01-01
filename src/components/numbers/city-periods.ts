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
      label: count === 1 ? "1 month" : count + " months",
      start,
    };
  });
}
