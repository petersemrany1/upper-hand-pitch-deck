import { isExampleBooking as hairExample } from "@/lib/booking-performance";
import { isExampleBooking as legalExample } from "@/legal/lib/booking-performance";
import { visitRecord } from "./overview";
import { reconcileLegalImports } from "./verified-imports.server";
import { attribute, type Enquiry } from "./attribution";
import { attachPosters } from "./captured.server";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages as all } from "@/legal/lib/collect-pages";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import { addDays } from "@/legal/lib/reporting-period";
import { repCallDays, type LabourCall } from "@/legal/lib/rep-labour";
import { locationFromCampaign as legalCity } from "@/legal/lib/numbers";
import { locationFromCampaign as hairCity } from "../meta-spend.server";
import { manualOverlapDays } from "../numbers-ad-identity";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import {
  type Business,
  type Feed,
  type Placement,
  type Event,
  cents,
  sum,
} from "./engine";
import {
  dayOf,
  applyLegalTitles,
  spendThrough,
  sydneyAccount,
  outsidePartnerAds,
  matcher,
  emptyEvent,
  payloadId,
  legalVisit,
  hairVisit,
  flightKey,
  partnerMoney,
  callInfo,
} from "./evidence";
import { inventory, partnerDelivery, hairCitySpend } from "./meta.server";
import { hairZeroDays } from "../hair-spend-coverage";

