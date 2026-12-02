import { expect, test } from "bun:test";
import { makeNumbersReport } from "@/legal/lib/numbers";
import { buildAdStats, buildAllCities, withReportingCoverage } from "@/legal/components/numbers/model";
import { legalNumbersView } from "@/legal/components/numbers/hair-view";
import { legalHeadlineCounts } from "@/legal/lib/headline-counts";
import { buildHeadline } from "@/lib/headline-strip";
import type { ReportingData } from "@/legal/lib/reporting-data.server";
import type { SpendRow } from "@/legal/lib/numbers.types";

// November 2026: 30 enquiries, $3,125 of Meta spend, 2 bookings made in
// November, no consult attended yet (one on 20 Nov, one in December).
const now = new Date("2026-11-29T02:00:00Z");
const cities = ["Brisbane", "Sydney", "Townsville"];

function november(): { data: ReportingData; spend: SpendRow[] } {
  const leads = Array.from({ length: 30 }, (_, i) => ({
    id: `l${i}`,
    first_name: `Client${i}`,
    last_name: null,
    created_at: `2026-11-${String(2 + (i % 25)).padStart(2, "0")}T01:00:00Z`,
    city: cities[i % 3],
    ad_name: "Separation guide",
    campaign_name: `Family law ${cities[i % 3]}`,
    raw_payload: { ad_id: "ad1" },
    status: i < 2 ? "booked" : "new",
  }));
  const appointments = [
    // One past consultation with no outcome yet, one still to come.
    { id: "a0", lead_id: "l0", firm_id: "f1", client_name: "Client0", created_at: "2026-11-03T02:00:00Z", appointment_date: "2026-11-20", appointment_time: "10:00", status: "booked", outcome: null, booking_rep_id: "r1" },
    { id: "a1", lead_id: "l1", firm_id: "f1", client_name: "Client1", created_at: "2026-11-04T02:00:00Z", appointment_date: "2026-12-03", appointment_time: "11:00", status: "booked", outcome: null, booking_rep_id: "r1" },
  ];
  const calls = [
    { id: "c1", lead_id: "l0", rep_id: "r1", duration_seconds: 600, call_status: "completed", direction: "outbound", created_at: "2026-11-03T01:00:00Z", twilio_call_sid: "CA1" },
    { id: "c2", lead_id: "l1", rep_id: "r1", duration_seconds: 300, call_status: "completed", direction: "outbound", created_at: "2026-11-04T01:00:00Z", twilio_call_sid: "CA2" },
  ];
  const data = {
    leads,
    appointments,
    calls,
    firms: [{ id: "f1", firm_name: "Example Family Law", city: "Brisbane", is_active: true }],
    packs: [{ id: "p1", firm_id: "f1", status: "active", pack_size: 10, price_per_show: 1850, price_per_show_cents: 185000 }],
    reps: [{ id: "r1", name: "Rep One", role: "rep", is_active: true }],
    sessions: [],
  } as unknown as ReportingData;
  const spend: SpendRow[] = Array.from({ length: 25 }, (_, i) => ({
    id: `s${i}`,
    date: `2026-11-${String(1 + i).padStart(2, "0")}`,
    ad_id: "ad1",
    ad_name: "Separation guide",
    adset_name: null,
    campaign_name: `Family law ${cities[i % 3]}`,
    location: cities[i % 3],
    spend_aud: 125,
    impressions: 1000,
    clicks: 10,
    source: "meta",
  }));
  return { data, spend };
}

function report(excludePeter = false) {
  const { data, spend } = november();
  const r = makeNumbersReport(
    data,
    spend,
    [{ rep_id: "r1", hourly_rate: 30, booking_bonus: 50 }],
    { from: "2026-11-01", to: "2026-11-28", excludePeter },
    now,
  );
  return {
    ...r,
    coverageComplete: true,
    reportingRange: { from: "2026-11-01", to: "2026-11-28" },
    headlineCounts: legalHeadlineCounts(data.appointments, { from: "2026-11-01", to: "2026-11-29" }, now),
  };
}

