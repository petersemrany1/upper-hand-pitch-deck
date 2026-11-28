import { describe, expect, test } from "bun:test";
import type { AdPerformanceRow } from "@/legal/lib/numbers.types";
import {
  buildAdStats,
  buildAllCities,
  buildCityStats,
  expectedShows,
  judgeAd,
  labourSentence,
  mostlyUncalled,
  pipelineOf,
  pipelineSentence,
  stageOf,
  sumCityStats,
} from "@/legal/components/numbers/model";

const ad = (o: Partial<AdPerformanceRow> & { ad_name: string }): AdPerformanceRow => ({
  location: null,
  spend: 0,
  impressions: 0,
  clicks: 0,
  leads: 0,
  booked: 0,
  showed: 0,
  noshow: 0,
  upcoming: 0,
  needs_outcome: 0,
  disqualified: 0,
  unattributed: false,
  name_collision: false,
  ...o,
});

describe("buildCityStats", () => {
  test("cost per lead, booking rate and cost per showed", () => {
    const c = buildCityStats(
      "Byron Bay",
      {
        location: "Byron Bay",
        spend: 3000,
        leads: 30,
        booked: 6,
        showed: 4,
        noshow: 2,
        upcoming: 0,
        needs_outcome: 0,
        disqualified: 0,
      },
      {
        key: "Byron Bay",
        hours: 10,
        hourly_cost: 400,
        bonus_cost: 100,
        hours_missing_rate: 0,
        hours_fallback: 0,
        bookings: 6,
        bonus_missing_rate: 0,
      },
      { key: "Byron Bay", shows: 4, revenue: 3200 },
    );
    expect(c.costPerLead).toBe(100);
    expect(c.bookRate).toBeCloseTo(0.2);
    expect(c.costPerBooked).toBe(500);
    expect(c.adCostPerShow).toBe(750);
    expect(c.showRate).toBeCloseTo(4 / 6);
    expect(c.labourCost).toBe(500);
    expect(c.totalCost).toBe(3500);
    expect(c.trueCostPerShow).toBe(875);
    expect(c.labourPerShow).toBe(125);
    expect(c.marketingShare).toBeCloseTo(3000 / 3500);
    expect(c.hoursPerBooking).toBeCloseTo(10 / 6);
    expect(c.leadsPerBooking).toBe(5);
    expect(c.profit).toBe(-300);
  });

  test("a booking counts as a show until it is marked no-show", () => {
    // 6 booked: 2 turned up, 1 no-show, 2 still to come, 1 past with no outcome saved.
    const c = buildCityStats(
      "Melbourne",
      {
        location: "Melbourne",
        spend: 1000,
        leads: 20,
        booked: 6,
        showed: 2,
        noshow: 1,
        upcoming: 2,
        needs_outcome: 1,
        disqualified: 0,
      },
      {
        key: "Melbourne",
        hours: 10,
        hourly_cost: 400,
        bonus_cost: 100,
        hours_missing_rate: 0,
        hours_fallback: 0,
        bookings: 6,
        bonus_missing_rate: 0,
      },
      null,
    );
    expect(expectedShows({ showed: 2, upcoming: 2, needs_outcome: 1 })).toBe(5);
    expect(c.shows).toBe(5);
    expect(c.showed).toBe(2);
    expect(c.adCostPerShow).toBe(200);
    expect(c.labourPerShow).toBe(100);
    expect(c.trueCostPerShow).toBe(300);
    // the show rate still reads only appointments with an outcome
    expect(c.showRate).toBeCloseTo(2 / 3);
    // marking one of the upcoming consults a no-show takes it out
    const later = buildCityStats(
      "Melbourne",
      {
        location: "Melbourne",
        spend: 1000,
        leads: 20,
        booked: 6,
        showed: 2,
        noshow: 2,
        upcoming: 1,
        needs_outcome: 1,
        disqualified: 0,
      },
      null,
      null,
    );
    expect(later.shows).toBe(4);
    expect(later.adCostPerShow).toBe(250);
  });

  test("no hours means no labour-based figures", () => {
    const c = buildCityStats(
      "Perth",
      {
        location: "Perth",
        spend: 500,
        leads: 5,
        booked: 1,
        showed: 1,
        noshow: 0,
        upcoming: 0,
        needs_outcome: 0,
        disqualified: 0,
      },
      null,
      null,
    );
    expect(c.hoursOk).toBe(false);
    expect(c.trueCostPerShow).toBeNull();
    expect(c.labourPerShow).toBeNull();
    expect(c.adCostPerShow).toBe(500);
  });

  test("zero divisors give null, not Infinity", () => {
    const c = buildCityStats(
      "X",
      {
        location: "X",
        spend: 100,
        leads: 0,
        booked: 0,
        showed: 0,
        noshow: 0,
        upcoming: 0,
        needs_outcome: 0,
        disqualified: 0,
      },
      null,
      null,
    );
    expect(c.costPerLead).toBeNull();
    expect(c.adCostPerShow).toBeNull();
    expect(c.bookRate).toBeNull();
  });
});

