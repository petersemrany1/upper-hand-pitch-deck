import { expect, test } from "bun:test";
import {
  fetchVerifiedMetaSpend,
  type MetaConfig,
} from "@/legal/lib/meta-spend.server";
import { aggregateAdMetrics, type AdMetricRow } from "@/legal/lib/ad-metrics";

const config: MetaConfig = {
  token: "test",
  accountId: "act_3333812883673737",
  campaignIds: ["120250221077530599"],
  version: "v25.0",
};
const base = {
  ad_id: "1",
  ad_name: "Brisbane | Best in Australia | CBD 30 km",
  adset_name: "Brisbane",
  adset_id: "9",
  campaign_id: "120250221077530599",
  campaign_name: "Brisbane Legal Group",
};
// Meta omits zero-count actions: day two has no lead, no 95% or 100% plays.
const adRows = [
  {
    ...base,
    date_start: "2026-11-25",
    spend: "100.00",
    impressions: "1000",
    clicks: "20",
    actions: [
      { action_type: "video_view", value: "300" },
      { action_type: "lead", value: "2" },
      { action_type: "link_click", value: "15" },
    ],
    video_play_actions: [{ action_type: "video_view", value: "900" }],
    video_avg_time_watched_actions: [{ action_type: "video_view", value: "4" }],
    video_thruplay_watched_actions: [
      { action_type: "video_view", value: "80" },
    ],
    video_p25_watched_actions: [{ action_type: "video_view", value: "200" }],
    video_p50_watched_actions: [{ action_type: "video_view", value: "120" }],
    video_p75_watched_actions: [{ action_type: "video_view", value: "90" }],
    video_p95_watched_actions: [{ action_type: "video_view", value: "60" }],
    video_p100_watched_actions: [{ action_type: "video_view", value: "50" }],
  },
  {
    ...base,
    date_start: "2026-11-26",
    spend: "50.00",
    impressions: "400",
    clicks: "5",
    actions: [{ action_type: "video_view", value: "100" }],
    video_play_actions: [{ action_type: "video_view", value: "350" }],
    video_avg_time_watched_actions: [{ action_type: "video_view", value: "3" }],
    video_thruplay_watched_actions: [
      { action_type: "video_view", value: "20" },
    ],
    video_p25_watched_actions: [{ action_type: "video_view", value: "70" }],
    video_p50_watched_actions: [{ action_type: "video_view", value: "40" }],
    video_p75_watched_actions: [{ action_type: "video_view", value: "25" }],
  },
  // A sliver of delivery with no actions at all.
  {
    ...base,
    date_start: "2026-11-27",
    spend: "0.40",
    impressions: "3",
    clicks: "0",
  },
];
const fetcher = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  const body = url.pathname.endsWith("/insights")
    ? url.searchParams.get("level") === "ad"
      ? { data: adRows }
      : { data: [{ campaign_id: base.campaign_id, spend: "150.40" }] }
    : {
        name: "Legal Group",
        currency: "AUD",
        timezone_name: "Australia/Sydney",
      };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;

test("direct Meta pull stores omitted actions as measured zeros, like the Windsor import", async () => {
  const result = await fetchVerifiedMetaSpend(
    config,
    "2026-11-25",
    "2026-11-27",
    fetcher,
  );
  const [, quiet, sliver] = result.rows;
  expect(quiet!.video_metrics.metaLeads).toBe(0);
  expect(quiet!.video_metrics.linkClicks).toBe(0);
  expect(quiet!.video_metrics.p95).toBe(0);
  expect(quiet!.video_metrics.p100).toBe(0);
  expect(quiet!.video_metrics.averageSeconds).toBe(3);
  expect(sliver!.video_metrics).toMatchObject({
    starts: 0,
    threeSecond: 0,
    metaLeads: 0,
    averageSeconds: 0,
  });
  expect(sliver!.video_metrics.exact15Second).toBeNull(); // Not provided by this connection.

  // The whole-period figures on Ad performance must survive a zero-lead day.
  const metrics = aggregateAdMetrics(
    result.rows.map((r) => ({
      ...r,
      account_id: config.accountId,
    })) as AdMetricRow[],
    true,
  );
  expect(metrics.metaLeads).toBe(2);
  expect(metrics.costPerLead).toBeCloseTo(75.2);
  expect(metrics.p95).toBe(60);
  expect(metrics.retention95).toBeCloseTo(60 / 1250);
  expect(metrics.averageSeconds).toBeCloseTo((900 * 4 + 350 * 3) / 1250);
});

test("an action Meta reports twice stays unknown rather than being guessed", async () => {
  const doubled = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const rows = [
      {
        ...adRows[0],
        actions: [
          { action_type: "lead", value: "1" },
          { action_type: "lead", value: "2" },
        ],
      },
    ];
    const body = url.pathname.endsWith("/insights")
      ? url.searchParams.get("level") === "ad"
        ? { data: rows }
        : { data: [{ campaign_id: base.campaign_id, spend: "100.00" }] }
      : {
          name: "Legal Group",
          currency: "AUD",
          timezone_name: "Australia/Sydney",
        };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  const result = await fetchVerifiedMetaSpend(
    config,
    "2026-11-25",
    "2026-11-25",
    doubled,
  );
  expect(result.rows[0]!.video_metrics.metaLeads).toBeNull();
});
