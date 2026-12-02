import type { HeadlineInput } from "@/lib/headline-strip";
import type { HeadlineCounts } from "@/lib/headline-counts";
import { evaluateSpendStaleness } from "@/lib/spend-staleness";
import type { LocationSummaryRow } from "@/lib/ad-spend.functions";
import { buildAllCities, leadsPredateSpend } from "./model";
import { todaySydney } from "./format";

// The Hair headline strip's inputs, built one way for both the Numbers page
// and the dashboard so the two can never show different figures.

type Totals = { leads: number; booked: number; showed: number; upcoming: number; needsOutcome: number; spend: number };

export function hairHeadlineInput(a: {
  range: { from: string | null; to: string | null };
  /** "All cities" for the window: the whole account, never a city filter. */
  all: Totals;
  firstLeadDate: string | null;
  spendCoverage: { from: string | null; to: string | null };
  syncState: { last_status: string | null; last_message: string | null } | null;
  /** Bookings made and appointments in the window (null: could not load). */
  counts: HeadlineCounts | null;
}): HeadlineInput {
  // A dead spend feed, or leads older than the first spend day, means the
  // cost figures read low, so cost per lead is held back rather than shown.
  const staleness = evaluateSpendStaleness({
    newestDate: a.spendCoverage.to,
    lastStatus: a.syncState?.last_status ?? null,
    lastMessage: a.syncState?.last_message ?? null,
  });
  const spendGap = leadsPredateSpend(a.firstLeadDate, a.spendCoverage.from);
  return {
    from: a.range.from ?? a.firstLeadDate?.slice(0, 10) ?? null,
    to: a.range.to ?? todaySydney(),
    leads: a.all.leads,
    leadsBooked: a.all.booked,
    bookingsMade: a.counts?.bookingsMade ?? null,
    showed: a.counts?.showed ?? null,
    stillToCome: a.counts?.stillToCome ?? 0,
    awaitingOutcome: a.counts?.awaitingOutcome ?? 0,
    spend: a.all.spend,
    spendComplete: !staleness.stale && !spendGap,
  };
}

/** "All cities" from the location rows alone (labour and revenue add no leads, bookings, shows or spend). */
export function wholeAccount(locations: LocationSummaryRow[]): Totals {
  return buildAllCities(locations, [], []).all;
}
