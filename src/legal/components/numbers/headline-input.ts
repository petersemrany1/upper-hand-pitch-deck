import type { HeadlineInput } from "@/lib/headline-strip";
import type { getNumbersReport } from "@/legal/lib/numbers.functions";
import { buildAllCities } from "./model";

// The Legal headline strip's inputs, built one way for both the Numbers page
// and the dashboard so the two can never show different figures. Every
// location, never a city filter: this is the owner's top line.

export type LegalNumbersReport = Awaited<ReturnType<typeof getNumbersReport>>;

/** Same query key and arguments as the Numbers page, so the two share one cached report. */
export const legalNumbersKey = (from: string | null, to: string | null, countMyPay = true) =>
  ["legal-numbers", from, to, countMyPay] as const;

export function legalHeadlineInput(data: LegalNumbersReport): HeadlineInput {
  const { all } = buildAllCities(data.locations ?? [], data.labourByLocation ?? [], data.revenueByLocation ?? []);
  return {
    from: data.reportingRange.from,
    to: data.reportingRange.to,
    leads: all.leads,
    booked: all.booked,
    showed: all.showed,
    stillToCome: all.upcoming + all.needsOutcome,
    spend: all.spend,
    spendComplete: data.coverageComplete,
  };
}
