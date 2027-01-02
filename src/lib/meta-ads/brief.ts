import {
  type AdSet,
  type Named,
  type Setup,
  type Geo,
  type WizardConfig as Config,
  geoExpansion,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  layout,
  sourceArea,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";
import {
  chooseLayout,
  citySetup,
  cities,
  eligible,
  freshCopy,
  matchesCity,
  numbers,
  quickTemplate,
  sharedBudget,
  sharedCopy,
} from "./quick.ts";
import { autoSetup, mapPoint } from "./workflow.ts";

export type Business = "hair" | "legal";
export const answers = (): NonNullable<Config["brief"]> => ({
  confirmedForm: "",
  approved: false,
  timing: "off",
  shared: false,
});
export const defaults = (brand: Business) =>
  brand === "hair"
    ? {
        ageMin: 20,
        ageMax: 55,
        gender: "men" as const,
        quickCopy: {
          ...freshCopy(brand),
          text: "Watch This If Your Hairs Thinning Or You Are Going Bald",
          headline: "Hairs Thinning Or Going Bald?",
        },
      }
    : {
        ageMin: 18,
        ageMax: 65,
        gender: "all" as const,
        quickCopy: {
          ...freshCopy(brand),
          text: "Stressed & overwhelmed about divorce? Watch this",
          headline: "Stressed & overwhelmed about divorce?",
        },
      };
const reference = {
  hair: {
    city: "Melbourne",
    campaign: "Hair Transplant Melbourne",
    set: "Hair Transplant Melbourne - Absolute Disaster",
  },
  legal: {
    city: "Brisbane",
    campaign: "Brisbane Legal Group",
    set: "Brisbane | Best in Australia | CBD 30 km",
  },
};
const normal = (s: string) =>
  numbers(
    s
      .toLowerCase()
      .replace(/\+/g, " plus ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim(),
  ).replace(/\bmonths\b/g, "month");
function unique<T extends Named>(values: T[], name: string) {
  const matches = values.filter((v) => normal(v.name) === normal(name));
  return matches.length === 1 ? matches[0] : undefined;
}
export function proposedForm(brand: Business, city: string, forms: Named[]) {
  const name =
    brand === "hair" ? "6 month and under + Norwood pricing" : "Law " + city;
  return unique(forms, name);
}

// Date and time inputs represent wall time in the ad account, including when travelling.
export function wallTime(iso: string, zone: string) {
  if (!iso) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute;
}
export function instant(local: string, zone: string) {
  if (!local) return "";
  const guess = Date.parse(local + "Z");
  if (!Number.isFinite(guess)) throw Error("Check the start date and time.");
  const offsets = new Set(
    [-86400000, 86400000].map(
      (d) =>
        Date.parse(wallTime(new Date(guess + d).toISOString(), zone) + "Z") -
        guess -
        d,
    ),
  );
  const times = Array.from(offsets, (x) =>
    new Date(guess - x).toISOString(),
  ).filter((t) => wallTime(t, zone) === local);
  if (times.length !== 1)
    throw Error("Choose a valid, unambiguous start time in " + zone + ".");
  return times[0];
}
export type Brief = {
  city?: string;
  campaign?: "new" | "existing";
  campaignName?: string;
  campaignId?: string;
  mode?: "together" | "separate" | "custom" | "existing";
  adsetId?: string;
  adsetName?: string;
  groups?: number[][];
  amount?: number;
  radius?: number;
  form?: string;
  approve?: boolean;
  creativeMention?: boolean;
  timing?: "off" | "now" | "schedule";
  startAt?: string;
  reset?: boolean;
};
function spokenDate(text: string, zone: string, now: Date) {
  const today = wallTime(now.toISOString(), zone).slice(0, 10);
  const when = text.match(
    /\b(today|tomorrow|(\d{1,2})(?:st|nd|rd|th)? (january|february|march|april|may|june|july|august|september|october|november|december)(?: (\d{4}))?|(\d{4}-\d\d-\d\d))\s*(?:at |from )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/,
  );
  if (!when)
    throw Error("Say a date and time, for example “tomorrow at 9 am”.");
  const [, day, d, m, y, iso, h, mm, period] = when;
  const month =
    "january february march april may june july august september october november december"
      .split(" ")
      .indexOf(m) + 1;
  const date =
    iso ||
    (d
      ? (y || today.slice(0, 4)) +
        "-" +
        String(month).padStart(2, "0") +
        "-" +
        d.padStart(2, "0")
      : new Date(Date.parse(today) + (day === "tomorrow" ? 86400000 : 0))
          .toISOString()
          .slice(0, 10));
  if (period ? +h < 1 || +h > 12 : !mm || +h > 23)
    throw Error("Say am or pm, or use a 24-hour time.");
  const hour = period ? (+h % 12) + (period === "pm" ? 12 : 0) : +h;
  const startAt = instant(
    date + "T" + String(hour).padStart(2, "0") + ":" + (mm || "00"),
    zone,
  );
  if (Date.parse(startAt) <= now.getTime())
    throw Error("Choose a future start time.");
  return { startAt, rest: text.replace(when[0], " ") };
}

// Resolve form and campaign names against the available lists, never against a guessed ID.
export function parseBrief(
  raw: string,
  count: number,
  zone: string,
  forms: Named[],
  now = new Date(),
): Brief {
  const b: Brief = {};
  let text = raw
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\ba\.m\./g, "am")
    .replace(/\bp\.m\./g, "pm")
    .replace(/\bad[ -]?sets?\b/g, "ad set")
    .replace(/\s+/g, " ")
    .trim();
  if (
    /\b(activate|launch|live|publish|switch (them |it )?on|turn (them |it )?on|weekly|monthly|week|lifetime|total|combined|shared|split|between|altogether|instead|not|never|no|negative|don'?t|except|exclude|minus|or|anywhere|nationwide|australia wide|expand|expansion|thousand)\b|[-−]\s*\$?\d(?!\d*-)|\d\s*%/.test(
      text.replace(/\d{4}-\d\d-\d\d/g, ""),
    )
  )
    throw Error(
      "Give one local area and a daily amount per new ad set. Voice can only prepare paused ads.",
    );
  const locations = cities.filter((x) => matchesCity(text, x));
  if (locations.length > 1) throw Error("Choose one city per upload.");
  b.city = locations[0];
  if (
    /\b(?:form (?:called|named|for|is)|use the form)\b/.test(text) &&
    !forms.some((f) => matchesCity(normal(text), normal(f.name))) &&
    /\bform (?!and\b|please\b|then\b|confirm\b|use\b|keep\b|leave\b|start\b|copy\b)\w+/.test(
      text,
    )
  )
    throw Error("Choose the exact active form below.");
  const requested = normal(text);
  const found = forms.filter(
    (f) => normal(f.name).length >= 5 && matchesCity(requested, normal(f.name)),
  );
  const named = found.filter(
    (f) =>
      !found.some(
        (g) =>
          g !== f &&
          normal(g.name) !== normal(f.name) &&
          matchesCity(normal(g.name), normal(f.name)),
      ),
  );
  if (named.length > 1)
    throw Error("Several forms match. Choose the exact form below.");
  if (named.length && /\b(form|confirm|use|select|keep)\b/.test(text)) {
    b.form = named[0].id;
    const words = normal(named[0].name)
      .split(" ")
      .map((w) =>
        w === "6"
          ? "(?:6|six)"
          : w === "plus"
            ? "(?:plus|\\+)"
            : w === "month"
              ? "months?"
              : w,
      );
    text = text.replace(
      new RegExp("\\b" + words.join("[^a-z0-9]+") + "\\b"),
      "chosen form",
    );
  } else if (
    /\b(?:(?:confirm|use|keep|approve|yes to) (?:the |my |that )?(?:(?:same|usual|default|suggested|recommended|standard|saved|proposed|current|existing|correct|normal) )?(?:lead |facebook |instant )?form(?! (?:called|named|for|is))|(?:same|usual|default|suggested|normal|standard) form|form (?:confirmed|approved|yes))\b/.test(
      text,
    )
  ) {
    b.form = "suggested";
  } else if (/\bform\b/.test(text))
    throw Error(
      "Name the active form exactly or say “confirm the suggested form”.",
    );
  b.creativeMention =
    /\b(copy|wording|text|creative|covers?|thumbnails?)\b/.test(text);
  b.approve =
    /\b(copy|wording|text|creative)\b/.test(text) &&
    /\b(covers?|thumbnails?|cover photos?)\b/.test(text) &&
    /\b(use|keep|approve|approved|confirm|usual|same|default|standard|suggested|yes|fine|good|normal|happy)\b/.test(
      text,
    ) &&
    !/\b(change|different|replace|edit|rewrite|new copy|new cover)\b/.test(
      text,
    );
  const newCamp = /\bnew campaign\b/.test(text),
    oldCamp = /\b(existing|same|current|usual|saved) campaign\b/.test(text);
  if (newCamp && oldCamp) throw Error("Choose new or existing campaign.");
  if (newCamp || oldCamp) b.campaign = newCamp ? "new" : "existing";
  const name = text.match(/\bcampaign (?:called|named) ([^,.;]+)/)?.[1];
  if (name) {
    b.campaignName =
      raw.match(/\bcampaign\s+(?:called|named)\s+([^,.;]+)/i)?.[1]?.trim() ||
      name;
    text = text.replace(/(campaign (?:called|named) )[^,.;]+/, "$1");
  }
  const existing =
    /\b(?:(?:existing|current) ad set|add (?:them |these )?to (?:the |an? )?ad set)\b/.test(
      text,
    );
  if (existing) {
    b.adsetName = text
      .match(/\bad set (?:called |named )?([^,.;]+?)(?=,|\.|;|$)/)?.[1]
      ?.trim();
    if (
      b.adsetName &&
      /^(?:at|for|use|keep|confirm|and|with)\b/.test(b.adsetName)
    )
      b.adsetName = undefined;
    if (b.adsetName) text = text.replace(/(ad set )[^,.;]+/, "$1");
  }
  text = numbers(text.replace(/(\d),(?=\d{3}\b)/g, "$1")).replace(
    /\b(\d) hundred(?: (?:and )?(\d{1,2}))?\b/g,
    (_, a, d) => String(+a * 100 + Number(d || 0)),
  );
  if (
    /\b(today|tomorrow|schedule|scheduled|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d{4}-\d\d-\d\d/.test(
      text,
    )
  ) {
    const r = spokenDate(text, zone, now);
    b.startAt = r.startAt;
    b.timing = "schedule";
    text = r.rest;
  }
  const nowStart = /\b(?:now|immediately|straight away|asap)\b/.test(text);
  const off = /\b(?:off|paused?|draft)\b/.test(text);
  if ([!!b.timing, nowStart, off].filter(Boolean).length > 1)
    throw Error("Choose one start option.");
  if (nowStart || off) b.timing = off ? "off" : "now";
  if (
    !b.timing &&
    /\b(start|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(
      text,
    )
  )
    throw Error("Say “leave off”, “now” or a date and time.");
  text = text.replace(/\b(\d+)\s*(?:km[s]?|kilomet(?:re|er)s?)\b/g, (_, r) => {
    if (b.radius || +r < 17 || +r > 80)
      throw Error("Give one city radius from 17 to 80 km.");
    b.radius = +r;
    return " ";
  });
  text = text.replace(
    /(?:\$\s*|\baud\s*|\bbudget (?:of |is )?)\d+(?:\.\d+)?|\b\d+(?:\.\d+)?(?=\s*(?:dollars?|bucks?|aud|a day|per day|daily|each|\/day)\b)/g,
    (v) => {
      const n = Number(v.match(/[\d.]+/)?.[0]);
      if (
        b.amount !== undefined ||
        !(n > 0 && n <= 1000000) ||
        /\.\d{3}/.test(v)
      )
        throw Error("Give one daily budget per new ad set.");
      b.amount = n;
      return " ";
    },
  );
  const assigned: number[][] = [];
  text = text.replace(
    /\bgroup (\d+)\s*[:,-]?\s*videos? ((?:\d+\s*(?:(?:,|and|&)\s*(?=\d))?)+)/g,
    (_, g, list) => {
      if (+g !== assigned.length + 1)
        throw Error("Start at group one and number each group in order.");
      assigned.push(list.match(/\d+/g).map(Number));
      return " ";
    },
  );
  if (assigned.length) {
    if (
      assigned.length < 2 ||
      assigned
        .flat()
        .sort((a, b) => a - b)
        .join() !== Array.from({ length: count }, (_, i) => i + 1).join()
    )
      throw Error("Assign every uploaded video to exactly one group.");
    b.groups = assigned;
  }
  text = text.replace(/\b(\d+) (?:videos?|clips?)\b/g, (_, n) => {
    if (+n !== count) throw Error("Check the number of uploaded videos.");
    return " ";
  });
  const choices = [
    existing,
    /\b(separate(?:ly)?|individual(?:ly)?|each (?:video|ad) (?:gets|in)|(?:1|an?) (?:ad set )?(?:per|for each) video|1 ad set each|own ad set)\b/.test(
      text,
    ),
    /\b(together|single ad set|same ad set|1 (?:new )?ad set(?! (?:per|for each|each))|all (?:in )?1)\b/.test(
      text,
    ),
    !!b.groups || /\b(custom|manually|i(?:'ll| will) choose)\b/.test(text),
  ];
  const modes = ["existing", "separate", "together", "custom"] as const;
  if (choices.filter(Boolean).length > 1 || (existing && newCamp))
    throw Error("Choose just one ad set option.");
  b.mode = modes[choices.indexOf(true)];
  if (
    /\d/.test(
      text.replace(
        /\b1 (?:new )?ad set\b|\b1 (?:per|for each) video\b|\ball (?:in )?1\b/g,
        "",
      ),
    )
  )
    throw Error("Check the numbers. Say the budget in dollars per day.");
  if (!Object.values(b).some(Boolean))
    throw Error("Check the instructions or fill in the answers below.");
  return b;
}

type Lookup = {
  adsets: (id: string) => Promise<AdSet[]>;
  search: (city: string) => Promise<Geo[]>;
};
export function useSet(c: Config, a: AdSet) {
  if (
    a.campaign_id !== c.campaignId ||
    ["ARCHIVED", "DELETED"].includes(a.status)
  )
    throw Error("Choose an available ad set in this campaign.");
  if (geoExpansion(a.targeting) !== false)
    throw Error(
      "Meta has not confirmed that expansion is off. Choose a new ad set to use this area safely.",
    );
  const area = sourceArea(a);
  if (
    area.locations.some(
      (l) => l.country_code !== "AU" || ["country", "region"].includes(l.type),
    )
  )
    throw Error("Choose an ad set with a local Australian area.");
  return {
    ...c,
    ...area,
    mode: "existing_adset" as const,
    autoName: false,
    adsetId: a.id,
    adsetName: a.name,
    layout: layout(),
    budget: 0,
    startAt: "",
    brief: { ...c.brief!, timing: "off" as const },
  };
}
export async function resolveBrief(
  draft: Config,
  b: Brief,
  brand: Business,
  setup: Setup,
  forms: Named[],
  lookup: Lookup,
  saved?: Config,
) {
  const city = b.city || draft.quickCity;
  if (!city) throw Error("Say a city or choose one below.");
  const ref = reference[brand],
    available = eligible(setup);
  const template =
    city === ref.city ? unique(available, ref.campaign) : undefined;
  const changing = city !== draft.quickCity || b.reset;
  let next = { ...draft, brief: { ...(draft.brief || answers()) } } as Config;
  if (changing) {
    next = citySetup(draft, city, setup, saved);
    if (!saved) {
      next = {
        ...next,
        ...defaults(brand),
        formId: proposedForm(brand, city, forms)?.id || "",
        budget: draft.mode === "existing_adset" ? 0 : draft.budget,
      };
      if (template) {
        next.campaignId = template.id;
        next.campaignName = template.name;
      }
      next = sharedCopy(next, defaults(brand).quickCopy);
    }
    next.brief = answers();
  }
  const brief = next.brief!;
  const wasExisting = next.mode === "existing_adset";
  if (b.campaign === "new") {
    next.mode = "new_campaign";
    next.campaignId = "";
    next.campaignName =
      b.campaignName ||
      (brand === "hair" ? "Hair Transplant " + city : city + " Legal Group");
  } else if (
    b.campaign === "existing" ||
    b.campaignId !== undefined ||
    b.mode === "existing"
  ) {
    const choices = available.filter((x) => matchesCity(x.name, city));
    const chosen =
      b.campaignId !== undefined
        ? available.find((x) => x.id === b.campaignId)
        : b.campaignName
          ? unique(available, b.campaignName)
          : (available.find((x) => x.id === next.campaignId) ??
            template ??
            (choices.length === 1 ? choices[0] : undefined));
    if (b.campaignName && !chosen)
      throw Error("Choose the exact campaign below.");
    next.campaignId = chosen?.id || "";
    next.campaignName = chosen?.name || "";
    next.mode = "new_adset";
  }
  const campaign = available.find((x) => x.id === next.campaignId);
  brief.shared = sharedBudget(campaign);
  next.budgetType = "daily";
  if (brief.shared) next.budget = 0;
  const adding =
    b.mode === "existing" ||
    (wasExisting && !b.mode && !b.campaign && b.campaignId === undefined);
  if (adding) {
    if (b.amount || b.radius || b.timing === "schedule" || b.timing === "now")
      throw Error(
        "Existing ad sets keep their area, budget and schedule. Choose a new ad set to change them.",
      );
    if (b.mode === "existing") {
      next = {
        ...next,
        mode: "existing_adset",
        adsetId: "",
        adsetName: "",
        autoName: false,
        locations: [],
        excludedLocations: [],
        layout: layout(),
        budget: 0,
        startAt: "",
      };
      brief.timing = "off";
      if (b.adsetName || b.adsetId) {
        if (!campaign) throw Error("Choose the existing campaign first.");
        const sets = (await lookup.adsets(campaign.id)).filter(
          (x) => x.campaign_id === campaign.id,
        );
        const matches = sets.filter((a) =>
          b.adsetId
            ? a.id === b.adsetId
            : matchesCity(normal(a.name), normal(b.adsetName!)),
        );
        if (matches.length !== 1)
          throw Error("Choose one matching existing ad set below.");
        next = useSet(next, matches[0]);
      }
    }
  } else {
    if (wasExisting)
      next = {
        ...next,
        mode: next.mode === "new_campaign" ? "new_campaign" : "new_adset",
        adsetId: "",
        adsetName: "",
        autoName: true,
        locations: [],
        excludedLocations: [],
      };
    if (b.mode && b.mode !== "existing") {
      if (b.mode === "custom" && next.creatives.length < 2)
        throw Error("Add at least two videos for manual groups.");
      const d = chooseLayout(b.mode, next);
      if (b.groups) {
        d.count = b.groups.length;
        d.members = Object.fromEntries(
          b.groups.map((group, i) => [
            "group:" + i,
            group.map((n) => next.creatives[n - 1].assetId),
          ]),
        );
      }
      next.layout = d;
    }
    if (b.amount !== undefined) {
      if (brief.shared)
        throw Error(
          "This campaign controls spend. Choose a different campaign to set a daily amount.",
        );
      next.budget = b.amount;
    }
    if (b.timing) {
      brief.timing = b.timing;
      next.startAt = b.startAt || "";
    }
    if (!next.locations.length) {
      if (city === ref.city) {
        const sets = template ? await lookup.adsets(template.id) : [];
        const source = unique(
          sets.filter((a) => a.campaign_id === template?.id),
          ref.set,
        );
        if (source) {
          const area = quickTemplate(source, next);
          if (brand === "hair") {
            const pin = area.locations.find((l) => l.type === "pin");
            if (
              area.locations.length !== 3 ||
              !pin ||
              pin.radius !== 27 ||
              Math.abs(pin.latitude! + 37.9415) > 0.0001 ||
              Math.abs(pin.longitude! - 145.1556) > 0.0001 ||
              !area.locations.some(
                (l) =>
                  l.type === "place" &&
                  l.name === "Melbourne Airport" &&
                  l.radius === 30,
              ) ||
              !area.locations.some(
                (l) => l.type === "neighborhood" && l.name === "Essendon",
              )
            )
              throw Error(
                "The Melbourne reference area changed. Check the source before copying.",
              );
            pin.name = "Melbourne · south-east";
          } else {
            const [pin] = area.locations;
            if (
              area.locations.length !== 1 ||
              pin?.type !== "pin" ||
              pin.radius !== 30 ||
              pin.latitude !== -27.4698 ||
              pin.longitude !== 153.0251
            )
              throw Error(
                "The Brisbane reference area changed. Check the source before copying.",
              );
            pin.name = "Brisbane CBD";
          }
          Object.assign(next, area);
        }
      } else {
        const results = (await lookup.search(city)).filter(
          (l) =>
            l.type === "city" &&
            l.country_code === "AU" &&
            normal(l.name) === normal(city),
        );
        const matches = results.filter(
          (l) =>
            !!l.region &&
            mapPoint({ ...l, latitude: undefined, longitude: undefined })
              .latitude !== undefined,
        );
        if (matches.length === 1)
          next.locations = [{ ...matches[0], radius: 30 }];
      }
    }
    if (b.radius) {
      const [l] = next.locations;
      if (
        next.locations.length !== 1 ||
        !l ||
        !(l.type === "city" || (l.type === "pin" && l.radius === b.radius))
      )
        throw Error(
          "This area uses fixed map pins. Choose a city in Quick settings to change its radius.",
        );
      next.locations = [{ ...l, radius: b.radius }];
    }
  }
  if (b.form) {
    const match =
      b.form === "suggested"
        ? next.formId
          ? forms.find((f) => f.id === next.formId)
          : proposedForm(brand, city, forms)
        : forms.find((f) => f.id === b.form);
    if (!match || next.pageId !== draft.pageId)
      throw Error("Choose the exact active form for this Page below.");
    next.formId = match.id;
    next.brief!.confirmedForm = match.id;
  }
  if (
    b.approve !== undefined &&
    next.creatives.length &&
    (b.approve || b.creativeMention)
  )
    next.brief!.approved = b.approve;
  return autoSetup(next);
}
