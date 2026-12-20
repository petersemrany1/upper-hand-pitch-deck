import { expect, test } from "bun:test";
import { type Row, tally, diagnose } from "./engine";
import {
  leaderboard,
  citySections,
  blendedShowCost,
  performanceTotals,
  showStatus,
  priority,
  sortBy,
  creative,
  importedVideo,
  cash,
  percent,
} from "./leaderboard";
import { type Miss, checkVisit, coachFacts, patterns } from "./attendance";
import { readView, boardSettings } from "./workspace";
import { applyLegalTitles, matcher } from "./evidence";

const blank = tally([], []);
function row(key: string, city = "Melbourne", video?: string): Row {
  return {
    name: "Same ad",
    key,
    id: key,
    set: "One",
    campaign: "C",
    city,
    video,
    now: {
      ...blank,
      spend: 10000,
      shows: 1,
      booked: 1,
      leads: 2,
      resolved: 1,
      attended: 1,
    },
    life: blank,
    prior: blank,
    events: [],
    matches: [],
    similar: [],
    move: diagnose("hair", blank, blank, blank, blank, "", "auto", true),
  };
}
const sort = priority();
test("Same name alone never merges different ads or footage", () => {
  const a = row("1"),
    b = row("2");
  expect(creative(a)).not.toBe(creative(b));
  expect(leaderboard([a, b], [], true, sort)[0].entries).toHaveLength(2);
  a.creative = "3";
  b.creative = "3";
  expect(leaderboard([a, b], [], true, sort)[0].entries).toHaveLength(1);
  a.video = "4";
  b.video = "5";
  expect(leaderboard([a, b], [], true, sort)[0].entries).toHaveLength(2);
});
test("Cross-city creative totals use raw denominators, not averages of rates", () => {
  const a = row("1", "Perth", "v"),
    b = row("2", "Melbourne", "v");
  b.now.leads = 8;
  b.now.booked = 2;
  b.now.spend = 20000;
  b.now.shows = 0;
  b.now.resolved = 2;
  b.now.attended = 0;
  expect(leaderboard([a, b], [], false, sort).map((x) => x.city)).toEqual([
    "Melbourne",
    "Perth",
  ]);
  const [group] = leaderboard([a, b], [], true, sort);
  expect(group.entries).toHaveLength(1);
  expect(group.entries[0].stats).toMatchObject({
    rate: (1 + 2) / (2 + 8),
    cpb: 30000 / 3,
    cps: 30000 / 1,
    spend: 30000,
    leads: 10,
  });
});
test("Book rate and cost match the units on the dashboard", () => {
  expect(percent(23 / 120)).toBe("19.2%");
  expect(cash(486216 / 23)).toBe("$211.40");
  expect(cash(486216 / 10)).toBe("$486.22");
});
test("Show ranking leads, cost sorting is ascending and missing outcomes rank last", () => {
  const a = row("1"),
    b = row("2"),
    c = row("3");
  b.now.shows = 2;
  b.now.booked = b.now.resolved = b.now.attended = 2;
  b.now.spend = 30000;
  c.now.shows = 0;
  c.now.attended = c.now.resolved = 0;
  c.now.booked = 0;
  c.now.leads = 0;
  const [g] = leaderboard([a, b, c], [], false, sort);
  expect(g.entries.map((x) => x.source.id)).toEqual(["2", "1", "3"]);
  expect(g.entries[2].stats.cps).toBeNull();
  expect(g.entries[2].stats.rate).toBeNull();
  expect(
    leaderboard([a, b, c], [], false, sortBy("cps", sort))[0].entries.map(
      (x) => x.source.id,
    ),
  ).toEqual(["1", "2", "3"]);
});
test("Only paying partners rank on firm acquisitions", () => {
  const a = row("1"),
    b = row("2");
  b.now.paid = 1;
  a.now.signed = 1;
  const [g] = leaderboard([a, b], [], false, priority(true), true);
  expect(g.entries[0].source.id).toBe("2");
  expect(g.entries[1].stats.cpp).toBeNull();
});
test("Hook and hold sum matching video plays before calculating the rates", () => {
  const a = row("1", "Perth", "v"),
    b = row("2", "Perth", "v");
  const watch = [
    { id: "1", impressions: 1000, hooks: 200, holds: 60 },
    { id: "2", impressions: 200, hooks: 100, holds: 90 },
  ];
  const run = () =>
    leaderboard([a, b], watch, false, priority())[0].entries[0].stats;
  expect(run()).toMatchObject({ hook: 300 / 1200, hold: 150 / 300 });
  watch.pop();
  expect(run().hook).toBeNull();
  expect(run().hold).toBeNull();
});
test("Missing daily metrics are not silently filled and unrelated dates are excluded", () => {
  const d = {
    key: "a",
    impressions: 100,
    spend: 10,
    day: "2026-12-11",
    hooks: 20,
    holds: 4,
  };
  const [v] = importedVideo(
    [d, { ...d, day: "2026-12-01" }, { ...d, day: "2026-12-12", holds: null }],
    "2026-12-10",
    "2026-12-18",
  );
  expect(v).toEqual({ id: "a", hooks: 40, holds: null, impressions: 200 });
});
test("Unsupported or impossible video counts are withheld", () => {
  const a = row("a");
  for (const holds of [null, 200]) {
    const x = leaderboard(
      [a],
      [{ id: "a", impressions: 110, hooks: 50, holds }],
      false,
      sort,
    )[0].entries[0].stats;
    expect(x.hold).toBeNull();
    expect(x.hook).toBe(holds === null ? 50 / 110 : null);
  }
});
test("Hook & Hold supports direct links and return navigation", () => {
  expect(readView({ view: "hooks", origin: "hooks", range: 30 })).toMatchObject(
    { view: "hooks", origin: "hooks", range: 30 },
  );
});
const date = "2026-12-15";
const call = {
  seconds: 210,
  recorded: true,
  date: "2026-12-12",
  text:
    "I have to work that day. " +
    "A private example about the booking and the trip. ".repeat(15),
};
test("Only earlier text can flag possible objections, and no conversation leaves the server", () => {
  const x = checkVisit(date, [call], null);
  expect(x.cause).toBe("schedule");
  expect(JSON.stringify(coachFacts(x))).not.toContain("private example");
  expect(
    checkVisit(
      date,
      [
        { ...call, date },
        { ...call, date: "2026-12-17" },
      ],
      null,
    ).cause,
  ).toBe("missing");
});
test("An unanswered dial, short note or generic topic does not imply a sales failure", () => {
  expect(
    checkVisit(date, [{ ...call, text: "too far", seconds: 10 }], null).cause,
  ).toBe("missing");
  expect(
    checkVisit(
      date,
      [{ ...call, text: "Discuss the cost and appointment. ".repeat(6) }],
      null,
    ).cause,
  ).toBe("unclear");
});
test("One patient with multiple missed appointments only counts once per pattern", () => {
  const record: Miss = {
    lead: "a",
    name: "Person",
    id: "1",
    day: date,
    calls: [],
    recovered: false,
    finding: checkVisit(date, [call], null),
  };
  expect(patterns([record, record])).toEqual([]);
  expect(patterns([record, record, { ...record, lead: "b" }])).toContainEqual({
    cause: "schedule",
    n: 2,
    total: 2,
  });
});

