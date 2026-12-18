import { expect, test } from "bun:test";
import { type Row, tally, diagnose } from "./engine";
import {
  leaderboard,
  priority,
  sortBy,
  creative,
  importedVideo,
  cash,
  percent,
} from "./leaderboard";
import { type Miss, checkVisit, coachFacts, patterns } from "./attendance";
import { readView } from "./workspace";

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
const sort = priority(false, false);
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
  const [g] = leaderboard([a, b], [], false, priority(false, true), true);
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
    leaderboard([a, b], watch, false, priority(true, false))[0].entries[0]
      .stats;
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
