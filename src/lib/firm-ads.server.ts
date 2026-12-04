import { z } from "zod";
import { FIRM_AD_ACCOUNT, type FirmAd, type FirmAdReport } from "./firm-ads";
const metric = z.union([z.number(), z.string().regex(/^\d+(\.\d+)?$/).transform(Number)]).pipe(z.number().finite().nonnegative());
const actions = z.array(z.object({ action_type: z.string(), value: metric })).refine(items => new Set(items.map(a => a.action_type)).size === items.length, "Duplicate Meta action types").optional();
const insight = z.object({
  ad_id: z.string(), ad_name: z.string().optional(), campaign_name: z.string().optional(), adset_name: z.string().optional(),
  spend: metric, impressions: metric, inline_link_clicks: metric.optional(), actions,
  video_thruplay_watched_actions: actions, video_p50_watched_actions: actions, video_p100_watched_actions: actions,
});
const STATUSES = ["ACTIVE", "PAUSED", "DELETED", "ARCHIVED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "IN_PROCESS", "WITH_ISSUES"];
const accountPath = `act_${FIRM_AD_ACCOUNT}`;
export type FirmAdRange = { from?: string | null; to?: string | null };
export async function fetchFirmAds(token: string, range: FirmAdRange, fetcher: typeof fetch = fetch): Promise<FirmAdReport> {
  async function graph(path: string, params: Record<string, string>) {
    const res = await fetcher(`https://graph.facebook.com/v25.0/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    const body = await res.json();
    if (!res.ok || body.error) throw new Error(`Bold - Marketing could not be read (Meta ${res.status}, code ${body.error?.code ?? "unknown"}). Check that the portal's Meta connection has ads_read access to this account.`);
    return body;
  }
  async function pages(path: string, params: Record<string, string>) {
    const rows: unknown[] = [], seen = new Set<string>();
    let after: string | undefined;
    do {
      const body = await graph(path, { ...params, limit: "500", ...(after ? { after } : {}) });
      if (!Array.isArray(body.data)) throw new Error("Meta returned an incomplete report. Please refresh.");
      rows.push(...body.data);
      after = body.paging?.next ? body.paging.cursors?.after : undefined;
      if (body.paging?.next && (!after || seen.has(after))) throw new Error("Meta pagination was incomplete. No partial totals are shown.");
      if (after) seen.add(after);
      if (seen.size > 100) throw new Error("This report is too large. Choose a shorter date range.");
    } while (after);
    return rows;
  }
  // Graph's ad-account `id` includes the act_ prefix (unlike account_id).
  const account = z.object({ id: z.literal(accountPath), name: z.string(), currency: z.string().regex(/^[A-Z]{3}$/), timezone_name: z.string() }).parse(await graph(accountPath, { fields: "id,name,currency,timezone_name" }));
  const raw = await pages(`${accountPath}/insights`, {
    level: "ad", fields: "ad_id,ad_name,campaign_name,adset_name,spend,impressions,inline_link_clicks,actions,video_thruplay_watched_actions,video_p50_watched_actions,video_p100_watched_actions",
    ...(range.from && range.to ? { time_range: JSON.stringify({ since: range.from, until: range.to }) } : { date_preset: "maximum" }),
    action_attribution_windows: JSON.stringify(["7d_click", "1d_view"]), use_unified_attribution_setting: "false", action_report_time: "impression",
    filtering: JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: STATUSES }]),
  });
  const warnings: string[] = [];
  const statuses = new Map<string, string>();
  try {
    for (const row of await pages(`${accountPath}/ads`, { fields: "id,effective_status", filtering: JSON.stringify([{ field: "effective_status", operator: "IN", value: STATUSES }]) })) {
      const ad = z.object({ id: z.string(), effective_status: z.string() }).parse(row); statuses.set(ad.id, ad.effective_status);
    }
  } catch { warnings.push("Current delivery statuses could not be loaded. Performance totals still include all ads returned by Meta, including paused and archived ads."); }
  const ids = new Set<string>();
  const ads = raw.map(row => {
    const r = insight.parse(row);
    if (ids.has(r.ad_id)) throw new Error("Meta returned duplicate ad rows. No duplicate totals are shown.");
    ids.add(r.ad_id);
    const action = (list: z.infer<typeof actions>, type: string) => list?.find(a => a.action_type === type)?.value;
    const threeSecond = action(r.actions, "video_view") ?? null;
    const video = (list: z.infer<typeof actions>) => action(list, "video_view") ?? (list || threeSecond !== null ? 0 : null);
    return { id: r.ad_id, name: r.ad_name || r.ad_id, campaign: r.campaign_name || "", adset: r.adset_name || "", status: statuses.get(r.ad_id) ?? null,
      spend: r.spend, impressions: r.impressions, linkClicks: r.inline_link_clicks ?? action(r.actions, "link_click") ?? 0,
      // 'lead' is the aggregate; never add overlapping lead action subtypes.
      leads: action(r.actions, "lead") ?? action(r.actions, "onsite_conversion.lead_grouped") ?? 0,
      threeSecond, thruPlays: video(r.video_thruplay_watched_actions), p50: video(r.video_p50_watched_actions), p100: video(r.video_p100_watched_actions),
    } satisfies FirmAd;
  }).filter(a => a.impressions > 0 || a.spend > 0).sort((a,b) => b.spend - a.spend);
  return { account: account.name, currency: account.currency, timezone: account.timezone_name, fetchedAt: new Date().toISOString(), from: range.from ?? null, to: range.to ?? null, ads, warnings };
}

let cached: { key: string; at: number; report: FirmAdReport } | undefined;
export async function loadFirmAds(range: FirmAdRange, refresh = false) {
  const key = JSON.stringify(range);
  if (!refresh && cached?.key === key && Date.now() - cached.at < 5 * 60_000) return cached.report;
  // Only the fixed Bold Marketing account is requested, never the Hair/Legal reporting account.
  const tokens = [...new Set([process.env.FIRM_ADS_META_ACCESS_TOKEN, process.env.LEGAL_META_ACCESS_TOKEN, process.env.META_ACCESS_TOKEN].filter((t): t is string => !!t && t !== "auto"))];
  if (!tokens.length) throw new Error("The portal's Meta connection is not configured for Bold - Marketing. Add a server-side FIRM_ADS_META_ACCESS_TOKEN with ads_read access.");
  let last: unknown;
  for (const token of tokens) {
    try { const report = await fetchFirmAds(token, range); cached = { key, at: Date.now(), report }; return report; }
    catch (e) { last = e; }
  }
  if (last instanceof z.ZodError) throw new Error("Meta returned an unexpected report format. No partial totals are shown. Please refresh or check the Meta connection.");
  throw last;
}
