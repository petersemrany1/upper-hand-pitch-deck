import { emptyEvent, matcher, norm } from "./evidence";
import type { Feed, Event, Placement } from "./engine";

// Project tracking fields only. In particular, don't pass the original form, lead ID
// or contact details to the browser. Meta IDs must stay strings throughout.
type Tracking = {
  snake?: unknown;
  camel?: unknown;
  nested?: unknown;
  second?: unknown;
  raw_ad?: unknown;
  raw_set?: unknown;
  raw_campaign?: unknown;
  source?: unknown;
  nested_source?: unknown;
  nested_form?: unknown;
  form?: unknown;
};
export type Enquiry = {
  id: string;
  created: string;
  city?: string | null;
  name?: string | null;
  set?: string | null;
  campaign?: string | null;
  tracking?: Tracking;
  exported?: { day: string; adId: string };
};
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
function values(...items: unknown[]) {
  return [...new Set(items.map(text).filter(Boolean))];
}

export const explanations = {
  archivedId: "Ad ID saved in the name field",
  original: "Original form contained the missing ad details",
  renamed: "Ad and campaign matched despite a different ad set name",
  partial: "One ad matched both recorded fields and ran that day",
  export: "Ad ID from the original Meta export",
  ambiguous: "More than one ad fits",
  unknownId: "Ad ID missing from delivery history",
  conflict: "Conflicting ad details",
  missing: "No ad name or ID recorded",
  campaign: "Campaign recorded without a unique ad",
  labels: "Ad details do not match delivery history",
  inactive: "No confirmed delivery on the enquiry date",
};
export type MatchReason = keyof typeof explanations;

function classify(input: Enquiry) {
  const raw = input.tracking ?? {};
  const names = values(input.name, raw.raw_ad),
    campaigns = values(input.campaign, raw.raw_campaign),
    sets = values(input.set, raw.raw_set);
  const name = names[0] ?? "",
    campaign = campaigns[0] ?? "",
    set = sets[0] ?? "";
  const ids = values(raw.snake, raw.camel, raw.nested, raw.second);
  const numericName = /^\d{14,}$/.test(name);
  // The booking form posts its own payload inside the CRM webhook envelope.
  const source = norm(text(raw.source) || text(raw.nested_source));
  const form = norm(text(raw.form) || text(raw.nested_form));
  const outside =
    source === "manual_rebooking" ||
    (!ids.length &&
      !numericName &&
      (["website-booking", "funnel page email", "manual"].includes(source) ||
        form === "website_lead" ||
        ["website funnel", "manual entry"].includes(norm(campaign))));
  const conflict =
    ids.length > 1 ||
    (numericName && !!ids.length && ids[0] !== name) ||
    (!ids.length &&
      [names, campaigns, sets].some(
        (group) => new Set(group.map(norm)).size > 1,
      ));
  return {
    name,
    campaign,
    set,
    id: ids[0],
    numericName,
    outside,
    conflict,
  };
}

// Work within one business and across its full history, before any UI filters
// or display aliases. Never break a tie by choosing the nearest date or city.
export function attribute(feed: Feed, rows: Enquiry[]) {
  const known = [...feed.ads];
  const exact = matcher(known);
  const byId = new Map(feed.ads.filter((a) => a.id).map((a) => [a.id, a]));
  const days = new Map<string, Set<string>>();
  for (const row of feed.delivery) {
    if (!(row.impressions > 0 || row.spend > 0)) continue;
    if (!days.has(row.day)) days.set(row.day, new Set());
    days.get(row.day)!.add(row.key);
  }
  const events: Event[] = [];
  feed.direct = [];
  const excluded = new Map<
    string,
    { day: string; city: string; count: number }
  >();
  const seen = new Set<string>();
  for (const input of rows) {
    if (seen.has(input.id)) continue;
    seen.add(input.id);
    const e = emptyEvent(input.id, input.created, "", input.city ?? "");
    const s = classify(input);
    if (s.outside) {
      feed.direct.push(e);
      const k = JSON.stringify([e.day, e.city]);
      const group = excluded.get(k) ?? { day: e.day, city: e.city, count: 0 };
      group.count++;
      excluded.set(k, group);
      continue;
    }
    events.push(e);
    const active = days.get(e.day);
    const assign = (a: Placement, reason: MatchReason) => {
      if (!a.id || !active?.has(a.key) || a.changed) {
        e.reason = "inactive";
        return;
      }
      e.key = a.key;
      e.reason = reason;
    };
    if (s.conflict) {
      e.reason = "conflict";
      continue;
    }
    if (input.exported && feed.business === "legal") {
      const { day, adId } = input.exported;
      const placement = byId.get(adId);
      if (
        (s.id && adId !== s.id) ||
        (placement &&
          ((s.campaign && norm(placement.campaign) !== norm(s.campaign)) ||
            (s.name && norm(placement.name) !== norm(s.name))))
      ) {
        e.reason = "conflict";
        continue;
      }
      // An export can prove an ad even when its account has no spend import.
      // Keep the placement outside name matching and never invent delivery.
      if (!placement && s.name && s.campaign && !s.id) {
        const archived = {
          key: adId,
          id: adId,
          name: s.name,
          campaign: s.campaign,
          set: s.set,
          city: "",
          spendUnavailable: true,
        };
        feed.ads.push(archived);
        byId.set(adId, archived);
      }
      const ad = byId.get(adId);
      if (!ad) {
        e.reason = "unknownId";
        continue;
      }
      e.day = day;
      e.key = ad.key;
      e.reason = "export";
      continue;
    }
    if (s.numericName && !s.id) {
      const ad = byId.get(s.name);
      if (!ad) e.reason = "unknownId";
      else if (
        (s.campaign && norm(ad.campaign) !== norm(s.campaign)) ||
        (s.set && norm(ad.set) !== norm(s.set))
      )
        e.reason = "conflict";
      else assign(ad, "archivedId");
      continue;
    }
    const key = exact(s);
    if (key) {
      if (!s.id && (!norm(input.name) || !norm(input.campaign))) {
        assign(feed.ads.find((a) => a.key === key)!, "original");
      } else {
        e.key = key;
      }
      continue;
    }
    if (s.id) {
      e.reason = "unknownId";
      continue;
    }
    if (!s.name && !(s.set && s.campaign)) {
      e.reason = s.campaign ? "campaign" : "missing";
      continue;
    }
    if (!s.set && !s.campaign) {
      e.reason = "labels";
      continue;
    }
    const candidates = known.filter(
      (a) =>
        (!s.name || norm(s.name) === norm(a.name)) &&
        (!s.campaign || norm(s.campaign) === norm(a.campaign)) &&
        ((s.name && s.campaign) || norm(s.set) === norm(a.set)),
    );
    if (candidates.length !== 1) {
      e.reason = candidates.length > 1 ? "ambiguous" : "labels";
      continue;
    }
    // A mismatched set is accepted only with an exact title + campaign
    // unique in all history, and the same ad set label as the original title.
    if (s.name && s.campaign && norm(s.set) !== norm(s.name)) {
      e.reason = "conflict";
      continue;
    }
    assign(candidates[0], s.name && s.campaign ? "renamed" : "partial");
  }
  feed.otherSources = [...excluded.values()];
  return events;
}
