import { authorisedVideo } from "./footage";
import { FIRM_AD_ACCOUNT } from "../firm-ads";
import { LEGAL_AD_ACCOUNT } from "@/legal/lib/legal-spend-import";
import { type Business, type Placement, type Feed, cents } from "./engine";
import { z } from "zod";
import { artwork, creativeImage, readCovers, type CoverKey } from "./previews";
import { sydneyAccount } from "./evidence";
const num = z.coerce.number().finite().nonnegative();
const actions = z.array(z.object({ value: num })).optional();
const daily = z.object({
  ad_id: z.string(),
  ad_name: z.string(),
  campaign_name: z.string(),
  adset_name: z.string(),
  date_start: z.string(),
  spend: num,
  impressions: num,
  video_thruplay_watched_actions: actions,
  actions: z
    .array(z.object({ action_type: z.string(), value: num }))
    .optional(),
});
const asset = z.object({
  id: z.string(),
  effective_status: z.string(),
  creative: z
    .object({
      id: z.string(),
      thumbnail_url: z.unknown().optional(),
      image_url: z.unknown().optional(),
      image_hash: z.unknown().optional(),
      video_id: z.string().optional(),
      object_story_spec: z
        .object({
          video_data: z
            .object({
              video_id: z.string().optional(),
              image_url: z.unknown().optional(),
              image_hash: z.unknown().optional(),
            })
            .nullish(),
          link_data: z
            .object({
              picture: z.unknown().optional(),
              image_hash: z.unknown().optional(),
            })
            .nullish(),
        })
        .optional(),
    })
    .optional(),
});
function credentials(b: Business) {
  const id = String(
    b === "partners"
      ? FIRM_AD_ACCOUNT
      : b === "legal"
        ? process.env.LEGAL_META_AD_ACCOUNT_ID || LEGAL_AD_ACCOUNT
        : process.env.META_AD_ACCOUNT_ID || "",
  ).replace(/^act_/, "");
  if (!/^\d+$/.test(id)) throw Error("Meta account is missing.");
  const tokens = [
    ...new Set(
      (b === "partners"
        ? [
            process.env.FIRM_ADS_META_ACCESS_TOKEN,
            process.env.LEGAL_META_ACCESS_TOKEN,
            process.env.META_ACCESS_TOKEN,
          ]
        : [
            b === "legal"
              ? process.env.LEGAL_META_ACCESS_TOKEN
              : process.env.META_ACCESS_TOKEN,
          ]
      ).filter((v): v is string => !!v && v !== "auto"),
    ),
  ];
  return { id, tokens };
}
async function graph(
  path: string,
  query: Record<string, string>,
  token: string,
) {
  const r = await fetch(
    "https://graph.facebook.com/v25.0/" +
      path +
      "?" +
      new URLSearchParams(query),
    {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(25000),
    },
  );
  if (!r.ok) throw Error("Meta could not verify this account or video.");
  const json = await r.json();
  if (json.error) throw Error("Meta access unavailable.");
  return json;
}
async function pages<T>(
  path: string,
  params: Record<string, string>,
  token: string,
  schema: z.ZodType<T>,
) {
  const list: T[] = [],
    seen = new Set<string>();
  let after = "";
  do {
    const d = await graph(
      path,
      { ...params, limit: "500", ...(after ? { after } : {}) },
      token,
    );
    list.push(...z.array(schema).parse(d.data));
    after = d.paging?.next ? d.paging.cursors?.after : "";
    if (d.paging?.next && (!after || seen.has(after) || seen.size >= 300))
      throw Error("Incomplete Meta history.");
    seen.add(after);
  } while (after);
  return list;
}
async function connect(b: Business) {
  const { id, tokens } = credentials(b);
  for (const token of tokens) {
    try {
      const acct = await graph(
        "act_" + id,
        { fields: "id,currency,timezone_name" },
        token,
      );
      if (
        acct.id === "act_" + id &&
        acct.currency === "AUD" &&
        sydneyAccount(acct.timezone_name)
      )
        return { token, id: "act_" + id };
    } catch {
      continue;
    }
  }
  throw Error("Unable to confirm the Meta account, currency and time zone.");
}
const filters = (field = "ad.effective_status") =>
  JSON.stringify([
    {
      field,
      operator: "IN",
      value: [
        "ACTIVE",
        "PAUSED",
        "DELETED",
        "ARCHIVED",
        "PENDING_REVIEW",
        "DISAPPROVED",
        "PREAPPROVED",
        "PENDING_BILLING_INFO",
        "CAMPAIGN_PAUSED",
        "ADSET_PAUSED",
        "IN_PROCESS",
        "WITH_ISSUES",
      ],
    },
  ]);
