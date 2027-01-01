import { addDays, periodDates } from "../reporting-period";
import { sydneyTodayISO } from "../timezone";
export type Span = { from: string; through: string };
export const spanKey = (s: Span) => s.from + "/" + s.through;
export const choices = [
  "Today",
  "Yesterday",
  "This week",
  "Last week",
  "Last 7 days",
  "This month",
  "Last month",
  "Last 30 days",
  "Last 90 days",
  "This quarter",
  "Last quarter",
  "This year",
  "Last year",
  "Custom dates",
] as const;
export type Choice = (typeof choices)[number];
export function lengthInDays(s: Span) {
  return 1 + (Date.parse(s.through) - Date.parse(s.from)) / 86400000;
}
export function validSpan(s: Span, today = sydneyTodayISO()) {
  return (
    !!periodDates("custom", s.from, s.through) &&
    s.through <= today &&
    lengthInDays(s) <= 366
  );
}
export function selectedDates(
  label: Choice,
  today: string,
  custom?: Span,
): Span {
  const d = new Date(today + "T12:00Z");
  const y = d.getUTCFullYear(),
    m = d.getUTCMonth();
  const start = (month: number) =>
    new Date(Date.UTC(y, month, 1)).toISOString().slice(0, 10);
  const q = m - (m % 3),
    monday = addDays(today, -((d.getUTCDay() + 6) % 7));
  const endingToday = (from: string) => ({ from, through: today });
  const previous = (from: string, end: string) => ({
    from,
    through: addDays(end, -1),
  });
  switch (label) {
    case "Today":
      return endingToday(today);
    case "Yesterday":
      return previous(addDays(today, -1), today);
    case "This week":
      return endingToday(monday);
    case "Last week":
      return previous(addDays(monday, -7), monday);
    case "This month":
      return endingToday(start(m));
    case "Last month":
      return previous(start(m - 1), start(m));
    case "This quarter":
      return endingToday(start(q));
    case "Last quarter":
      return previous(start(q - 3), start(q));
    case "This year":
      return endingToday(start(0));
    case "Last year":
      return previous(start(-12), start(0));
    case "Custom dates":
      if (!custom) throw Error("Choose both dates");
      return custom;
    default:
      return endingToday(addDays(today, 1 - Number(label.split(" ")[1])));
  }
}
export function dateLabel({ from, through }: Span) {
  const format = (day: string, year = true) =>
    new Date(day + "T12:00Z").toLocaleDateString("en-AU", {
      day: "numeric",
      month: "short",
      year: year ? "numeric" : undefined,
      timeZone: "UTC",
    });
  return from === through
    ? format(from)
    : format(from, from.slice(0, 4) !== through.slice(0, 4)) +
        " – " +
        format(through);
}