test("the strip counts November's bookings made and appointments, and keeps the lead cohort for conversion", () => {
  const view = legalNumbersView(report(), "");
  const tiles = buildHeadline(view.headline!);
  const byKey = Object.fromEntries(tiles.map((t) => [t.key, t]));
  expect(byKey.bookings!.value).toBe("2");
  expect(byKey.shows!.value).toBe("0");
  // Shows are appointments dated in November: the 20 Nov consult already
  // happened with no outcome saved; the 3 Dec one belongs to December.
  expect(byKey.shows!.sub).toBe("1 awaiting outcome");
  expect(byKey.cpl!.value).toBe("$104");
  expect(byKey.cpl!.sub).toBe("$3,125 ÷ 30 leads");
  expect(byKey.conversion!.value).toBe("6.7%");
  expect(byKey.conversion!.sub).toBe("1 in 15 leads books");
});

test("adapter totals equal makeNumbersReport's own totals, city by city", () => {
  const r = report();
  const view = legalNumbersView(r, "");
  const sum = (k: "spend" | "leads" | "booked" | "showed" | "noshow" | "upcoming" | "needs_outcome") =>
    r.locations.reduce((s, l) => s + l[k], 0);
  expect(view.all.spend).toBe(sum("spend"));
  expect(view.all.leads).toBe(sum("leads"));
  expect(view.all.booked).toBe(sum("booked"));
  expect(view.all.showed).toBe(sum("showed"));
  expect(view.all.noshow).toBe(sum("noshow"));
  expect(view.all.upcoming).toBe(sum("upcoming"));
  expect(view.all.needsOutcome).toBe(sum("needs_outcome"));
  for (const loc of r.locations) {
    const c = view.cities.find((x) => x.key === loc.location)!;
    expect(c.leads).toBe(loc.leads);
    expect(c.spend).toBe(loc.spend);
    expect(c.booked).toBe(loc.booked);
  }
  // Labour and revenue come from the same report rows.
  const labour = r.labourByLocation.reduce((s, l) => s + l.hourly_cost + l.bonus_cost, 0);
  expect(view.all.labourCost).toBeCloseTo(labour);
  expect(view.all.revenue).toBe(r.revenueByLocation.reduce((s, x) => s + x.revenue, 0));
});

test("adapter matches what the old Legal page computed from the same report", () => {
  const r = report();
  const coverage = { spend: r.coverageComplete, labour: r.labourComplete, revenue: r.revenueComplete };
  const old = buildAllCities(r.locations, r.labourByLocation, r.revenueByLocation);
  const oldAll = withReportingCoverage(old.all, coverage);
  const view = legalNumbersView(r, "");
  expect(view.all).toEqual(oldAll);
  const oldAds = buildAdStats(r.ads, r.pipelines, r.coverageComplete).rows;
  expect(view.adRows.map(({ ad_key, ...rest }) => rest)).toEqual(oldAds);
  expect(view.adRows.every((a) => a.ad_key === a.reporting_key)).toBe(true);
});

test("a city filter narrows the detail, ads and drill rows but never the headline", () => {
  const r = report();
  const view = legalNumbersView(r, "Brisbane");
  expect(view.selectedCity).toBe("Brisbane");
  expect(view.scope.key).toBe("Brisbane");
  expect(view.scope.leads).toBe(10);
  expect(view.adRows.reduce((s, a) => s + a.leads, 0)).toBe(10);
  expect(view.outcomes.every((o) => o.location === "Brisbane")).toBe(true);
  expect(view.headline!.leads).toBe(30);
  // An unknown city falls back to every location.
  expect(legalNumbersView(r, "Perth").selectedCity).toBe("");
});

test("incomplete Meta coverage withholds costs but keeps the counts", () => {
  const r = { ...report(), coverageComplete: false };
  const view = legalNumbersView(r, "");
  expect(view.all.leads).toBe(30);
  expect(view.all.spendVerified).toBe(false);
  expect(view.all.costPerLead).toBeNull();
  expect(view.all.adCostPerShow).toBeNull();
  expect(buildHeadline(view.headline!).find((t) => t.key === "cpl")!.value).toBe("—");
  expect(view.adRows.every((a) => a.verdict.key === "pending" || a.unattributed)).toBe(true);
});