export async function inventory(b: Business) {
  const { id, token } = await connect(b);
  const query = (extra: string) =>
    pages(
      id + "/ads",
      {
        fields:
          "id,effective_status,creative{id,video_id,object_story_spec" +
          extra +
          "}",
        filtering: filters("effective_status"),
      },
      token,
      asset,
    );
  const ads = await query(",image_url,image_hash,thumbnail_url").catch(() =>
    query(",image_url,image_hash").catch(() => query("")),
  );
  return new Map(
    ads.map((a) => {
      const c = a.creative,
        story = c?.object_story_spec;
      const video = c?.video_id || story?.video_data?.video_id;
      const hash =
        story?.video_data?.image_hash ??
        story?.link_data?.image_hash ??
        c?.image_hash;
      const conflict =
        video &&
        story?.video_data?.video_id &&
        video !== story.video_data.video_id;
      return [
        a.id,
        {
          live: a.effective_status === "ACTIVE",
          creative: a.creative?.id,
          thumbnail: conflict
            ? undefined
            : artwork(story?.video_data?.image_url) ||
              artwork(story?.link_data?.picture) ||
              artwork(c?.image_url) ||
              creativeImage(c?.thumbnail_url),
          coverHash:
            !conflict &&
            typeof hash === "string" &&
            /^[a-f0-9]{32}$/i.test(hash)
              ? hash
              : undefined,
          video,
        },
      ] as const;
    }),
  );
}
export async function covers(b: Business, keys: CoverKey[]) {
  const { id, token } = await connect(b);
  return readCovers(id, keys, (path, query) => graph(path, query, token));
}
export async function source(b: Business, ad: string, expectedVideo?: string) {
  const { id, token } = await connect(b);
  const result = await graph(
    ad,
    {
      fields:
        "id,account_id,effective_status,creative{id,video_id,object_story_spec}",
    },
    token,
  ).catch(() => null);
  let video: string | undefined;
  if (result) {
    const a = asset.parse(result);
    if ("act_" + result.account_id !== id || a.id !== ad)
      throw Error("This ad is outside the selected account.");
    video =
      a.creative?.video_id ||
      a.creative?.object_story_spec?.video_data?.video_id;
  } else {
    const ads = await inventory(b);
    video = ads.get(ad)?.video;
  }
  if (!video || (expectedVideo && expectedVideo !== video))
    throw Error(
      "No matching video could be verified. Open the original in Creative studio.",
    );
  return authorisedVideo(id, video, (path, fields) =>
    graph(path, fields, token),
  );
}
export async function partnerDelivery(feed: Feed) {
  const { id, token } = await connect("partners");
  const rows = await pages(
    id + "/insights",
    {
      level: "ad",
      date_preset: "maximum",
      time_increment: "1",
      fields:
        "date_start,ad_id,ad_name,campaign_name,adset_name,spend,impressions,actions,video_thruplay_watched_actions",
      filtering: filters(),
    },
    token,
    daily,
  );
  const ads = new Map<string, Placement>(),
    seen = new Set<string>();
  for (const d of rows.sort((a, b) =>
    a.date_start.localeCompare(b.date_start),
  )) {
    const key = d.ad_id;
    const identity = key + ":" + d.date_start;
    if (seen.has(identity)) throw Error("Duplicate daily spend from Meta.");
    seen.add(identity);
    ads.set(key, {
      key,
      id: key,
      name: d.ad_name,
      set: d.adset_name,
      campaign: d.campaign_name,
      city: "",
    });
    feed.delivery.push({
      key,
      day: d.date_start,
      spend: cents(d.spend),
      impressions: d.impressions,
      hooks:
        d.actions?.find((a) => a.action_type === "video_view")?.value ?? null,
      holds: d.video_thruplay_watched_actions?.[0]?.value ?? null,
    });
  }
  feed.ads = [...ads.values()];
}

