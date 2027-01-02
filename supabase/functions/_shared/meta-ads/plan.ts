import {
  accountPath, geoExpansion, validPin, FB_POSITIONS, IG_POSITIONS,
  isId,
  minorUnits,
  money,
  parseConfig,
  requireGeoMatch,
  type AdSet,
  type Campaign,
  type WizardConfig as Config,
  type Geo,
} from "./model.ts";

export type Brand = "hair" | "legal";
const legal = "3333812883673737";
export function selectAccount(
  b: unknown,
  env: (key: string) => string | undefined,
) {
  if (b !== "hair" && b !== "legal")
    throw Error("Choose Hair Transplant or Legal.");
  const prefix = b === "legal" ? "LEGAL_META_" : "META_";
  const id = accountPath(
    env(prefix + "AD_ACCOUNT_ID") || (b === "legal" ? legal : ""),
  );
  if ((b === "legal") !== (id === accountPath(legal)))
    throw Error("The configured Meta account does not match this business.");
  return { id, token: env(prefix + "ACCESS_TOKEN") };
}
export function businessFor(account: string): Brand {
  return accountPath(account) === accountPath(legal) ? "legal" : "hair";
}
export type GroupMode =
  | "together"
  | "separate"
  | "even"
  | "location"
  | "custom"
  | "existing";
export type Settings = Pick<
  Config,
  | "adsetName"
  | "budget"
  | "startAt"
  | "endAt"
  | "ageMin"
  | "ageMax"
  | "gender"
  | "locations"
  | "excludedLocations"
  | "placements"
  | "platforms"
  | "facebookPositions"
  | "instagramPositions"
  | "interests"
  | "audiences"
  | "excludedAudiences"
  | "bidAmount"
  | "bidStrategy"
  | "formId"
>;
const allowed = new Set([
  "adsetName",
  "budget",
  "startAt",
  "endAt",
  "ageMin",
  "ageMax",
  "gender",
  "locations",
  "excludedLocations",
  "placements",
  "platforms",
  "facebookPositions",
  "instagramPositions",
  "interests",
  "audiences",
  "excludedAudiences",
  "bidAmount",
  "bidStrategy",
  "formId",
]);
export type Layout = {
  mode: GroupMode;
  count: number;
  targets: string[];
  members: Record<string, string[]>;
  overrides: Record<string, Partial<Settings>>;
};
export function layout(mode: GroupMode = "together"): Layout {
  return { mode, count: 2, targets: [], members: {}, overrides: {} };
}
export function parseLayout(d: Layout): Layout {
  if (
    !d ||
    ![
      "together",
      "separate",
      "even",
      "location",
      "custom",
      "existing",
    ].includes(d.mode) ||
    !Number.isInteger(d.count) ||
    d.count < 1 ||
    d.count > 50 ||
    !Array.isArray(d.targets) ||
    d.targets.length > 50 ||
    d.targets.some((t) => !isId(t)) ||
    new Set(d.targets).size !== d.targets.length
  )
    throw Error("Invalid ad set structure.");
  for (const obj of [d.overrides, d.members])
    if (
      !obj ||
      Array.isArray(obj) ||
      typeof obj !== "object" ||
      Object.keys(obj).length > 50 ||
      Object.keys(obj).some(
        (k) => !/^(set|asset|place|group):[\w.:-]+$/.test(k),
      )
    )
      throw Error("Invalid ad set selection.");
  for (const ids of Object.values(d.members))
    if (
      !Array.isArray(ids) ||
      ids.length > 50 ||
      ids.some((id) => typeof id !== "string") ||
      new Set(ids).size !== ids.length
    )
      throw Error("Invalid video selection.");
  for (const values of Object.values(d.overrides))
    if (!values || Object.keys(values).some((k) => !allowed.has(k)))
      throw Error("Invalid ad set override.");
  return d;
}
export function reviewLocation(l: Geo) {
  return [l.name, l.region, l.country_code].filter(Boolean).join(", ") +
    ((l.type === "city" || l.type === "pin" || l.type === "place") && l.radius ? " · " + l.radius + " km" : "");
}

