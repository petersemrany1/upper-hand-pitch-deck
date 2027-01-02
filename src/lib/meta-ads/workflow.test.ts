import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyConfig,
  emptyCreative,
  type WizardConfig,
} from "../../../supabase/functions/_shared/meta-ads/model.ts";
import {
  groups,
  layout,
  checkedGroups,
  suggestedName,
  reviewLocation,
} from "../../../supabase/functions/_shared/meta-ads/plan.ts";
import { checkFormImports } from "../../../supabase/functions/_shared/meta-ads/api.ts";
import {
  autoSetup,
  sortedForms,
  fullWebsite,
  changeDefaultForm,
  changeStructure,
  websiteFor,
  mapPoint,
} from "./workflow.ts";

function sample(): WizardConfig {
  const c = emptyConfig("act_123");
  c.creatives = ["Letter", "Offer"].map((name, i) =>
    emptyCreative(String(i + 1), name + ".mp4"),
  );
  return {
    ...c,
    autoName: true,
    namingDate: "2027-01-01T10:00:00Z",
    campaignId: "123",
    campaignName: "Brisbane",
    mode: "new_adset",
    formId: "321",
    locations: [
      {
        name: "Brisbane",
        region: "Queensland",
        country_code: "AU",
        type: "city",
        key: "12",
        radius: 30,
      },
    ],
    layout: layout(),
  };
}
test("names include actual area, creative count, month in Sydney and radius", () => {
  const c = sample();
  assert.equal(
    autoSetup(c).adsetName,
    "Brisbane · Multiple ads · Jan 27 · 30 km",
  );
  c.startAt = "2027-01-31T14:00:00Z";
  c.creatives.pop();
  c.locations[0].radius = 40;
  assert.equal(suggestedName(c), "Brisbane · Letter · Feb 27 · 40 km");
  assert.equal(
    autoSetup({ ...c, autoName: false, adsetName: "Custom" }).adsetName,
    "Custom",
  );
});
test("generated names follow the effective videos, locations, and overrides", () => {
  const c = sample();
  c.layout = layout("separate");
  c.layout.overrides["asset:2"] = { adsetName: "Keep" };
  assert.deepEqual(
    checkedGroups(c).map((r) => r.config.adsetName),
    ["Brisbane · Letter · Jan 27 · 30 km · 1", "Keep"],
  );
  c.layout = layout("location");
  c.locations.push({ ...c.locations[0], key: "14", name: "Perth", radius: 50 });
  assert.equal(
    groups(c)[1].config.adsetName,
    "Perth · Multiple ads · Jan 27 · 50 km",
  );
});
test("existing ad sets keep their name and selected campaign", () => {
  const c = sample();
  const ex = {
    ...c,
    ...changeStructure(c, "existing_adset"),
    adsetName: "Existing",
  };
  assert.equal(autoSetup(ex).adsetName, "Existing");
  assert.equal(ex.campaignId, c.campaignId);
  assert.equal(changeStructure(ex, "new_campaign").campaignId, "");
});
test("Facebook form matches for the current campaign come first, newest first within matches", () => {
  const sorted = sortedForms(
    [
      { id: "2", name: "Other", created_time: "2027-01-01" },
      { id: "3", name: "Law Brisbane", created_time: "2026-12-09" },
      { id: "1", name: "Brisbane", created_time: "2026-12-10" },
    ],
    sample(),
  );
  assert.deepEqual(
    sorted.map((f) => f.id),
    ["1", "3", "2"],
  );
});
test("replacing the shared form clears old video and group overrides", () => {
  const c = sample();
  c.creatives[0].formId = "420";
  c.layout!.overrides["group:0"] = { formId: "431", budget: 90 };
  const next = { ...c, ...changeDefaultForm(c, "123") };
  assert.equal(next.creatives[0].formId, "");
  assert.deepEqual(next.layout!.overrides["group:0"], { budget: 90 });
  assert.equal(next.formId, "123");
});
test("each business has its authorised website and bare domains are completed", () => {
  assert.equal(websiteFor("hair"), "https://hairtransplantgroup.com.au");
  assert.equal(websiteFor("legal"), "https://legal-group.com.au");
  assert.equal(
    fullWebsite("  legal-group.com.au/path?item=3  "),
    "https://legal-group.com.au/path?item=3",
  );
  assert.equal(fullWebsite("https://example.org"), "https://example.org");
  assert.equal(fullWebsite(""), "");
});
test("fallback map points never mutate Meta targeting or cross countries", () => {
  const loc = sample().locations[0];
  assert.equal(mapPoint(loc).latitude, -27.47);
  assert.equal(loc.latitude, undefined);
  assert.equal(mapPoint({ ...loc, country_code: "US" }).latitude, undefined);
  assert.equal(mapPoint({ ...loc, latitude: 1, longitude: 2 }).latitude, 1);
  assert.throws(
    () =>
      checkedGroups({
        ...sample(),
        locations: [{ ...loc, radius: undefined }],
      }),
    /radius/,
  );
});
test("CRM check covers effective overrides once each and only selects timestamps for the correct business", async () => {
  const queries: string[] = [];
  const db = {
    from(table: string) {
      return {
        select(key: string) {
          assert.equal(key, "created_at");
          return this;
        },
        gte() {
          return this;
        },
        or(value: string) {
          queries.push(table + " " + value);
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return { data: [{ created_at: "2026-12-13" }] };
        },
      };
    },
  };
  const c = sample();
  c.creatives[1].formId = "222";
  c.layout = layout("location");
  c.locations.push({ ...c.locations[0], key: "15" });
  const rows = await checkFormImports(db, "act_123", c);
  assert.equal(rows.length, 2);
  assert.equal(queries.length, 2);
  assert.match(queries[0], /^meta_leads .*eq.321/);
  assert.match(queries[1], /eq.222/);
  await checkFormImports(db, "act_3333812883673737", c);
  assert.match(queries[2], /^legal_client_leads /);
});
test("an old manual confirmation cannot manufacture proof of an import", async () => {
  const c = sample();
  c.leadDeliveryConfirmed = true;
  assert.deepEqual(
    await checkFormImports(
      {
        from() {
          throw Error("db offline");
        },
      },
      "act_123",
      c,
    ),
    [{ id: "321", lastImport: null, checked: false }],
  );
  c.formId = "123,or";
  await assert.rejects(checkFormImports({}, "act_123", c), /form/);
});

test("review displays the selected radius and omits it for non-city locations", () => {
  const [city] = sample().locations;
  assert.equal(reviewLocation(city), "Brisbane, Queensland, AU · 30 km");
  assert.equal(reviewLocation({ ...city, radius: 17 }), "Brisbane, Queensland, AU · 17 km");
  assert.equal(reviewLocation({ ...city, type: "zip", name: "4000" }), "4000, Queensland, AU");
});
