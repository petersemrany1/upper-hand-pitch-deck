import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages as pages } from "@/legal/lib/collect-pages";
import { repCallDays, type LabourCall } from "@/legal/lib/rep-labour";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import { isExampleBooking as legalTest } from "@/legal/lib/booking-performance";
import { isExampleBooking as hairTest } from "./booking-performance";
import { cityMarketing } from "./city-marketing";
import { cityPeriods } from "./city-periods";
import { repNames } from "./sales-director/evidence";
import { addDays, sydneyMidnight } from "./reporting-period";
import { loadFeed } from "./ad-doctor/feeds.server";
import { dayOf } from "./ad-doctor/evidence";
import { hairCitySpend } from "./ad-doctor/meta.server";
import {
  activeCall,
  cityReport,
  reportSummary,
  reps,
  leadPlaces,
  other,
  type Report,
  type Area,
  type Day,
  type Rep,
  type Basis,
  type PayPeriod,
} from "./city-costs";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import type { Feed } from "./ad-doctor/engine";

const ledger = db as unknown as SupabaseClient;
type Team = Map<string, Rep>;
function team(rows: { id: string; name: string | null }[]): Team {
  const byId: Team = new Map();
  for (const rep of reps) {
    const matches = rows.filter(
      (r) => r.name?.trim().toLowerCase() === repNames[rep].toLowerCase(),
    );
    if (matches.length !== 1)
      throw Error("Check the sales team configuration.");
    byId.set(matches[0].id, rep);
  }
  return byId;
}
async function readTeam(biz: Area) {
  const { data, error } = await db
    .from(biz === "hair" ? "sales_reps" : "legal_sales_reps")
    .select("id,name")
    .in(
      "name",
      reps.map((r) => repNames[r]),
    );
  if (error || !data) throw Error("Rep information unavailable");
  return team(data);
}
async function callPageRange(
  biz: Area,
  team: Team,
  start: string,
  until: string,
) {
  const ids = [...team.keys()];
  const rows =
    biz === "hair"
      ? await pages(
          (a, b) =>
            db
              .from("call_records")
              .select(
                "id,lead_id,created_at:called_at,rep_id,direction,duration_seconds:duration,call_status:status,twilio_call_sid",
              )
              .in("rep_id", ids)
              .gte("called_at", start)
              .lt("called_at", until)
              .order("id")
              .range(a, b),
          1000,
        )
      : await pages(
          (a, b) =>
            db
              .from("legal_call_records")
              .select(
                "id,lead_id,created_at,rep_id,direction,duration_seconds,call_status,twilio_call_sid",
              )
              .in("rep_id", ids)
              .gte("created_at", start)
              .lt("created_at", until)
              .or("direction.in.(inbound,outbound),direction.is.null")
              .order("id")
              .range(a, b),
          1000,
        );
  return rows.filter(activeCall).map((c) => ({
    ...c,
    id: biz + ":" + c.id,
    rep_id: team.get(c.rep_id!)!,
  }));
}

// Read disjoint time intervals in parallel. Keep pagination and SID
// de-duplication across the full result, including calls near midnight.
async function calls(biz: Area, team: Team, start: string, until: string) {
  const end = Date.parse(until);
  const cuts = [270, 180, 90]
    .map((d) => new Date(end - d * 86400000).toISOString())
    .filter((t) => t > start);
  const boundaries = [start, ...cuts, until];
  const chunks = await Promise.all(
    boundaries
      .slice(1)
      .map((stop, i) => callPageRange(biz, team, boundaries[i], stop)),
  );
  return chunks.flat();
}

