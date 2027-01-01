import { trackingAdName } from "@/legal/lib/tracking-ad-name";
import { type Placement, type Event, type Call } from "./engine";
import { sydneyTodayISO } from "@/legal/lib/timezone";
// Meta reports the legacy IANA alias for the BOLD Marketing account.
export const sydneyAccount = (zone: unknown) =>
  zone === "Australia/Sydney" || zone === "Australia/NSW";

export function spendThrough(
  lastDelivery: string | null,
  coverage: string[],
  today: string,
) {
  // An imported date with zero delivery is verified. Missing days stay in feed.gaps.
  return coverage.reduce<string | null>(
    (end, day) => (day <= today && (!end || day > end) ? day : end),
    lastDelivery,
  );
}
export const dayOf = (instant: string) => sydneyTodayISO(new Date(instant));
export const norm = (x: string | null | undefined) =>
  (x ?? "").trim().replace(/\s+/g, " ").toLowerCase();
// Internal checks and explicitly non-Meta referrals in the firm CRM are
// not attribution gaps. "Test" on a real creative alone is not an exclusion.
export const outsidePartnerAds = (name: string | null) =>
  /^(?:referral \(not meta\)|controlled booking follow-up test|bold internal whatsapp test)$/.test(
    norm(name),
  );
type Identity = {
  id?: string | null;
  name?: string | null;
  set?: string | null;
  campaign?: string | null;
  city?: string | null;
};
export function matcher(ads: Placement[]) {
  const ids = new Map(ads.filter((a) => a.id).map((a) => [a.id, a]));
  return (source: Identity) => {
    const id = source.id?.trim();
    if (id) return ids.get(id)?.key ?? "";
    if (!norm(source.name) || !norm(source.campaign)) return "";
    const matches = ads.filter(
      (a) =>
        norm(a.name) === norm(source.name) &&
        norm(a.campaign) === norm(source.campaign) &&
        (!source.set || norm(a.set) === norm(source.set)) &&
        (!source.city || !a.city || norm(source.city) === norm(a.city)),
    );
    return matches.length === 1 ? matches[0].key : "";
  };
}
// Apply the same confirmed creative titles as Legal Numbers only after
// matching enquiries against their original ad, campaign and ad set.
export function applyLegalTitles(ads: Placement[]) {
  for (const ad of ads) ad.name = trackingAdName(ad.id, ad.name);
}
export function payloadId(payload: unknown) {
  const p = payload as Record<string, unknown> | null,
    raw = p?.raw_payload as Record<string, unknown> | null;
  for (const v of [p?.ad_id, p?.adId, raw?.ad_id, raw?.adId]) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number")
      return Number.isSafeInteger(v) ? String(v) : "unsafe-id";
  }
  return null;
}
export function emptyEvent(
  lead: string,
  created: string,
  key: string,
  city: string,
): Event {
  return {
    lead,
    day: dayOf(created),
    key,
    city,
    calls: [],
    booked: false,
    showed: false,
    missed: false,
    missedDates: [],
    pending: false,
    signed: false,
    sale: false,
    paid: false,
    renewal: 0,
    amount: 0,
    labour: null,
  };
}
const topics: Record<string, RegExp> = {
  "Upfront fees": /up[ -]?front|before i can pay|pay at settlement/i,
  "Missing financial information": /hiding (?:assets|money)|bank statements|access to (?:the )?accounts/i,
  "Settlement offer": /low[ -]?ball|settlement offer|unfair offer/i,
  "Changing lawyers": /(?:switch|chang)(?:e|ing)? (?:my )?(?:lawyer|solicitor)/i,
  "Natural appearance": /look natural|natural hairline|look fake/i,
  "Recovery time": /recovery time|downtime|back to work|how long to heal/i,
  "Suitability": /suitable candidate|donor area|enough donor|good candidate/i,
  Deposit: /\b(deposit|holding fee|booking fee|\$75)\b/i,
  Cost: /\b(costs?|price|expensive|fees?|afford|finance|payment plan)\b/i,
  Timing:
    /\b(time off|reschedule|too busy|after work|childcare|availability)\b/i,
  Travel: /\b(travel|parking|too far|distance|traffic)\b/i,
  Expectations:
    /\b(thought it was|i expected|your ad|advertisement|facebook|instagram)\b/i,
  Research:
    /\b(research|shopping around|comparing|think about it|not ready|looking around)\b/i,
  Commitment: /\b(confirm|be there|see you|attend|definitely coming)\b/i,
};
export const mentions = (text: string) =>
  Object.keys(topics).filter((t) => topics[t].test(text));
