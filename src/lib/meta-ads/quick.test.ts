import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTargeting,
  parseConfig,
  validateConfig,
  emptyConfig,
  emptyCreative,
  adsetPayload,
  type AdSet,
  type Setup,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  checkedGroups,
  verifyArea,
  checkPinSource,
  duplicateSettings,
  groups,
  layout,
  totalBudget,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";
import { inspectDraft } from "../../../supabase/functions/_shared/meta-ads/review.ts";
import {
  chooseLayout,
  setMembers,
  parseInstruction,
  citySetup,
  sharedCopy,
  freshCopy,
  saveProfile,
  readProfile,
  quickErrors,
  quickTemplate,
} from "./quick.ts";
import { listen } from "./dictation.ts";

function source(): AdSet {
  return {
    id: "342",
    name: "Brisbane | Example | CBD 30 km",
    campaign_id: "123",
    status: "PAUSED",
    effective_status: "PAUSED",
    optimization_goal: "LEAD_GENERATION",
    daily_budget: "3000",
    targeting: {
      age_min: 18,
      age_max: 65,
      age_range: [18, 65],
      geo_locations: {
        custom_locations: [
          {
            latitude: -27.47,
            longitude: 153.025,
            radius: 30,
            distance_unit: "kilometer",
            country: "AU",
            region_id: "1",
            primary_city_id: "2",
          },
        ],
        location_types: ["home", "recent"],
      },
      targeting_automation: {
        advantage_audience: 0,
        individual_setting: { age: 1, gender: 1 },
      },
      brand_safety_content_filter_levels: ["FACEBOOK_RELAXED", "AN_RELAXED"],
      device_platforms: ["mobile", "desktop"],
      publisher_platforms: ["facebook", "instagram"],
      facebook_positions: [
        "feed",
        "instream_video",
        "marketplace",
        "story",
        "search",
        "facebook_reels",
        "facebook_reels_overlay",
        "profile_feed",
        "notification",
      ],
      instagram_positions: [
        "stream",
        "story",
        "explore",
        "reels",
        "profile_feed",
        "ig_search",
      ],
    },
  };
}
const setup = {
  account: { id: "act_987", account_status: 1, currency: "AUD" },
  pages: [{ id: "567", name: "Page" }],
  campaigns: [
    {
      id: "123",
      name: "Brisbane example",
      objective: "OUTCOME_LEADS",
      status: "PAUSED",
      account_id: "987",
    },
  ],
} as unknown as Setup;
function sample() {
  const base = emptyConfig("act_987");
  base.pageId = "567";
  base.creatives = ["a", "b", "c", "d"].map((id) =>
    emptyCreative(id, id + ".mp4"),
  );
  const c = citySetup(base, "Brisbane", setup);
  return sharedCopy(
    {
      ...c,
      ...duplicateSettings(source(), "AUD"),
      formId: "654",
      autoName: true,
    },
    { ...freshCopy("legal"), text: "Example", headline: "Sample" },
  );
}
test("the example voice instruction changes only draft fields", () => {
  assert.deepEqual(
    parseInstruction(
      "Put these four videos into Brisbane, separate ad sets, $30 a day each, same settings as my last campaign. Leave them switched off.",
      4,
    ),
    { city: "Brisbane", mode: "separate", amount: 30, reuse: true },
  );
  assert.equal(
    parseInstruction(
      "Perth, one ad set per video, thirty five dollars a day",
      2,
    ).amount,
    35,
  );
  assert.equal(
    parseInstruction("Brisbane one ad set $30 daily", 2).mode,
    "together",
  );
  assert.equal(
    parseInstruction("Sydney, put them all together, $30", 2).mode,
    "together",
  );
  assert.equal(
    parseInstruction("Melbourne, choose manually", 4).mode,
    "custom",
  );
});
test("unclear, mismatched, total spend and activation instructions are rejected", () => {
  for (const msg of [
    "three videos for Perth",
    "Sydney or Perth",
    "$20 or $30",
    "separate but together",
    "$30 total",
    "$50 per week",
    "Brisbane go live",
    "activate $30",
    "don't use Sydney",
    "publish now",
    "$0",
    "thirty kilometres",
    "Brisbane $10 tomorrow",
    "one hundred dollars",
    "???",
  ])
    assert.throws(() => parseInstruction(msg, 4), msg);
});
test("voice is opt-in, editable and ignores late results after cancellation", () => {
  let r: any;
  class Mock {
    start() {
      r = this;
    }
    stop() {
      r.onend();
    }
    abort() {}
  }
  const text: string[] = [],
    errors: (string | undefined)[] = [];
  const speech = () =>
    listen(
      { webkitSpeechRecognition: Mock as any },
      (v) => text.push(v),
      (v) => errors.push(v),
    );
  const m = speech();
  assert.equal(r.lang, "en-AU");
  r.onresult({ results: [[{ transcript: "Perth" }]] });
  m.stop();
  assert.deepEqual(text, ["Perth"]);
  assert.deepEqual(errors, [undefined]);
  const a = speech(),
    late = r.onresult;
  a.cancel();
  late({ results: [[{ transcript: "ignore" }]] });
  assert.equal(text.length, 1);
  speech();
  r.onerror({ error: "not-allowed" });
  assert.match(errors[1]!, /denied/);
  assert.throws(
    () =>
      listen(
        {},
        () => {},
        () => {},
      ),
    /unavailable/,
  );
});
test("map pin copies into a NEW paused payload with expansion forced off and filters retained", () => {
  const c = parseConfig(sample());
  const payload = adsetPayload(c, "AUD", "123", "Test");
  assert.equal(payload.status, "PAUSED");
  assert.equal(validateConfig(c, [], 2).length, 0);
  assert.equal(c.quickCity, "Brisbane");
  assert.equal(c.autoName, true);
  assert.deepEqual(payload.targeting.geo_locations, {
    custom_locations: [
      {
        latitude: -27.47,
        longitude: 153.025,
        radius: 30,
        distance_unit: "kilometer",
      },
    ],
  });
  assert.equal(
    payload.targeting.targeting_automation.individual_setting.geo,
    0,
  );
  for (const k of [
    "brand_safety_content_filter_levels",
    "device_platforms",
    "facebook_positions",
    "instagram_positions",
  ])
    assert.deepEqual(payload.targeting[k], source().targeting[k]);
  assert.match(
    groups(c)[0].config.adsetName,
    /Brisbane · Multiple ads · .*30 km/,
  );
  assert.throws(
    () => verifyArea(source().targeting, source().targeting),
    /did not confirm/,
  );
});
test("pin readback rejects missing expansion proof, wider areas and changed centres", () => {
  const t = buildTargeting(sample());
  verifyArea(t, t);
  for (const mutate of [
    (v: any) => delete v.targeting_automation,
    (v: any) => (v.targeting_automation.individual_setting.geo = 1),
    (v: any) => v.geo_locations.custom_locations[0].radius++,
    (v: any) => (v.geo_locations.custom_locations[0].longitude += 0.0001),
    (v: any) => (v.geo_locations.countries = ["AU"]),
    (v: any) => (v.geo_locations.custom_locations[0].distance_unit = "mile"),
  ]) {
    const changed = structuredClone(t);
    mutate(changed);
    assert.throws(() => verifyArea(changed, t));
  }
});
test("pins must match original account campaign, coordinates, radius and exclusion side", () => {
  const c = sample(),
    p = c.locations[0];
  checkPinSource(p, source(), c, false);
  assert.throws(() => checkPinSource(p, source(), c, true));
  assert.throws(() =>
    checkPinSource(p, source(), { ...c, campaignId: "321" }, false),
  );
  assert.throws(() => checkPinSource({ ...p, radius: 75 }, source(), c, false));
  assert.throws(() =>
    checkPinSource({ ...p, sourceAdsetId: "bad" }, source(), c, false),
  );
});
test("read-only review checks pin source once per batch and refuses changed settings", async () => {
  const c = sample();
  c.layout = layout("separate");
  const a = source();
  let reads = 0;
  const graph: any = {
    get: async (p: string) => {
      if (p === "342") {
        reads++;
        return a;
      }
      if (p === "123") return setup.campaigns[0];
      if (p === "act_987") return setup.account;
      throw Error(p);
    },
    all: async (p: string) => {
      if (p === "act_987/promote_pages") return setup.pages;
      if (p === "567/leadgen_forms") return [{ id: "654", status: "ACTIVE" }];
      throw Error(p);
    },
    post: () => assert.fail("Review must not create anything"),
  };
  const review = () =>
    inspectDraft(
      graph,
      c,
      c.creatives.map((ad) => ({ id: ad.assetId, status: "ready" })) as any,
      "act_987",
      { verifyLocations: true },
    );
  const r = await review();
  assert.equal(reads, 1);
  assert.equal(r.sets.length, 4);
  assert.equal(r.summary.locationExpansion, false);
  assert.match(r.summary.budget, /120.00/);
  a.targeting.geo_locations.custom_locations[0].radius = 50;
  await assert.rejects(review, /differs/);
});
test("unsafe targeting variants cannot be silently dropped", () => {
  for (const edit of [
    (t: any) => (t.device_platforms = ["mobile"]),
    (t: any) => (t.geo_locations.custom_locations[0].distance_unit = "mile"),
    (t: any) => (t.age_range = [32, 46]),
    (t: any) => (t.geo_locations.location_types = ["recent"]),
    (t: any) => (t.targeting_automation.individual_setting.geo = 1),
    (t: any) => (t.facebook_positions = ["unknown"]),
  ]) {
    const s = source();
    edit(s.targeting);
    assert.throws(() => duplicateSettings(s, "AUD"));
  }
});
test("one saved city setup reuses copy and targeting without old assets, schedule or assignments", () => {
  const c = sample();
  c.layout = layout("separate");
  c.startAt = "2030-09-30T00:00:00Z";
  const raw = JSON.stringify(saveProfile(c));
  const p = readProfile(raw, "Brisbane", "act_987");
  assert.deepEqual(p.creatives, []);
  assert.equal(p.startAt, "");
  assert.equal(p.layout?.mode, "together");
  const fresh = {
    ...emptyConfig("act_987"),
    creatives: [emptyCreative("new", "Offer.mp4")],
  };
  const next = citySetup(fresh, "Brisbane", setup, p);
  assert.equal(next.creatives[0].name, "Offer");
  assert.equal(next.creatives[0].headline, "Sample");
  assert.equal(next.locations[0].type, "pin");
  assert.deepEqual(quickErrors(next, [{ id: "654", name: "Form" }], setup), []);
  assert.throws(() => readProfile(raw, "Melbourne", "act_987"));
  assert.throws(() => readProfile(raw, "Brisbane", "act_123"));
  assert.throws(() =>
    citySetup(fresh, "Brisbane", { ...setup, campaigns: [] }, p),
  );
  assert.ok(quickErrors(next, [], setup).length > 0);
});
test("manual assignment moves each video once and never quietly drops a video", () => {
  const c = sample();
  c.layout = chooseLayout("custom", c);
  assert.throws(() => checkedGroups(c), /every ad set/);
  c.layout = setMembers(c, 2, "b", 1);
  c.layout = setMembers(c, 2, "d", 1);
  assert.deepEqual(
    checkedGroups(c).map((r) => r.config.creatives.map((a) => a.assetId)),
    [
      ["a", "c"],
      ["b", "d"],
    ],
  );
  c.layout = setMembers(c, 1);
  assert.equal(checkedGroups(c)[0].config.creatives.length, 4);
});
test("together, separate and shared campaign totals are distinct", () => {
  const c = sample();
  c.layout = chooseLayout("together", c);
  assert.match(totalBudget(c, "AUD"), /30.00/);
  c.layout = chooseLayout("separate", c);
  assert.match(totalBudget(c, "AUD"), /4 × AUD\s30.00 = AUD\s120.00/);
  assert.match(
    totalBudget(c, "AUD", { ...setup.campaigns[0], daily_budget: "3000" }),
    /30.00 daily · existing campaign, shared/,
  );
});