type CostRate = {
  rep_id: string;
  hourly_rate: number | null;
  booking_bonus: number | null;
  effective_from?: string;
  effective_to?: string | null;
};
type CallRow = LabourCall & Parameters<typeof callInfo>[0];
type Book = {
  lead_id: string | null;
  created_at: string;
  booking_rep_id: string | null;
};
function attach(
  feed: Feed,
  calls: CallRow[],
  rates: CostRate[],
  books: Book[],
  corrections: Parameters<typeof repCallDays>[1] = [],
) {
  const byId = new Map(feed.events.map((e) => [e.lead, e]));
  const cost = new Map<string, number>(),
    unknown = new Set<string>(),
    index = new Map<string, CallRow[]>();
  const rate = (id: string | null, date: string) =>
    rates.find(
      (r) =>
        r.rep_id === id &&
        (!r.effective_from || r.effective_from <= date) &&
        (!r.effective_to || r.effective_to >= date),
    );
  const seen = new Set<string>();
  for (const c of calls) {
    if (
      !c.lead_id ||
      seen.has(c.twilio_call_sid || c.id) ||
      [
        "pending",
        "queued",
        "initiated",
        "ringing",
        "in-progress",
        "skipped",
      ].includes(c.call_status ?? "")
    )
      continue;
    seen.add(c.twilio_call_sid || c.id);
    const l = c.lead_id;
    byId.get(l)?.calls.push(callInfo(c));
    if (!index.has(l)) index.set(l, []);
    index.get(l)!.push(c);
    if (!c.rep_id) unknown.add(l);
  }
  for (const group of repCallDays([...index.values()].flat(), corrections)) {
    const wage = rate(group.rep_id, group.work_date)?.hourly_rate;
    const sec = sum(
      group.calls.map((c) => Math.max(0, c.duration_seconds ?? 0)),
    );
    for (const c of group.calls) {
      const id = c.lead_id!;
      if (wage == null) {
        unknown.add(id);
        continue;
      }
      const weight = sec
        ? Math.max(0, c.duration_seconds ?? 0) / sec
        : 1 / group.calls.length;
      cost.set(id, (cost.get(id) ?? 0) + group.hours * wage * weight);
    }
  }
  const booked = new Set<string>();
  for (const b of books) {
    const l = b.lead_id;
    if (!l) continue;
    booked.add(l);
    const rep =
      b.booking_rep_id ||
      index
        .get(l)
        ?.filter((c) => c.rep_id && c.created_at <= b.created_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.rep_id;
    const bonus = rate(rep ?? null, dayOf(b.created_at))?.booking_bonus;
    if (bonus == null) unknown.add(l);
    else cost.set(l, (cost.get(l) ?? 0) + bonus);
  }
  for (const e of feed.events) {
    e.labour =
      unknown.has(e.lead) ||
      !index.has(e.lead) ||
      (e.booked && !booked.has(e.lead))
        ? null
        : cents(cost.get(e.lead) ?? 0);
    e.calls.sort(
      (a, b) => b.date.localeCompare(a.date) || b.seconds - a.seconds,
    );
  }
}
type Spend = {
  ad_id: string | null;
  ad_name: string;
  campaign_name: string | null;
  adset_name: string | null;
  location: string | null;
  spend_aud: number;
  date: string;
  impressions: number;
  source: string;
  creative_id?: string | null;
  video_metrics?: unknown;
};
export function delivery(f: Feed, rows: Spend[]) {
  const changed = new Set<string>();
  const ads = new Map<string, Placement>(),
    seen = new Set<string>();
  if (manualOverlapDays(rows)) {
    f.unreliableSpend = true;
    f.warnings.push(
      "Manual entries overlap synced dates. Check for duplicate spend.",
    );
  }
  for (const s of rows.sort((a, b) => a.date.localeCompare(b.date))) {
    const city =
      s.location ||
      (f.business === "hair" ? hairCity : legalCity)(s.campaign_name) ||
      "";
    const key = flightKey(
      s.ad_id,
      s.ad_name,
      s.campaign_name,
      s.adset_name,
      city,
    );
    if (seen.has(key + s.date) && s.ad_id)
      throw Error("Duplicate daily ad ID. Resolve spend before analysis.");
    seen.add(key + s.date);
    const previous = ads.get(key)?.creative;
    if (previous && s.creative_id && previous !== s.creative_id)
      changed.add(key);
    ads.set(key, {
      key,
      id: s.ad_id ?? "",
      name: s.ad_name || "Unnamed",
      city,
      set: s.adset_name ?? "",
      campaign: s.campaign_name ?? "",
      creative: changed.has(key) ? undefined : s.creative_id || previous,
      changed: changed.has(key),
    });
    const m = s.video_metrics as {
      threeSecond?: number;
      thruPlays?: number;
    } | null;
    f.delivery.push({
      day: s.date,
      market: city,
      imported: s.source !== "manual",
      key,
      spend: cents(s.spend_aud),
      impressions: s.impressions,
      hooks: m?.threeSecond ?? null,
      holds: m?.thruPlays ?? null,
    });
  }
  f.ads = [...ads.values()];
}
async function hair(f: Feed, quick: boolean) {
  const [spend, leads, ids, appointments, slots, calls, rates, sync] =
    await Promise.all([
      all((a, b) =>
        db
          .from("ad_spend_daily")
          .select(
            "ad_id,ad_name,adset_name,campaign_name,location,spend_aud,date,impressions,source",
          )
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("ad_lead_outcomes")
          .select(
            "lead_id,ad_name,adset_name,campaign_name,location,created_at",
          )
          .order("lead_id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("meta_leads")
          .select(
            "id,snake:raw_payload->>ad_id,camel:raw_payload->>adId,nested:raw_payload->raw_payload->>ad_id,second:raw_payload->raw_payload->>adId,raw_ad:raw_payload->>ad_name,raw_set:raw_payload->>ad_set_name,raw_campaign:raw_payload->>campaign_name,source:raw_payload->>source,form:raw_payload->>form_name,nested_source:raw_payload->raw_payload->>source,nested_form:raw_payload->raw_payload->>form_name",
          )
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("clinic_appointments")
          .select(
            "id,lead_id,patient_name,booked_at,clinic_id,is_free_trial,appointment_date,outcome,booking_rep_id,created_at,disqualified_at",
          )
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("clinic_show_slots")
          .select("appointment_id,is_free")
          .order("appointment_id")
          .range(a, b),
      ),
      quick
        ? []
        : all(
            (a, b) =>
              db
                .from("call_records")
                .select(
                  "id,lead_id,created_at,rep_id,duration_seconds,call_status:status,recording_url,recording_sid,twilio_call_sid,call_analysis",
                )
                .not("lead_id", "is", null)
                .order("id")
                .range(a, b),
            400,
          ),
      quick
        ? []
        : all((a, b) =>
            db
              .from("rep_rates")
              .select(
                "rep_id,hourly_rate,booking_bonus,effective_from,effective_to",
              )
              .order("effective_from", { ascending: false })
              .order("id")
              .range(a, b),
          ),
      db
        .from("ad_spend_sync_state")
        .select("last_status,last_synced_at")
        .limit(1)
        .maybeSingle(),
    ]);
  f.syncedAt = sync.data?.last_synced_at ?? null;
  if (
    sync.error ||
    !sync.data?.last_synced_at ||
    sync.data?.last_status === "error"
  ) {
    f.unreliableSpend = true;
    f.warnings.push("Hair spend sync needs review.");
  }
  delivery(f, spend);
  const source = new Map(ids.map((x) => [x.id, x]));
  const free = new Set(
    slots.filter((x) => x.is_free).map((x) => x.appointment_id),
  );
  const visits = new Map<string, typeof appointments>();
  const real = appointments.filter((v) => !hairExample(v.patient_name ?? ""));
  f.appointments = real.map((v) => visitRecord(v, v.booked_at));
  for (const v of real)
    if (v.lead_id && !v.disqualified_at) {
      if (!visits.has(v.lead_id)) visits.set(v.lead_id, []);
      visits.get(v.lead_id)!.push(v);
    }
  const enquiries: Enquiry[] = [];
  for (const l of leads) {
    if (!l.lead_id || !l.created_at) continue;
    enquiries.push({
      id: l.lead_id,
      created: l.created_at,
      name: l.ad_name,
      set: l.adset_name,
      campaign: l.campaign_name,
      city: l.location,
      tracking: source.get(l.lead_id),
    });
  }
  f.events = attribute(f, enquiries);
  for (const e of [...f.events, ...(f.direct ?? [])])
    hairVisit(e, visits.get(e.lead) ?? [], free);
  if (!quick) attach(f, calls, rates, appointments);
}
async function legal(f: Feed, quick: boolean) {
  const [spend, leads, bookings, calls, rates, corrections, coverage, sync] =
    await Promise.all([
      all((a, b) =>
        db
          .from("legal_ad_spend_daily")
          .select(
            "account_id,ad_id,ad_name,adset_name,campaign_name,location,spend_aud,date,impressions,source,creative_id,video_metrics",
          )
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("legal_client_leads")
          .select(
            "id,created_at,firm_id,first_name,last_name,city,ad_name,ad_set_name,campaign_name,snake:raw_payload->>ad_id,camel:raw_payload->>adId,nested:raw_payload->raw_payload->>ad_id,second:raw_payload->raw_payload->>adId,raw_ad:raw_payload->>ad_name,raw_set:raw_payload->>ad_set_name,raw_campaign:raw_payload->>campaign_name,source:raw_payload->>source,form:raw_payload->>form_name,nested_source:raw_payload->raw_payload->>source,nested_form:raw_payload->raw_payload->>form_name",
          )
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("legal_firm_appointments")
          .select(
            "id,firm_id,client_name,lead_id,status,appointment_date,outcome,offer_pack_id,disqualified_at,created_at,booking_rep_id",
          )
          .order("id")
          .range(a, b),
      ),
      quick
        ? []
        : all(
            (a, b) =>
              db
                .from("legal_call_records")
                .select(
                  "id,lead_id,created_at,rep_id,duration_seconds,call_status,recording_url,recording_sid,twilio_call_sid,call_analysis,transcript",
                )
                .not("lead_id", "is", null)
                .in("direction", ["outbound", "inbound"])
                .order("id")
                .range(a, b),
            400,
          ),
      quick
        ? []
        : all((a, b) =>
            db
              .from("legal_reporting_rep_rates")
              .select("rep_id,hourly_rate,booking_bonus")
              .order("rep_id")
              .range(a, b),
          ),
      quick
        ? []
        : all((a, b) =>
            db
              .from("legal_reporting_hour_overrides")
              .select("rep_id,work_date,hours,note")
              .order("rep_id")
              .order("work_date")
              .range(a, b),
          ),
      all((a, b) =>
        db
          .from("legal_ad_spend_coverage")
          .select("date")
          .order("date")
          .range(a, b),
      ),
      db
        .from("legal_ad_spend_sync_state")
        .select("last_status,last_synced_at,currency,timezone")
        .eq("id", 1)
        .single(),
    ]);
  f.syncedAt = sync.data?.last_synced_at ?? null;
  if (
    sync.error ||
    sync.data?.currency !== "AUD" ||
    !sydneyAccount(sync.data.timezone) ||
    sync.data.last_status === "error" ||
    !sync.data.last_synced_at
  ) {
    f.unreliableSpend = true;
    f.warnings.push("Legal spend sync needs review.");
  }
  delivery(f, spend);
  const byLead = new Map<string, typeof bookings>();
  const examples = new Set(
    leads
      .filter(
        (l) =>
          l.firm_id === TEST_FIRM_ID ||
          legalExample([l.first_name, l.last_name].join(" ")),
      )
      .map((l) => l.id),
  );
  const real = bookings.filter(
    (v) =>
      v.firm_id !== TEST_FIRM_ID &&
      !examples.has(v.lead_id ?? "") &&
      !legalExample(v.client_name ?? ""),
  );
  f.appointments = real.map((v) => visitRecord(v, v.created_at));
  for (const v of real)
    if (v.lead_id) {
      if (!byLead.has(v.lead_id)) byLead.set(v.lead_id, []);
      byLead.get(v.lead_id)!.push(v);
    }
  const enquiries: Enquiry[] = [];
  for (const l of leads) {
    if (examples.has(l.id)) continue;
    enquiries.push({
      id: l.id,
      created: l.created_at,
      name: l.ad_name,
      set: l.ad_set_name,
      campaign: l.campaign_name,
      city: l.city,
      tracking: l,
    });
  }
  await reconcileLegalImports(enquiries);
  f.events = attribute(f, enquiries);
  for (const e of [...f.events, ...(f.direct ?? [])])
    legalVisit(e, byLead.get(e.lead) ?? []);
  if (!quick) attach(f, calls, rates, bookings, corrections);
  applyLegalTitles(f.ads);
  const verified = new Set(coverage.map((c) => c.date));
  f.end = spendThrough(null, [...verified], f.today);
  const from = [
    ...f.events.map((x) => x.day),
    ...f.delivery.map((x) => x.day),
  ].sort()[0];
  for (let i = from; i && i < f.today; i = addDays(i, 1))
    if (!verified.has(i)) f.gaps.push(i);
}
async function partners(f: Feed, quick: boolean) {
  const [, leads, offers, packs, orders, calls] = await Promise.all([
    partnerDelivery(f),
    all((a, b) =>
      db
        .from("legal_firm_applications")
        .select(
          "id,created_at,stage,ad_name,adset_name,campaign_name,calendly_start_at,crm_meeting_at,ad_id:raw_payload->>ad_id,adId:raw_payload->>adId",
        )
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("legal_firm_offers")
        .select(
          "id,application_id,revision,proposal:snapshot->>proposal,signature:snapshot->>signature,payments:snapshot->payments",
        )
        .is("revoked_at", null)
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("legal_firm_packs")
        .select("id,offer_id,firm_id")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("legal_firm_pack_orders")
        .select(
          "id,firm_id,pack_id,payment_status,price_per_show_cents,quantity",
        )
        .order("id")
        .range(a, b),
    ),
    quick
      ? []
      : all((a, b) =>
          db
            .from("legal_firm_application_calls")
            .select(
              "id,application_id,created_at,duration_seconds,recording_url,recording_sid,summary",
            )
            .order("id")
            .range(a, b),
        ),
  ]);
  const match = matcher(f.ads),
    owners = new Map<string, Set<string>>();
  for (const p of packs) {
    const application = offers.find((o) => o.id === p.offer_id)?.application_id;
    if (!application) continue;
    if (!owners.has(p.firm_id)) owners.set(p.firm_id, new Set());
    owners.get(p.firm_id)!.add(application);
  }
  for (const l of leads) {
    if ((!l.ad_name && !l.ad_id && !l.adId) || outsidePartnerAds(l.ad_name))
      continue;
    const e = emptyEvent(
      l.id,
      l.created_at,
      match({
        id: payloadId(l),
        name: l.ad_name,
        set: l.adset_name,
        campaign: l.campaign_name,
      }),
      "",
    );
    const records = offers.filter((o) => o.application_id === l.id);
    Object.assign(e, partnerMoney(records, l.stage === "signed"));
    e.booked = !!(l.calendly_start_at || l.crm_meeting_at);
    e.calls = calls.filter((c) => c.application_id === l.id).map(callInfo);
    const renewals = orders.filter(
      (o) =>
        owners.get(o.firm_id)?.size === 1 &&
        owners.get(o.firm_id)?.has(l.id) &&
        o.payment_status === "paid" &&
        packs.some((p) => p.id === o.pack_id && !p.offer_id),
    );
    e.renewal = sum(renewals.map((o) => o.price_per_show_cents * o.quantity));
    if (e.signed && !records.some((offer) => offer.proposal === "sent"))
      e.amount = null;
    f.events.push(e);
  }
}
export async function loadFeed(
  business: Business,
  quick = false,
): Promise<Feed> {
  const feed: Feed = {
    business,
    today: sydneyTodayISO(),
    start: null,
    end: null,
    warnings: [],
    gaps: [],
    ads: [],
    delivery: [],
    events: [],
  };
  const [_, assets] = await Promise.all([
    { hair, legal, partners }[business](feed, quick),
    quick ? null : inventory(business).catch(() => null),
  ]);
  const dates = feed.delivery.map((d) => d.day).sort();
  feed.start = dates[0] ?? null;
  feed.lastDelivery = dates.at(-1) ?? null;
  if (business === "hair" && !feed.unreliableSpend) {
    const first = feed.today.slice(0, 7) + "-01";
    feed.zeroSpendDays = await hairZeroDays(new Set(dates), first, feed.today, hairCitySpend);
  }
  feed.end = spendThrough(
    feed.lastDelivery,
    feed.end ? [feed.end] : (feed.zeroSpendDays ?? []),
    feed.today,
  );
  const video = !!(
    process.env.AD_DOCTOR_GEMINI_KEY && process.env.AD_DOCTOR_GEMINI_MODEL
  );
  feed.features = {
    video,
    calls: video && process.env.AD_DOCTOR_REVIEW_CALLS === "true",
    voice: !!(
      process.env.AD_DOCTOR_ELEVENLABS_KEY &&
      process.env.AD_DOCTOR_APPROVED_VOICE_ID
    ),
  };
  if (!feed.end || feed.end < addDays(feed.today, -1)) {
    feed.warnings.push("Latest spend may be incomplete. Refresh the import.");
  }
  if (feed.start && feed.events.some((e) => e.day < feed.start!))
    feed.warnings.push(
      "Enquiries predate imported spend. Check the earlier history.",
    );
  if (quick) return feed;
  if (!assets)
    feed.warnings.push(
      "Live status and video IDs could not be verified with Meta.",
    );
  for (const a of feed.ads) {
    const info = assets?.get(a.id);
    if (info) {
      const original = a.creative;
      if (
        a.changed ||
        (original && info.creative && original !== info.creative)
      ) {
        a.creative = undefined;
        a.live = info.live;
        feed.warnings.push(
          "An upload changed creative. Its results are kept separate.",
        );
      } else Object.assign(a, info, { creative: info.creative || original });
    }
  }
  if (!quick && process.env.AD_DOCTOR_HISTORY !== "false") {
    const { enrich } = await import("./reviews.server");
    await enrich(feed);
  }
  // Match the final IDs shown on the leaderboard, independently of Meta's
  // story/image fields. Some ad variants supply different story video IDs.
  attachPosters(business, feed.ads);
  feed.liveActions = process.env.AD_DOCTOR_LIVE_ACTIONS === "true";
  return feed;
}