test("Combined creatives reallocate total spend across all bookings before applying the completed show rate", () => {
  const a = row("1", "Perth", "x"),
    b = row("2", "Melbourne", "x");
  Object.assign(a.now, {
    booked: 16,
    leads: 100,
    spend: 400000,
    resolved: 12,
    attended: 8,
    shows: 8,
    future: 4,
  });
  Object.assign(b.now, {
    booked: 8,
    leads: 20,
    spend: 89556,
    resolved: 3,
    attended: 2,
    shows: 2,
    future: 5,
  });
  const { stats } = leaderboard([a, b], [], true, sort)[0].entries[0];
  expect(stats).toMatchObject({
    booked: 24,
    leads: 120,
    spend: 489556,
    rate: 0.2,
    cpb: 489556 / 24,
    shows: 10,
    resolved: 15,
    future: 9,
    attended: 10,
  });
  expect(cash(stats.cps)).toBe("$305.97");
});

test("Legal uses the confirmed Amanda title for the exact Sydney ad after attribution", () => {
  const original = row("120248848747080599", "Sydney", "1071081045800877");
  const unrelated = row("2", "Brisbane", "123");
  const sameTitle = row("3", "Sydney", "1820320855650498");
  original.name = unrelated.name = "No form - sydney";
  original.campaign = original.set = original.name;
  sameTitle.name = "My ex controlled every dollar";
  const ads = [original, unrelated, sameTitle];
  const match = matcher(ads);
  const key = match({
    name: original.name,
    campaign: original.campaign,
    set: original.set,
  });
  const before = leaderboard(ads, [], true, priority())[0].entries.map((e) => [
    e.id,
    e.stats,
  ]);
  applyLegalTitles(ads);
  expect(key).toBe(original.id);
  expect(original.name).toBe("My ex controlled every dollar");
  expect(original.campaign).toBe("No form - sydney");
  expect(unrelated.name).toBe("No form - sydney");
  expect(match({ id: original.id })).toBe(key);
  expect(
    leaderboard(ads, [], true, priority())[0].entries.map((e) => [
      e.id,
      e.stats,
    ]),
  ).toEqual(before);
});
test("All cities rank by attendance even with higher hooks and impressions in another city", () => {
  const a = row("1", "Brisbane"),
    b = row("2", "Sydney"),
    c = row("3", "Townsville");
  a.now.shows = 2;
  b.now.shows = 7;
  c.now.shows = 0;
  const watch = [
    { id: "1", impressions: 9000, hooks: 2000, holds: 50 },
    { id: "2", impressions: 750, hooks: 100, holds: 50 },
    { id: "3", impressions: 1213, hooks: 1002, holds: 534 },
  ];
  const ordered = (s: typeof sort) =>
    leaderboard([a, b, c], watch, true, s)[0].entries.map((e) => e.source.id);
  expect(ordered(priority())).toEqual(["2", "1", "3"]);
  expect(ordered(sortBy("hook", sort))).toEqual(["3", "1", "2"]);
  const first = sortBy("impressions", sortBy("hook", sort));
  expect(ordered(first)).toEqual(["1", "3", "2"]);
  const second = sortBy("impressions", first);
  expect(ordered(second)).toEqual(["2", "3", "1"]);
  expect(sortBy("impressions", second)).toEqual(priority());
  expect(ordered(sortBy("impressions", second))).toEqual(["2", "1", "3"]);
});
test("Both directions clear to the outcome for the selected business, including lower cost first", () => {
  for (const partner of [false, true]) {
    const base = priority(partner);
    expect(base).toEqual({ by: partner ? "paid" : "shows", asc: false });
    expect(sortBy(base.by, sortBy(base.by, base, partner), partner)).toEqual(
      base,
    );
    for (const by of [
      "cpb",
      "hold",
      "booked",
      "hook",
      "impressions",
    ] as const) {
      const first = sortBy(by, base, partner),
        second = sortBy(by, first, partner);
      expect(first.asc).toBe(by === "cpb");
      expect(second.asc).toBe(!first.asc);
      expect(sortBy(by, second, partner)).toEqual(base);
    }
  }
});