describe("buildAllCities", () => {
  test("unions cities from spend, labour and revenue and keeps unallocated labour in the total only", () => {
    const { cities, all, unallocated, website } = buildAllCities(
      [
        {
          location: "Melbourne",
          spend: 1000,
          leads: 10,
          booked: 2,
          showed: 1,
          noshow: 0,
          upcoming: 0,
          needs_outcome: 0,
          disqualified: 0,
        },
      ],
      [
        {
          key: "melbourne",
          hours: 5,
          hourly_cost: 200,
          bonus_cost: 0,
          hours_missing_rate: 0,
          hours_fallback: 0,
          bookings: 2,
          bonus_missing_rate: 0,
        },
        {
          key: "(unallocated)",
          hours: 2,
          hourly_cost: 80,
          bonus_cost: 0,
          hours_missing_rate: 0,
          hours_fallback: 0,
          bookings: 0,
          bonus_missing_rate: 0,
        },
        {
          key: "Website",
          hours: 1,
          hourly_cost: 35,
          bonus_cost: 50,
          hours_missing_rate: 0,
          hours_fallback: 0,
          bookings: 1,
          bonus_missing_rate: 0,
        },
      ],
      [{ key: "Sydney", shows: 1, revenue: 800 }],
    );
    // the website bucket is not a city, but its labour is in the total
    expect(cities.map((c) => c.key)).toEqual(["Melbourne", "Sydney"]);
    expect(cities[0].labourCost).toBe(200);
    expect(unallocated?.hourly_cost).toBe(80);
    expect(website?.bonusCost).toBe(50);
    expect(all.labourCost).toBe(365);
    expect(all.revenue).toBe(800);
    expect(all.spend).toBe(1000);
  });

  test("a Website location row (leads and spend no city claims) counts in All cities, not as a city", () => {
    const { cities, all, website } = buildAllCities(
      [
        {
          location: "Melbourne",
          spend: 1000,
          leads: 10,
          booked: 2,
          showed: 1,
          noshow: 0,
          upcoming: 1,
          needs_outcome: 0,
          disqualified: 0,
        },
        {
          location: "Website",
          spend: 50,
          leads: 5,
          booked: 1,
          showed: 0,
          noshow: 0,
          upcoming: 1,
          needs_outcome: 0,
          disqualified: 0,
        },
      ],
      [
        {
          key: "Website",
          hours: 2,
          hourly_cost: 70,
          bonus_cost: 50,
          hours_missing_rate: 0,
          hours_fallback: 0,
          bookings: 1,
          bonus_missing_rate: 0,
        },
      ],
      [],
    );
    expect(cities.map((c) => c.key)).toEqual(["Melbourne"]);
    expect(website?.leads).toBe(5);
    expect(all.leads).toBe(15);
    expect(all.spend).toBe(1050);
    expect(all.shows).toBe(3);
    expect(all.labourCost).toBe(120);
    expect(all.trueCostPerShow).toBe(390);
  });

  test("sumCityStats of nothing is an empty row", () => {
    const s = sumCityStats("Nowhere", []);
    expect(s.spend).toBe(0);
    expect(s.costPerLead).toBeNull();
  });
});

describe("judgeAd", () => {
  test("verdicts against the average cost per showed", () => {
    expect(judgeAd(ad({ ad_name: "a", spend: 300, showed: 5 }), 100).label).toBe("Winning");
    expect(judgeAd(ad({ ad_name: "b", spend: 500, showed: 5 }), 100).label).toBe("Average");
    expect(judgeAd(ad({ ad_name: "c", spend: 700, showed: 5 }), 100).label).toBe("Poor");
  });
  test("too early under 3 shows, unless it has burned 10+ leads with no booking", () => {
    expect(judgeAd(ad({ ad_name: "d", spend: 100, leads: 4, showed: 1 }), 100).label).toBe(
      "Too early",
    );
    // upcoming bookings count as shows, so this one can be judged
    expect(
      judgeAd(ad({ ad_name: "d2", spend: 240, leads: 10, booked: 3, showed: 1, upcoming: 2 }), 100)
        .label,
    ).toBe("Winning");
    expect(
      judgeAd(ad({ ad_name: "e", spend: 900, leads: 12, booked: 0, showed: 0 }), 100).label,
    ).toBe("Not booking");
  });
  test("unattributed rows are never judged", () => {
    expect(
      judgeAd(ad({ ad_name: "f", unattributed: true, leads: 50, showed: 10 }), 100).label,
    ).toBe("Website");
  });
});

