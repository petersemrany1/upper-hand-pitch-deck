import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyConfig,
  emptyCreative,
  buildTargeting,
  creativePayload,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  layout,
  checkedGroups as plan,
  totalBudget,
  verifyArea,
  selectAccount,
  duplicateSettings,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";
import { points, biggestDrop, metrics, callThemes, retentionEvidence, visualTest, coverReference } from "./insights.ts";

test("tiny or invalid thumbnails are shown for identification only", () => {
  for (const width of [0, 46, 100, NaN]) {
    const ref = coverReference(width, 240);
    assert.match(ref?.hook.note ?? "", /reference only/);
    assert.deepEqual(ref?.captions, []);
    assert.equal(ref?.body.note, "Unavailable");
  }
  assert.ok(coverReference(46, 46));
  assert.ok(coverReference(1080, 46));
  assert.equal(coverReference(540, 960), null);
});

test("retention evidence includes both rates, elapsed seconds and percentage points", () => {
  const curve = points([{ value: [100, 95, 69, 25] }]);
  assert.equal(
    retentionEvidence(curve, biggestDrop(curve, 3)),
    "Retention fell from 95% at 1s to 69% at 2s, a drop of 26 percentage points. Viewer count unknown.",
  );
  assert.equal(retentionEvidence([]), undefined);
  assert.equal(retentionEvidence(points([{ value: [90, 90] }])), undefined);
});

test("limited footage leads to a controlled creative test with an outcome check", () => {
  assert.match(visualTest("cover"), /crop of the same image/);
  assert.match(visualTest("preview"), /first two seconds/);
  for (const scope of ["cover", "preview"] as const) {
    assert.match(visualTest(scope), /plays per impression/);
    assert.match(visualTest(scope), /cost per attended appointment/);
  }
});