test("City and total costs pool spend and outcomes, including ads that booked nobody", () => {
  const winner = row("1", "Melbourne", "shared");
  Object.assign(winner.now, {
    booked: 10,
    leads: 12,
    resolved: 10,
    attended: 10,
    shows: 10,
    spend: 100000,
  });
  const expensive = row("2", "Perth", "shared");
  expensive.now.spend = 88000;
  const empty = row("3", "Melbourne");
  Object.assign(empty.now, {
    leads: 0,
    booked: 0,
    shows: 0,
    attended: 0,
    resolved: 0,
    spend: 10000,
  });
  const groups = leaderboard([winner, empty, expensive], [], false, sort);
  expect(blendedShowCost(groups[0].entries)).toMatchObject({
    cps: 11000,
    booked: 10,
    spend: 110000,
    withoutShows: 10000,
  });
  expect(blendedShowCost(groups[1].entries).cps).toBe(88000);
  // $1,980 across 11 shows gives $180. Shared videos do not double count.
  const all = groups.flatMap((g) => g.entries);
  expect(blendedShowCost(all)).toMatchObject({
    cps: 18000,
    cpb: 18000,
    attended: 11,
  });
  expect(
    blendedShowCost(
      leaderboard([winner, empty, expensive], [], true, sort)[0].entries,
    ),
  ).toEqual(blendedShowCost(all));
});
test("Pooled cost applies the existing resolved-visit rule before rounding", () => {
  const first = row("1"),
    second = row("2");
  Object.assign(first.now, {
    spend: 70000,
    leads: 10,
    booked: 7,
    resolved: 7,
    attended: 6,
    shows: 6,
  });
  Object.assign(second.now, {
    spend: 50000,
    leads: 7,
    booked: 5,
    resolved: 1,
    attended: 0,
    shows: 0,
    future: 4,
  });
  const x = blendedShowCost(
    leaderboard([first, second], [], false, sort)[0].entries,
  );
  expect(x).toMatchObject({
    spend: 120000,
    booked: 12,
    resolved: 8,
    attended: 6,
    future: 4,
    cpb: 10000,
  });
  expect(cash(x.cps)).toBe("$133.33");
});
test("Unknown spend is disclosed, with both sides of its calculation excluded", () => {
  const a = row("1"),
    b = row("2");
  b.spendUnavailable = true;
  b.now.spend = 0;
  const totals = (rows: Row[]) =>
    blendedShowCost(leaderboard(rows, [], false, sort)[0].entries);
  expect(totals([a, b])).toMatchObject({
    missing: 1,
    coveredLeads: 2,
    spend: 10000,
    booked: 1,
    cps: 10000,
  });
  expect(totals([b]).cps).toBeNull();
  a.now.attended = a.now.shows = 0;
  expect(totals([a])).toMatchObject({ cps: null, withoutShows: 10000 });
  expect(blendedShowCost([]).cps).toBeNull();
});
test("Cost per show status uses the displayed cent and includes the limit", () => {
  expect(showStatus(16000, "hair")?.tone).toBe("good");
  expect(showStatus(16001, "hair")?.tone).toBe("watch");
  expect(showStatus(27999, "hair")?.tone).toBe("watch");
  expect(showStatus(28000, "hair")?.tone).toBe("high");
  expect(showStatus(88000, "hair")?.tone).toBe("high");
  expect(showStatus(null, "hair")).toBeNull();
  expect(showStatus(28000, "partners")).toBeNull();
  expect(showStatus(28000, "legal")?.tone).toBe("good");
  expect(showStatus(37000, "legal")?.tone).toBe("good");
  expect(showStatus(37001, "legal")?.tone).toBe("watch");
});

