import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { collectPages } from "@/legal/lib/collect-pages";
import { PUBLIC_HOLIDAYS } from "@/data/au-public-holidays";
import { attribute } from "../ad-doctor/attribution";
import type { Feed } from "../ad-doctor/engine";
import { repNames, type Rep } from "../sales-director/evidence";
import { sydneyTodayISO } from "../timezone";
import { sydneyMidnight, addDays } from "../reporting-period";
import { handbook, type HairStage } from "./knowledge.server";
import { breakdown, ageGroup, type Diagnosis, type Sample } from "./diagnosis";
import { matchedLearning } from "./matched";
import { ownerText } from "./memory";
import type { Team, Card } from "./model";
import type { Span } from "./period";

const db = supabaseAdmin as unknown as SupabaseClient;
const day = (stamp: string | number) => sydneyTodayISO(new Date(stamp));
const optional = async <T>(fn: () => Promise<T>) => {
  try {
    return await fn();
  } catch {
    return null;
  }
};
const pages = async <T>(
  table: string,
  columns: string,
  key: string,
  from: string,
  until: string,
) =>
  collectPages<T>(
    (a, b) =>
      db
        .from(table)
        .select(columns)
        .gte(key, from)
        .lt(key, until)
        .order("id")
        .range(a, b) as unknown as PromiseLike<{
        data: T[] | null;
        error: { message: string } | null;
      }>,
  );
const asUTC = (d: string) => sydneyMidnight(d);

type Source = { name: string; campaign: string; key: string };
type Tracked = {
  id: string;
  created_at: string;
  ad_name: string | null;
  campaign_name: string | null;
  ad_set_name: string | null;
  snake?: string;
};
type Spend = Parameters<
  typeof import("../ad-doctor/feeds.server").delivery
>[1][number];
// Same matcher as the marketing dashboard. A bare campaign label never proves
// which creative delivered a lead. No full webhook, lead name or email selected.
const tracking =
  "id,created_at,ad_name,ad_set_name,campaign_name,snake:raw_payload->>ad_id,camel:raw_payload->>adId,nested:raw_payload->raw_payload->>ad_id,second:raw_payload->raw_payload->>adId,raw_ad:raw_payload->>ad_name,raw_set:raw_payload->>ad_set_name,raw_campaign:raw_payload->>campaign_name,source:raw_payload->>source,form:raw_payload->>form_name,nested_source:raw_payload->raw_payload->>source,nested_form:raw_payload->raw_payload->>form_name";
