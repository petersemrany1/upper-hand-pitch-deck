import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages as pages } from "@/legal/lib/collect-pages";
import { repCallDays, type LabourCall } from "@/legal/lib/rep-labour";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import { isExampleBooking as legalTest } from "@/legal/lib/booking-performance";
import { isExampleBooking as hairTest } from "./booking-performance";
import { locationFromCampaign } from "@/legal/lib/numbers";
import {
  LEGAL_AD_ACCOUNT,
  LEGAL_AD_CAMPAIGNS,
} from "@/legal/lib/legal-spend-import";
import { repNames } from "./sales-director/evidence";
import { addDays, sydneyMidnight } from "./reporting-period";
import { loadFeed } from "./ad-doctor/feeds.server";
import { dayOf } from "./ad-doctor/evidence";
import { hairCitySpend } from "./ad-doctor/meta.server";
import {
  activeCall,
  cityReport,
  reps,
  cityOf,
  leadPlaces,
  other,
  type Ads,
  type Area,
  type Day,
  type Rep,
  type Basis,
  type PayPeriod,
} from "./city-costs";
import type { Feed } from "./ad-doctor/engine";

const ledger = db as unknown as SupabaseClient;
const cash = (v: number | null | undefined) =>
  v == null ? null : Math.round(v * 100);
const signature = (values: string[]) => [...values].sort().join(",");
async function marketing(
  biz: Area,
  from: string,
  to: string,
  feed: Feed,
): Promise<Ads> {
  if (biz === "hair") {
    try {
      const live = await hairCitySpend(from, to);
      return {
        source: "Meta",
        rows: live
          .filter((r) => r.cents > 0)
          .map((r) => ({
            city: locationFromCampaign(r.campaign) ?? other,
            cents: r.cents,
          })),
      };
    } catch {
      /* Use labelled records if the two independent reads fail to agree. */
    }
  }
  const ads = new Map(feed.ads.map((a) => [a.key, a.city]));
  const records = feed.delivery.filter((d) => d.day >= from && d.day <= to);
  const rows = records.map((r) => ({
    city: cityOf(r.market || ads.get(r.key)),
    cents: r.spend,
  }));
  if (
    feed.unreliableSpend ||
    rows.some((r) => !Number.isSafeInteger(r.cents) || r.cents < 0)
  )
    return { source: "Unavailable", rows: [] };
  if (biz === "legal") {
    const dates = await pages((a, b) =>
      db
        .from("legal_ad_spend_coverage")
        .select("date,account_id,campaign_ids,synced_at")
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .range(a, b),
    );
    const covered = new Set(
      dates
        .filter(
          (d) =>
            d.account_id === LEGAL_AD_ACCOUNT &&
            signature(d.campaign_ids) === signature(LEGAL_AD_CAMPAIGNS) &&
            (dayOf(d.synced_at) > d.date ||
              (d.date === feed.today && dayOf(d.synced_at) === feed.today)),
        )
        .map((d) => d.date),
    );
    if (
      covered.size === (Date.parse(to) - Date.parse(from)) / 86400000 + 1 &&
      records.every((r) => r.imported)
    )
      return { source: "Verified import", rows };
  }
  return { source: rows.length ? "Recorded only" : "Unavailable", rows };
}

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
async function calls(biz: Area, team: Team, start: string, until: string) {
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
type Rate = {
  rep_id: string;
  hourly_rate: number | null;
  booking_bonus: number | null;
  effective_from?: string;
  effective_to?: string | null;
};
async function shifts(
  biz: Area,
  from: string,
  to: string,
  feed: Feed,
  basis: Basis,
) {
  const places = leadPlaces(feed);
  const end = basis === "leads" ? feed.today : to;
  const [members, otherTeam] = await Promise.all([
    readTeam(biz),
    readTeam(biz === "hair" ? "legal" : "hair"),
  ]);
  const ids = [...members.keys()];
  const invoices: PayPeriod[] = await pages<PayPeriod>((a, b) =>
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
  );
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
  const [selected, others, corrections, rates, bookings] = await Promise.all([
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
    biz === "hair"
      ? pages((a, b) =>
          db
            .from("rep_rates")
            .select(
              "rep_id,hourly_rate,booking_bonus,effective_from,effective_to",
            )
            .in("rep_id", ids)
            .order("effective_from", { ascending: false })
            .order("id")
            .range(a, b),
        )
      : pages((a, b) =>
          db
            .from("legal_reporting_rep_rates")
            .select("rep_id,hourly_rate,booking_bonus")
            .in("rep_id", ids)
            .order("rep_id")
            .range(a, b),
        ),
    bookingRows(biz),
  ]);
  const result = new Map<string, Day>(),
    unassigned: string[] = [];
  const get = (rep: Rep, date: string) => {
    const key = rep + date;
    if (!result.has(key)) {
      const rate = (rates as Rate[]).find(
        (r) =>
          members.get(r.rep_id) === rep &&
          (!r.effective_from || r.effective_from <= date) &&
          (!r.effective_to || r.effective_to >= date),
      );
      result.set(key, {
        rep,
        date,
        rate: cash(rate?.hourly_rate),
        bonus: cash(rate?.booking_bonus),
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
    if (!b.booking_rep_id) {
      unassigned.push(basis === "leads" ? (lead?.cohort ?? date) : date);
      continue;
    }
    const owner = members.get(b.booking_rep_id);
    if (owner)
      get(owner, date).bookings.push(lead ?? { city: other, cohort: date });
  }
  return {
    days: [...result.values()].sort((a, b) => a.date.localeCompare(b.date)),
    periods: invoices,
    unassigned,
  };
}

export async function readCityReport(
  biz: Area,
  start: string | undefined,
  to: string,
  basis: Basis,
) {
  const feed = await loadFeed(biz, true);
  const from =
    start ||
    [
      feed.start,
      ...feed.events.map((e) => e.day),
      ...(feed.direct ?? []).map((e) => e.day),
      ...(feed.appointments ?? []).map((v) => v.day),
    ]
      .filter((x): x is string => !!x && x <= to)
      .sort()[0] ||
    to;
  const [ads, pay] = await Promise.all([
    marketing(biz, from, to, feed),
    shifts(biz, from, to, feed, basis),
  ]);
  return cityReport({ feed, ads, ...pay, from, to, basis });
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
