import {
  emptyConfig,
  parseConfig,
  type WizardConfig as Config,
  type Campaign,
  type AdSet,
  type Creative,
  type Named,
  type Setup,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  layout,
  groups,
  checkedGroups,
  duplicateSettings,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";
import { autoSetup, websiteFor } from "./workflow.ts";

export const cities = [
  "Brisbane",
  "Sydney",
  "Melbourne",
  "Perth",
  "Adelaide",
  "Gold Coast",
  "Canberra",
  "Sunshine Coast",
  "Newcastle",
  "Townsville",
  "Cairns",
  "Wollongong",
  "Geelong",
  "Darwin",
  "Hobart",
  "Toowoomba",
];
export type Mode = "together" | "separate" | "custom";
export type Copy = Pick<
  Creative,
  "text" | "headline" | "description" | "url" | "cta"
>;
export const freshCopy = (brand: "legal" | "hair", text = ""): Copy => ({
  text,
  headline: "",
  description: "",
  url: websiteFor(brand),
  cta: "LEARN_MORE",
});
export function copyOf(c: Config, fallback: Copy): Copy {
  const a = c.creatives[0] || c.quickCopy || fallback;
  return {
    text: a.text,
    headline: a.headline,
    description: a.description,
    url: a.url,
    cta: a.cta,
  };
}
export function sharedCopy(c: Config, quickCopy: Copy) {
  return {
    ...c,
    quickCopy,
    creatives: c.creatives.map((a) => ({ ...a, ...quickCopy, formId: "" })),
  };
}
const words = (s: string) =>
  " " +
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim() +
  " ";
export const matchesCity = (text: string, city: string) =>
  !!city && words(text).includes(words(city));
export const eligible = (s: Setup) =>
  s.campaigns.filter(
    (x) =>
      x.objective === "OUTCOME_LEADS" &&
      !x.special_ad_categories?.length &&
      !["DELETED", "ARCHIVED"].includes(x.status),
  );
export const sharedBudget = (campaign?: Campaign) =>
  !!(campaign?.daily_budget || campaign?.lifetime_budget);
// Keep campaign-level budgets and explicit instructions ahead of suggestions
// from an older ad set. A lifetime amount must never become a daily amount.
export function quickTemplate(
  a: AdSet,
  currency: string,
  draft: Config,
  campaign: Campaign | undefined,
  keepBudget: boolean,
) {
  const source = duplicateSettings(a, currency);
  const shared = sharedBudget(campaign);
  const useDaily = !shared && !keepBudget && source.budgetType === "daily" &&
    !(Number(a.lifetime_budget) > 0) && Number(source.budget) > 0;
  const patch: Partial<Config> = {
    ...source,
    autoName: true,
    locationExpansion: false,
    budget: useDaily ? source.budget : draft.budget,
    budgetType: shared && Number(campaign?.lifetime_budget) > 0 ? "lifetime" : "daily",
  };
  const message = shared
    ? "The campaign still controls the budget."
    : useDaily
      ? "Copied its daily budget."
      : source.budgetType === "lifetime"
        ? "Kept your daily budget. The original uses a lifetime budget."
        : "Kept your daily budget.";
  return { patch, message };
}
export function citySetup(
  c: Config,
  city: string,
  setup: Setup,
  saved?: Config,
) {
  const possible = eligible(setup);
  const matches = possible.filter((x) => matchesCity(x.name, city));
  const campaign = saved
    ? possible.find((x) => x.id === saved.campaignId)
    : matches.length === 1
      ? matches[0]
      : undefined;
  if (
    saved &&
    (!campaign ||
      saved.accountId !== setup.account?.id ||
      saved.quickCity !== city ||
      !setup.pages.some((p) => p.id === saved.pageId))
  )
    throw Error("This saved setup is no longer connected. Set it up again.");
  const base = saved || emptyConfig(c.accountId);
  const next: Config = {
    ...base,
    mode: "new_adset",
    quickCity: city,
    autoName: true,
    namingDate: new Date().toISOString(),
    adsetId: "",
    campaignId: campaign?.id || "",
    campaignName: campaign?.name || "",
    pageId: saved?.pageId || c.pageId,
    creatives: c.creatives,
    layout: c.layout || layout(),
    startAt: "",
    endAt: "",
    locationExpansion: false,
    advantageAudience: false,
    leadDeliveryConfirmed: false,
    budgetType: Number(campaign?.lifetime_budget) > 0 ? "lifetime" : "daily",
    budgetScope: "adset",
    budget: saved?.budget ?? c.budget,
    formId: saved?.formId || "",
  };
  return autoSetup(saved?.quickCopy ? sharedCopy(next, saved.quickCopy) : next);
}
export function saveProfile(c: Config) {
  if (
    !c.quickCity ||
    c.mode !== "new_adset" ||
    c.goal !== "instant_leads" ||
    c.budgetType !== "daily" ||
    c.locationExpansion !== false ||
    c.advantageAudience ||
    !c.campaignId ||
    !c.formId ||
    !c.pageId ||
    !c.locations.length ||
    !c.quickCopy?.text.trim() ||
    !c.quickCopy.headline.trim() ||
    !c.quickCopy.url ||
    !(c.budget > 0)
  )
    throw Error(
      "Choose a city, campaign, audience and form. Add the copy and daily budget first.",
    );
  return parseConfig({
    ...c,
    layout: layout(),
    creatives: [],
    startAt: "",
    endAt: "",
    adsetName: "",
    leadDeliveryConfirmed: false,
  });
}
export function readProfile(raw: string, city: string, account: string) {
  const x = saveProfile(parseConfig(JSON.parse(raw)));
  if (x.quickCity !== city || x.accountId !== account)
    throw Error("This saved setup belongs to another city or account.");
  return x;
}
export function chooseLayout(mode: Mode, c: Config) {
  const d = layout(mode);
  if (mode === "custom")
    d.members = { "group:0": c.creatives.map((a) => a.assetId), "group:1": [] };
  return d;
}
export function setMembers(c: Config, count: number, id?: string, group = 0) {
  const d = c.layout || layout("custom");
  const rows = groups(c);
  const members: Record<string, string[]> = {};
  for (let i = 0; i < count; i++) members["group:" + i] = [];
  for (const ad of c.creatives) {
    const target =
      ad.assetId === id
        ? group
        : rows.findIndex((r) =>
            r.config.creatives.some((a) => a.assetId === ad.assetId),
          );
    members["group:" + (target >= 0 && target < count ? target : 0)].push(
      ad.assetId,
    );
  }
  return {
    ...d,
    count,
    members,
    overrides: Object.fromEntries(
      Object.entries(d.overrides).filter(([k]) => k in members),
    ),
  };
}
export function quickErrors(c: Config, forms: Named[], setup: Setup) {
  const errors = [];
  if (!c.quickCity) errors.push("Choose a location.");
  if (!eligible(setup).some((p) => p.id === c.campaignId))
    errors.push("Select an available lead campaign.");
  if (!forms.some((f) => f.id === c.formId))
    errors.push("Choose an active lead form for this Page.");
  if (
    c.mode !== "new_adset" ||
    c.goal !== "instant_leads" ||
    c.locationExpansion !== false ||
    c.advantageAudience ||
    c.startAt ||
    c.endAt ||
    c.instagramId
  )
    errors.push("Use Advanced to check these settings.");
  if (c.locations.some((l) => l.type === "country" || l.type === "region"))
    errors.push("Use Advanced for statewide or countrywide targeting.");
  if (!c.locations.length)
    errors.push("Choose an ad set to copy or select a local area.");
  if (!c.creatives.length) errors.push("Add a video.");
  if (!errors.length)
    try {
      checkedGroups(c);
    } catch (e) {
      errors.push((e as Error).message);
    }
  return errors;
}

const units = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];
function numbers(text: string) {
  return text
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -](one|two|three|four|five|six|seven|eight|nine))?\b/g,
      (_, t, u) => String(tens.indexOf(t) * 10 + (u ? units.indexOf(u) : 0)),
    )
    .replace(/\b[a-z]+\b/g, (v) =>
      units.includes(v) ? String(units.indexOf(v)) : v,
    );
}
export type Command = {
  city?: string;
  mode?: Mode;
  amount?: number;
  reuse: boolean;
};
export function parseInstruction(raw: string, videoCount: number): Command {
  const text = numbers(
    raw
      .trim()
      .toLowerCase()
      .replace(/[’]/g, "'")
      .replace(/ad[ -]?sets?/g, "ad set")
      .replace(/(\d),(?=\d{3}\b)/g, "$1"),
  );
  const locations = cities.filter((x) => matchesCity(text, x));
  const separate =
    /\b(separate(?:ly)?|individual(?:ly)?|each (?:video|ad) (?:gets|in)|(?:1|an?) (?:ad set )?(?:per|for each) video|own ad set)\b/.test(
      text,
    );
  const together =
    /\b(together|single ad set|same ad set|1 ad set(?! (?:per|for each)))\b/.test(
      text,
    );
  const custom = /\b(custom|manually|i(?:'ll| will) choose)\b/.test(text);
  const reuse = /\b(last|saved|usual|same settings|previous)\b/.test(text);
  const amounts = [
    ...text.matchAll(
      /(?:\$\s*|\baud\s*|\b)(\d+(?:\.\d{1,2})?)(?=\s*(?:dollars?|bucks?|aud|a day|per day|daily|each|\/day)\b)|\$\s*(\d+(?:\.\d{1,2})?)(?![\d.])/g,
    ),
  ];
  const amount = amounts.length
    ? Number(amounts[0][1] || amounts[0][2])
    : undefined;
  const count = text.match(/\b(\d+) (?:videos?|clips?)\b/);
  if (count && Number(count[1]) !== videoCount)
    throw Error("The video count doesn’t match. Check your uploads.");
  if (
    /\b(activate|launch|live|publish|schedule|start|tomorrow|today|week|weekly|monthly|lifetime|total|combined|shared|between|altogether|hundred|thousand|kilomet(?:er|re)s?|km|miles?|except|exclude|not|never|minus|instead|don'?t|turn (?:them |it )?on|switch (?:them |it )?on)\b|[-−]\s*\$?\d|\d\s*%/.test(
      text,
    ) ||
    amounts.length > 1 ||
    locations.length > 1 ||
    [together, separate, custom].filter(Boolean).length > 1 ||
    (amount !== undefined && (!(amount > 0) || amount > 1000000))
  )
    throw Error(
      "Use one city, one grouping and a daily amount per ad set. Delivery stays off.",
    );
  const rest = text.replace(
    /\$\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?(?=\s*(?:dollars?|bucks?|aud|a day|per day|daily|each|\/day)\b)|\d+ (?:videos?|clips?)\b|1 ad set\b/g,
    "",
  );
  if (/\d/.test(rest))
    throw Error("Check the numbers. Say the budget as dollars per day.");
  if (
    !locations.length &&
    !separate &&
    !together &&
    !custom &&
    !amount &&
    !reuse
  )
    throw Error("Try “Brisbane, separate ad sets, $30 a day each”.");
  return {
    city: locations[0],
    mode: separate
      ? "separate"
      : together
        ? "together"
        : custom
          ? "custom"
          : undefined,
    amount,
    reuse,
  };
}
