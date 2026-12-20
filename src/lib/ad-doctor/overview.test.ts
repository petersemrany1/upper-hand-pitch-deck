import { test, expect } from "bun:test";
import { compare, type Feed } from "./engine";
import { emptyEvent } from "./evidence";
import { visitRecord, overview, withinDates, missingDays } from "./overview";
const today = "2026-12-20",
  day = "2026-12-18",
  later = "2026-12-21";
const visit = (id: string, outcome: string | null, date = day) =>
  visitRecord(
    { lead_id: id, outcome, appointment_date: date, disqualified_at: null },
    day + "T12:00:00+11:00",
    Date.parse(today),
  );
const item = (id: string, key = "a", city = "Sydney") =>
  emptyEvent(id, day + "T12:00:00+11:00", key, city);
function data(business: Feed["business"]): Feed {
  const events = Array.from({ length: 10 }, (_, i) => ({
    ...item(String(i)),
    booked: true,
    showed: i < 4,
    missed: i === 4,
    pending: i > 4,
    outcomeDay: i <= 4 ? day : undefined,
    due: i < 6 ? day : later,
  }));
  return {
    business,
    today,
    ads: [
      {
        key: "a",
        id: "1",
        name: "Demo",
        campaign: "C",
        city: "Sydney",
        set: "Set",
      },
    ],
    start: day,
    end: today,
    gaps: [],
    warnings: [],
    delivery: [{ key: "a", day, spend: 100000, impressions: 1000 }],
    events: [...events, item("unmatched", "", "Brisbane")],
    direct: [item("manual", "", "")],
    appointments: events.map((e, i) =>
      visit(e.lead, i < 4 ? "show" : i === 4 ? "noshow" : null, e.due),
    ),
  };
}
function results(f: Feed, city = "", days = 0) {
  const report = compare(f, days, city, "auto");
  return overview(f, report.from, city, report.rows);
}
for (const b of ["hair", "legal"] as const) {
  test(
    b +
      " | pending visits never inflate shows or depress the resolved show rate",
    () => {
      const report = results(data(b));
      expect(report).toMatchObject({
        made: 10,
        shows: 4,
        missed: 1,
        awaiting: 1,
        upcoming: 4,
        rate: 4 / 5,
        all: { leads: 12, booked: 10, attended: 4 },
        ads: { leads: 10, booked: 10, cpb: 10000, cps: 12500, attended: 4 },
      });
      expect(report.sources.map((s) => s.leads)).toEqual([10, 1, 1]);
      expect(report.cityRows.reduce((n, c) => n + c.leads, 0)).toBe(12);
      expect(results(data(b), "Other").all.leads).toBe(1);
      expect(results(data(b), "Brisbane").ads.cps).toBeNull();
    },
  );
  test(
    b +
      " | calendar counts rebookings separately, enquiry conversions count once",
    () => {
      const f = data(b);
      f.appointments!.push(visit("1", "no_show"), visit("1", "disqualified"), {
        ...visit("1", "show", today),
        booked: "2026-12-01",
      });
      expect(results(f)).toMatchObject({
        made: 13,
        excluded: 1,
        missed: 2,
        shows: 5,
        all: { attended: 4 },
      });
      expect(results(f, "", 1)).toMatchObject({
        made: 0,
        shows: 1,
        all: { leads: 0 },
      });
      expect(results(withinDates(f, day))).toMatchObject({
        shows: 4,
        awaiting: 0,
        today: 1,
      });
    },
  );
  test(b + " | spend sync failures retain counts and withhold cost", () => {
    const f = data(b);
    f.unreliableSpend = true;
    expect(results(f).ads).toMatchObject({ attended: 4, cpb: null, cps: null });
  });
}
test("Sydney day boundaries, cancellation and incomplete coverage", () => {
  expect(
    visitRecord(
      {
        lead_id: null,
        appointment_date: day,
        status: "cancelled",
        outcome: null,
        disqualified_at: null,
      },
      "2026-12-17T14:00:00Z",
      Date.parse(today),
    ),
  ).toMatchObject({ booked: day, state: "excluded" });
  expect(missingDays(data("hair"), "")).toBe(1);
  expect(missingDays({ ...data("legal"), gaps: [day] }, today)).toBe(0);
});

test("a pre-marked future no-show is held out until the visit date", () => {
  const f = data("hair");
  f.appointments!.push(visit("1", "noshow", later));
  expect(results(f)).toMatchObject({
    missed: 1,
    upcoming: 5,
    markedLater: 1,
    rate: 4 / 5,
  });
});