describe("calling pipeline", () => {
  test("a lead's stage comes from the status the rep set, with calls as the tiebreak for new leads", () => {
    expect(stageOf({ status: "new", calls: 0, booked: false })).toBe("toCall");
    expect(stageOf({ status: null, calls: 0, booked: false })).toBe("toCall");
    expect(stageOf({ status: "new", calls: 2, booked: false })).toBe("chasing");
    expect(stageOf({ status: "no_answer", calls: 3, booked: false })).toBe("chasing");
    expect(stageOf({ status: "callback_scheduled", calls: 1, booked: false })).toBe("chasing");
    expect(stageOf({ status: "had_convo_no_sale", calls: 1, booked: false })).toBe("spoke");
    expect(stageOf({ status: "not_interested", calls: 1, booked: false })).toBe("spoke");
    expect(stageOf({ status: "booked_deposit_paid", calls: 1, booked: false })).toBe("spoke");
    // an appointment in the diary wins over a stale status
    expect(stageOf({ status: "no_answer", calls: 1, booked: true })).toBe("booked");
  });

  test("counts and the one-line sentence", () => {
    const p = pipelineOf([
      { status: "new", calls: 0, booked: false },
      { status: "new", calls: 0, booked: false },
      { status: "no_answer", calls: 2, booked: false },
      { status: "not_interested", calls: 1, booked: false },
      { status: "booked_deposit_paid", calls: 1, booked: true },
    ]);
    expect(p).toEqual({ total: 5, toCall: 2, chasing: 1, spoke: 1, booked: 1 });
    expect(pipelineSentence(p)).toBe(
      "5 leads · 2 still to call · 1 no answer yet · 1 spoke, no booking · 1 booked",
    );
    expect(mostlyUncalled(p)).toBe(false);
    expect(mostlyUncalled({ total: 13, toCall: 9, chasing: 4, spoke: 0, booked: 0 })).toBe(true);
    expect(mostlyUncalled(null)).toBe(false);
  });

  test("an ad with no bookings is 'not called yet' when most leads are still to call, 'not booking' once they were called", () => {
    const a = ad({ ad_name: "natural angle", spend: 199, leads: 13, booked: 0 });
    expect(judgeAd(a, 100, { total: 13, toCall: 9, chasing: 4, spoke: 0, booked: 0 }).label).toBe(
      "Not called yet",
    );
    expect(judgeAd(a, 100, { total: 13, toCall: 2, chasing: 8, spoke: 3, booked: 0 }).label).toBe(
      "Not booking",
    );
    expect(judgeAd(a, 100).label).toBe("Not booking");
    const { rows } = buildAdStats([a], {
      "natural angle": { total: 13, toCall: 9, chasing: 4, spoke: 0, booked: 0 },
    });
    expect(rows[0].verdict.label).toBe("Not called yet");
    expect(rows[0].pipeline?.toCall).toBe(9);
  });
});

describe("buildAdStats", () => {
  test("average excludes unattributed rows", () => {
    const { avgCostPerShow, rows } = buildAdStats([
      ad({ ad_name: "a", spend: 1000, showed: 5 }),
      ad({ ad_name: "b", spend: 1000, showed: 5 }),
      ad({ ad_name: "z", unattributed: true, showed: 100 }),
    ]);
    expect(avgCostPerShow).toBe(200);
    expect(rows.find((r) => r.ad_name === "z")?.adCostPerShow).toBeNull();
  });
});

import { compareToAvg, diagnoseCity, oneIn } from "@/legal/components/numbers/model";