import { verifiedTarget, changes, approval } from "./approval";
export async function inspect(b: Business, ad: string) {
  if (process.env.AD_DOCTOR_LIVE_ACTIONS !== "true")
    throw Error(
      "Direct changes are switched off. Use the reviewed plan in Ads Manager.",
    );
  const { id, token } = await connect(b);
  const a = verifiedTarget.parse(
    await graph(
      ad,
      {
        fields:
          "id,name,account_id,effective_status,adset{id,name,daily_budget},campaign{id,name,daily_budget}",
      },
      token,
    ),
  );
  if (a.id !== ad || "act_" + a.account_id !== id)
    throw Error("That ad does not belong to this business.");
  const peers = await pages(
    a.adset.id + "/ads",
    { fields: "id", filtering: filters("effective_status") },
    token,
    z.object({ id: z.string() }),
  );
  const siblings = peers.some((s) => s.id === a.id) ? peers.length : 0;
  return { target: a, inspectedAt: Date.now(), siblings };
}
export async function applyApproved(input: z.infer<typeof approval>) {
  const live = await inspect(input.business, input.id);
  const plan = changes(input, Date.now(), live.target, live.siblings);
  const { token } = await connect(input.business);
  const response = await fetch(
    "https://graph.facebook.com/v25.0/" + plan.target,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: new URLSearchParams({ [plan.field]: plan.value }),
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!response.ok || (await response.json()).success !== true)
    throw Error(
      "Meta did not confirm the change. Verify delivery in Ads Manager before retrying.",
    );
  const status = await graph(plan.target, { fields: plan.check }, token);
  if (String(status[plan.check]) !== plan.value)
    throw Error("Update sent, status unconfirmed. Check in Ads Manager.");
  return {
    applied: true,
    field: plan.field,
    value: plan.value,
    target: plan.target,
  };
}

import { sydneyTodayISO } from "@/legal/lib/timezone";
import { addDays } from "@/legal/lib/reporting-period";
import type { VideoCounts } from "./leaderboard";
// Read the same period for all uploads in a single account request. Never
// combine a Meta watch count with CRM or cached daily impressions.
export async function watchStats(b: Business, days: number, through?: string) {
  const { id, token } = await connect(b),
    today = through ?? sydneyTodayISO();
  const fields = "ad_id,impressions,actions,video_thruplay_watched_actions";
  const list = z
    .array(z.object({ action_type: z.string(), value: num }))
    .optional();
  const rows = await pages(
    id + "/insights",
    {
      fields,
      level: "ad",
      filtering: filters(),
      action_report_time: "impression",
      ...(days
        ? {
            time_range: JSON.stringify({
              since: addDays(today, 1 - days),
              until: today,
            }),
          }
        : { date_preset: "maximum" }),
    },
    token,
    z.object({
      ad_id: z.string(),
      impressions: num,
      actions: list,
      video_thruplay_watched_actions: list,
    }),
  );
  const seen = new Set<string>();
  const values: VideoCounts[] = rows.map((row) => {
    if (seen.has(row.ad_id)) throw Error("Duplicate Meta video totals.");
    seen.add(row.ad_id);
    const metric = (a: typeof row.actions) => {
      const found = a?.filter((x) => x.action_type === "video_view");
      return found?.length === 1 ? found[0].value : null;
    };
    return {
      id: row.ad_id,
      impressions: row.impressions,
      hooks: metric(row.actions),
      holds: metric(row.video_thruplay_watched_actions),
    };
  });
  return { today, values };
}

