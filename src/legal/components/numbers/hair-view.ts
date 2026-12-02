// Legal's Numbers report, reshaped for the Hair Numbers components
// (src/components/numbers/*) so both pages read the same way.
//
// Every figure is still worked out by Legal's own rules: makeNumbersReport on
// the server, then Legal's model (buildAllCities, withReportingCoverage,
// diagnoseCity, buildAdStats) here. This file only renames fields the Hair
// components expect (reporting_key -> ad_key) and bundles the results.
import type {
  AdStats as HairAdStats,
  CityStats as HairCityStats,
  Diagnosis as HairDiagnosis,
} from "@/components/numbers/model";
import type { HeadlineInput } from "@/lib/headline-strip";
import type { HeadlineCounts } from "@/lib/headline-counts";
import type { makeNumbersReport } from "@/legal/lib/numbers";
import type { LabourRow } from "@/legal/lib/numbers.types";
import {
  buildAdStats,
  buildAllCities,
  diagnoseCity,
  outcomePipelines,
  withReportingCoverage,
  type CityStats,
} from "./model";
import { money, oneDp, pctOrDash } from "./format";

/** What the view needs from getNumbersReport (makeNumbersReport plus the coverage the server adds). */
export type LegalNumbersReport = Pick<
  ReturnType<typeof makeNumbersReport>,
  | "ads"
  | "adLocations"
  | "locations"
  | "labourByLocation"
  | "revenueByLocation"
  | "pipelines"
  | "outcomes"
  | "labourComplete"
  | "revenueComplete"
> & {
  coverageComplete: boolean;
  reportingRange: { from: string; to: string };
  /** Headline Bookings (made in the period) and Shows (appointments in it); absent in older fixtures. */
  headlineCounts?: HeadlineCounts | null;
};

export type LegalNumbersView = {
  cities: HairCityStats[];
  all: HairCityStats;
  unallocated: LabourRow | null;
  website: HairCityStats | null;
  /** The city filter after dropping a city that has nothing in this range. */
  selectedCity: string;
  scope: HairCityStats;
  diagnosed: { city: HairCityStats; diagnosis: HairDiagnosis }[];
  scopeDiagnosis: HairDiagnosis | null;
  adRows: HairAdStats[];
  outcomes: LegalNumbersReport["outcomes"];
  headline: HeadlineInput | null;
};

const FMT = { money, pct: pctOrDash, oneDp };

export function legalNumbersView(report: LegalNumbersReport | undefined, city: string): LegalNumbersView {
  const result = buildAllCities(
    report?.locations ?? [],
    report?.labourByLocation ?? [],
    report?.revenueByLocation ?? [],
  );
  const coverage = {
    spend: report?.coverageComplete ?? false,
    labour: report?.labourComplete ?? false,
    revenue: report?.revenueComplete ?? false,
  };
  const costed = (stats: CityStats) => withReportingCoverage(stats, coverage);
  const cities = result.cities.map(costed);
  const all = costed(result.all);
  const website = result.website ? costed(result.website) : null;

  // A city that has nothing in the new range must not leave a zero report behind.
  const selectedCity = cities.some((c) => c.key === city) ? city : "";
  const scope = selectedCity ? cities.find((c) => c.key === selectedCity)! : all;
  const diagnosed = cities.map((c) => ({ city: c, diagnosis: diagnoseCity(c, all, FMT) }));
  const scopeDiagnosis = selectedCity
    ? (diagnosed.find((d) => d.city.key === selectedCity)?.diagnosis ?? null)
    : null;

  const outcomes = selectedCity
    ? (report?.outcomes ?? []).filter((l) => l.location === selectedCity)
    : (report?.outcomes ?? []);
  const ads = buildAdStats(
    selectedCity
      ? (report?.adLocations ?? []).filter((a) => a.location === selectedCity)
      : (report?.ads ?? []),
    selectedCity ? outcomePipelines(outcomes) : (report?.pipelines ?? {}),
    coverage.spend,
  );
  const adRows: HairAdStats[] = ads.rows.map((r) => ({ ...r, ad_key: r.reporting_key }));

  // Every location, never the city filter: this is the owner's top line.
  const headline: HeadlineInput | null = report
    ? {
        from: report.reportingRange.from,
        to: report.reportingRange.to,
        leads: all.leads,
        leadsBooked: all.booked,
        bookingsMade: report.headlineCounts?.bookingsMade ?? null,
        showed: report.headlineCounts?.showed ?? null,
        stillToCome: report.headlineCounts?.stillToCome ?? 0,
        awaitingOutcome: report.headlineCounts?.awaitingOutcome ?? 0,
        spend: all.spend,
        spendComplete: report.coverageComplete,
      }
    : null;

  return {
    cities,
    all,
    unallocated: result.unallocated,
    website,
    selectedCity,
    scope,
    diagnosed,
    scopeDiagnosis,
    adRows,
    outcomes,
    headline,
  };
}
