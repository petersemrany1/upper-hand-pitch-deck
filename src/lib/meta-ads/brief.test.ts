import test from "node:test";
import assert from "node:assert/strict";
import {
  answers,
  defaults,
  instant,
  parseBrief,
  proposedForm,
  resolveBrief,
  useSet,
  wallTime,
  type Business,
} from "./brief.ts";
import { listen } from "./dictation.ts";
import { saveProfile, readProfile, sharedCopy } from "./quick.ts";
import {
  adsetPayload,
  buildTargeting,
  creativePayload,
  campaignPayload,
  emptyConfig,
  emptyCreative,
  parseConfig,
  validateConfig,
  verifyCreativeSettings,
  type Setup,
  type AdSet,
  type Asset,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  checkedGroups,
  checkPinSource,
  layout,
  totalBudget,
  verifyArea,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";
import { inspectDraft } from "../../../supabase/functions/_shared/meta-ads/review.ts";
const zone = "Australia/Sydney";
const now = new Date("2027-01-02T12:00:00Z");
function fixture(brand: Business) {
  const hair = brand === "hair",
    city = hair ? "Melbourne" : "Brisbane";
  const forms = [
    {
      id: "678",
      name: hair ? "6 month and under + Norwood pricing" : "Law Brisbane",
    },
    {
      id: "555",
      name: hair ? "6 month and under + Norwood pricing-copy" : "Law Sydney",
    },
  ];
  const campaign = {
    id: "456",
    name: hair ? "Hair Transplant Melbourne" : "Brisbane Legal Group",
    status: "PAUSED",
    effective_status: "PAUSED",
    objective: "OUTCOME_LEADS",
    daily_budget: "0",
    lifetime_budget: "0",
  };
  const setup: Setup = {
    configured: true,
    databaseReady: true,
    workerReady: true,
    pages: [{ id: "123", name: "Page" }],
    campaigns: [campaign],
    account: {
      id: "act_123",
      account_status: 1,
      name: "Account",
      currency: "AUD",
      timezone_name: zone,
    },
  };
  const source: AdSet = {
    id: "987",
    campaign_id: "456",
    status: "PAUSED",
    effective_status: "PAUSED",
    name: hair
      ? "Hair Transplant Melbourne - Absolute Disaster –"
      : "Brisbane | Best in Australia | CBD 30 km",
    daily_budget: "99900",
    optimization_goal: "LEAD_GENERATION",
    targeting: {
      age_min: 25,
      age_max: 55,
      publisher_platforms: ["facebook"],
      targeting_automation: {
        advantage_audience: 0,
        individual_setting: hair ? { geo: 0 } : { age: 1, gender: 1 },
      },
      geo_locations: {
        custom_locations: [
          {
            country: "AU",
            latitude: hair ? -37.94149 : -27.4698,
            longitude: hair ? 145.155637 : 153.0251,
            distance_unit: "kilometer",
            radius: hair ? 27 : 30,
          },
        ],
        location_types: ["home", "recent"],
        ...(hair
          ? {
              places: [
                {
                  key: "54321",
                  country: "AU",
                  name: "Melbourne Airport",
                  distance_unit: "kilometer",
                  radius: 30,
                  latitude: -37.67,
                  longitude: 144.85,
                },
              ],
              neighborhoods: [
                {
                  key: "54322",
                  country: "AU",
                  name: "Essendon",
                  region: "Victoria",
                },
              ],
            }
          : {}),
      },
    },
  };
  const lookup = { adsets: async () => [source], search: async () => [] };
  const draft = sharedCopy(
    {
      ...emptyConfig("act_123"),
      ...defaults(brand),
      pageId: "123",
      mode: "new_adset",
      budget: 0,
      layout: layout(),
      brief: answers(),
      creatives: [emptyCreative("a", "One"), emptyCreative("b", "Two")],
    },
    defaults(brand).quickCopy,
  );
  const assets = draft.creatives.map(
    (x) => ({ id: x.assetId, status: "ready" }) as Asset,
  );
  const parse = (t: string) => parseBrief(t, 2, zone, forms, now);
  const apply = (t: string, d = draft) =>
    resolveBrief(d, parse(t), brand, setup, forms, lookup);
  return {
    draft,
    source,
    setup,
    forms,
    city,
    apply,
    parse,
    lookup,
    assets,
    campaign,
  };
}
const sentence =
  ", existing campaign, one ad set per video, $40 a day each. Confirm the usual form, use the usual copy and covers, leave off.";
for (const brand of ["hair", "legal"] as const) {
  test(
    brand +
      " one complete instruction survives save, review, targeting and creative generation",
    async () => {
      const f = fixture(brand);
      const c = parseConfig(await f.apply(f.city + sentence));
      assert.deepEqual(validateConfig(c, f.assets), []);
      assert.equal(c.brief?.approved, true);
      assert.equal(c.brief?.confirmedForm, "678");
      assert.equal(c.mode, "new_adset");
      assert.equal(c.budget, 40);
      assert.equal(c.campaignId, "456");
      assert.equal(c.startAt, "");
      assert.equal(c.endAt, "");
      assert.equal(c.placements, "automatic");
      assert.equal(
        c.quickCopy?.url,
        brand === "hair"
          ? "https://hairtransplantgroup.com.au"
          : "https://legal-group.com.au",
      );
      assert.equal(checkedGroups(c).length, 2);
      assert.match(
        totalBudget(c, "AUD", f.campaign),
        /2 × AUD\s40.00 = AUD\s80.00 daily/,
      );
      const payload = adsetPayload(c, "AUD", "456", "Test", false),
        t = payload.targeting;
      assert.equal(payload.status, "PAUSED");
      assert.equal(payload.daily_budget, 4000);
      assert.equal(payload.bid_strategy, "LOWEST_COST_WITHOUT_CAP");
      assert.equal(payload.optimization_goal, "LEAD_GENERATION");
      assert.equal(t.targeting_automation.individual_setting.geo, 0);
      assert.equal(t.targeting_automation.advantage_audience, 0);
      for (const key of [
        "publisher_platforms",
        "excluded_geo_locations",
        "custom_audiences",
        "flexible_spec",
        "excluded_custom_audiences",
      ])
        assert.equal(t[key], undefined);
      if (brand === "hair") {
        assert.deepEqual([t.age_min, t.age_max, t.genders], [20, 55, [1]]);
        assert.deepEqual(t.geo_locations.places, [
          { key: "54321", radius: 30, distance_unit: "kilometer" },
        ]);
        assert.deepEqual(t.geo_locations.neighborhoods, [{ key: "54322" }]);
        assert.equal(t.geo_locations.custom_locations[0].radius, 27);
        verifyArea(f.source.targeting, t);
        const widened = structuredClone(t);
        widened.geo_locations.places[0].radius = 50;
        assert.throws(() => verifyArea(widened, t));
        const missing = structuredClone(t);
        delete missing.geo_locations.neighborhoods;
        assert.throws(() => verifyArea(missing, t));
        assert.throws(() =>
          checkPinSource({ ...c.locations[1], key: "1" }, f.source, c, false),
        );
      } else {
        assert.deepEqual(
          [t.age_min, t.age_max, t.genders],
          [18, 65, undefined],
        );
        assert.deepEqual(t.geo_locations.custom_locations, [
          {
            latitude: -27.4698,
            longitude: 153.0251,
            radius: 30,
            distance_unit: "kilometer",
          },
        ]);
        assert.throws(() => useSet(c, f.source), /expansion/);
      }
      const ad = creativePayload(c, c.creatives[0], "1", "cover", "Test");
      verifyCreativeSettings(ad);
      assert.equal(ad.contextual_multi_ads.enroll_status, "OPT_OUT");
      assert.equal(
        ad.object_story_spec.video_data.call_to_action.value.lead_gen_form_id,
        "678",
      );
      assert.equal(
        ad.object_story_spec.video_data.call_to_action.type,
        "LEARN_MORE",
      );
      assert.equal(ad.object_story_spec.instagram_user_id, undefined);
      assert.ok(
        Object.values(ad.degrees_of_freedom_spec.creative_features_spec).every(
          (v) => v.enroll_status === "OPT_OUT",
        ),
      );
      const profile = readProfile(
        JSON.stringify(saveProfile(c)),
        f.city,
        c.accountId,
      );
      assert.equal(profile.budget, 0);
      assert.equal(profile.brief, undefined);
      assert.deepEqual(profile.creatives, []);
      const reuse = await resolveBrief(
        f.draft,
        { city: f.city },
        brand,
        f.setup,
        f.forms,
        f.lookup,
        profile,
      );
      assert.equal(reuse.budget, 0);
      assert.deepEqual(reuse.brief, answers());
      assert.equal(reuse.startAt, "");
      assert.ok(validateConfig(reuse, f.assets).length >= 3);
      assert.throws(() =>
        readProfile(JSON.stringify(profile), f.city, "act_321"),
      );
    },
  );
  test(
    brand + " new campaign with source from same account and read-only review",
    async () => {
      const f = fixture(brand);
      const c = await f.apply(
        f.city +
          ", new campaign called City Test, all together, thirty five dollars a day, confirm the form, keep the copy and covers, start tomorrow at 9 am",
      );
      assert.equal(c.mode, "new_campaign");
      assert.equal(c.campaignName, "City Test");
      assert.equal(c.budget, 35);
      assert.equal(c.startAt, "2027-01-02T22:00:00.000Z");
      assert.equal(c.layout?.mode, "together");
      assert.equal(campaignPayload(c, "AUD", "test").status, "PAUSED");
      assert.equal(
        campaignPayload(c, "AUD", "test").is_adset_budget_sharing_enabled,
        false,
      );
      c.startAt = "2090-01-01T12:00:00Z";
      let account = "123";
      let reads = 0;
      const graph: any = {
        async get(path: string) {
          if (path === "act_123") return f.setup.account;
          if (path === "987") {
            reads++;
            return { ...f.source, account_id: account };
          }
          throw Error(path);
        },
        async all(path: string) {
          if (path.endsWith("promote_pages")) return f.setup.pages;
          if (path.endsWith("leadgen_forms"))
            return f.forms.map((x) => ({ ...x, status: "ACTIVE" }));
          throw Error(path);
        },
        async post() {
          assert.fail("Review must not post");
        },
      };
      const r = await inspectDraft(graph, c, f.assets, "act_123", {
        verifyLocations: true,
      });
      assert.equal(r.summary.adCount, 2);
      assert.equal(reads, 1);
      account = "888";
      await assert.rejects(
        () =>
          inspectDraft(graph, c, f.assets, "act_123", {
            verifyLocations: true,
          }),
        /another account/,
      );
    },
  );
}
test("existing set uses inherited spend, area and timing only", async () => {
  const f = fixture("hair");
  const c = await f.apply(
    "Melbourne, existing campaign, add to the existing ad set Absolute Disaster, confirm the usual form, keep copy and covers, leave off.",
  );
  assert.equal(c.mode, "existing_adset");
  assert.equal(c.adsetId, "987");
  assert.equal(c.budget, 0);
  assert.match(totalBudget(c, "AUD", f.campaign, [f.source]), /999.00 daily/);
  assert.deepEqual(validateConfig(c, f.assets), []);
  await assert.rejects(() => f.apply("Melbourne existing ad set, $40 daily"));
  await assert.rejects(() =>
    f.apply("Melbourne existing ad set, start tomorrow at 9am"),
  );
  const reset = await f.apply("one ad set", c);
  assert.equal(reset.adsetId, "");
  assert.equal(reset.budget, 0);
});
test("shared budget never changes or becomes ad set spend", async () => {
  const f = fixture("legal");
  f.campaign.lifetime_budget = "60000";
  await assert.rejects(() => f.apply("Brisbane" + sentence));
  const c = await f.apply(
    "Brisbane, one ad set, confirm Law Brisbane form, use usual copy and covers, leave off.",
  );
  assert.deepEqual(validateConfig(c, f.assets), []);
  assert.equal(c.budget, 0);
  assert.equal(c.brief?.shared, true);
  assert.match(totalBudget(c, "AUD", f.campaign), /600.00 lifetime/);
});
test("names resolve uniquely and stale or conflicting confirmations cannot pass", async () => {
  const f = fixture("hair");
  assert.equal(
    f.parse("Melbourne, use six months and under plus Norwood pricing form")
      .form,
    "678",
  );
  assert.throws(() => f.parse("Melbourne, use an unknown form"));
  assert.equal(
    proposedForm("hair", "Melbourne", [...f.forms, f.forms[0]]),
    undefined,
  );
  const c = await f.apply("Melbourne" + sentence);
  c.formId = "555";
  assert.match(validateConfig(c, f.assets).join(), /Confirm/);
  c.formId = "678";
  c.brief!.approved = false;
  assert.match(validateConfig(c, f.assets).join(), /covers/);
  c.brief!.approved = true;
  c.locations[0].type = "country";
  assert.match(validateConfig(c, f.assets).join(), /local/);
});
test("manual voice groups map each video once", () => {
  const f = fixture("legal");
  assert.deepEqual(
    parseBrief(
      "Brisbane, group one videos one and two, group two video three, $25 daily",
      3,
      zone,
      f.forms,
    ).groups,
    [[1, 2], [3]],
  );
  assert.throws(() => f.parse("group one video one, group two video one"));
});
test("unsafe or conflicting instructions cannot be applied", () => {
  const f = fixture("legal");
  for (const t of [
    "Brisbane $25 total",
    "Sydney or Brisbane",
    "activate it",
    "go live",
    "launch now",
    "Brisbane $25 daily $30 daily",
    "one ad set and separate",
    "Brisbane new campaign existing campaign",
    "tomorrow",
    "start now leave off",
    "Brisbane 20 miles",
    "Australia wide",
    "negative -$30",
    "three videos",
    "Brisbane 40 km 30 km",
    "start today at 9am",
    "use $1.239 daily",
    "no such form",
  ])
    assert.throws(() => f.parse(t), t);
});
test("account-zone times reject missing and repeated daylight saving hours", () => {
  assert.throws(() => instant("2027-10-03T02:30", zone));
  assert.throws(() => instant("2027-04-04T02:30", zone));
  assert.equal(
    wallTime(instant("2027-02-02T10:15", zone), zone),
    "2027-02-02T10:15",
  );
});
test("multiple voice results replace interim speech without double counting", () => {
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
  let text = "";
  const errors: any[] = [];
  const session = listen(
    { SpeechRecognition: Mock as any },
    (s) => (text = s),
    (e) => errors.push(e),
  );
  assert.equal(r.continuous, true);
  assert.equal(r.interimResults, true);
  const first = { isFinal: true, 0: { transcript: "Brisbane." } };
  r.onresult({
    results: [first, { isFinal: false, 0: { transcript: "thir" } }],
  });
  r.onresult({
    results: [
      first,
      { isFinal: true, 0: { transcript: "thirty dollars a day." } },
    ],
  });
  session.stop();
  assert.equal(text, "Brisbane. thirty dollars a day.");
  assert.deepEqual(errors, [undefined]);
});
test("worker readback verifies amount, gender and age before uploading media", async () => {
  const f = fixture("hair");
  const { verifyQuickSet } =
    await import("../../../supabase/functions/_shared/meta-ads/model.ts");
  const c = await f.apply("Melbourne" + sentence);
  const set = {
    ...f.source,
    targeting: buildTargeting(c),
    daily_budget: "4000",
  };
  verifyQuickSet(c, f.campaign, set, "AUD");
  assert.throws(() =>
    verifyQuickSet(c, f.campaign, { ...set, daily_budget: "4100" }, "AUD"),
  );
  for (const patch of [
    { age_max: 65 },
    { age_min: 18 },
    { genders: [1, 2] },
    { flexible_spec: [{ interests: [{}] }] },
  ]) {
    assert.throws(() =>
      verifyQuickSet(
        c,
        f.campaign,
        { ...set, targeting: { ...set.targeting, ...patch } },
        "AUD",
      ),
    );
  }
});
test("no copied budget after selecting a new city setup, no implicit approval from a form suggestion", async () => {
  const f = fixture("legal");
  const d = await f.apply("Brisbane");
  assert.equal(d.formId, "678");
  assert.equal(d.brief?.confirmedForm, "");
  assert.equal(d.budget, 0);
  const s = await f.apply(
    "Brisbane, one ad set each, $30 a day, use the usual form, approve copy and covers, leave off",
  );
  assert.equal(s.layout?.mode, "separate");
  assert.equal((await f.apply("change covers", s)).brief?.approved, false);
  assert.throws(() => f.parse("Brisbane, use the form Unknown"));
});