async function bookingRows(biz: Area) {
  if (biz === "hair") {
    const rows = await pages((a, b) =>
      db
        .from("clinic_appointments")
        .select("id,booking_rep_id,lead_id,booked_at,patient_name")
        .order("id")
        .range(a, b),
    );
    return rows.filter((r) => !hairTest(r.patient_name));
  }
  const rows = await pages((a, b) =>
    db
      .from("legal_firm_appointments")
      .select(
        "id,booking_rep_id,lead_id,booked_at:created_at,firm_id,client_name,rebooked_by_attendance",
      )
      .order("id")
      .range(a, b),
  );
  return rows.filter(
    (r) =>
      r.firm_id !== TEST_FIRM_ID &&
      !r.rebooked_by_attendance &&
      !legalTest(r.client_name ?? ""),
  );
}
async function shifts(
  biz: Area,
  from: string,
  to: string,
  input: Promise<Feed>,
  basis: Basis,
  today: string,
) {
  const end = basis === "leads" ? today : to;
  const [members, otherTeam, invoices] = await Promise.all([
    readTeam(biz),
    readTeam(biz === "hair" ? "legal" : "hair"),
    pages<PayPeriod>((a, b) =>
      ledger
        .from("numbers_pay_periods")
        .select(
          "rep,period_from,period_to,sales_hours,training_hours,hourly_cents,booking_count,bonus_cents,special_date,special_count,special_cents",
        )
        .eq("business", biz)
        .gte("period_to", from)
        .lte("period_from", end)
        .order("period_from")
        .order("rep")
        .range(a, b),
    ),
  ]);
  const ids = [...members.keys()];
  const first = invoices.reduce(
    (m, r) => (r.period_from < m ? r.period_from : m),
    from,
  );
  const last = invoices.reduce(
    (m, r) => (r.period_to > m ? r.period_to : m),
    end,
  );
  const since = sydneyMidnight(first),
    until = sydneyMidnight(addDays(last, 1));
  const [selected, others, corrections, bookings, feed] = await Promise.all([
    calls(biz, members, since, until),
    calls(biz === "hair" ? "legal" : "hair", otherTeam, since, until),
    pages((a, b) =>
      db
        .from(
          biz === "hair"
            ? "rep_hour_overrides"
            : "legal_reporting_hour_overrides",
        )
        .select("rep_id,work_date,hours")
        .in("rep_id", ids)
        .gte("work_date", first)
        .lte("work_date", last)
        .order("work_date")
        .order("rep_id")
        .range(a, b),
    ),
    bookingRows(biz),
    input,
  ]);
  const places = leadPlaces(feed);
  const result = new Map<string, Day>();
  const get = (rep: Rep, date: string) => {
    const key = rep + date;
    if (!result.has(key)) {
      result.set(key, {
        rep,
        date,
        hours: 0,
        bookings: [],
        parts: [],
      });
    }
    return result.get(key)!;
  };
  // A single work session can span both businesses. Deduplicate provider calls
  // and divide the one session before attributing time to individual cities.
  const active = selected.filter((c) => !c.lead_id || places.has(c.lead_id));
  const combined = [...active, ...others].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const seconds = (c: LabourCall) => Math.max(0, c.duration_seconds ?? 0);
  for (const day of repCallDays(combined)) {
    const mine = day.calls.filter((c) => c.id.startsWith(biz + ":"));
    if (!mine.length) continue;
    const d = get(day.rep_id as Rep, day.work_date);
    const total = day.calls.reduce((s, c) => s + seconds(c), 0);
    const weight = total
      ? mine.reduce((s, c) => s + seconds(c), 0) / total
      : mine.length / day.calls.length;
    const hundred = Math.round(day.hours * 100);
    const own =
      biz === "hair"
        ? Math.round(hundred * weight)
        : hundred - Math.round(hundred * (1 - weight));
    d.hours = own / 100;
    d.parts = mine.map((c) => ({
      ...(places.get(c.lead_id ?? "") ?? { city: other, cohort: d.date }),
      seconds: seconds(c),
      calls: 1,
    }));
  }
  for (const c of corrections)
    get(members.get(c.rep_id)!, c.work_date).hours = c.hours;
  const seen = new Set<string>();
  for (const b of bookings.sort(
    (a, b) =>
      Date.parse(a.booked_at) - Date.parse(b.booked_at) ||
      a.id.localeCompare(b.id),
  )) {
    const date = dayOf(b.booked_at),
      lead = places.get(b.lead_id ?? "");
    if (b.lead_id && !lead) continue;
    const identity = b.lead_id ?? b.id;
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (date < first || date > last || Date.parse(b.booked_at) > Date.now())
      continue;
    if (!b.booking_rep_id) continue;
    const owner = members.get(b.booking_rep_id);
    if (owner)
      get(owner, date).bookings.push(lead ?? { city: other, cohort: date });
  }
  return {
    days: [...result.values()].sort((a, b) => a.date.localeCompare(b.date)),
    periods: invoices,
    places,
  };
}

