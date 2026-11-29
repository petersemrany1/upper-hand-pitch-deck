// Ported from the Legal app (family-law-floater/src/lib/tracking-ad-name.ts). Re-run the port script to refresh.
// Confirmed against the video attached to this Meta ad (Amanda 2 .v2.mp4).
export function trackingAdName(adId: string | null | undefined, sourceName: string) {
  return adId === "120248848747080599" ? "My ex controlled every dollar" : sourceName;
}

export const normalizedAdName = (value: string | null | undefined) =>
  (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

type Placement = {
  account_id?: string | null;
  ad_id: string | null;
  ad_name: string;
  campaign_name: string | null;
  adset_name: string | null;
  location: string | null;
};
const account = (id: string | null | undefined) => (id ?? "").replace(/^act_/, "");
export const placementKey = (row: Placement) =>
  JSON.stringify([account(row.account_id), row.ad_id]);
export function namedAdKey(row: Placement, name: string) {
  const label = normalizedAdName(name);
  return JSON.stringify([
    account(row.account_id),
    ...(label ? ["name", label] : ["id", row.ad_id]),
  ]);
}
const idString = (v: unknown) =>
  typeof v === "string" ? v.trim() : Number.isSafeInteger(v) ? String(v) : "";

// Pass the historical ledger in date order. Earlier names still match enquiries,
// while all days of a renamed ID are reported under its most recent verified name.
export function trackingCatalogue(rows: Placement[]) {
  const names = new Map<string, string>();
  for (const row of rows) {
    const name = trackingAdName(row.ad_id, row.ad_name).trim();
    if (row.ad_id && name) names.set(placementKey(row), name);
  }
  const displayName = (row: Placement) =>
    (row.ad_id && names.get(placementKey(row))) || trackingAdName(row.ad_id, row.ad_name).trim();
  const unique = [
    ...new Map(
      rows.map((r) => [
        JSON.stringify([placementKey(r), r.ad_name, r.campaign_name, r.adset_name, r.location]),
        r,
      ]),
    ).values(),
  ];
  function match(lead: {
    ad_name: string | null;
    campaign_name: string | null;
    ad_set_name?: string | null;
    raw_payload: unknown;
  }) {
    const payload = (lead.raw_payload ?? {}) as Record<string, unknown>;
    const id = idString(payload.ad_id),
      acct = account(idString(payload.account_id));
    const label = normalizedAdName(lead.ad_name),
      campaign = normalizedAdName(lead.campaign_name);
    if ((!id && payload.ad_id) || (!id && (!label || campaign === "website funnel"))) return null;
    let candidates = unique.filter(
      (r) =>
        (!acct || account(r.account_id) === acct) &&
        (id
          ? r.ad_id === id
          : [r.ad_name, displayName(r)].some((n) => normalizedAdName(n) === label)),
    );
    if (campaign) {
      const scoped = candidates.filter((r) => normalizedAdName(r.campaign_name) === campaign);
      if (!id || scoped.length) candidates = scoped;
    }
    if (lead.ad_set_name) {
      const scoped = candidates.filter(
        (r) => normalizedAdName(r.adset_name) === normalizedAdName(lead.ad_set_name),
      );
      if (scoped.length) candidates = scoped;
    }
    const first = candidates[0];
    if (!first) return null;
    const name = displayName(first),
      key = namedAdKey(first, name);
    if (candidates.some((r) => namedAdKey(r, displayName(r)) !== key)) return null;
    const locations = [...new Set(candidates.map((r) => r.location))];
    return {
      key,
      name,
      location: locations.length === 1 ? locations[0] : null,
      adIds: [...new Set(candidates.flatMap((r) => (r.ad_id ? [r.ad_id] : [])))],
    };
  }
  return { displayName, match };
}
