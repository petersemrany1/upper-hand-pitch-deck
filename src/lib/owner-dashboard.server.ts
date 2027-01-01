import { readCalendar } from "./owner-capacity.server";
import { historyStart, project } from "./owner-outlook";
import { clinicPrice, firmPrice, feesForMonth } from "./owner-finance";
import { hairLabour, legalLabour } from "./owner-labour";
import { hairPay, legalPay } from "./owner-costs.server";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { isExampleBooking as hairExample } from "./booking-performance";
import { isExampleBooking as legalExample } from "@/legal/lib/booking-performance";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import { collectPages } from "@/legal/lib/collect-pages";
import { addDays, sydneyMidnight } from "./reporting-period";
import { sydneyTodayISO } from "./timezone";
import {
  GOALS_SETTING_KEY,
  LEGAL_GOAL_YEAR,
  type Biz,
  type OwnerReport,
  cleanGoals,
} from "./owner-dashboard";
import { activity, classifyVisits, marketing, sales, type Visit } from "./owner-metrics";
import { delivery } from "./ad-doctor/feeds.server";
import { hairCitySpend } from "./ad-doctor/meta.server";
import { hairZeroDays } from "./hair-spend-coverage";
import { validSpan, type Span } from "./sales-manager/period";
import { sydneyAccount } from "./ad-doctor/evidence";
import type { Feed } from "./ad-doctor/engine";
import type { Enquiry } from "./ad-doctor/attribution";

const tracking =
  "id,created_at,first_name,last_name,ad_name,ad_set_name,campaign_name,snake:raw_payload->>ad_id,camel:raw_payload->>adId,nested:raw_payload->raw_payload->>ad_id,second:raw_payload->raw_payload->>adId,raw_ad:raw_payload->>ad_name,raw_set:raw_payload->>ad_set_name,raw_campaign:raw_payload->>campaign_name,source:raw_payload->>source,form:raw_payload->>form_name,nested_source:raw_payload->raw_payload->>source,nested_form:raw_payload->raw_payload->>form_name";
async function enquiries(biz: Biz, since: string, until: string) {
  const rows =
    biz === "hair"
      ? await collectPages((a, b) =>
          db
            .from("meta_leads")
            .select(tracking)
            .gte("created_at", since)
            .lte("created_at", until)
            .order("id")
            .range(a, b),
        )
      : await collectPages((a, b) =>
          db
            .from("legal_client_leads")
            .select(`${tracking},firm_id,city`)
            .gte("created_at", since)
            .lte("created_at", until)
            .order("id")
            .range(a, b),
        );
  const leads: Enquiry[] = [];
  const examples = new Set<string>();
  for (const r of rows) {
    const name = [r.first_name, r.last_name].join(" ");
    if (
      biz === "hair"
        ? /\b(test|demo)\b/i.test(name) || /^test/i.test(r.campaign_name ?? "")
        : ("firm_id" in r && r.firm_id === TEST_FIRM_ID) || legalExample(name)
    ) {
      examples.add(r.id);
      continue;
    }
    leads.push({
      id: r.id,
      created: r.created_at,
      name: r.ad_name,
      set: r.ad_set_name,
      campaign: r.campaign_name,
      city: "city" in r && typeof r.city === "string" ? r.city : null,
      tracking: r,
    });
  }
  return { leads, examples };
}

function dials(biz: Biz, since: string, until: string) {
  return biz === "hair"
    ? collectPages((a, b) =>
        db
          .from("call_records")
          .select("lead_id,called_at,status,direction")
          .eq("direction", "outbound")
          .eq("is_attendance" as never, false as never)
          .not("lead_id", "is", null)
          .gte("called_at", since)
          .lte("called_at", until)
          .order("id")
          .range(a, b),
      )
    : collectPages((a, b) =>
        db
          .from("legal_call_records")
          .select("lead_id,called_at:created_at,status:call_status,direction")
          .eq("direction", "outbound")
          .not("lead_id", "is", null)
          .gte("created_at", since)
          .lte("created_at", until)
          .order("id")
          .range(a, b),
      );
}

