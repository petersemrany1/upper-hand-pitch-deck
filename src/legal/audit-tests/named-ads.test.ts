import { expect, test } from "bun:test";
import { adLeaders, EMPTY_VIDEO, groupAds, type AdMetricRow } from "../lib/ad-metrics";
import { buildAdOutcomes, filterTrackingAds, type OutcomeLead } from "../lib/ad-outcomes";
import { rankVideoStage } from "../lib/video-stages";
import { trackingCatalogue } from "../lib/tracking-ad-name";

const title = "My ex controlled every dollar";
function placement(
  id: string,
  name: string,
  city: string,
  spend: number,
  leads: number,
  impressions: number,
): AdMetricRow {
  return {
    account_id: "act_1",
    ad_id: id,
    ad_name: name,
    campaign_id: city,
    campaign_name: city,
    adset_id: null,
    adset_name: null,
    creative_id: id,
    location: city,
    date: "2026-11-01",
    spend_aud: spend,
    impressions,
    clicks: 4,
    metrics_fetched_at: null,
    video_metrics: { ...EMPTY_VIDEO, metaLeads: leads, threeSecond: 100 },
  };
}
const copies = [
  placement("A", title, "Sydney", 60, 3, 800),
  placement("B", "  My EX controlled   every dollar ", "Brisbane", 40, 2, 300),
  placement("120248848747080599", "Amanda 2 .v2", "Sydney", 20, 0, 100),
];
function enquiry(id: string, ad: string | null, campaign: string | null = null): OutcomeLead {
  return {
    id,
    ad_name: title,
    campaign_name: campaign,
    ad_set_name: null,
    raw_payload: ad ? { ad_id: ad } : {},
  };
}
const leads = [
  enquiry("one", "A"),
  enquiry("one", "A"),
  enquiry("two", null, "Brisbane"),
  enquiry("three", null),
  enquiry("wrong", "unknown"),
];
const appointments = ["one", "one", "two"].map((lead_id) => ({
  lead_id,
  status: "booked",
  outcome: null,
  disqualified_at: null,
}));

test("same-name copies combine spend, including zero-lead delivery, and count a rebooked enquiry once", () => {
  const report = buildAdOutcomes(copies, copies, leads, appointments, true);
  expect(report.ads).toHaveLength(1);
  expect(report.ads[0]).toMatchObject({
    leads: 3,
    booked: 2,
    spend: 120,
    costPerLead: 40,
    costPerBooking: 60,
    bookingRate: 2 / 3,
  });
  expect(report.unmatchedLeads).toBe(1);
  const catalogue = trackingCatalogue(copies);
  const rows = copies.map((r) => ({ ...r, ad_name: catalogue.displayName(r) }));
  const sydney = filterTrackingAds(rows, report.locationsByAd, "Sydney", title, true);
  expect(sydney.ads[0]).toMatchObject({
    leads: 1,
    booked: 1,
    spend: 80,
    costPerBooking: 80,
  });
  const unlocated = filterTrackingAds(rows, report.locationsByAd, "Unassigned", "", true);
  expect(unlocated.ads[0]?.leads).toBe(1);
  expect(
    buildAdOutcomes(copies, copies, leads, appointments, false).ads[0]?.costPerBooking,
  ).toBeNull();
  expect(adLeaders(rows, true).lead?.metrics.costPerLead).toBe(120 / 5);
  expect(rankVideoStage(rows, "hook", true).ads).toHaveLength(1);
  expect(rankVideoStage(rows, "hook", true).leader?.stage.ratio).toBe(300 / 1200);
});

test("different names and accounts stay separate and historical IDs keep their verified reporting name", () => {
  const old = { ...copies[0]!, ad_name: "Earlier name" };
  const other = {
    ...copies[1]!,
    ad_id: "different",
    ad_name: title + " version 2",
  };
  const separateAccount = { ...copies[0]!, account_id: "act_2", ad_id: "C" };
  const catalog = [old, ...copies, other, separateAccount];
  const resolver = trackingCatalogue(catalog);
  const rows = catalog.map((r) => ({ ...r, ad_name: resolver.displayName(r) }));
  expect(groupAds(rows, "name", false, true)).toHaveLength(3);
  expect(resolver.match(enquiry("ambiguous", null))).toBeNull();
  expect(resolver.match({ ...enquiry("historic", null), ad_name: "Earlier name" })?.name).toBe(
    title,
  );
  expect(
    resolver.match({
      ...enquiry("unsafe", null),
      raw_payload: { ad_id: 1e19 },
    }),
  ).toBeNull();
});