export async function readCityReport(
  biz: Area,
  start: string | undefined,
  to: string,
  basis: Basis,
) {
  const today = sydneyTodayISO();
  const presets = cityPeriods(today);
  const batch = presets.some((p) => p.start === start && p.end === to);
  // Load the common ranges together so switching filters is local. Only
  // aggregate city results leave this owner-authorised function.
  const ranges = batch ? presets : [{ start, end: to }];
  const feedPromise = loadFeed(biz, true);
  const end = batch ? today : to;
  const since = batch || !start ? "2000-01-01" : start;
  const livePromise = feedPromise.then(async (feed) => {
    if (biz !== "hair") return null;
    const earliest =
      [
        ...ranges.map((r) => r.start),
        ...(batch || !start
          ? [
              feed.start,
              ...feed.events.map((e) => e.day),
              ...(feed.direct ?? []).map((e) => e.day),
              ...(feed.appointments ?? []).map((v) => v.day),
            ]
          : []),
      ]
        .filter((x): x is string => !!x && x <= end)
        .sort()[0] ?? end;
    return hairCitySpend(earliest, end).catch(() => null);
  });
  const [feed, pay, coverage, live] = await Promise.all([
    feedPromise,
    shifts(biz, since, end, feedPromise, basis, today),
    biz === "legal"
      ? pages((a, b) =>
          db
            .from("legal_ad_spend_coverage")
            .select("date,account_id,campaign_ids,synced_at")
            .gte("date", since)
            .lte("date", end)
            .order("date")
            .range(a, b),
        ).catch(() => [])
      : [],
    livePromise,
  ]);
  const first =
    [
      feed.start,
      ...feed.events.map((e) => e.day),
      ...(feed.direct ?? []).map((e) => e.day),
      ...(feed.appointments ?? []).map((v) => v.day),
      ...pay.periods.map((p) => p.period_from),
      ...pay.days.map((d) => d.date),
    ]
      .filter((x): x is string => !!x && x <= end)
      .sort()[0] ?? end;
  const marketing = cityMarketing(feed, coverage, live);
  const cache = new Map<string, Report>();
  const calculate = (start: string | undefined, to: string) => {
    const from = start ?? first,
      id = from + "/" + to;
    const known = cache.get(id);
    if (known) return known;
    const through = basis === "leads" ? today : to;
    const periods = pay.periods.filter(
      (p) => p.period_from <= through && p.period_to >= from,
    );
    const min = periods.reduce(
      (m, p) => (p.period_from < m ? p.period_from : m),
      from,
    );
    const max = periods.reduce(
      (m, p) => (p.period_to > m ? p.period_to : m),
      through,
    );
    const days = pay.days.filter((d) => d.date >= min && d.date <= max);
    const result = reportSummary(
      cityReport({
        feed,
        places: pay.places,
        ads: marketing(from, to),
        days,
        periods,
        from,
        to,
        basis,
      }),
    );
    cache.set(id, result);
    return result;
  };
  return ranges.map((r) => ({
    from: r.start,
    to: r.end,
    result: calculate(r.start, r.end),
  }));
}

export async function recordPay(
  row: Omit<PayPeriod, "special_date" | "special_count" | "special_cents"> & {
    business: Area;
  },
) {
  const { error } = await ledger.from("numbers_pay_periods").insert(row);
  if (error)
    throw Error(
      ["23505", "23P01"].includes(error.code)
        ? "This period overlaps another invoice. Nothing was added."
        : "Could not save this cost. Refresh before trying again.",
    );
  return { saved: true };
}