test("Copying a daily ad set ignores the unused zero lifetime value", () => {
  const a = { ...source(), lifetime_budget: "0", daily_budget: "4500" };
  const { patch } = quickTemplate(a, "AUD", sample(), setup.campaigns[0], false);
  assert.equal(duplicateSettings(a, "AUD").budgetType, "daily");
  assert.equal(patch.budget, 45);
  assert.equal(patch.budgetType, "daily");
  assert.equal(patch.locations?.[0].radius, 30);
  assert.equal(patch.locationExpansion, false);
});
test("Copying an audience keeps the requested daily amount and grouping", () => {
  const a = { ...source(), lifetime_budget: "0", daily_budget: "7500" };
  const c = sample();
  const cmd = parseInstruction("Brisbane separate ad sets $30 a day each", 4);
  c.budget = cmd.amount!;
  c.layout = chooseLayout(cmd.mode!, c);
  const { patch } = quickTemplate(a, "AUD", c, setup.campaigns[0], true);
  assert.equal(patch.budget, 30);
  assert.match(totalBudget({ ...c, ...patch }, "AUD"), /120.00/);
});
test("A lifetime source can seed Quick targeting without turning the total into daily spend", () => {
  const a = { ...source(), lifetime_budget: "120000", daily_budget: "0" };
  const { patch, message } = quickTemplate(a, "AUD", sample(), setup.campaigns[0], false);
  assert.equal(duplicateSettings(a, "AUD").budget, 1200);
  assert.equal(duplicateSettings(a, "AUD").budgetType, "lifetime");
  assert.equal(patch.budget, 30);
  assert.equal(patch.budgetType, "daily");
  assert.equal(patch.locations?.[0].type, "pin");
  assert.match(message, /lifetime/);
  assert.equal(adsetPayload({ ...sample(), ...patch }, "AUD", "123", "Test", false).daily_budget, 3000);
});
test("Copying into a campaign with a shared budget never adds an ad set budget", () => {
  const campaign = { ...setup.campaigns[0], daily_budget: "5000", lifetime_budget: "0" };
  const c = citySetup(sample(), "Brisbane", { ...setup, campaigns: [campaign] });
  const { patch } = quickTemplate({ ...source(), daily_budget: "9000" }, "AUD", c, campaign, false);
  assert.equal(c.budgetType, "daily");
  assert.equal(patch.budget, 30);
  assert.match(totalBudget({ ...c, ...patch }, "AUD", campaign), /50.00 daily/);
  assert.equal(adsetPayload({ ...c, ...patch }, "AUD", "123", "Test", true).daily_budget, undefined);
});