test("Legal opens to all time by city and respects explicit date and layout links", () => {
  expect(boardSettings(readView({ account: "legal" }))).toEqual({
    days: 0,
    all: false,
  });
  expect(
    boardSettings(
      readView({ account: "legal", range: 90, layout: "combined" }),
    ),
  ).toEqual({ days: 90, all: true });
  expect(
    boardSettings(readView({ account: "legal", range: 30, layout: "city" })),
  ).toEqual({ days: 30, all: false });
  expect(
    boardSettings(readView({ account: "legal", range: -1, layout: "unknown" })),
  ).toEqual({ days: 0, all: false });
  expect(boardSettings(readView({ account: "hair" }))).toEqual({
    days: 30,
    all: true,
  });
  expect(boardSettings(readView({ account: "partners" }))).toEqual({
    days: 30,
    all: true,
  });
});

test("A city whose ads stopped in September stays reachable without adding September results to December", () => {
  const current = row("now", "Brisbane");
  const historic = row("old", "Townsville");
  historic.life = {
    ...historic.now,
    spend: 71805,
    booked: 6,
    shows: 4,
    leads: 27,
  };
  historic.now = blank;
  const ranked = leaderboard([current], [], false, sort);
  const sections = citySections(ranked, [current, historic, historic], "");
  expect(sections.map((g) => g.city)).toEqual(["Brisbane", "Townsville"]);
  expect(sections[1].entries).toEqual([]);
  expect(blendedShowCost(sections.flatMap((g) => g.entries))).toEqual(
    blendedShowCost(ranked[0].entries),
  );
  const allTime = leaderboard(
    [current, { ...historic, now: historic.life }],
    [],
    false,
    sort,
  );
  expect(allTime[1].entries[0].stats).toMatchObject({
    leads: 27,
    booked: 6,
    shows: 4,
    spend: 71805,
  });
});