export function suggestedName(c: Config, fallback = new Date()) {
  const date = new Date(c.startAt || c.namingDate || fallback);
  const month = Number.isFinite(date.getTime()) ? date.toLocaleDateString("en-AU", {
    month: "short", year: "2-digit", timeZone: "Australia/Sydney",
  }) : "";
  const area = c.locations.map(l => l.name).join(" + ") || c.campaignName || "Area";
  const creative = c.creatives.length > 1 ? "Multiple ads" : c.creatives[0]?.name.trim() || "Ad name";
  const radii = [...new Set(c.locations.filter(l => l.type === "city" || l.type === "pin" || l.type === "place").map(l => l.radius).filter(Boolean))];
  return [area.slice(0,66), creative.slice(0,74), month, radii.length ? radii.join("/").slice(0,26) + " km" : ""].filter(Boolean).join(" · ");
}

export function groups(c: Config) {
  const d = c.layout ?? layout(),
    all = c.creatives;
  const add = (
    key: string,
    index: number,
    creatives = all,
    loc?: Geo,
    id?: string,
  ) => {
    const overrides = d.overrides[key] || {};
    const title = loc?.name || id || String(index + 1);
    const base: Config = {
      ...c,
      layout: undefined,
      adsetName:
        d.mode === "together" ? c.adsetName : c.adsetName + " · " + title,
      creatives,
      locations: loc ? [loc] : c.locations,
      adsetId: id || c.adsetId,
      ...overrides,
    };
    if (d.mode === "custom" || d.mode === "existing") {
      const chosen = d.members[key];
      if (chosen)
        base.creatives = all.filter((ad) => chosen.includes(ad.assetId));
    }
    if (c.autoName && c.mode !== "existing_adset" && !overrides.adsetName) {
      const suffix = ["even","custom","separate"].includes(d.mode) ? " · " + (index + 1) : "";
      base.adsetName = suggestedName(base) + suffix;
    }
    return { key, config: base };
  };
  switch (d.mode) {
    case "separate":
      return all.map((a, i) => add("asset:" + a.assetId, i, [a]));
    case "even":
    case "custom":
      return Array.from({ length: d.count }, (_, i) =>
        add(
          "group:" + i,
          i,
          all.filter((_, n) => n % d.count === i),
        ),
      );
    case "location":
      return c.locations.map((l, i) =>
        add("place:" + l.type + ":" + l.key, i, all, l),
      );
    case "existing":
      return d.targets.map((id, i) => add("set:" + id, i, all, undefined, id));
    default:
      return [add("group:0", 0)];
  }
}
export function checkedGroups(c: Config) {
  if (c.locationExpansion !== false)
    throw Error("Location expansion must be off. Choose a local ad set.");
  const d = parseLayout(c.layout || layout());
  if (
    (d.mode === "existing" && c.mode !== "existing_adset") ||
    (c.mode === "existing_adset" && !["together", "existing"].includes(d.mode))
  )
    throw Error("Choose a compatible campaign structure.");
  const rows = groups(c);
  if (
    d.mode === "location" &&
    new Set(c.locations.map((x) => x.type + ":" + x.key)).size !==
      c.locations.length
  )
    throw Error("Remove duplicate target locations.");
  if (!rows.length || rows.length > 50)
    throw Error("Choose between 1 and 50 ad sets.");
  if (rows.reduce((n, r) => n + r.config.creatives.length, 0) > 500)
    throw Error("Split this batch into groups of up to 500 ads.");
  if (
    c.creatives.some(
      (a) =>
        !rows.some((r) =>
          r.config.creatives.some((v) => v.assetId === a.assetId),
        ),
    )
  )
    throw Error("Assign every video to an ad set.");
  for (const { config, key } of rows) {
    if (
      [...config.locations, ...config.excludedLocations].some(
        (l) =>
          l.type === "city" && (!Number.isFinite(l.radius) || Number(l.radius) < 17 || Number(l.radius) > 80),
      )
    )
      throw Error("For cities use a radius of 17–80 km or target postcodes.");
    if (!config.creatives.length)
      throw Error("Assign a video to every ad set.");
    if (
      config.mode === "existing_adset" &&
      Object.keys(d.overrides[key] || {}).some((k) => k !== "formId")
    )
      throw Error("Existing ad sets inherit their settings.");
    if (
      config.budgetScope === "campaign" &&
      d.overrides[key]?.budget !== undefined
    )
      throw Error(
        "Remove individual budgets before sharing a campaign budget.",
      );
    parseConfig(config);
  }
  return rows;
}
export function totalBudget(
  c: Config,
  currency: string,
  campaign?: Campaign,
  sets: AdSet[] = [],
) {
  const rows = groups(c),
    shared = Number(campaign?.daily_budget) || Number(campaign?.lifetime_budget);
  const unit = minorUnits(1, currency);
  if (shared)
    return (
      money(Number(shared) / unit, currency) +
      " " +
      (Number(campaign?.daily_budget)>0 ? "daily" : "lifetime") +
      " · existing campaign, shared"
    );
  if (c.mode === "existing_adset") {
    const selected = rows.map((r) =>
      sets.find((x) => x.id === r.config.adsetId),
    );
    if (
      !selected.length ||
      selected.some((x) => !x || !(Number(x.daily_budget) || Number(x.lifetime_budget)))
    )
      return "Existing budget · verify in review";
    return (
      (["daily_budget", "lifetime_budget"] as const)
        .flatMap((k) => {
          const n = selected.reduce((a, s) => a + Number(s?.[k] || 0), 0);
          return n
            ? [
                money(n / unit, currency) +
                  " " +
                  (k === "daily_budget" ? "daily" : "lifetime"),
              ]
            : [];
        })
        .join(" + ") + " · existing, unchanged"
    );
  }
  if (c.budgetScope === "campaign")
    return (
      money(c.budget, currency) + " " + c.budgetType + " · shared campaign"
    );
  const values = rows.map((r) => minorUnits(r.config.budget, currency));
  return (
    (values.length > 1 && new Set(values).size === 1
      ? values.length + " × " + money(values[0] / unit, currency) + " = "
      : "") +
    money(values.reduce((a, n) => a + n, 0) / unit, currency) +
    " " +
    c.budgetType +
    " · across ad sets"
  );
}
function geoKeys(spec: any) {
  const out: string[] = [];
  for (const [k, rows] of Object.entries(spec || {})) {
    if (k === "location_types") {
      if (
        !Array.isArray(rows) ||
        rows.some((v) => !["home", "recent"].includes(v))
      )
        throw Error("Unrecognised location type.");
      continue;
    }
    if (k === "custom_locations" && Array.isArray(rows)) {
      for (const pin of rows) {
        if (!Number.isFinite(pin.latitude) || Math.abs(pin.latitude)>90 ||
            !Number.isFinite(pin.longitude) || Math.abs(pin.longitude)>180 ||
            !(Number(pin.radius)>0) || pin.distance_unit!=="kilometer")
          throw Error("Meta did not return a complete map pin in kilometres.");
        out.push(["pin",pin.latitude,pin.longitude,Number(pin.radius),pin.distance_unit].join(":"));
      }
      continue;
    }
    if (
      !["cities", "regions", "countries", "zips", "places", "neighborhoods"].includes(k) ||
      !Array.isArray(rows)
    )
      throw Error(
        "Unsupported location settings. Check the area in Ads Manager.",
      );
    for (const item of rows) {
      const key = k === "countries" ? item : item?.key;
      if (
        !key ||
        ((k === "cities" || k === "places") &&
          (!(Number(item.radius) > 0) ||
            !["kilometer", "mile"].includes(item.distance_unit)))
      )
        throw Error("Meta did not return a complete location.");
      out.push(
        [
          k,
          key,
          ...((k === "cities" || k === "places") ? [Number(item.radius), item.distance_unit] : []),
        ].join(":"),
      );
    }
  }
  return out.sort();
}
export function verifyArea(actual: any, expected: any) {
  requireGeoMatch(actual, false);
  const signature = (t: any) => {
    const inc = geoKeys(t?.geo_locations);
    if (!inc.length) throw Error("No confirmed target locations.");
    return JSON.stringify([inc, geoKeys(t.excluded_geo_locations)]);
  };
  if (signature(actual) !== signature(expected))
    throw Error(
      "Locations, radii or exclusions differ from review. Ads remain paused.",
    );
}
// Quick Upload reads the area independently of the source's budget and placement filters.
export function sourceArea(a: AdSet) {
  const t = a.targeting;
  // A source is a template, never a delivery target. Only the new payload
  // requests geo=0. Existing ad sets and all readbacks still require proof.
  if (!t || geoExpansion(t) === true) throw Error("The original ad set expands beyond the area. Choose a local audience.");
  if (!geoKeys(t.geo_locations).length) throw Error("No confirmed target locations.");
  geoKeys(t.excluded_geo_locations);
  for (const spec of [t.geo_locations,t.excluded_geo_locations]) {
    if (spec?.location_types && [...spec.location_types].sort().join()!=="home,recent")
      throw Error("This ad set uses a different location type. Select the audience manually.");
  }
  function locations(spec: any): Geo[] {
    return Object.entries({
      custom_locations: "pin",
      countries: "country",
      regions: "region",
      cities: "city",
      places:"place", neighborhoods:"neighborhood",
      zips: "zip",
    } as const).flatMap(([k, type]) =>
      (spec?.[k] || []).map((v: any) => {
        if (type === "pin") {
          const pin: Geo = {type,key:"pin:"+v.latitude+":"+v.longitude, sourceAdsetId:a.id,
            name:a.name.split(/\s+[|·–-]\s+/)[0].trim().slice(0,60)||"Map pin",
            country_code:v.country_code||v.country,latitude:v.latitude,longitude:v.longitude,radius:Number(v.radius)};
          if (!validPin(pin)) throw Error("The original map pin cannot be verified.");
          return pin;
        }
        if ((type === "city"||type==="place") && v.distance_unit !== "kilometer")
          throw Error("Choose a fresh radius in kilometres.");
        return {
          type,
          ...(type==="place" || type==="neighborhood" ? {sourceAdsetId:a.id,latitude:v.latitude,longitude:v.longitude} : {}),
          key: String(v.key || v),
          name: v.name || String(v.key || v),
          country_code:
            v.country_code || v.country || (type === "country" ? v : ""),
          radius: v.radius,
          region: v.region,
        };
      }),
    );
  }
  const mapped = {
    locations: locations(t.geo_locations),
    excludedLocations: locations(t.excluded_geo_locations),
  };
  if (
    [...mapped.locations, ...mapped.excludedLocations].some(
      (l) => !l.country_code,
    )
  )
    throw Error(
      "Meta omitted location details. Select the areas again or use the existing ad set.",
    );
  return mapped;
}
export function duplicateSettings(a: AdSet, currency: string): Partial<Config> {
  const t=a.targeting;
  const mapped = sourceArea(a);
  const unsupported = Object.keys(t).filter(
    (k) =>
      ![
        "geo_locations",
        "excluded_geo_locations",
        "age_min",
        "age_max",
        "genders",
        "targeting_automation",
        "age_range",
        "brand_safety_content_filter_levels",
        "device_platforms",
        "publisher_platforms",
        "facebook_positions",
        "instagram_positions",
        "custom_audiences",
        "excluded_custom_audiences",
        "flexible_spec",
      ].includes(k),
  );
  if (
    unsupported.length ||
    (t.age_range && (t.age_range.length!==2 || t.age_range[0] !== (t.age_min??18) || t.age_range[1] !== (t.age_max??65))) ||
    (t.device_platforms && [...t.device_platforms].sort().join()!=="desktop,mobile") ||
    t.facebook_positions?.some((x:string)=>!FB_POSITIONS.includes(x)) ||
    t.instagram_positions?.some((x:string)=>!IG_POSITIONS.includes(x)) ||
    t.brand_safety_content_filter_levels?.some((x:string)=>!/^(FACEBOOK|AN|INSTAGRAM)_(RELAXED|STANDARD|MODERATE|STRICT|LIMITED)$/.test(x)) ||
    t.flexible_spec?.length > 1 ||
    Object.keys(t.flexible_spec?.[0] || {}).some((k) => k !== "interests") ||
    t.publisher_platforms?.some(
      (x: string) => !["facebook", "instagram"].includes(x),
    )
  )
    throw Error(
      "This audience has settings that cannot be copied safely. Use its existing ad set.",
    );
  // Meta can include "0" for the unused budget period.
  const daily = Number(a.daily_budget || 0);
  const lifetime = Number(a.lifetime_budget || 0);
  const amount = daily > 0 ? daily : lifetime;
  return {
    ...mapped,
    brandFilters:t.brand_safety_content_filter_levels||[],
    adsetName: a.name + " · Copy",
    locationExpansion: false,
    advantageAudience: false,
    ageMin: t.age_min ?? 18,
    ageMax: t.age_max ?? 65,
    gender:
      t.genders?.length === 1 ? (t.genders[0] === 1 ? "men" : "women") : "all",
    audiences: t.custom_audiences || [],
    excludedAudiences: t.excluded_custom_audiences || [],
    interests: t.flexible_spec?.[0]?.interests || [],
    placements: t.publisher_platforms ? "manual" : "automatic",
    platforms: t.publisher_platforms || ["facebook", "instagram"],
    facebookPositions: t.facebook_positions || [],
    instagramPositions: t.instagram_positions || [],
    budgetType: lifetime > 0 && !(daily > 0) ? "lifetime" : "daily",
    ...(amount > 0 ? { budget: amount / minorUnits(1, currency) } : {}),
    startAt: "",
    endAt: "",
  };
}
export function checkPinSource(pin:Geo, source:AdSet, c:Config, excluded:boolean, verifiedAccount=false) {
  const area=excluded ? source.targeting?.excluded_geo_locations : source.targeting?.geo_locations;
  const sameCampaign=c.mode==="new_adset" && source.campaign_id===c.campaignId;
  if(source.id!==pin.sourceAdsetId || !(sameCampaign || (verifiedAccount && !!c.brief && c.mode!=="existing_adset")))
    throw Error("The map pin differs from the source ad set. Copy the settings again.");
  if(pin.type==="place"||pin.type==="neighborhood"){
    const list=sourceArea(source)[excluded?"excludedLocations":"locations"];
    if (!list.some(l=>l.type===pin.type && l.key===pin.key && l.country_code===pin.country_code && l.name===pin.name && l.radius===pin.radius && l.latitude===pin.latitude && l.longitude===pin.longitude))
      throw Error("The place or suburb differs from its source. Choose the area again.");
    return;
  }
  if (!validPin(pin) ||
    !area?.custom_locations?.some((p:any)=>p.latitude===pin.latitude && p.longitude===pin.longitude &&
      p.distance_unit==="kilometer" && Number(p.radius)===pin.radius && (p.country_code||p.country)===pin.country_code))
    throw Error("The map pin differs from the source ad set. Copy the settings again.");
}
export function itemKey(index: number, asset: string) {
  return index ? index + ":" + asset : asset;
}
