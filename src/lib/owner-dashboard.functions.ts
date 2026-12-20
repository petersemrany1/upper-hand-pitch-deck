import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isOwnerEmail, LEGAL_GOAL_YEAR, type LegalMonth } from "./owner-dashboard";

// Everything on Peter's morning page that the two Numbers reports don't
// already give: the Legal shows goal by month (shows marked + packs bought),
// show rates, yesterday's pulse, today's consults and shows owed to firms.
// Owner only: refused for every other login, admins included.

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Input = z.object({ from: day, to: day });

const TEST_FIRM_ID = "7102a000-7729-4141-965c-8ba2d946d3e5";
const exampleName = (s: string | null | undefined) => /\b(test|demo)\b/i.test(s ?? "");
const hairExample = (s: string | null | undefined) => /test|demo/i.test(s ?? "");

type LegalAppt = {
  id: string; firm_id: string | null; lead_id: string | null; client_name: string | null; created_at: string;
  appointment_date: string | null; appointment_time: string | null; status: string; outcome: string | null; disqualified_at: string | null;
};

export const getOwnerOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const email = (context.claims as Record<string, unknown> | undefined)?.email as string | undefined;
    if (!isOwnerEmail(email)) throw new Error("Forbidden");

    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { sydneyTodayISO } = await import("./timezone");
    const { addDays, sydneyMidnight } = await import("./reporting-period");
    const { readAllPages } = await import("./parallel-reads");
    const { deduplicateNoShows } = await import("@/legal/lib/firm-no-shows");
    const { dashboardShows } = await import("@/legal/lib/dashboard-shows");

    const today = sydneyTodayISO();
    const yesterday = addDays(today, -1);
    const firstMonth = today.slice(0, 7) < `${LEGAL_GOAL_YEAR}-01` ? today.slice(0, 7) : `${LEGAL_GOAL_YEAR}-01`;
    const months: string[] = [];
    for (let [y, m] = firstMonth.split("-").map(Number); y < LEGAL_GOAL_YEAR || (y === LEGAL_GOAL_YEAR && m <= 12); m === 12 ? ((y += 1), (m = 1)) : (m += 1)) {
      months.push(`${y}-${String(m).padStart(2, "0")}`);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const any = db as any;
    const all = <T,>(table: string, columns: string, scope?: (q: any) => any) => // eslint-disable-line @typescript-eslint/no-explicit-any
      readAllPages<T>((a, b) => {
        let q = any.from(table).select(columns);
        if (scope) q = scope(q);
        return q.order("id").range(a, b);
      }, 1000);

    const ySince = sydneyMidnight(yesterday), yUntil = sydneyMidnight(today);
    const [legalAppts, legalPacks, legalFirms, legalLeadsY, hairInPeriod, hairBookedY, hairToday, hairLeadsY] = await Promise.all([
      all<LegalAppt>("legal_firm_appointments", "id,firm_id,lead_id,client_name,created_at,appointment_date,appointment_time,status,outcome,disqualified_at"),
      all<{ id: string; firm_id: string; pack_size: number; status: string; purchased_at: string; price_per_show: number | null; price_per_show_cents: number | null }>(
        "legal_firm_packs", "id,firm_id,pack_size,status,purchased_at,price_per_show,price_per_show_cents"),
      all<{ id: string; firm_name: string; is_active: boolean }>("legal_firms", "id,firm_name,is_active"),
      all<{ id: string; first_name: string | null; last_name: string | null; firm_id: string | null }>(
        "legal_client_leads", "id,first_name,last_name,firm_id", (q) => q.gte("created_at", ySince).lt("created_at", yUntil)),
      all<{ id: string; outcome: string | null; disqualified_at: string | null; patient_name: string | null }>(
        "clinic_appointments", "id,outcome,disqualified_at,patient_name", (q) => q.gte("appointment_date", data.from).lte("appointment_date", data.to)),
      all<{ id: string; patient_name: string | null }>(
        "clinic_appointments", "id,patient_name", (q) => q.gte("booked_at", ySince).lt("booked_at", yUntil)),
      all<{ id: string; patient_name: string | null; outcome: string | null; disqualified_at: string | null }>(
        "clinic_appointments", "id,patient_name,outcome,disqualified_at", (q) => q.eq("appointment_date", today)),
      all<{ id: string; first_name: string | null; last_name: string | null; campaign_name: string | null }>(
        "meta_leads", "id,first_name,last_name,campaign_name", (q) => q.gte("created_at", ySince).lt("created_at", yUntil)),
    ]);

    // ---- Legal: one clean list, the Numbers report's rules ----
    const appts = legalAppts.filter((a) => a.firm_id !== TEST_FIRM_ID && !exampleName(a.client_name));
    const live = appts.filter((a) => a.status !== "cancelled" && !a.disqualified_at && a.outcome !== "disqualified");
    const showed = (a: LegalAppt) => a.outcome === "show" || a.outcome === "signed" || a.status === "showed";
    const noShow = (a: LegalAppt) => a.outcome === "noshow" || a.status === "no_show";
    const noShowIds = new Set(deduplicateNoShows(live.filter(noShow)).map((a) => a.id));

    const byMonth = new Map<string, LegalMonth>(months.map((m) => [m, { month: m, shows: 0, bookedIn: 0, awaiting: 0, noShows: 0, soldShows: 0, soldPacks: 0, soldValue: 0 }]));
    for (const a of live) {
      const d = a.appointment_date?.slice(0, 10);
      const row = d ? byMonth.get(d.slice(0, 7)) : undefined;
      if (!row || !d) continue;
      if (showed(a)) row.shows++;
      else if (noShow(a)) { if (noShowIds.has(a.id)) row.noShows++; }
      else if (d >= today) row.bookedIn++;
      else row.awaiting++;
    }
    for (const p of legalPacks) {
      if (p.firm_id === TEST_FIRM_ID || (p.status !== "active" && p.status !== "completed")) continue;
      const price = p.price_per_show_cents != null ? p.price_per_show_cents / 100 : Number(p.price_per_show ?? 0);
      if (!(price > 0)) continue; // free / trial packs are not purchases
      const row = byMonth.get(sydneyTodayISO(new Date(p.purchased_at)).slice(0, 7));
      if (!row) continue;
      row.soldShows += p.pack_size;
      row.soldPacks += 1;
      row.soldValue += p.pack_size * price;
    }

    const inPeriod = (d: string | null) => !!d && d.slice(0, 10) >= data.from && d.slice(0, 10) <= data.to;
    const legalPeriod = live.filter((a) => inPeriod(a.appointment_date));
    const legalRate = {
      showed: legalPeriod.filter(showed).length,
      noShows: legalPeriod.filter((a) => noShowIds.has(a.id)).length,
    };

    const owed = dashboardShows(
      legalFirms.filter((f) => f.id !== TEST_FIRM_ID),
      legalPacks.map((p) => ({ firm_id: p.firm_id, pack_size: p.pack_size, status: p.status })),
      appts,
    );

    // ---- Hair ----
    const hairReal = hairInPeriod.filter((a) => !hairExample(a.patient_name) && !a.disqualified_at && a.outcome !== "disqualified");
    const hairRate = {
      showed: hairReal.filter((a) => a.outcome === "show" || a.outcome === "proceeded").length,
      noShows: hairReal.filter((a) => a.outcome === "noshow" || a.outcome === "no_show").length,
    };
    const hairTestLead = (l: { first_name: string | null; last_name: string | null; campaign_name: string | null }) =>
      (l.first_name ?? "").toLowerCase() === "test" || (l.last_name ?? "").toLowerCase().startsWith("test") || (l.campaign_name ?? "").toLowerCase().startsWith("test");

    return {
      today,
      legalMonths: months.map((m) => byMonth.get(m)!),
      showRates: { hair: hairRate, legal: legalRate },
      yesterday: {
        date: yesterday,
        hair: { leads: hairLeadsY.filter((l) => !hairTestLead(l)).length, bookings: hairBookedY.filter((a) => !hairExample(a.patient_name)).length },
        legal: {
          leads: legalLeadsY.filter((l) => l.firm_id !== TEST_FIRM_ID && !exampleName(`${l.first_name ?? ""} ${l.last_name ?? ""}`)).length,
          bookings: appts.filter((a) => a.created_at >= ySince && a.created_at < yUntil).length,
        },
      },
      consultsToday: {
        hair: hairToday.filter((a) => !hairExample(a.patient_name) && !a.disqualified_at && a.outcome !== "disqualified").length,
        legal: live.filter((a) => a.appointment_date?.slice(0, 10) === today).length,
      },
      legalOwed: { remaining: owed.remaining, booked: owed.booked, toBook: owed.toBook, firms: owed.rows.length },
    };
  });
