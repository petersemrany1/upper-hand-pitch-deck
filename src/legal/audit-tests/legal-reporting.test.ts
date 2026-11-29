import { expect, test } from "bun:test";
import { makeDashboardReport, bookingOwner } from "@/legal/lib/reporting";
import { makeNumbersReport } from "@/legal/lib/numbers";
import { buildAllCities } from "@/legal/components/numbers/model";
import type { ReportingData } from "@/legal/lib/reporting-data.server";
import type { SpendRow } from "@/legal/lib/numbers.types";
const now = new Date("2026-10-29T02:00:00Z");
function fixture(): ReportingData {
  return {
    leads: [
      {
        id: "l1",
        first_name: "Alice",
        last_name: "Demont",
        created_at: "2026-10-25T23:00:00Z",
        city: "Sydney",
        ad_name: "Divorce",
        campaign_name: "Sydney clients",
        raw_payload: { ad_id: "ad1" },
        rep_id: "r1",
        deposit_paid_at: "2026-10-26T01:00:00Z",
        phone: "0400000001",
      },
      {
        id: "l2",
        first_name: "Bob",
        created_at: "2026-10-25T23:00:00Z",
        city: null,
        ad_name: null,
        raw_payload: null,
      },
    ],
    appointments: [
      {
        id: "a1",
        lead_id: "l1",
        firm_id: "f1",
        client_name: "Alice Demont",
        client_phone: "+61400000001",
        created_at: "2026-10-26T02:00:00Z",
        appointment_date: "2026-10-27",
        appointment_time: "09:00",
        status: "booked",
        outcome: "show",
        booking_rep_id: "r1",
        offer_pack_id: "p1",
      },
      {
        id: "old",
        lead_id: "l1",
        firm_id: "f1",
        client_name: "Alice Demont",
        created_at: "2026-10-26T01:30:00Z",
        appointment_date: "2026-10-26",
        status: "cancelled",
        booking_rep_id: "r1",
      },
    ],
    calls: [
      {
        id: "c1",
        lead_id: "l1",
        rep_id: "r1",
        duration_seconds: 120,
        call_status: "completed",
        direction: "outbound",
        created_at: "2026-10-26T00:00:00Z",
        twilio_call_sid: "CA1",
      },
      {
        id: "duplicate",
        lead_id: "l1",
        rep_id: "r1",
        duration_seconds: 120,
        call_status: "completed",
        direction: "outbound",
        created_at: "2026-10-26T00:00:00Z",
        twilio_call_sid: "CA1",
      },
      {
        id: "later",
        lead_id: "l1",
        rep_id: "r2",
        duration_seconds: 60,
        call_status: "completed",
        direction: "outbound",
        created_at: "2026-10-28T00:00:00Z",
        twilio_call_sid: "CA2",
      },
    ],
    firms: [{ id: "f1", firm_name: "Example Legal", city: "Sydney", is_active: true }],
    packs: [
      {
        id: "p1",
        firm_id: "f1",
        status: "active",
        pack_size: 10,
        price_per_show: 200,
        price_per_show_cents: 20000,
      },
    ],
    reps: [
      { id: "r1", name: "Rep One", role: "rep", is_active: true },
      { id: "r2", name: "Rep Two", role: "rep", is_active: true },
    ],
    sessions: [
      {
        id: "s1",
        rep_id: "r1",
        started_at: "2026-10-25T23:00:00Z",
        ended_at: "2026-10-26T01:00:00Z",
      },
      {
        id: "s2",
        rep_id: "r1",
        started_at: "2026-10-26T00:00:00Z",
        ended_at: "2026-10-26T02:00:00Z",
      },
    ],
  } as unknown as ReportingData;
}
const spend = [
  {
    id: "sp1",
    date: "2026-10-26",
    ad_id: "ad1",
    ad_name: "Divorce",
    campaign_name: "Sydney clients",
    location: "Sydney",
    spend_aud: 30,
    impressions: 1000,
    clicks: 10,
    source: "meta",
  },
] as SpendRow[];
const rates = [{ rep_id: "r1", hourly_rate: 20, booking_bonus: 50 }];
test("booking ownership never follows a later caller or today’s lead assignment", () => {
  const d = fixture(),
    a = d.appointments[0]!;
  expect(bookingOwner({ ...a, booking_rep_id: null }, d.calls)).toBe("r1");
  expect(bookingOwner({ ...a, booking_rep_id: "r2" }, d.calls)).toBe("r2");
});
test("dashboard counts booking events while the funnel counts each enquiry once", () => {
  const d = fixture();
  const dashboard = makeDashboardReport(
    d,
    { period: "month" },
    { isAdmin: true, repId: "r1" },
    now,
  );
  expect(dashboard.total).toBe(2);
  expect(dashboard.conversion?.connectedPeople).toBe(1);
  expect(dashboard.conversion?.bookedPeople).toBe(1);
  expect(dashboard.conversionTotals.convos).toBe(1);
  const report = makeNumbersReport(d, spend, rates, { from: "2026-10-01" }, now);
  expect(report.ads.reduce((n, a) => n + a.booked, 0)).toBe(1);
  expect(report.ads.reduce((n, a) => n + a.leads, 0)).toBe(2);
});
test("a rep dashboard cannot expose another rep’s bookings or activity", () => {
  const d = fixture();
  const report = makeDashboardReport(
    d,
    { period: "all", repId: "r1" },
    { isAdmin: false, repId: "r2" },
    now,
  );
  expect(report.total).toBe(0);
  expect(report.reps.every((r) => r.id === "r2")).toBe(true);
  expect(report.capacity).toBeNull();
  expect(report.conversion?.repId).toBe("r2");
});
test("login sessions are excluded and duplicate calls do not distort calculated wages", () => {
  const report = makeNumbersReport(fixture(), spend, rates, { from: "2026-10-01" }, now);
  const { all } = buildAllCities(
    report.locations,
    report.labourByLocation,
    report.revenueByLocation,
  );
  expect(all.hours).toBe(0.16);
  expect(all.hourlyCost).toBe(1.6);
  expect(all.bonusCost).toBe(100);
  expect(all.revenue).toBe(200);
  expect(all.spend).toBe(30);
  expect(all.leads).toBe(2);
  expect(all.showed).toBe(1);
  expect(all.profit).toBeCloseTo(68.4);
});
test("unknown rates are incomplete, never assumed unpaid", () => {
  const d = fixture();
  d.sessions[0]!.ended_at = null;
  const report = makeNumbersReport(d, spend, [], {}, now);
  expect(report.labourComplete).toBe(false);

  expect(report.labourByLocation.some((l) => l.hours_missing_rate > 0)).toBe(true);
});
test("reused creative IDs in one campaign combine without inventing per-ID attribution", () => {
  const d = fixture();
  d.leads[0]!.raw_payload = {};
  const report = makeNumbersReport(
    d,
    [...spend, { ...spend[0]!, id: "sp2", ad_id: "ad2", spend_aud: 20 }],
    rates,
    {},
    now,
  );
  expect(report.ads.filter((a) => a.spend > 0)).toHaveLength(1);
  expect(report.ads.find((a) => a.ad_name === "Divorce")?.leads).toBe(1);
  expect(report.ads.find((a) => a.ad_name === "Divorce")?.unattributed).toBe(false);
  expect(report.ads.reduce((n, a) => n + a.spend, 0)).toBe(50);
  expect(report.warnings.some((w) => w.includes("reused"))).toBe(false);
});
test("a known name across campaigns is sufficient for creative-level attribution", () => {
  const d = fixture();
  d.leads[0]!.raw_payload = {};
  d.leads[0]!.campaign_name = null;
  const report = makeNumbersReport(
    d,
    [
      ...spend,
      {
        ...spend[0]!,
        id: "sp2",
        ad_id: "ad2",
        campaign_name: "Townsville clients",
        spend_aud: 20,
      },
    ],
    rates,
    {},
    now,
  );
  expect(report.ads.filter((a) => a.spend > 0)).toHaveLength(1);
  expect(report.ads.find((a) => a.ad_name === "Divorce" && a.leads > 0)?.unattributed).toBe(false);
});
test("untracked enquiries retain separate recorded cities in the ad table", () => {
  const d = fixture();
  d.leads = d.leads.map((l, i) => ({
    ...l,
    ad_name: null,
    raw_payload: {},
    campaign_name: null,
    city: i === 0 ? "Sydney" : "Townsville",
  }));
  const r = makeNumbersReport(d, [], rates, {}, now);
  expect(r.ads.map((a) => [a.location, a.leads]).sort()).toEqual([
    ["Sydney", 1],
    ["Townsville", 1],
  ]);
});
test("no-shows and unresolved consultations do not become confirmed attendance", () => {
  const d = fixture();
  d.appointments[0]!.outcome = null;
  let report = makeNumbersReport(d, spend, rates, {}, now);
  expect(report.ads[0]!.showed).toBe(0);
  expect(report.ads[0]!.needs_outcome).toBe(1);
  expect(report.revenueByLocation).toHaveLength(0);
  d.appointments[0]!.outcome = "noshow";
  report = makeNumbersReport(d, spend, rates, {}, now);
  expect(report.ads[0]!.noshow).toBe(1);
  expect(report.ads[0]!.needs_outcome).toBe(0);
});
test("same ad name in different campaigns matches the recorded campaign", () => {
  const d = fixture();
  d.leads[0]!.raw_payload = {};
  const report = makeNumbersReport(
    d,
    [
      ...spend,
      {
        ...spend[0]!,
        id: "sp2",
        ad_id: "ad2",
        campaign_name: "Townsville clients",
        location: "Townsville",
        spend_aud: 20,
      },
    ],
    rates,
    {},
    now,
  );
  expect(report.ads.find((a) => a.ad_name === "Divorce")).toMatchObject({
    spend: 50,
    leads: 1,
  });
  expect(
    report.adLocations.find((a) => a.location === "Sydney" && a.ad_name === "Divorce")?.leads,
  ).toBe(1);
  expect(
    report.adLocations.find((a) => a.location === "Townsville" && a.ad_name === "Divorce")?.leads,
  ).toBe(0);
  expect(report.warnings.some((w) => w.includes("reused"))).toBe(false);
});
test("date boundaries follow Sydney enquiry dates including the full final day", () => {
  const d = fixture();
  const report = makeNumbersReport(d, spend, rates, { from: "2026-10-26", to: "2026-10-26" }, now);
  expect(report.ads.reduce((n, a) => n + a.leads, 0)).toBe(2);
  const earlier = makeNumbersReport(d, spend, rates, { to: "2026-10-25" }, now);
  expect(earlier.ads).toHaveLength(0);
});