async function appointments(biz: Biz, since: string, from: string, today: string): Promise<Visit[]> {
  if (biz === "hair") {
    const [rows, settings, slots, prices] = await Promise.all([
      collectPages((a, b) =>
        db
          .from("clinic_appointments")
          .select(
            "id,lead_id,patient_name,clinic_id,booking_rep_id,consultation_duration_minutes,booked_at,appointment_date,appointment_time,outcome,disqualified_at,is_free_trial",
          )
          .or(`booked_at.gte.${since},appointment_date.gte.${from}`)
          .order("id")
          .range(a, b),
      ),
      collectPages((a, b) =>
        db.from("clinic_reminder_settings").select("clinic_id,timezone").order("clinic_id").range(a, b),
      ),
      collectPages((a, b) =>
        db
          .from("clinic_show_slots")
          .select("appointment_id,is_free,show_no")
          .gte("appointment_date", from)
          .lte("appointment_date", today)
          .order("appointment_id")
          .range(a, b),
      ),
      optional(
        "clinic prices",
        Promise.all([
          collectPages((a, b) =>
            db
              .from("clinic_packs")
              .select("clinic_id,pack_size,pack_type,amount_paid_ex_gst,purchased_at,date_paid,created_at")
              .order("id")
              .range(a, b),
          ),
          collectPages((a, b) =>
            db.from("partner_clinics").select("id,price_per_booking").order("id").range(a, b),
          ),
        ]),
      ),
    ]);
    const lookup = prices && clinicPrice(...prices);
    const zones = new Map(settings.map((r) => [r.clinic_id, r.timezone]));
    const byVisit = new Map(slots.map((r) => [r.appointment_id, r]));
    return rows
      .filter((r) => !hairExample(r.patient_name))
      .map((r) => ({
        ...r,
        status: "",
        zone: zones.get(r.clinic_id),
        free: r.is_free_trial || byVisit.get(r.id)?.is_free === true,
        ...lookup?.(r.clinic_id, byVisit.get(r.id)?.show_no),
      }));
  }
  const year = String(LEGAL_GOAL_YEAR);
  const [rows, settings, packs] = await Promise.all([
    collectPages((a, b) =>
      db
        .from("legal_firm_appointments")
        .select(
          "id,lead_id,client_name,firm_id,booked_at:created_at,appointment_date,appointment_time,outcome,status,disqualified_at,offer_pack_id,booking_rep_id",
        )
        .or(
          `created_at.gte.${since},appointment_date.gte.${from},and(appointment_date.gte.${year}-01-01,appointment_date.lte.${year}-12-31)`,
        )
        .order("id")
        .range(a, b),
    ),
    collectPages((a, b) =>
      db.from("legal_firm_reminder_settings").select("firm_id,timezone").order("firm_id").range(a, b),
    ),
    collectPages((a, b) =>
      db
        .from("legal_firm_packs")
        .select("id,firm_id,pack_size,status,price_per_show,price_per_show_cents")
        .order("id")
        .range(a, b),
    ),
  ]);
  const zones = new Map(settings.map((r) => [r.firm_id, r.timezone]));
  const pricing = firmPrice(packs);
  return rows
    .filter((r) => r.firm_id !== TEST_FIRM_ID && !legalExample(r.client_name ?? ""))
    .map((r) => {
      const price = pricing(r.firm_id, r.offer_pack_id);
      return { ...r, ...price, zone: zones.get(r.firm_id ?? ""), free: price.feeCents === 0 };
    });
}

// Keep historical ad identities for unique attribution, but only load this
// month's enquiries, calls and reporting coverage. No contact data goes to the UI.
async function ads(biz: Biz, from: string, today: string) {
  const fields = "ad_id,ad_name,adset_name,campaign_name,location,spend_aud,date,impressions,source";
  const [spend, sync, coverage] = await Promise.all([
    biz === "hair"
      ? collectPages(
          (a, b) => db.from("ad_spend_daily").select(fields).lte("date", today).order("id").range(a, b),
          1000,
        )
      : collectPages(
          (a, b) =>
            db
              .from("legal_ad_spend_daily")
              .select(`${fields},creative_id`)
              .lte("date", today)
              .order("id")
              .range(a, b),
          1000,
        ),
    biz === "hair"
      ? db.from("ad_spend_sync_state").select("last_status,last_synced_at").eq("id", 1).single()
      : db
          .from("legal_ad_spend_sync_state")
          .select("last_status,last_synced_at,currency,timezone")
          .eq("id", 1)
          .single(),
    biz === "legal"
      ? collectPages((a, b) =>
          db
            .from("legal_ad_spend_coverage")
            .select("date")
            .gte("date", from)
            .lte("date", today)
            .order("date")
            .range(a, b),
        )
      : null,
  ]);
  const state = sync.data;
  if (
    sync.error ||
    !state?.last_synced_at ||
    state.last_status === "error" ||
    ("currency" in state &&
      (state.currency !== "AUD" || !("timezone" in state) || !sydneyAccount(state.timezone)))
  )
    return null;
  const days = new Set((coverage ?? spend).map((d) => d.date));
  const yesterday = addDays(today, -1);
  // A successful import can have no delivery rows on days the account was off.
  // Verify those days independently. Never turn failed syncs into zeroes.
  if (biz === "hair") {
    for (const d of await hairZeroDays(days, from, today, hairCitySpend)) days.add(d);
  }
  const through = days.has(today) ? today : yesterday;
  if (
    (today < sydneyTodayISO() && through !== today) ||
    through < from ||
    !Number.isFinite(Date.parse(state.last_synced_at)) ||
    sydneyTodayISO(new Date(state.last_synced_at)) < yesterday
  )
    return null;
  for (let day = from; day <= through; day = addDays(day, 1)) if (!days.has(day)) return null;
  const feed: Feed = {
    business: biz,
    today,
    start: from,
    end: through,
    ads: [],
    events: [],
    delivery: [],
    gaps: [],
    warnings: [],
  };
  if (
    spend.some(
      (r) =>
        r.date >= from && (r.spend_aud == null || !Number.isFinite(Number(r.spend_aud)) || r.spend_aud < 0),
    )
  )
    return null;
  delivery(feed, spend);
  return { feed, through };
}

