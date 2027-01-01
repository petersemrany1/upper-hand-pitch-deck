import { deduplicateNoShows } from "@/legal/lib/firm-no-shows";
import { localInstant } from "@/legal/lib/appointment-reminders";
import { APP_TIMEZONE } from "./timezone";
import { visitRecord } from "./ad-doctor/overview";
import { showCost, type Feed } from "./ad-doctor/engine";
import { attribute, type Enquiry } from "./ad-doctor/attribution";
import {
  PRICE_PER_SHOW,
  LEGAL_GOAL_YEAR,
  ratio,
  type Biz,
  type Marketing,
  type MonthActivity,
} from "./owner-dashboard";

export type Visit = {
  id: string;
  lead_id: string | null;
  booked_at: string;
  appointment_date: string | null;
  appointment_time: string | null;
  firm_id?: string | null;
  clinic_id?: string;
  consultation_duration_minutes?: number;
  status: string;
  outcome: string | null;
  disqualified_at: string | null;
  zone?: string;
  free?: boolean;
  feeCents?: number;
  feeSource?: "pack" | "firm" | "list" | "standard" | "mixed";
  booking_rep_id?: string | null;
};
export type Dial = {
  lead_id: string | null;
  status: string | null;
  direction: string | null;
  called_at: string;
};

export function classifyVisits(visits: Visit[], today: string, now: Date) {
  const seen = new Set<string>();
  return visits
    .filter((v) => {
      if (seen.has(v.id) || !(Date.parse(v.booked_at) <= +now)) return false;
      seen.add(v.id);
      return true;
    })
    .map((v) => {
      const record = visitRecord(v, v.booked_at, +now);
      const day = record.day;
      // Appointment dates and times are local to the clinic or firm. On the
      // boundary a missing clock cannot prove that a visit has happened.
      let due = !!day && day < today;
      let later = !!day && day > today;
      if (day === today && v.appointment_time) {
        try {
          const time = localInstant(day, v.appointment_time, v.zone ?? APP_TIMEZONE);
          due = time < now;
          later = time >= now;
        } catch {
          // A missing or invalid time today proves neither attendance nor a future visit.
        }
      }
      const upcoming = later && record.state === "open";
      return { ...v, ...record, due, upcoming };
    });
}
type Visits = ReturnType<typeof classifyVisits>;

export function activity(biz: Biz, visits: Visits, today: string, from = today.slice(0, 7) + "-01") {
  const index = (day: string) => (Date.parse(day) - Date.parse(from)) / 86400000;
  const daily = () => Array<number>(index(today) + 1).fill(0);
  const monthly = from === today.slice(0, 7) + "-01";
  const result: MonthActivity = {
    bookings: 0,
    shows: 0,
    missed: 0,
    awaiting: 0,
    upcoming: 0,
    dailyBookings: daily(),
    dailyShows: daily(),
  };
  const legalShows = Array<number>(12).fill(0);
  const missed: Visits = [];
  for (const v of visits) {
    // The booking count records work done, even if the visit later closed.
    if (v.booked && v.booked >= from && v.booked <= today) {
      result.bookings++;
      result.dailyBookings[index(v.booked)]++;
    }
    if (!v.day || v.state === "excluded") continue;
    if (biz === "legal" && v.day.startsWith(String(LEGAL_GOAL_YEAR)) && v.due && v.state === "attended")
      legalShows[Number(v.day.slice(5, 7)) - 1]++;
    if (v.day < from || (v.day > today && !(monthly && v.day.slice(0, 7) === today.slice(0, 7)))) continue;
    if (!v.due) {
      if (v.upcoming) result.upcoming++;
      continue;
    }
    if (v.state === "attended") {
      result.shows++;
      result.dailyShows[index(v.day)]++;
    } else if (v.state === "missed") missed.push(v);
    else result.awaiting++;
  }
  result.missed = biz === "legal" ? deduplicateNoShows(missed).length : missed.length;
  return { activity: result, legalShows };
}

const dialled = new Set([
  "completed",
  "connected",
  "answered",
  "busy",
  "no-answer",
  "no_answer",
  "ringing",
  "in-progress",
  "voicemail",
]);
export function sales(enquiries: Enquiry[], calls: Dial[], visits: Visits) {
  const eligible = new Map(enquiries.map((e) => [e.id, Date.parse(e.created)]));
  const first = new Map<string, number>();
  for (const call of calls) {
    const id = call.lead_id,
      time = Date.parse(call.called_at);
    if (
      !id ||
      !eligible.has(id) ||
      call.direction !== "outbound" ||
      !dialled.has(call.status?.toLowerCase() ?? "") ||
      !(time >= eligible.get(id)!)
    )
      continue;
    first.set(id, Math.min(time, first.get(id) ?? Infinity));
  }
  const converted = new Set<string>();
  for (const v of visits) {
    if (v.lead && first.has(v.lead) && Date.parse(v.booked_at) >= first.get(v.lead)!) converted.add(v.lead);
  }
  return { leads: eligible.size, called: first.size, converted: converted.size };
}

// Ad Doctor allocates spend evenly over the month's ad bookings, then
// charges only the share with a recorded result to cost per show. Full-spend
// ROAS gets credit only for confirmed, fee-earning visits. Never forecast fees.
export function marketing(
  biz: Biz,
  feed: Feed,
  enquiries: Enquiry[],
  visits: Visits,
  through: string,
  from = feed.today.slice(0, 7) + "-01",
): Marketing | null {
  if (feed.unreliableSpend || through < from || through > feed.today) return null;
  const active = new Set<string>();
  let cents = 0;
  for (const d of feed.delivery) {
    if (d.day < from || d.day > through || !d.spend) continue;
    cents += d.spend;
    active.add(d.key);
  }
  const linked = attribute(feed, enquiries).filter((e) => e.day >= from && e.day <= through);
  const paid = new Set(linked.filter((e) => active.has(e.key)).map((e) => e.lead));
  const byLead = new Map<string, Visits>();
  for (const v of visits) {
    if (
      !v.lead ||
      !paid.has(v.lead) ||
      v.state === "excluded" ||
      !v.booked ||
      v.booked < from ||
      v.booked > through
    )
      continue;
    const list = byLead.get(v.lead) ?? [];
    list.push(v);
    byLead.set(v.lead, list);
  }
  let resolved = 0,
    attended = 0,
    billable = 0;
  for (const list of byLead.values()) {
    // A rebooking is still one acquired lead. Use confirmed attendance first,
    // otherwise the latest appointment (a rebook can still be pending).
    const settled = (v: Visits[number]) => v.due && v.day && v.day >= from && v.day <= through;
    const shows = list.filter((v) => settled(v) && v.state === "attended");
    if (shows.length) {
      resolved++;
      attended++;
      if (shows.some((v) => !v.free)) billable++;
    } else {
      const latest = list.reduce((a, b) => (Date.parse(a.booked_at) > Date.parse(b.booked_at) ? a : b));
      if (latest.state === "missed" && settled(latest)) resolved++;
    }
  }
  const spend = cents / 100,
    fee = PRICE_PER_SHOW[biz],
    booked = byLead.size;
  const cost = showCost(spend, booked, resolved, attended);
  return {
    through,
    spend,
    matched: paid.size,
    unmatched: linked.length - paid.size,
    booked,
    resolved,
    attended,
    billable,
    cost,
    share: cost === null ? null : cost / fee,
    roas: resolved ? ratio(billable * fee, spend) : null,
  };
}