const fmt = {
  money: (n: number) => `$${Math.round(n)}`,
  pct: (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`),
  oneDp: (n: number | null) => (n === null ? "—" : n.toFixed(1)),
};

const city = (
  o: Partial<
    Parameters<typeof buildCityStats>[1] & {
      hours: number;
      hourly_cost: number;
      bonus_cost: number;
      revenue: number;
    }
  > & { key: string },
) =>
  buildCityStats(
    o.key,
    {
      location: o.key,
      spend: o.spend ?? 0,
      leads: o.leads ?? 0,
      booked: o.booked ?? 0,
      showed: o.showed ?? 0,
      noshow: o.noshow ?? 0,
      upcoming: 0,
      needs_outcome: 0,
      disqualified: 0,
    },
    {
      key: o.key,
      hours: o.hours ?? 0,
      hourly_cost: o.hourly_cost ?? 0,
      bonus_cost: o.bonus_cost ?? 0,
      hours_missing_rate: 0,
      hours_fallback: 0,
      bookings: o.booked ?? 0,
      bonus_missing_rate: 0,
    },
    { key: o.key, shows: o.showed ?? 0, revenue: o.revenue ?? 0 },
  );

describe("compareToAvg", () => {
  test("lower-is-better costs", () => {
    expect(compareToAvg(30, 10, true)).toMatchObject({ tone: "red", label: "3.0× avg" });
    expect(compareToAvg(13, 10, true)).toMatchObject({ tone: "amber", label: "+30% vs avg" });
    expect(compareToAvg(10.2, 10, true)).toMatchObject({ tone: "grey", label: "on par" });
    expect(compareToAvg(7, 10, true)).toMatchObject({ tone: "green", label: "−30% vs avg" });
  });
  test("higher-is-better rates flip the tone", () => {
    expect(compareToAvg(0.1, 0.2, false).tone).toBe("red");
    expect(compareToAvg(0.3, 0.2, false).tone).toBe("green");
  });
  test("missing average gives no chip", () => {
    expect(compareToAvg(5, null, true).ratio).toBeNull();
    expect(compareToAvg(5, 0, true).label).toBe("—");
  });
});

describe("diagnoseCity", () => {
  // Average: $10/lead, 25% book, 2 h/booking, 80% show.
  const avg = city({
    key: "avg",
    spend: 1000,
    leads: 100,
    booked: 25,
    showed: 16,
    noshow: 4,
    hours: 50,
    hourly_cost: 2000,
  });

  test("expensive leads but normal conversion → marketing", () => {
    const d = diagnoseCity(
      city({
        key: "Byron Bay",
        spend: 600,
        leads: 20,
        booked: 5,
        showed: 4,
        noshow: 1,
        hours: 10,
        hourly_cost: 400,
      }),
      avg,
      fmt,
    );
    expect(d.key).toBe("marketing");
    expect(d.headline).toBe("Byron Bay is struggling with marketing");
    expect(d.signals.find((s) => s.key === "marketing")?.bad).toBe(true);
    expect(d.signals.find((s) => s.key === "labour")?.bad).toBe(false);
  });

  test("leads 15% dearer than average is already a marketing problem", () => {
    const d = diagnoseCity(
      city({
        key: "Gold Coast",
        spend: 230,
        leads: 20,
        booked: 5,
        showed: 4,
        noshow: 1,
        hours: 10,
        hourly_cost: 400,
      }),
      avg,
      fmt,
    );
    expect(d.key).toBe("marketing");
    expect(d.signals.find((s) => s.key === "marketing")?.tone).toBe("amber");
  });

  test("cheap leads that take many hours per booking → labour", () => {
    const d = diagnoseCity(
      city({
        key: "Perth",
        spend: 200,
        leads: 20,
        booked: 2,
        showed: 2,
        noshow: 0,
        hours: 12,
        hourly_cost: 480,
      }),
      avg,
      fmt,
    );
    expect(d.key).toBe("labour");
    expect(d.short).toBe("Labour");
  });

  test("books fine but people don't turn up → no-shows", () => {
    const d = diagnoseCity(
      city({
        key: "Sydney",
        spend: 200,
        leads: 20,
        booked: 5,
        showed: 2,
        noshow: 3,
        hours: 10,
        hourly_cost: 400,
      }),
      avg,
      fmt,
    );
    expect(d.key).toBe("shows");
    expect(d.headline).toBe("Sydney is losing people to no-shows");
  });

  test("everything near average → on track", () => {
    const d = diagnoseCity(
      city({
        key: "Melbourne",
        spend: 500,
        leads: 50,
        booked: 12,
        showed: 8,
        noshow: 2,
        hours: 24,
        hourly_cost: 960,
      }),
      avg,
      fmt,
    );
    expect(d.key).toBe("healthy");
  });

  test("two problems → mixed", () => {
    const d = diagnoseCity(
      city({
        key: "Hobart",
        spend: 600,
        leads: 20,
        booked: 2,
        showed: 2,
        noshow: 0,
        hours: 12,
        hourly_cost: 480,
      }),
      avg,
      fmt,
    );
    expect(d.key).toBe("mixed");
    expect(d.headline).toBe("Hobart is struggling with marketing and labour");
  });

  test("under 10 leads is too early", () => {
    expect(
      diagnoseCity(city({ key: "Darwin", spend: 100, leads: 4, booked: 1 }), avg, fmt).key,
    ).toBe("early");
  });

  test("spend with no leads at all is a marketing problem, not too early", () => {
    expect(diagnoseCity(city({ key: "Cairns", spend: 300, leads: 0 }), avg, fmt).key).toBe(
      "marketing",
    );
  });
});

test("oneIn", () => {
  expect(oneIn(0.25)).toBe("1 in 4.0");
  expect(oneIn(0.05)).toBe("1 in 20");
  expect(oneIn(null)).toBe("—");
});

describe("labourSentence", () => {
  const fmt = { oneDp: (n: number | null) => (n === null ? "—" : n.toFixed(1)) };
  const loc = (location: string, spend: number, leads: number, booked: number) => ({
    location,
    spend,
    leads,
    booked,
    showed: booked,
    noshow: 0,
    upcoming: 0,
    needs_outcome: 0,
    disqualified: 0,
  });
  const lab = (key: string, hours: number, bookings: number) => ({
    key,
    hours,
    hourly_cost: hours * 40,
    bonus_cost: 0,
    hours_missing_rate: 0,
    hours_fallback: 0,
    bookings,
    bonus_missing_rate: 0,
  });
  // Average: $20 a lead, 2.5 hours a booking.
  const avg = buildCityStats("all", loc("all", 2000, 100, 10), lab("all", 25, 10), null);

  test("hard to convert when rep hours per booking are well over average", () => {
    const melb = buildCityStats(
      "Melbourne",
      loc("Melbourne", 1250, 50, 2),
      lab("Melbourne", 24, 2),
      null,
    );
    const r = labourSentence(melb, avg, "Melbourne", false, fmt);
    expect(r?.headline).toBe("Melbourne is hard to convert.");
    expect(r?.tone).toBe("red");
    expect(r?.detail).toContain("12.0 hours of rep time per booking, average is 2.5.");
    expect(r?.detail).toContain("Both the ads and the calling cost more than average.");
  });

  test("easy to convert, with the cost in the ads", () => {
    const byron = buildCityStats(
      "Byron Bay",
      loc("Byron Bay", 1500, 60, 7),
      lab("Byron Bay", 12.6, 7),
      null,
    );
    const r = labourSentence(byron, avg, "Byron Bay", false, fmt);
    expect(r?.headline).toBe("Byron Bay is easy to convert.");
    expect(r?.tone).toBe("green");
    expect(r?.detail).toContain("The cost is in the ads.");
  });

  test("about average when neither side is out of line", () => {
    const perth = buildCityStats("Perth", loc("Perth", 1000, 50, 5), lab("Perth", 12.5, 5), null);
    const r = labourSentence(perth, avg, "Perth", false, fmt);
    expect(r?.headline).toBe("Perth converts about average.");
    expect(r?.detail).toContain("Both sides are at or under average.");
  });

  test("plenty of leads and no bookings is a red flag; few leads is too early", () => {
    const dead = buildCityStats("Sydney", loc("Sydney", 500, 20, 0), lab("Sydney", 5, 0), null);
    expect(labourSentence(dead, avg, "Sydney", false, fmt)?.headline).toBe(
      "Sydney isn't converting.",
    );
    const young = buildCityStats("Sydney", loc("Sydney", 50, 3, 0), lab("Sydney", 1, 0), null);
    expect(labourSentence(young, avg, "Sydney", false, fmt)?.tone).toBe("grey");
  });

  test("no hours means no sentence; all-cities view has no comparison", () => {
    const noHours = buildCityStats("Perth", loc("Perth", 1000, 50, 5), null, null);
    expect(labourSentence(noHours, avg, "Perth", false, fmt)).toBeNull();
    const all = labourSentence(avg, avg, "All cities", true, fmt);
    expect(all?.headline).toBe("Across all cities:");
    expect(all?.detail).toBe("2.5 hours of rep time per booking.");
  });
});
