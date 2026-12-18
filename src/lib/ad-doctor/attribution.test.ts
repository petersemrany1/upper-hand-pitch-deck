import { expect, test } from "bun:test";
import { attribute, type Enquiry } from "./attribution";
import { compare, type Feed, type Placement } from "./engine";
import { leaderboard } from "./leaderboard";

const day = "2026-09-15";
const syd = "120249047200590599";
const ad = (id = syd, city = "Sydney"): Placement => ({
  key: id,
  id,
  name: "Simon Podcast",
  city,
  campaign: city + " Legal Group",
  set: city + " | Divorce",
});
function make(ads = [ad(), ad("120249122136140599", "Townsville")]): Feed {
  return {
    business: "legal",
    ads,
    events: [],
    today: day,
    start: day,
    end: day,
    gaps: [],
    warnings: [],
    delivery: ads.map((a) => ({
      key: a.key,
      day,
      spend: 8000,
      impressions: 2000,
    })),
  };
}
const lead = (id: string, fields: Partial<Enquiry> = {}): Enquiry => ({
  id,
  created: "2026-09-14T14:20:00Z",
  city: "Sydney",
  ...fields,
});
const podcast = {
  name: "Simon Podcast",
  campaign: "Sydney Legal Group",
  set: "Simon Podcast",
};
test("A set label copied from the title does not send Sydney to the Townsville namesake", () => {
  const f = make();
  f.events = attribute(
    f,
    Array.from({ length: 20 }, (_, i) => lead(String(i), podcast)),
  );
  expect(
    f.events.every(
      (e) => e.key === syd && e.reason === "renamed" && e.day === day,
    ),
  ).toBe(true);
  expect(compare(f, 1, "Sydney", "auto").totals.leads).toBe(20);
  expect(compare(f, 1, "Townsville", "auto").totals.leads).toBe(0);
});
test("Conflicting IDs, an unseen ad and a different set cannot fall through to a name", () => {
  const f = make();
  const es = attribute(f, [
    lead("a", { ...podcast, tracking: { snake: syd, nested: "unknown" } }),
    lead("b", { ...podcast, tracking: { second: "missing" } }),
    lead("c", { ...podcast, set: "Unrelated" }),
    lead("d", { ...podcast, tracking: { raw_campaign: "Other" } }),
    lead("e", { tracking: { second: syd } }),
  ]);
  expect(es.map((e) => e.key)).toEqual(["", "", "", "", syd]);
});
test("Recovery requires delivery, including when another campaign was active that day", () => {
  const f = make();
  f.delivery[0].spend = f.delivery[0].impressions = 0;
  const es = attribute(f, [
    lead("a", podcast),
    lead("b", { ...podcast, created: "2026-09-13T12:00Z" }),
  ]);
  expect(es.map((e) => e.reason)).toEqual(["inactive", "inactive"]);
});
test("The latest or only active candidate cannot break ties across the full history", () => {
  const f = make([ad(), ad("second")]);
  f.delivery.pop();
  expect(
    attribute(f, [
      lead("a", podcast),
      lead("b", { name: podcast.name, set: ad().set }),
    ]).map((e) => e.reason),
  ).toEqual(["ambiguous", "ambiguous"]);
});
test("Hair restores the numeric Meta ID, the two recorded fields and the original Perth form", () => {
  const name = "Hair Transplant Melbourne",
    id = "120244555233250748";
  const f = make([
    { ...ad(id, "Melbourne"), name, campaign: name, set: name },
    {
      ...ad("perth", "Perth"),
      name: "Natural Video",
      set: "Natural Video",
      campaign: "Hair Transplant Perth",
    },
  ]);
  f.business = "hair";
  const es = attribute(f, [
    lead("1", { name: id, set: name }),
    lead("2", { name, set: name }),
    lead("3", { campaign: name, set: name }),
    lead("4", {
      tracking: {
        raw_ad: "Natural Video",
        raw_set: "Natural Video",
        raw_campaign: "Hair Transplant Perth",
      },
    }),
    lead("5", { name: "Hair Transplant Melbourne-copy", set: "Byron Bay" }),
    lead("6", { campaign: name }),
    lead("7", { name: id, set: "Byron Bay" }),
  ]);
  expect(es.map((e) => e.key)).toEqual([id, id, id, "perth", "", "", ""]);
  expect(es.map((e) => e.reason)).toEqual([
    "archivedId",
    "partial",
    "partial",
    "original",
    "labels",
    "campaign",
    "conflict",
  ]);
});
test("The source breakdown reconciles once per enquiry in the selected period and city", () => {
  const f = make();
  f.events = attribute(f, [
    lead("1", podcast),
    lead("1", podcast),
    lead("2", { campaign: "Sydney Legal Group" }),
    lead("3", { tracking: { form: "website_lead" }, set: "Melbourne" }),
    lead("4", { tracking: { source: "manual_rebooking" } }),
    lead("5", { campaign: "Website Funnel", city: "Perth" }),
    lead("6", {
      tracking: { source: "website-booking" },
      created: "2026-09-01T03:00Z",
    }),
  ]);
  const r = compare(f, 1, "Sydney", "auto");
  expect([r.totals.leads, r.unmatched.leads, r.attribution.other]).toEqual([
    1, 1, 2,
  ]);
  expect(r.attribution.recovered).toEqual([["renamed", 1]]);
  expect(r.attribution.unresolved).toEqual([["campaign", 1]]);
  expect(compare(f, 0, "", "auto").attribution.other).toBe(4);
  expect(r.totals.spend).toBe(8000);
});
test("Verified imports use submission day, refuse an ID conflict and never create spend", () => {
  const f = make();
  const exported = { day: "2026-09-14", adId: "another" };
  f.events = attribute(f, [
    lead("1", { exported, name: "Original", campaign: "Import" }),
    lead("2", { exported, tracking: { snake: syd } }),
    lead("3", { name: "Original", campaign: "Import" }),
  ]);
  expect(f.events.map((e) => e.key)).toEqual(["another", "", ""]);
  expect(compare(f, 1, "", "auto").totals.leads).toBe(0);
  const all = compare(f, 0, "", "auto");
  expect(all.totals.leads).toBe(1);
  expect(all.totals.spend).toBe(16000);
  const items = leaderboard(all.rows, [], true, { by: "spend", asc: true })[0]
    .entries;
  expect(items.at(-1)?.stats).toMatchObject({
    spendUnavailable: true,
    cps: null,
    cpb: null,
  });
  expect(all.warnings.join(" ")).toContain("Spend is unavailable");
});

test("Nested website bookings are accounted for separately without swallowing a real Meta ID", () => {
  const f = make();
  f.business = "hair";
  f.events = attribute(f, [
    lead("nested", { tracking: { nested_source: "website-booking" } }),
    lead("nestedForm", { tracking: { nested_form: "website_lead" } }),
    lead("direct", {
      tracking: { nested_source: "website-booking", nested: syd },
    }),
    lead("unlabelled", {}),
  ]);
  const r = compare(f, 0, "", "auto");
  expect(f.events.map((e) => e.lead)).toEqual(["direct", "unlabelled"]);
  expect([r.totals.leads, r.unmatched.leads, r.attribution.other]).toEqual([
    1, 1, 2,
  ]);
});