test("exclude Peter matches the legal admin name and removes his hours and bonuses", () => {
  const d = fixture();
  d.reps[0]!.name = "Peter";
  const report = makeNumbersReport(d, spend, rates, { excludePeter: true }, now);
  expect(report.peterExcluded).toBe(true);
  expect(report.repDays.every((d) => d.rep_id !== "r1")).toBe(true);
  expect(report.labourByLocation.reduce((s, r) => s + r.bookings, 0)).toBe(0);
});
test("client calls with unknown reps suppress incomplete labour totals", () => {
  const d = fixture();
  d.calls[0]!.rep_id = null;
  const report = makeNumbersReport(d, spend, rates, {}, now);
  expect(report.labourComplete).toBe(false);
  expect(report.warnings.some((w) => w.includes("no rep recorded"))).toBe(true);
});
test("pending activity cannot claim a historical booking", () => {
  const d = fixture();
  d.calls[0]!.call_status = "pending";
  d.calls[1]!.call_status = "pending";
  expect(bookingOwner({ ...d.appointments[0]!, booking_rep_id: null }, d.calls)).toBeNull();
});

test("unknown booking owners are distinguished from missing pay rates", () => {
  const d = fixture();
  d.calls = [];
  d.appointments = [{ ...d.appointments[0]!, booking_rep_id: null }];
  const report = makeNumbersReport(d, spend, rates, {}, now);
  expect(report.labourComplete).toBe(false);
  expect(report.warnings.some((w) => w.includes("1 booking has no confirmed rep owner"))).toBe(
    true,
  );
  expect(report.warnings.some((w) => w.includes("rates are missing"))).toBe(false);
});
test("a booking bonus is filed under the enquiry's campaign city, like its call hours", () => {
  const d = fixture();
  // A Sydney-campaign enquiry from someone who lives in Brisbane.
  d.leads[0]!.city = "Brisbane";
  const report = makeNumbersReport(d, spend, rates, { from: "2026-10-01" }, now);
  const sydney = report.labourByLocation.find((l) => l.key === "Sydney");
  expect(report.labourByLocation.some((l) => l.key === "Brisbane")).toBe(false);
  expect(sydney?.bookings).toBe(2);
  expect(sydney?.bonus_cost).toBe(100);
  expect(report.locations.find((l) => l.location === "Sydney")?.booked).toBe(1);
});