export function callInfo(c: {
  id: string;
  created_at: string;
  duration_seconds: number | null;
  recording_sid: string | null;
  recording_url: string | null;
  call_analysis?: unknown;
  transcript?: string | null;
  summary?: unknown;
}): Call {
  const evidence = [c.transcript, c.call_analysis, c.summary]
    .filter(Boolean)
    .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
    .join(" ");
  return {
    id: c.id,
    date: dayOf(c.created_at),
    seconds: c.duration_seconds ?? 0,
    recorded: !!(c.recording_sid || c.recording_url),
    reviewed: evidence.trim().length > 20,
    topics: mentions(evidence),
  };
}
type Payment = {
  id?: string;
  orderId?: string;
  chargeId?: string;
  mandateId?: string;
  receivedCents?: number;
  amountCents?: number;
  status?: string;
};
export type OfferRecord = {
  id: string;
  revision: number;
  signature: unknown;
  proposal: unknown;
  payments: unknown;
};
export function partnerMoney(offers: OfferRecord[], manualSigned = false) {
  const records = offers
    .filter((x) => x.proposal === "sent")
    .sort((a, b) => a.revision - b.revision);
  const signed =
    manualSigned ||
    records.some(
      (x) => x.signature === "executed" || x.signature === "awaiting_peter",
    );
  const seen = new Map<string, number>();
  let uncertain = false,
    pending = false;
  for (const o of records) {
    if (!Array.isArray(o.payments)) continue;
    for (const p of o.payments as Payment[]) {
      const k = p.chargeId || p.orderId || p.mandateId || p.id;
      if (!k) {
        uncertain = true;
        continue;
      }
      if (p.status === "reversed" || p.status === "disputed") {
        seen.delete(k);
        uncertain = true;
        continue;
      }
      if (p.status === "processing") {
        pending = true;
        continue;
      }
      if (p.status !== "paid" && p.status !== "partially_paid") continue;
      const amount =
        p.receivedCents ?? (p.status === "paid" ? p.amountCents : undefined);
      if (amount == null || !Number.isSafeInteger(amount) || amount <= 0) {
        uncertain = true;
        continue;
      }
      // A mandate can expose a cumulative total, never add the same snapshot twice.
      seen.set(k, amount);
    }
  }
  const values = [...seen.values()];
  const amount = uncertain ? null : values.reduce((s, v) => s + v, 0);
  return {
    signed,
    paid: signed && amount !== null && amount > 0,
    amount,
    pending: pending || (signed && !values.length),
    renewal: 0,
  };
}
export type LegalVisit = {
  status: string | null;
  outcome: string | null;
  appointment_date: string | null;
  disqualified_at: string | null;
  firm_id: string | null;
  offer_pack_id: string | null;
  created_at: string;
};
// Standard values for ad comparisons before GST, not invoices or pack receipts.
export const fees = { hair: 80000, legal: 185000 } as const;
export function legalVisit(e: Event, visits: LegalVisit[]) {
  const valid = visits
    .filter(
      (v) =>
        !v.disqualified_at &&
        v.outcome !== "disqualified" &&
        v.status !== "cancelled",
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  e.missedDates = valid
    .filter((v) => v.outcome === "noshow" || v.status === "no_show")
    .map((v) => v.appointment_date ?? dayOf(v.created_at));
  const show = valid.find(
    (v) =>
      v.outcome === "show" || v.outcome === "signed" || v.status === "showed",
  );
  e.booked = valid.length > 0;
  e.showed = !!show;
  e.sale = valid.some((v) => v.outcome === "signed");
  e.pending =
    e.booked &&
    !show &&
    valid[0].status !== "no_show" &&
    valid[0].outcome !== "noshow";
  if (e.pending && valid[0]?.appointment_date)
    e.due = valid[0].appointment_date;
  e.missed = !e.pending && !show && !!e.missedDates.length;
  e.outcomeDay =
    show?.appointment_date ??
    (!show && e.missed ? valid[0]?.appointment_date : undefined) ??
    undefined;
  if (
    valid.filter(
      (v) =>
        v.outcome === "show" || v.outcome === "signed" || v.status === "showed",
    ).length > 1
  ) {
    e.amount = null;
    return e;
  }
  if (show) e.amount = fees.legal;
  return e;
}
export function flightKey(
  id: string | null,
  name: string | null,
  campaign: string | null,
  set: string | null,
  city: string | null,
) {
  return (
    id?.trim() || "unverified:" + JSON.stringify([name, campaign, set, city])
  );
}

type ClinicVisit = {
  id: string;
  clinic_id: string | null;
  is_free_trial: boolean;
  outcome: string | null;
  appointment_date: string;
  created_at: string;
};
export function hairVisit(
  e: Event,
  visits: ClinicVisit[],
  free: Set<string | null>,
) {
  const valid = visits
    .filter(
      (v) =>
        !["disqualified", "cancelled", "canceled"].includes(v.outcome ?? ""),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const attended = valid.filter((v) =>
    ["show", "proceeded"].includes(v.outcome ?? ""),
  );
  e.missedDates = valid
    .filter((v) => ["noshow", "no_show"].includes(v.outcome ?? ""))
    .map((v) => v.appointment_date);
  e.booked = valid.length > 0;
  e.showed = attended.length > 0;
  e.sale = attended.some((v) => v.outcome === "proceeded");
  e.pending = e.booked && !e.showed && !valid[0].outcome;
  if (e.pending && valid[0]?.appointment_date)
    e.due = valid[0].appointment_date;
  e.missed = !e.pending && !e.showed && !!e.missedDates.length;
  e.outcomeDay =
    attended[0]?.appointment_date ??
    (e.missed && ["noshow", "no_show"].includes(valid[0]?.outcome ?? "")
      ? valid[0]?.appointment_date
      : undefined);
  if (attended.length > 1) {
    e.amount = null;
    return e;
  }
  const v = attended[0];
  if (v && !v.is_free_trial && !free.has(v.id)) {
    e.amount = fees.hair;
  }
  return e;
}