test("Empty ranges still list historical cities and respect market and search filters", () => {
  const old = (id: string, city: string) => ({
    ...row(id, city),
    now: blank,
    life: { ...blank, leads: 1 },
  });
  const rows = [old("1", "Other"), old("2", "Townsville"), old("3", "Sydney")];
  expect(citySections([], rows, "").map((g) => g.city)).toEqual([
    "Sydney",
    "Townsville",
    "Other",
  ]);
  expect(citySections([], rows, "towns").map((g) => g.city)).toEqual([
    "Townsville",
  ]);
  expect(citySections([], rows, "no matches")).toEqual([]);
  expect(citySections([], [rows[2]], "").map((g) => g.city)).toEqual([
    "Sydney",
  ]);
});

test("City overall counts all creatives and pools rates and costs before rounding", () => {
  const first = row("1", "Townsville");
  const second = row("2", "Townsville");
  const third = row("3", "Townsville");
  Object.assign(first.now, {
    leads: 5,
    booked: 3,
    shows: 2,
    resolved: 2,
    attended: 2,
    spend: 22018,
  });
  Object.assign(second.now, {
    leads: 19,
    booked: 3,
    shows: 2,
    resolved: 3,
    attended: 2,
    spend: 41842,
  });
  Object.assign(third.now, {
    leads: 3,
    booked: 0,
    shows: 0,
    resolved: 0,
    attended: 0,
    spend: 7945,
  });
  const entries = leaderboard([first, second, third], [], false, sort)[0]
    .entries;
  const totals = performanceTotals(entries);
  expect(totals).toMatchObject({
    spend: 71805,
    leads: 27,
    booked: 6,
    rate: 6 / 27,
    cpb: 71805 / 6,
    shows: 4,
    attended: 4,
    cps: ((71805 / 6) * 5) / 4,
  });
  expect(percent(totals.rate)).toBe("22.2%");
  expect(cash(totals.cps)).toBe("$149.59");
  expect(performanceTotals(entries.slice().reverse())).toEqual(totals);
  expect(
    performanceTotals(entries.filter((e) => e.source.key === "1")),
  ).toMatchObject({
    leads: 5,
    booked: 3,
    rate: 3 / 5,
    spend: 22018,
  });
});
test("Combined results count placements once across cities and distinguish period attendance", () => {
  const a = row("A", "Sydney", "shared");
  const b = row("B", "Perth", "shared");
  Object.assign(b.now, {
    leads: 18,
    booked: 6,
    shows: 4,
    attended: 3,
    resolved: 5,
    spend: 30000,
  });
  const results = (combined: boolean) =>
    performanceTotals(
      leaderboard([a, b], [], combined, sort).flatMap((g) => g.entries),
    );
  expect(results(true)).toEqual(results(false));
  expect(results(true)).toMatchObject({
    spend: 40000,
    leads: 20,
    booked: 7,
    rate: 7 / 20,
    shows: 5,
    attended: 4,
    cps: (40000 * 6) / (7 * 4),
  });
});
test("Unknown spend leaves enquiry and attendance counts intact while excluding the ad from costs", () => {
  const paid = row("paid"),
    missing = row("missing");
  missing.spendUnavailable = true;
  missing.now.spend = 0;
  const total = (rows: Row[]) =>
    performanceTotals(
      leaderboard(rows, [], false, sort).flatMap((g) => g.entries),
    );
  expect(total([paid, missing])).toMatchObject({
    spend: 10000,
    leads: 4,
    booked: 2,
    shows: 2,
    attended: 2,
    rate: 0.5,
    cpb: 10000,
    cps: 10000,
    cost: { booked: 1, attended: 1, missing: 1 },
  });
  expect(total([missing])).toMatchObject({
    spend: null,
    booked: 1,
    cpb: null,
    cps: null,
  });
  expect(total([])).toMatchObject({
    leads: 0,
    booked: 0,
    rate: null,
    cpb: null,
    cps: null,
  });
});
