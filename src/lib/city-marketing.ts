import {
  LEGAL_AD_ACCOUNT,
  LEGAL_AD_CAMPAIGNS,
} from "@/legal/lib/legal-spend-import";
import { locationFromCampaign } from "@/legal/lib/numbers";
import { cityOf, other, type Ads } from "./city-costs";
import type { Feed } from "./ad-doctor/engine";
import { dayOf } from "./ad-doctor/evidence";

type Coverage = {
  date: string;
  account_id: string;
  campaign_ids: string[];
  synced_at: string;
};
const signature = (ids: string[]) => [...ids].sort().join(",");
const campaigns = signature(LEGAL_AD_CAMPAIGNS);
const original = signature(LEGAL_AD_CAMPAIGNS.slice(0, 5));
export function verifiedDays(dates: Coverage[], today: string) {
  return new Set(
    dates
      .filter((d) => {
        if (d.account_id.replace(/^act_/, "") !== LEGAL_AD_ACCOUNT)
          return false;
        const ids = signature(d.campaign_ids);
        // The Brisbane and Melbourne campaigns did not exist before their launch.
        if (ids !== campaigns && !(d.date < "2026-11-20" && ids === original))
          return false;
        const synced = dayOf(d.synced_at);
        return synced > d.date || (d.date === today && synced === today);
      })
      .map((d) => d.date),
  );
}
export type DailySpend = { day: string; campaign: string; cents: number };
export function cityMarketing(
  feed: Feed,
  coverage: Coverage[],
  live: DailySpend[] | null,
) {
  const verified = verifiedDays(coverage, feed.today);
  const names = new Map(feed.ads.map((a) => [a.key, a.city]));
  const rows = live
    ? live
        .filter((x) => x.cents > 0)
        .map((x) => ({
          day: x.day,
          city: locationFromCampaign(x.campaign) ?? other,
          cents: x.cents,
          imported: true,
        }))
    : feed.delivery.map((d) => ({
        day: d.day,
        city: cityOf(d.market || names.get(d.key)),
        cents: d.spend,
        imported: d.imported,
      }));
  return (from: string, to: string): Ads => {
    const selected = rows.filter((d) => d.day >= from && d.day <= to);
    if (live) return { source: "Meta", rows: selected };
    if (
      feed.unreliableSpend ||
      selected.some((d) => !Number.isSafeInteger(d.cents) || d.cents < 0)
    )
      return { source: "Unavailable", rows: [] };
    const count = [...verified].filter((d) => d >= from && d <= to).length;
    if (
      feed.business === "legal" &&
      count === (Date.parse(to) - Date.parse(from)) / 86400000 + 1 &&
      selected.every((r) => r.imported)
    )
      return { source: "Verified import", rows: selected };
    return {
      source: selected.length ? "Recorded only" : "Unavailable",
      rows: selected,
    };
  };
}
