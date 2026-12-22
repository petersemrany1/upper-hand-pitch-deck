import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages as pages } from "@/legal/lib/collect-pages";
import { TEST_FIRM_ID } from "@/legal/lib/firm-portal-credits";
import { isExampleBooking as legalExample } from "@/legal/lib/booking-performance";
import { isExampleBooking as hairExample } from "../booking-performance";
import { sydneyTodayISO, APP_TIMEZONE } from "../timezone";
import type { Biz } from "../owner-dashboard";
import { messages, type History } from "../ad-doctor/visit-messages.server";
import { readVisitCalls } from "../ad-doctor/attendance.server";
import { conversation, quotes } from "../ad-doctor/visit-history";

import {
  hour,
  inspect,
  selectBookings,
  reportRange,
  type DateRange,
  type Booking,
  type Period,
  type Talk,
} from "./model";
import { rubyCategory, textCategory, type RubyCall } from "./categories";

async function bookings(hair: boolean, from: string): Promise<Booking[]> {
  const [places, reps, zones] = await Promise.all([
    hair
      ? pages((f, t) =>
          db
            .from("partner_clinics")
            .select("id,name:clinic_name")
            .order("id")
            .range(f, t),
        )
      : pages((f, t) =>
          db
            .from("legal_firms")
            .select("id,name:firm_name")
            .order("id")
            .range(f, t),
        ),
    hair
      ? pages((f, t) =>
          db.from("sales_reps").select("id,name").order("id").range(f, t),
        )
      : pages((f, t) =>
          db.from("legal_sales_reps").select("id,name").order("id").range(f, t),
        ),
    hair
      ? pages((f, t) =>
          db
            .from("clinic_reminder_settings")
            .select("id:clinic_id,timezone")
            .order("clinic_id")
            .range(f, t),
        )
      : pages((f, t) =>
          db
            .from("legal_firm_reminder_settings")
            .select("id:firm_id,timezone")
            .order("firm_id")
            .range(f, t),
        ),
  ]);
  // Include later appointments outside the watch window to suppress duplicate recovery prompts.
  const rows = hair
    ? (
        await pages((f, t) =>
          db
            .from("clinic_appointments")
            .select(
              "id,lead_id,clinic_id,booking_rep_id,patient_name,booked_at,created_at,appointment_date,appointment_time,disqualified_at,outcome",
            )
            .gte("appointment_date", from)
            .order("id")
            .range(f, t),
        )
      )
        .filter((r) => !hairExample(r.patient_name))
        .map((r) => ({
          ...r,
          place: r.clinic_id,
          name: r.patient_name,
          status: "",
        }))
    : (
        await pages((f, t) =>
          db
            .from("legal_firm_appointments")
            .select(
              "id,lead_id,firm_id,booking_rep_id,client_name,created_at,appointment_date,appointment_time,disqualified_at,outcome,status",
            )
            .gte("appointment_date", from)
            .order("id")
            .range(f, t),
        )
      )
        .filter(
          (r) =>
            r.firm_id !== TEST_FIRM_ID && !legalExample(r.client_name ?? ""),
        )
        .map((r) => ({
          ...r,
          place: r.firm_id,
          name: r.client_name,
          booked_at: r.created_at,
        }));
  return rows.map((r) => ({
    ...r,
    name: r.name?.trim() || "Name unavailable",
    zone: zones.find((z) => z.id === r.place)?.timezone,
    location:
      places.find((p) => p.id === r.place)?.name || "Location unavailable",
    rep: reps.find((p) => p.id === r.booking_rep_id)?.name || "Rep unknown",
  }));
}

