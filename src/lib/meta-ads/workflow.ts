import type {
  Named,
  WizardConfig,
  Geo,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  layout,
  suggestedName,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";

export function websiteFor(business: "hair" | "legal") {
  return business === "legal"
    ? "https://legal-group.com.au"
    : "https://hairtransplantgroup.com.au";
}
export function fullWebsite(raw: string) {
  const v = raw.trim();
  return !v || /^[a-z][\w+.-]*:/i.test(v)
    ? v
    : "https://" + v.replace(/^\/\//, "");
}

export function autoSetup(c: WizardConfig) {
  if (c.mode === "existing_adset" || !c.autoName) return c;
  return { ...c, adsetName: suggestedName(c) };
}
export function changeStructure(c: WizardConfig, mode: WizardConfig["mode"]) {
  const keep = mode !== "new_campaign" && c.mode !== "new_campaign";
  return {
    mode,
    layout: layout(),
    adsetId: "",
    adsetName: "",
    autoName: mode !== "existing_adset",
    campaignId: keep ? c.campaignId : "",
    campaignName: keep ? c.campaignName : "",
    budgetScope: "adset" as const,
    locationExpansion: false,
  };
}
export function sortedForms(forms: Named[], c: WizardConfig) {
  const normal = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const words = normal(
    c.campaignName + " " + c.locations.map((l) => l.name).join(" "),
  ).filter(
    (s) =>
      s.length > 2 &&
      ![
        "hair",
        "transplant",
        "group",
        "legal",
        "leads",
        "law",
        "campaign",
        "form",
        "new",
        "ads",
      ].includes(s),
  );
  const match = (f: Named) =>
    Number(normal(f.name).some((x) => words.includes(x)));
  const date = (f: Named) => Date.parse(f.created_time || "") || 0;
  return [...forms].sort((a, b) => match(b) - match(a) || date(b) - date(a));
}
export function changeDefaultForm(c: WizardConfig, formId: string) {
  return {
    formId,
    leadDeliveryConfirmed: false,
    creatives: c.creatives.map((a) => ({ ...a, formId: "" })),
    layout: c.layout && {
      ...c.layout,
      overrides: Object.fromEntries(
        Object.entries(c.layout.overrides).map(([k, { formId: _, ...v }]) => [
          k,
          v,
        ]),
      ),
    },
  };
}
// Meta sometimes omits city coordinates. These approximate centres are
// display-only. Never turn them into custom pin targeting.
const centres: Record<string, [number, number, string]> = {
  brisbane: [-27.47, 153.025, "Queensland"],
  sydney: [-33.8688, 151.2093, "New South Wales"],
  melbourne: [-37.8136, 144.9631, "Victoria"],
  perth: [-31.9523, 115.8613, "Western Australia"],
  adelaide: [-34.9285, 138.6007, "South Australia"],
  "gold coast": [-28.0167, 153.4, "Queensland"],
  "sunshine coast": [-26.65, 153.0667, "Queensland"],
  canberra: [-35.28, 149.13, "Australian Capital Territory"],
  townsville: [-19.259, 146.817, "Queensland"],
  newcastle: [-32.928, 151.78, "New South Wales"],
  wollongong: [-34.427, 150.893, "New South Wales"],
  cairns: [-16.92, 145.77, "Queensland"],
  darwin: [-12.46, 130.84, "Northern Territory"],
  hobart: [-42.88, 147.33, "Tasmania"],
  geelong: [-38.15, 144.36, "Victoria"],
  toowoomba: [-27.56, 151.95, "Queensland"],
};
export function mapPoint(g: Geo) {
  if (Number.isFinite(g.latitude) && Number.isFinite(g.longitude)) return g;
  const point = centres[g.name.trim().toLowerCase()];
  if (
    g.country_code !== "AU" ||
    g.type !== "city" ||
    !point ||
    (g.region && g.region !== point[2])
  )
    return g;
  return { ...g, latitude: point[0], longitude: point[1] };
}
