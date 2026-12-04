export const FIRM_AD_ACCOUNT = "1196309936030194";
export const FIRM_BOOKING_URL = "https://calendly.com/paypershowcall/discovery-call";
export type FirmAd = {
  id: string; name: string; campaign: string; adset: string; status: string | null;
  spend: number; impressions: number; linkClicks: number; leads: number;
  threeSecond: number | null; thruPlays: number | null; p50: number | null; p100: number | null;
};
export type FirmAdReport = {
  account: string; currency: string; timezone: string; fetchedAt: string;
  from: string | null; to: string | null; ads: FirmAd[]; warnings: string[];
};
export type FirmAdGroup = { id: string; name: string; ads: FirmAd[] };
export function groupFirmAds(ads: FirmAd[]): FirmAdGroup[] {
  const groups = new Map<string, FirmAdGroup>();
  for (const ad of ads) {
    // Meta keeps copies under separate IDs, often with a trailing “– Copy”.
    // Retain every source row so rates and filtered totals use the actual counts.
    const name = ad.name.trim().replace(/(?:\s*[-–—]\s*copy(?:\s*(?:\(\d+\)|\d+))?)+$/i, "").trim() || ad.name;
    const id = name.toLowerCase().replace(/\s+/g, " ");
    const group = groups.get(id);
    if (group) group.ads.push(ad);
    else groups.set(id, { id, name, ads: [ad] });
  }
  return [...groups.values()];
}
export const ratio = (n: number | null, d: number | null) => n !== null && d !== null && d > 0 ? n / d : null;
export function firmAdMetrics(ads: FirmAd[]) {
  const sum = (key: "spend" | "impressions" | "linkClicks" | "leads") => ads.reduce((n, a) => n + a[key], 0);
  const videoAds = ads.filter(a => a.threeSecond !== null);
  const videoSum = (key: "threeSecond" | "thruPlays") => videoAds.length && videoAds.every(a => a[key] !== null) ? videoAds.reduce((n, a) => n + a[key]!, 0) : null;
  const spend = Math.round(sum("spend") * 100) / 100, impressions = sum("impressions"), leads = sum("leads"), linkClicks = sum("linkClicks");
  return { spend, impressions, leads, linkClicks, costPerLead: ratio(spend, leads), linkCtr: ratio(linkClicks, impressions), cpm: ratio(spend * 1000, impressions),
    hookRate: ratio(videoSum("threeSecond"), videoAds.reduce((n, a) => n + a.impressions, 0)), holdRate: ratio(videoSum("thruPlays"), videoSum("threeSecond")) };
}
export function firmAdSignal(ad: Pick<FirmAd, "spend" | "impressions" | "leads">, peers: FirmAd[]): string {
  const baseline = firmAdMetrics(peers);
  if (ad.impressions < 1000 || ad.leads < 5) return ad.leads === 0 && ad.spend > 0 ? "No leads yet" : "Early data";
  const cost = ad.spend / ad.leads;
  if (baseline.costPerLead === null) return "Building history";
  return cost <= baseline.costPerLead * 0.8 ? "Lower cost per lead" : cost >= baseline.costPerLead * 1.2 ? "Higher cost per lead" : "Near account average";
}
export function adManagerUrl(id?: string | string[]) {
  const ids = Array.isArray(id) ? id.join(",") : id;
  return `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${FIRM_AD_ACCOUNT}${ids ? `&selected_ad_ids=${encodeURIComponent(ids)}` : ""}`;
}
