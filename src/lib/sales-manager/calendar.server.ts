import { addDays, sydneyMidnight } from "../reporting-period";
import { sydneyTodayISO } from "../timezone";
import { score } from "./audit.server";
import { buildReport } from "./insights.server";
import { choices, lengthInDays, selectedDates, spanKey } from "./period";
import type { Board, BusinessHistory, Correction, Data } from "./model";

// Calculate only calendar windows inside the already verified source. The same
// calls serve every preset, without another DB or transcription request.
export function prepareCalendar(
  source: Data,
  history: BusinessHistory,
  asOf: number,
  earliest: number,
  memory: Correction[],
  calendar: NonNullable<Board["calendar"]>,
) {
  const today = sydneyTodayISO(new Date(asOf)),
    biz = history.biz;
  const byEnd = new Map<string, BusinessHistory>([[today, history]]);
  for (const label of choices) {
    if (label === "Custom dates" || label.endsWith(" days")) continue;
    const span = selectedDates(label, today);
    const n = lengthInDays(span);
    if (span.through === today && [7, 30, 90].includes(n)) continue;
    const key = spanKey(span);
    if (calendar[biz][key] || Date.parse(sydneyMidnight(span.from)) < earliest)
      continue;
    const end =
      span.through === today
        ? asOf
        : Date.parse(sydneyMidnight(addDays(span.through, 1))) - 1;
    let period = byEnd.get(span.through);
    if (!period) {
      // Reapply the duration and sale rules at the end of the chosen period.
      // A later deposit must not promote a short call to a win retroactively.
      period = scoreAt(biz, source, end);
      period.reviews = history.reviews?.filter((r) => r.at <= end);
      byEnd.set(span.through, period);
    }
    calendar[biz][key] = buildReport(period, end, memory, n)[n];
  }
}

export function scoreAt(
  biz: BusinessHistory["biz"],
  source: Data,
  end: number,
) {
  return score(biz, {
    ...source,
    calls: source.calls.filter((c) => c.ts <= end),
    leads: source.leads
      .filter((l) => l.created <= end)
      .map((l) => {
        const paid = l.paid && l.paid <= end ? l.paid : null;
        const booked = l.booked && l.booked <= end ? l.booked : null;
        return {
          ...l,
          paid,
          booked,
          blocked: !!paid && (!booked || l.blocked),
          owner: booked ? l.owner : null,
          show: booked ? l.show : undefined,
        };
      }),
  });
}