type Calls = Array<Awaited<ReturnType<typeof readVisitCalls>>[number]>;
function talks(
  rows: Calls,
  booking: Booking,
  at: number | null,
  all: Booking[],
  history: History | undefined,
  now: number,
): Talk[] {
  if (!booking.lead_id || !at) return [];
  const related = all.filter(
    (v) => v.id !== booking.id && v.lead_id === booking.lead_id,
  );
  // Include the conversation in which the appointment was made. Do not
  // attach unrelated earlier dials, overlapping bookings or later rebooks.
  const booked = Date.parse(booking.created_at);
  const end = Math.min(
    now,
    history?.end ?? at + 72 * hour,
    ...related.map((v) => Date.parse(v.created_at)).filter((t) => t > booked),
  );
  const changed = Date.parse(history?.confirmation?.changed ?? "");
  const start = changed > booked + 60000 ? changed : booked;
  return rows
    .filter((c) => c.lead_id === booking.lead_id)
    .flatMap((c) => {
      const time = Date.parse(c.created_at),
        seconds = c.duration_seconds ?? 0;
      if (
        !Number.isFinite(time) ||
        time >= end ||
        time + seconds * 1000 < start ||
        time > at + 72 * hour
      )
        return [];
      const text = typeof c.transcript === "string" ? c.transcript : "";
      if (
        !conversation({
          text,
          seconds,
          status: c.status,
          outcome: "outcome" in c ? c.outcome : null,
          disposition: "disposition" in c ? c.disposition : null,
        })
      )
        return [];
      return [
        {
          id: c.id,
          at: c.created_at,
          date: c.created_at.slice(0, 10),
          seconds,
          recorded: !!(c.recording_url || c.recording_sid),
          reviewed: true,
          topics: [],
          phase:
            time >= at
              ? "After visit time"
              : time + seconds * 1000 < at
                ? "Before visit"
                : "At visit time",
          excerpts: quotes(text),
        },
      ];
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export async function attendanceReport(
  biz: Biz,
  period: Period,
  now = new Date(),
  custom?: DateRange,
) {
  const hair = biz === "hair",
    today = sydneyTodayISO(now),
    { from, through } = reportRange(today, period, custom);
  const all = await bookings(hair, from);
  const { missed, attended, upcoming, unmarked, uncertain, later } =
    selectBookings(all, biz, today, from, now, through);
  const review = [...attended, ...missed];
  const trails = new Map<string, History>();
  const ruby = new Map<string, RubyCall[]>();
  const offline = new Set<string>();
  const calls: Calls = [];
  const leads = [
    ...new Set(missed.flatMap((v) => (v.lead_id ? [v.lead_id] : []))),
  ];
  // Preserve verified appointment totals even if a supporting source is down.
  // Limit the number of parallel requests and isolate failures per batch.
  const fetchMessages = async (start: number) => {
    for (let i = start; i < review.length; i += 60) {
      const batch = review.slice(i, i + 30);
      try {
        const result = await messages(batch, hair, all);
        for (const [id, h] of result) trails.set(id, h);
      } catch {
        /* missing histories display as unavailable */
      }
    }
  };
  const fetchCalls = async () => {
    for (let i = 0; i < leads.length; i += 40) {
      const batch = leads.slice(i, i + 40);
      try {
        calls.push(...(await readVisitCalls(hair, batch)));
      } catch {
        for (const lead of batch) offline.add(lead);
      }
    }
  };
  const fetchRuby = async () => {
    if (!hair) return;
    for (let i = 0; i < review.length; i += 40) {
      const ids = review.slice(i, i + 40).map((v) => v.id);
      try {
        const result = await pages((f, t) =>
          db
            .from("appointment_ai_calls")
            .select(
              "id,appointment_id,revision,created_at,ended_at,updated_at,answered,outcome,status,disconnection_reason",
            )
            .in("appointment_id", ids)
            .order("id")
            .range(f, t),
        );
        for (const id of ids)
          ruby.set(
            id,
            result.filter((c) => c.appointment_id === id),
          );
      } catch {
        /* unavailable remains distinct from no call logged */
      }
    }
  };
  await Promise.all([
    fetchMessages(0),
    fetchMessages(30),
    fetchCalls(),
    fetchRuby(),
  ]);
  function basic(v: (typeof review)[number]) {
    return {
      id: v.id,
      lead: v.lead_id,
      name: v.name,
      place: v.location,
      rep: v.rep,
      at: v.at,
      day: v.appointment_date!,
      zone: v.zone ?? APP_TIMEZONE,
      fallbackZone: !v.zone,
    };
  }
  function detail(v: (typeof review)[number]) {
    const h = trails.get(v.id),
      future = v.upcoming,
      result = future ? null : later(v),
      evidence = inspect(h, v.at, +now, future, result);
    return {
      ...basic(v),
      later: result,
      ...evidence,
      textCategory: textCategory(evidence),
      ruby: rubyCategory(hair, ruby.get(v.id), h, v.at, +now),
      calls:
        future || !v.lead_id || offline.has(v.lead_id) || !v.at
          ? null
          : talks(calls, v, v.at, all, h, +now),
    };
  }
  return {
    today,
    from,
    through,
    asOf: now.toISOString(),
    business: biz,
    days: Math.round((Date.parse(through) - Date.parse(from)) / 86400000) + 1,
    attended: attended.length,
    shown: attended
      .map(detail)
      .sort((a, b) => b.day.localeCompare(a.day) || (b.at ?? 0) - (a.at ?? 0)),
    upcoming: upcoming.map(basic).sort((a, b) => a.at! - b.at!),
    missed: missed
      .map(detail)
      .sort((a, b) => b.day.localeCompare(a.day) || (b.at ?? 0) - (a.at ?? 0)),
    unmarked: unmarked.map(basic).sort((a, b) => b.day.localeCompare(a.day)),
    uncertain: uncertain.map(basic),
  };
}
export type AttendanceReport = Awaited<ReturnType<typeof attendanceReport>>;
export type Case = AttendanceReport["missed"][number];