function base() {
  const c = emptyConfig("act_111");
  c.creatives = Array.from({ length: 10 }, (_, i) =>
    emptyCreative(String(i), "Test " + i),
  );
  c.locations = ["Sydney", "Melbourne", "Perth", "Brisbane"].map((name, i) => ({
    name,
    type: "city",
    radius: 25,
    country_code: "AU",
    key: String(i + 1),
  }));
  c.budget = 50;
  return c;
}
test("one set or one per video", () => {
  const c = base();
  assert.equal(plan(c)[0].config.creatives.length, 10);
  c.layout = layout("separate");
  assert.deepEqual(
    plan(c).map((g) => g.config.creatives.length),
    Array(10).fill(1),
  );
});
test("balanced groups include remainder without repeating videos", () => {
  const c = base();
  c.layout = { ...layout("even"), count: 3 };
  assert.deepEqual(
    plan(c).map((g) => g.config.creatives.length),
    [4, 3, 3],
  );
  assert.equal(new Set(plan(c).flatMap((g) => g.config.creatives)).size, 10);
});
test("each location gets all videos without introducing other cities", () => {
  const c = base();
  c.layout = layout("location");
  assert.equal(plan(c).flatMap((g) => g.config.creatives).length, 40);
  plan(c).forEach((g, i) =>
    assert.deepEqual(g.config.locations, [c.locations[i]]),
  );
  assert.match(totalBudget(c, "AUD"), /200.00/);
  c.budgetScope = "campaign";
  assert.doesNotMatch(totalBudget(c, "AUD"), /200.00/);
});
test("custom overlap is explicit, with individual budgets and form IDs", () => {
  const c = base();
  c.layout = {
    ...layout("custom"),
    members: { "group:0": c.creatives.map((a) => a.assetId), "group:1": ["1"] },
    overrides: { "group:1": { budget: 35, formId: "42" } },
  };
  assert.equal(plan(c)[1].config.formId, "42");
  assert.equal(plan(c).flatMap((g) => g.config.creatives).length, 11);
  assert.match(totalBudget(c, "AUD"), /85.00/);
  c.layout.members["group:0"] = ["2"];
  assert.throws(() => plan(c), /every video/);
});
test("existing sets inherit targeting and are counted once", () => {
  const c = base();
  c.mode = "existing_adset";
  c.layout = { ...layout("existing"), targets: ["33", "44"] };
  assert.deepEqual(
    plan(c).map((g) => g.config.adsetId),
    ["33", "44"],
  );
  assert.match(totalBudget(c, "AUD", { daily_budget: "5000" } as any), /50.00/);
  c.layout.targets.push("33");
  assert.throws(() => plan(c));
});
test("no cross-account fallback or non-whitelisted overrides", () => {
  const env = (key: string) =>
    (
      ({
        META_ACCESS_TOKEN: "example-hair",
        META_AD_ACCOUNT_ID: "111",
      }) as Record<string, string>
    )[key];
  assert.equal(selectAccount("legal", env).token, undefined);
  assert.equal(selectAccount("hair", env).token, "example-hair");
  assert.throws(() => selectAccount("other", env));
  assert.throws(() => selectAccount("legal", () => "111"));
  const c = base();
  c.layout = layout("custom");
  c.layout.overrides["group:0"] = { accountId: "999" } as any;
  assert.throws(() => plan(c));
});
test("geography compares inclusions, exclusions, units, radius and added countries", () => {
  const c = base();
  c.excludedLocations = [
    { key: "2000", name: "2000", type: "zip", country_code: "AU" },
  ];
  const t = buildTargeting(c);
  const copy = () => structuredClone(t);
  const ordered = copy();
  ordered.geo_locations.cities.reverse();
  verifyArea(ordered, t);
  const edits = [
    (x: any) => x.geo_locations.cities[0].radius++,
    (x: any) => (x.geo_locations.cities[0].distance_unit = "mile"),
    (x: any) => (x.geo_locations.countries = ["AU"]),
    (x: any) => delete x.excluded_geo_locations,
    (x: any) => delete x.targeting_automation,
    (x: any) => (x.targeting_automation.individual_setting.geo = 1),
  ];
  for (const edit of edits) {
    const a = copy();
    edit(a);
    assert.throws(() => verifyArea(a, t));
  }
});
test("copy rejects unrepresented or expanded targeting", () => {
  const target = buildTargeting(base());
  target.geo_locations.cities.forEach((v: any) => (v.country_code = "AU"));
  const a = { name: "Local", targeting: target, daily_budget: "10000" } as any;
  assert.equal(duplicateSettings(a, "AUD").budget, 100);
  target.locales = [1];
  assert.throws(() => duplicateSettings(a, "AUD"));
  delete target.locales;
  target.targeting_automation.individual_setting.geo = 1;
  assert.throws(() => duplicateSettings(a, "AUD"));
});
test("explicit form overrides and empty music selection", () => {
  const c = base();
  c.formId = "11";
  const a = { ...c.creatives[0], formId: "22" };
  const v = creativePayload(c, a, "33", "https://example.com", "test");
  assert.equal(
    v.object_story_spec.video_data.call_to_action.value.lead_gen_form_id,
    "22",
  );
  assert.deepEqual(v.asset_feed_spec.audios, []);
});
test("curve gaps are unknown, no fabricated exact times after 14 seconds", () => {
  const curve = points([
    {
      action_type: "video_view",
      value: [100, 90, null, 32, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
    },
  ]);
  assert.deepEqual(biggestDrop(curve), { from: 3, to: 4, loss: 20 });
  assert.equal(curve.at(-1)?.second, 20);
  assert.equal(biggestDrop(curve, 3)?.loss, 10);
  assert.deepEqual(points([]), []);
});
test("unverified spend is withheld, impressions and three second plays use matched IDs only", () => {
  const row = {
    id: "1",
    now: { cost: 3000, contribution: 4000, spend: 20000 },
  } as any;
  const v = { id: "1", impressions: 400, hooks: 100, holds: 20 };
  assert.deepEqual(metrics(row, v, true), {
    cost: null,
    contribution: null,
    hook: 0.25,
    hold: 0.2,
  });
  assert.equal(metrics(row, { ...v, id: "2" }, false).hook, null);
  assert.equal(metrics({ ...row, changed: true }, v, false).hold, null);
  assert.equal(metrics(row, { ...v, hooks: 0 }, false).hold, null);
});
test("repeat calls cannot inflate count of people mentioning a topic", () => {
  assert.deepEqual(
    callThemes([
      {
        calls: [{ topics: ["Cost"] }, { topics: ["Cost"] }],
        showed: true,
        missed: false,
      },
    ] as any),
    [{ theme: "Cost", leads: 1, shows: 1, missed: 0 }],
  );
});

import { sampleTimes, spokenLines } from "./insights.ts";
test("frame samples bound every timestamp and include both sides of the loss", () => {
  const t = sampleTimes(40, 6);
  assert.ok(t.includes(5.7) && t.includes(6.3) && t.includes(39.2));
  assert.deepEqual(
    t,
    [...new Set(t)].sort((a, b) => a - b),
  );
  assert.ok(sampleTimes(0.5).every((n) => n >= 0 && n < 0.5));
  assert.deepEqual(sampleTimes(NaN), []);
});
test("spoken lines preserve the actual seconds and exclude invalid evidence", () => {
  assert.deepEqual(
    spokenLines(
      [
        { start: 0.1, end: 0.3, word: "First" },
        { start: 0.3, end: 0.7, word: "sentence" },
        { start: 1, end: 1.6, word: "Next" },
        { start: 2, end: 1, word: "inverted" },
        { start: 7, end: 8, word: "outside" },
      ],
      3,
    ),
    [
      { start: 0.1, end: 0.7, text: "First sentence" },
      { start: 1, end: 1.6, text: "Next" },
    ],
  );
});

import { hasAudio, topicMoments } from "./insights.ts";
test("signal check excludes silence, noise floor and a single click", () => {
  const a = new Float32Array(16000);
  assert.equal(hasAudio(a, 16000), false);
  a.fill(0.00001);
  a[500] = 0.9;
  assert.equal(hasAudio(a, 16000), false);
  assert.equal(hasAudio(a.fill(0.1, 0, 1600), 16000), true);
});
test("call checkpoints return only known labels and verified first times", () => {
  const input =
    "[0.1–0.7] Speaker A: hello\n[1.2–3.4] Speaker B: price?\n[5-6] Speaker A: price again\n[4-2] Speaker A: travel\n[40–43] Speaker Channel2: travel";
  assert.deepEqual(
    topicMoments(input, 20, (t) =>
      t.includes("price") ? ["Cost"] : t.includes("travel") ? ["Travel"] : [],
    ),
    [{ topic: "Cost", second: 1.2 }],
  );
  assert.deepEqual(
    topicMoments("no time for this", 4, () => ["Cost"]),
    [],
  );
});
import { callText } from "./insights.ts";
test("call evidence prefers real dialogue and excludes field names and flags", () => {
  assert.equal(
    callText({
      call_analysis: { deposit: false, price: "unknown", payment: 0 },
    }),
    "",
  );
  assert.equal(
    callText({
      call_analysis: { transcript: "What is the cost?", notes: "deposit" },
      summary: "travel",
    }),
    "What is the cost?",
  );
  assert.equal(
    callText({
      transcript: "Actual conversation",
      call_analysis: { transcript: "old" },
    }),
    "Actual conversation",
  );
  assert.equal(
    callText({
      call_analysis: {
        summary: "Planning the trip",
        pain_points: ["upfront fees"],
      },
    }),
    "Planning the trip upfront fees",
  );
});
import { plainFrame } from "./insights.ts";
test("plain frames cannot supply titles or dialogue", () => {
  const pixels = new Uint8ClampedArray([
    0, 0, 128, 255, 0, 0, 127, 255, 0, 0, 128, 255,
  ]);
  assert.equal(plainFrame(pixels), true);
  pixels[4] = 255;
  assert.equal(plainFrame(pixels), false);
  assert.equal(plainFrame(new Uint8ClampedArray()), false);
});
