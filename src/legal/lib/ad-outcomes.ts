// Ported from the Legal app (family-law-floater/src/lib/ad-outcomes.ts). Re-run the port script to refresh.
import { namedAdKey, normalizedAdName, trackingCatalogue } from "./tracking-ad-name";
import type { AdMetricRow } from "./ad-metrics";
export type AdIdentity = Pick<
  AdMetricRow,
  "account_id" | "ad_id" | "ad_name" | "campaign_name" | "adset_name" | "location"
>;
export type OutcomeLead = {
  id: string;
  ad_name: string | null;
  campaign_name: string | null;
  ad_set_name: string | null;
  raw_payload: unknown;
};
export type OutcomeAppointment = {
  lead_id: string | null;
  status: string | null;
  outcome: string | null;
  disqualified_at: string | null;
};
export type AdOutcome = {
  key: string;
  adIds: string[];
  name: string;
  locations: string[];
  leads: number;
  booked: number;
  nameMatched: number;
  spend: number;
  bookingRate: number | null;
  costPerLead: number | null;
  costPerBooking: number | null;
};
export type AdOutcomeReport = {
  ads: AdOutcome[];
  locationsByAd: AdOutcome[];
  unmatchedLeads: number;
  unmatchedBookings: number;
  totalLeads: number;
  totalBooked: number;
};
function outcomeBucket(key: string, name: string): AdOutcome {
  return {
    key,
    name,
    adIds: [],
    locations: [],
    leads: 0,
    booked: 0,
    nameMatched: 0,
    spend: 0,
    bookingRate: null,
    costPerLead: null,
    costPerBooking: null,
  };
}

export function buildAdOutcomes(
  catalog: AdIdentity[],
  delivery: AdMetricRow[],
  leads: OutcomeLead[],
  appointments: OutcomeAppointment[],
  complete: boolean,
  catalogue = trackingCatalogue([...delivery, ...catalog]),
): AdOutcomeReport {
  const groups = new Map<string, AdOutcome>();
  function bucket(key: string, name: string, location: string | null, ids: string[]) {
    const place = location ?? "Unassigned",
      part = JSON.stringify([key, place]);
    const row = groups.get(part) ?? outcomeBucket(key, name);
    row.adIds = [...new Set([...row.adIds, ...ids])];
    row.locations = [place];
    groups.set(part, row);
    return row;
  }
  for (const ad of delivery) {
    const name = catalogue.displayName(ad);
    bucket(namedAdKey(ad, name), name, ad.location, [ad.ad_id]).spend += Math.round(
      ad.spend_aud * 100,
    );
  }
  // A rebooking is still one booked lead. Later cancellation/no-show does not erase acquisition.
  const booked = new Set(
    appointments
      .filter(
        (a) =>
          a.lead_id &&
          !a.disqualified_at &&
          a.outcome !== "disqualified" &&
          a.status !== "disqualified",
      )
      .map((a) => a.lead_id!),
  );
  let unmatchedLeads = 0,
    unmatchedBookings = 0,
    totalBooked = 0;
  const uniqueLeads = [...new Map(leads.map((l) => [l.id, l])).values()];
  for (const lead of uniqueLeads) {
    const match = catalogue.match(lead);
    const isBooked = booked.has(lead.id);
    if (isBooked) totalBooked++;
    if (!match) {
      unmatchedLeads++;
      if (isBooked) unmatchedBookings++;
      continue;
    }
    const row = bucket(match.key, match.name, match.location, match.adIds);
    row.leads++;
    if (isBooked) row.booked++;
    if (!(lead.raw_payload as { ad_id?: unknown } | null)?.ad_id) row.nameMatched++;
  }
  for (const row of groups.values()) row.spend /= 100;
  return {
    ads: combineOutcomes([...groups.values()], complete),
    locationsByAd: [...groups.values()],
    unmatchedLeads,
    unmatchedBookings,
    totalLeads: uniqueLeads.length,
    totalBooked,
  };
}
export type OutcomeRanking = "bookings" | "leads" | "conversion";

function combineOutcomes(parts: AdOutcome[], complete: boolean) {
  const grouped = new Map<string, AdOutcome>();
  for (const part of parts) {
    const ad = grouped.get(part.key) ?? outcomeBucket(part.key, part.name);
    ad.adIds = [...new Set([...ad.adIds, ...part.adIds])];
    ad.locations = [...new Set([...ad.locations, ...part.locations])].sort();
    ad.leads += part.leads;
    ad.booked += part.booked;
    ad.nameMatched += part.nameMatched;
    ad.spend += Math.round(part.spend * 100);
    grouped.set(ad.key, ad);
  }
  for (const ad of grouped.values()) {
    ad.spend /= 100;
    ad.bookingRate = ad.leads ? ad.booked / ad.leads : null;
    ad.costPerLead = complete && ad.leads ? ad.spend / ad.leads : null;
    ad.costPerBooking = complete && ad.booked ? ad.spend / ad.booked : null;
  }
  return [...grouped.values()];
}

export function filterTrackingAds(
  delivery: AdMetricRow[],
  parts: AdOutcome[],
  location: string,
  search: string,
  complete: boolean,
) {
  const locations = new Set([
    ...delivery.map((r) => r.location ?? "Unassigned"),
    ...parts.flatMap((p) => p.locations),
  ]);
  const selectedLocation = locations.has(location) ? location : "";
  const rows = delivery.filter(
    (r) => !selectedLocation || (r.location ?? "Unassigned") === selectedLocation,
  );
  const localParts = parts.filter(
    (p) => !selectedLocation || p.locations.includes(selectedLocation),
  );
  const term = normalizedAdName(search);
  const matches = (v: string | null) => normalizedAdName(v).includes(term);
  const keys = new Set(
    localParts.filter((p) => [p.name, ...p.adIds].some(matches)).map((p) => p.key),
  );
  for (const r of rows)
    if ([r.ad_name, r.campaign_name, r.adset_name, r.ad_id].some(matches))
      keys.add(namedAdKey(r, r.ad_name));
  return {
    rows: rows.filter((r) => keys.has(namedAdKey(r, r.ad_name))),
    ads: combineOutcomes(
      localParts.filter((p) => keys.has(p.key)),
      complete,
    ),
    locations: [...locations].sort(),
    selectedLocation,
  };
}

export function rankAdOutcomes(rows: AdOutcome[], ranking: OutcomeRanking) {
  return rows
    .filter((r) =>
      ranking === "leads"
        ? r.leads > 0
        : ranking === "conversion"
          ? r.leads >= 10 && r.booked >= 2
          : r.booked > 0,
    )
    .sort(
      (a, b) =>
        (ranking === "leads"
          ? b.leads - a.leads
          : ranking === "conversion"
            ? (b.bookingRate ?? 0) - (a.bookingRate ?? 0)
            : b.booked - a.booked) ||
        b.booked - a.booked ||
        (b.bookingRate ?? 0) - (a.bookingRate ?? 0) ||
        b.leads - a.leads ||
        a.key.localeCompare(b.key),
    );
}