async function optional<T>(key: string, read: PromiseLike<T>) {
  try {
    return await read;
  } catch {
    console.warn("Owner dashboard unavailable", key);
    return null;
  }
}

// Read just the selected breakdown. Payroll, show goals and the forecast
// belong to the current month and are never recomputed for historic dates.
export async function ownerPeriod(biz: Biz, span: Span) {
  const { from, through } = span;
  const now = new Date();
  if (!validSpan(span, sydneyTodayISO(now))) throw new Error("Invalid date range");
  const end = new Date(Math.min(+now, Date.parse(sydneyMidnight(addDays(through, 1))) - 1));
  const since = sydneyMidnight(from),
    until = end.toISOString();
  const [visits, cohort, calls, spend] = await Promise.all([
    appointments(biz, since, from, through),
    optional("leads", enquiries(biz, since, until)),
    optional("calls", dials(biz, since, until)),
    optional("ads", ads(biz, from, through)),
  ]);
  const real = classifyVisits(
    visits.filter((v) => !cohort?.examples.has(v.lead_id ?? "")),
    through,
    end,
  );
  return {
    activity: activity(biz, real, through, from).activity,
    sales: calls && cohort ? sales(cohort.leads, calls, real) : null,
    marketing: spend && cohort ? marketing(biz, spend.feed, cohort.leads, real, spend.through, from) : null,
  };
}

export async function ownerReport(biz: Biz): Promise<OwnerReport> {
  const now = new Date(),
    today = sydneyTodayISO(now);
  const from = today.slice(0, 7) + "-01",
    since = sydneyMidnight(from),
    until = now.toISOString();
  const start = historyStart(today);
  const [visits, cohort, calls, spend, settings, hairHours, legalHours, calendar, attribution] =
    await Promise.all([
      appointments(biz, biz === "hair" ? sydneyMidnight(start) : since, from, today),
      optional("leads", enquiries(biz, since, until)),
      optional("calls", dials(biz, since, until)),
      optional("ads", ads(biz, from, today)),
      optional("goals", db.from("app_settings").select("value").eq("key", GOALS_SETTING_KEY).maybeSingle()),
      biz === "hair" ? optional("hair pay", hairPay(start, today)) : null,
      biz === "legal" ? optional("legal pay", legalPay(from, today, since, until)) : null,
      biz === "hair" ? optional("clinic capacity", readCalendar(today)) : null,
      biz === "hair"
        ? optional(
            "booking attribution",
            collectPages((a, b) =>
              db
                .from("booking_rep_attribution")
                .select("appointment_id,rep_id")
                .gte("booked_date", start)
                .lte("booked_date", today)
                .order("appointment_id")
                .range(a, b),
            ),
          )
        : null,
    ]);
  const history = classifyVisits(
    visits.filter((v) => !cohort?.examples.has(v.lead_id ?? "")),
    today,
    now,
  );
  const real = history.filter(
    (v) =>
      (v.day && v.day >= from) ||
      (v.booked && v.booked >= from) ||
      (biz === "legal" && v.day?.startsWith(String(LEGAL_GOAL_YEAR))),
  );
  const results = activity(biz, real, today);
  const reportAds = spend && cohort ? marketing(biz, spend.feed, cohort.leads, real, spend.through) : null;
  const wages = hairHours
    ? hairLabour(
        hairHours.filter((s) => s.work_date >= from),
        results.activity.bookings,
      )
    : legalHours
      ? legalLabour(
          legalHours.calls,
          legalHours.overrides,
          legalHours.rates,
          real.filter((v) => v.booked && v.booked >= from && v.booked <= today),
          legalHours.excluded,
        )
      : null;
  const outlook = await optional(
    "month forecast",
    (async () => {
      if (!wages || !spend || (biz === "hair" && (!calendar || !hairHours))) return null;
      const repByVisit = new Map(attribution?.map((r) => [r.appointment_id, r.rep_id]));
      return project({
        today,
        business: biz,
        visits: history.map((v) => ({ ...v, booking_rep_id: v.booking_rep_id ?? repByVisit.get(v.id) })),
        sales: wages,
        spend: spend.feed.delivery,
        shifts: hairHours ?? [],
        capacity: calendar?.(visits) ?? null,
      });
    })(),
  );
  return {
    today,
    ...results,
    finance: {
      ...feesForMonth(biz, real, today),
      outlook,
      wages,
      ads: reportAds && reportAds.through === today ? Math.round(reportAds.spend * 100) : null,
    },
    goals: !settings || settings.error ? null : cleanGoals(settings.data?.value),
    sales: calls && cohort ? sales(cohort.leads, calls, real) : null,
    marketing: reportAds,
  };
}