// Read-only check. The account total includes campaigns that no longer deliver.
// Never add an Insights result to the stored import for the same period.
export async function hairCitySpend(since: string, until: string) {
  const { id, token } = await connect("hair");
  const time_range = JSON.stringify({ since, until });
  const amount = z.object({
    date_start: z.iso.date(),
    spend: z.string().regex(/^\d+(\.\d{1,2})?$/),
  });
  const campaignRows = (withStatuses: boolean) =>
    pages(
      id + "/insights",
      {
        level: "campaign",
        fields: "campaign_id,campaign_name,spend",
        time_increment: "1",
        time_range,
        ...(withStatuses
          ? {
              filtering: JSON.stringify([
                {
                  field: "campaign.effective_status",
                  operator: "IN",
                  value: [
                    "ACTIVE",
                    "PAUSED",
                    "DELETED",
                    "ARCHIVED",
                    "IN_PROCESS",
                    "WITH_ISSUES",
                  ],
                },
              ]),
            }
          : {}),
      },
      token,
      amount.extend({
        campaign_id: z.string().min(1),
        campaign_name: z.string(),
      }),
    );
  const [account, campaigns] = await Promise.all([
    pages(
      id + "/insights",
      { level: "account", fields: "spend", time_increment: "1", time_range },
      token,
      amount,
    ),
    campaignRows(true).catch(() => campaignRows(false)),
  ]);
  const seen = new Set<string>();
  const balances = new Map<string, number>();
  for (const row of account) {
    if (
      balances.has(row.date_start) ||
      row.date_start < since ||
      row.date_start > until
    )
      throw Error("Ambiguous account days");
    balances.set(row.date_start, cents(Number(row.spend)));
  }
  for (const row of campaigns) {
    const key = row.date_start + ":" + row.campaign_id;
    if (seen.has(key) || row.date_start < since || row.date_start > until)
      throw Error("Ambiguous campaign days");
    seen.add(key);
    balances.set(
      row.date_start,
      (balances.get(row.date_start) ?? 0) - cents(Number(row.spend)),
    );
  }
  if ([...balances.values()].some((n) => n !== 0))
    throw Error("Campaign spend differs from daily account totals");
  return campaigns.map((c) => ({
    day: c.date_start,
    campaign: c.campaign_name,
    cents: cents(Number(c.spend)),
  }));
}

// Keep watch-time histograms separate from CRM delivery rows. A missing curve
// must not turn off the basic metrics or be interpolated from quartiles.
export async function retention(b: Business, days: number, through: string) {
  const { id, token } = await connect(b);
  const keys = [
    "video_play_actions",
    "video_p25_watched_actions",
    "video_p50_watched_actions",
    "video_p75_watched_actions",
    "video_p95_watched_actions",
    "video_p100_watched_actions",
  ] as const;
  const rows = await pages(
    id + "/insights",
    {
      fields: ["ad_id", "video_play_curve_actions", ...keys].join(","),
      level: "ad",
      filtering: filters(),
      action_report_time: "impression",
      time_range: JSON.stringify({
        since: addDays(through, 1 - days),
        until: through,
      }),
    },
    token,
    z.object({ ad_id: z.string() }).catchall(z.unknown()),
  );
  const { points } = await import("../meta-ads/insights");
  const seen = new Set<string>();
  return rows.map((r) => {
    if (seen.has(r.ad_id)) throw Error("Duplicate Meta retention rows.");
    seen.add(r.ad_id);
    const milestones = keys.map((k) => {
      const v = r[k];
      if (!Array.isArray(v)) return null;
      const values = v.filter((x) => x?.action_type === "video_view");
      if (
        values.length !== 1 ||
        values[0].value == null ||
        values[0].value === ""
      )
        return null;
      const n = Number(values[0].value);
      return Number.isSafeInteger(n) && n >= 0 ? n : null;
    });
    return {
      id: r.ad_id,
      curve: points(r.video_play_curve_actions),
      milestones,
    };
  });
}