async function placements(biz: Team, samples: Sample[]) {
  const ids = Array.from(new Set(samples.map((s) => s.leadId)));
  if (!ids.length) return new Map<string, Source>();
  const leads: Tracked[] = [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60));
  const legal = biz === "legal";
  const through = day(Math.max(...samples.map((s) => s.call.ts)));
  const [, { delivery }, spend] = await Promise.all([
    Promise.all(
      Array.from({ length: 3 }, async () => {
        while (chunks.length) {
          const block = chunks.pop()!;
          const { data, error } = await db
            .from(legal ? "legal_client_leads" : "meta_leads")
            .select(tracking)
            .in("id", block);
          if (error || !data) throw Error("Attribution unavailable");
          leads.push(...(data as unknown as Tracked[]));
        }
      }),
    ),
    import("../ad-doctor/feeds.server"),
    pages<Spend>(
      legal ? "legal_ad_spend_daily" : "ad_spend_daily",
      "ad_id,ad_name,adset_name,campaign_name,location,spend_aud,date,impressions,source" +
        (legal ? ",creative_id" : ""),
      "date",
      "2000-01-01",
      addDays(through, 1),
    ),
  ]);
  const feed: Feed = {
    business: biz,
    today: through,
    start: null,
    end: through,
    ads: [],
    delivery: [],
    events: [],
    gaps: [],
    warnings: [],
  };
  delivery(feed, spend);
  const events = attribute(
    feed,
    leads.map((l) => ({
      id: l.id,
      created: l.created_at,
      name: l.ad_name,
      campaign: l.campaign_name,
      set: l.ad_set_name,
      tracking: l,
    })),
  );
  const ads = new Map(feed.ads.map((a) => [a.key, a]));
  const served = new Set(
    feed.delivery
      .filter((d) => d.impressions > 0 || d.spend > 0)
      .map((d) => d.day + ":" + d.key),
  );
  const result = new Map<string, Source>();
  for (const e of events) {
    const a = ads.get(e.key);
    if (!a?.id || a.changed || !served.has(e.day + ":" + a.key)) continue;
    result.set(e.lead, {
      key: a.key,
      name: ownerText(a.name).slice(0, 96),
      campaign: ownerText(a.campaign).slice(0, 96),
    });
  }
  return result;
}
export function leadContext(
  d: Diagnosis,
  sources: Map<string, Source> | null,
  question: string,
) {
  if (!d.facts.ageVerified) return { label: d.facts.label, verified: false };
  const rows = d.rows;
  const groups = new Map<string, { source: Source; rows: Sample[] }>();
  for (const s of rows) {
    const ad = sources?.get(s.leadId);
    if (!ad) continue;
    if (!groups.has(ad.key)) groups.set(ad.key, { source: ad, rows: [] });
    groups.get(ad.key)!.rows.push(s);
  }
  const ads = [...groups.values()].map(({ source, rows: g }) => ({
    name: source.name,
    campaign: source.campaign,
    ...breakdown(g),
    olderHeld: g.filter((s) => s.call.held && ageGroup(s.age) === 2).length,
    repeatHeld: g.filter((s) => s.call.held && s.previousDials > 0).length,
  }));
  const priority = (a: (typeof ads)[number]) =>
    Number(question.toLowerCase().includes(a.name.toLowerCase())) * 1000000 +
    a.held * 100 +
    a.dials;
  ads.sort((a, b) => priority(b) - priority(a));
  const byAttempts30d = ["None", "1–2", "3+"].map((priorDials, i) => ({
    priorDials,
    ...breakdown(
      rows.filter(
        (s) => (!s.previousDials ? 0 : s.previousDials < 3 ? 1 : 2) === i,
      ),
    ),
  }));
  return {
    label: d.facts.label,
    verified: true,
    comparison: matchedLearning(rows, sources),
    byAttempts30d,
    previousAnswer30d: breakdown(rows.filter((s) => s.previousAnswers > 0)),
    returning: breakdown(rows.filter((s) => s.returning)),
    adHistoryRead: sources !== null,
    adGroups: ads.length,
    matched: breakdown(rows.filter((s) => sources?.has(s.leadId))),
    unmatched: breakdown(rows.filter((s) => !sources?.has(s.leadId))),
    ads: ads.slice(0, 12),
  };
}
type Roster = {
  id: string;
  name: string;
  user_id?: string;
  created_at: string;
};
type Session = { rep_id: string; started_at: string };
type Coach = {
  rep_id: string;
  skill: string;
  action: string;
  created_at: string;
};
const dateList = (dates: string[]) => Array.from(new Set(dates)).sort();
async function staff(
  biz: Team,
  windows: Span[],
  names: string[],
  asOf: number,
) {
  const prefix = biz === "hair" ? "" : "legal_";
  const roster = await db
    .from(prefix + "sales_reps")
    .select("id,name,created_at" + (prefix ? ",user_id" : ""));
  if (roster.error || !roster.data) throw Error("No verified staff");
  const verified = names.flatMap((name) => {
    const target = name === "Peter" && prefix ? "Peter" : repNames[name as Rep];
    const found = (roster.data as unknown as Roster[]).filter(
      (r) => r.name === target,
    );
    return found.length === 1
      ? [
          {
            ...found[0],
            label: name,
            uid: prefix ? found[0].user_id : found[0].id,
          },
        ]
      : [];
  });
  const uids = verified.flatMap((x) => (x.uid ? [x.uid] : []));
  const from = asUTC(windows.map((s) => s.from).sort()[0]);
  const [sessions, training, coaching] = await Promise.all([
    optional(() =>
      pages<Session>(
        prefix + "rep_sessions",
        "rep_id,started_at",
        "started_at",
        from,
        new Date(asOf).toISOString(),
      ),
    ),
    optional(async () => {
      const r = await db
        .from(prefix + "rep_module_progress")
        .select("user_id,module_slug,module_complete")
        .in("user_id", uids);
      if (r.error) throw Error();
      return r.data;
    }),
    optional(async () => {
      const r = await db
        .from("sales_director_reviews")
        .select("rep_id,skill,action,created_at")
        .eq("business", biz)
        .in("action", [
          "coached",
          "missed",
          "applied",
          "unclear",
          "no_opportunity",
        ])
        .lte("created_at", new Date(asOf).toISOString())
        .order("created_at", { ascending: false })
        .limit(1000);
      if (r.error) throw Error();
      return r.data as Coach[];
    }),
  ]);
  return verified.map((x) => ({
    rep: x.label,
    accountCreated: day(x.created_at),
    trainingCompletedNow:
      training
        ?.filter((t) => t.user_id === x.uid && t.module_complete)
        .map((t) => t.module_slug) ?? null,
    sessionStarts: windows.map(({ from, through }) => {
      const dates = sessions
        ? dateList(
            sessions
              .filter((s) => s.rep_id === x.id)
              .map((s) => day(s.started_at))
              .filter((d) => d >= from && d <= through),
          )
        : null;
      return {
        from,
        through,
        distinctDays: dates?.length ?? null,
        mostRecent: dates?.slice(-14) ?? null,
      };
    }),
    recordedCoaching:
      coaching
        ?.filter((c) => c.rep_id === x.id)
        .slice(0, 8)
        .map((c) => ({
          date: day(c.created_at),
          skill: ownerText(c.skill),
          action: c.action,
        })) ?? null,
  }));
}
export async function coreContext(
  biz: Team,
  periods: Span[],
  q: string,
  names: string[],
  asOf: number,
) {
  const [staffFacts, stages] = await Promise.all([
    optional(() => staff(biz, periods, names, asOf)),
    optional(async () => {
      if (biz !== "hair") return [];
      const r = await db
        .from("call_stages")
        .select(
          "stage_no,name,job,moves,move_on,never_do,say_text,gun_tell,notes",
        )
        .order("stage_no");
      return (r.data ?? []) as HairStage[];
    }),
  ]);
  const manual = handbook(biz, q, stages ?? []);
  return {
    manual,
    staffFacts,
    sydneyPublicHolidays: PUBLIC_HOLIDAYS.NSW.filter((h) =>
      periods.some((p) => h.date >= p.from && h.date <= p.through),
    ),
  };
}
export async function sourcesFor(biz: Team, items: Diagnosis[]) {
  return optional(() =>
    placements(
      biz,
      items.flatMap((d) => d.rows),
    ),
  );
}
