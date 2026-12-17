import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { collectPages } from "@/legal/lib/collect-pages";
import {
  compare,
  investigate,
  type Business,
  type Feed,
  type Call,
} from "./engine";
import { mentions } from "./evidence";
import { z } from "zod";

type Store = {
  public: {
    Tables: {
      ad_doctor_reviews: {
        Row: Note;
        Insert: Omit<Note, "created_at"> & { created_at?: string };
        Update: Partial<Note>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};
type Note = {
  business: Business;
  kind: "pulse" | "day" | "week" | "month" | "audio" | "video";
  reference: string;
  payload: Record<string, unknown>;
  created_at: string;
};
const table = () =>
  (supabaseAdmin as unknown as SupabaseClient<Store>).from("ad_doctor_reviews");
const review = z.object({
  seconds: z.number().min(0),
  evidence: z.string().max(1400),
  hypothesis: z.string().max(1400),
  test: z.string().max(1400),
});
const insight = z.object({
  title: z.string(),
  name: z.string(),
  why: z.string(),
  from: z.string().nullable(),
  through: z.string(),
});
export async function enrich(f: Feed) {
  if (process.env.AD_DOCTOR_HISTORY === "false") return;
  try {
    const [media, reports] = await Promise.all([
      collectPages((a, b) =>
        table()
          .select("kind,reference,payload")
          .eq("business", f.business)
          .in("kind", ["audio", "video"])
          .order("kind")
          .order("reference")
          .range(a, b),
      ),
      table()
        .select("kind,created_at,payload")
        .eq("business", f.business)
        .in("kind", ["day", "week", "month"])
        .order("created_at", { ascending: false })
        .limit(42),
    ]);
    if (reports.error) throw reports.error;
    const audio = new Map(
      media
        .filter((m) => m.kind === "audio")
        .map((m) => [m.reference, m.payload]),
    );
    for (const e of f.events)
      for (const c of e.calls) {
        const result = review.safeParse(audio.get(c.id));
        if (!result.success) continue;
        c.analysis = result.data;
        c.reviewed = true;
        c.topics = [
          ...new Set([...c.topics, ...mentions(result.data.evidence)]),
        ];
      }
    for (const a of f.ads) {
      const v = media.find(
        (x) => x.kind === "video" && x.reference === a.video,
      );
      if (v?.payload.test && typeof v.payload.test === "string")
        a.videoTest = v.payload.test;
    }
    f.reports = reports.data.flatMap((r) => {
      const parsed = insight.safeParse(r.payload);
      return parsed.success
        ? [{ ...parsed.data, kind: r.kind, date: r.created_at }]
        : [];
    });
  } catch {
    f.reviewError = true;
  }
}
async function store(
  business: Business,
  kind: Note["kind"],
  reference: string,
  payload: Record<string, unknown>,
) {
  const { error } = await table().upsert(
    {
      business,
      kind,
      reference,
      payload,
      created_at: new Date().toISOString(),
    },
    { onConflict: "business,kind,reference" },
  );
  if (error) throw Error("Review could not be stored.");
}
export async function saveCall(
  business: Business,
  id: string,
  result: NonNullable<Call["analysis"]>,
) {
  if (process.env.AD_DOCTOR_HISTORY !== "false")
    await store(business, "audio", id, result);
}
async function claim(
  business: Business,
  kind: "audio" | "video",
  reference: string,
) {
  const { error } = await table().insert({
    business,
    kind,
    reference,
    payload: { state: "attempted" },
  });
  if (error && error.code !== "23505") throw Error("Review queue unavailable.");
  return !error;
}
// Cron calls rotate through businesses. Missing provider flags mean no paid calls.
// Claims prevent duplicate processing on overlap. Failed media stay inspectable
// and can be retried explicitly, without an unbounded automatic retry loop.
export async function run(business: Business) {
  if (process.env.AD_DOCTOR_HISTORY === "false")
    throw Error("History not enabled.");
  const { loadFeed } = await import("./feeds.server");
  const f = await loadFeed(business);
  if (f.reviewError || !f.end) throw Error("Cannot verify history.");
  await snapshot(f);
  if (!process.env.AD_DOCTOR_GEMINI_KEY || !process.env.AD_DOCTOR_GEMINI_MODEL)
    return;
  const { call, watch } = await import("./advisor.server");
  const media = await collectPages((lo, hi) =>
    table()
      .select("kind,reference")
      .eq("business", business)
      .in("kind", ["audio", "video"])
      .order("kind")
      .order("reference")
      .range(lo, hi),
  );
  const done = new Set(media.map((x) => x.kind + ":" + x.reference));
  if (
    process.env.AD_DOCTOR_REVIEW_CALLS === "true" &&
    process.env.AD_DOCTOR_AUTO_AUDIO === "true"
  ) {
    const queue = f.events
      .filter((e) => e.key)
      .flatMap((e) => {
        const best = investigate(e).best;
        return e.calls
          .filter(
            (c) => c.recorded && !c.analysis && !done.has("audio:" + c.id),
          )
          .map((c) => ({
            id: c.id,
            lead: e.lead,
            rank: c.id === best ? 2 : e.missedDates.length ? 1 : 0,
            date: c.date,
          }));
      })
      .sort((a, b) => b.rank - a.rank || b.date.localeCompare(a.date));
    const next = queue[0];
    if (next && (await claim(business, "audio", next.id))) {
      const result = await call({
        business,
        id: next.id,
        lead: next.lead,
        analyse: true,
      });
      if (result.assessment)
        await saveCall(business, next.id, result.assessment);
    }
  }
  if (process.env.AD_DOCTOR_AUTO_VIDEO === "true") {
    const a = f.ads
      .slice()
      .sort((x, y) => Number(!!y.live) - Number(!!x.live))
      .find((a) => a.video && !done.has("video:" + a.video));
    if (a?.video && (await claim(business, "video", a.video))) {
      const { source } = await import("./meta.server");
      const url = await source(business, a.id, a.video);
      const file = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      const size = Number(file.headers.get("content-length"));
      if (
        !file.ok ||
        !size ||
        size > 13000000 ||
        !file.headers.get("content-type")?.startsWith("video/mp4")
      )
        throw Error("Use Studio to review this video.");
      const result = await watch({
        content: Buffer.from(await file.arrayBuffer()).toString("base64"),
        mime: "video/mp4",
        duration: 1800,
      });
      const { captions, ...analysis } = result;
      await store(business, "video", a.video, analysis);
    }
  }
}

// Also record the first verified review on opening a business. This still works
// on deployments where the separate background job has not been installed.
export async function snapshot(f: Feed, opening = false) {
  if (!f.end || f.reviewError || process.env.AD_DOCTOR_HISTORY === "false")
    return;
  const clock = Number(
    new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );
  const weekday = new Date(f.today + "T12:00:00Z").getUTCDay();
  const jobs: [Note["kind"], number][] = [["pulse", 3]];
  if (clock >= 7) jobs.push(["day", 3]);
  if (weekday === 1 && clock >= 7) jobs.push(["week", 7]);
  if (f.today.endsWith("-01") && clock >= 7) jobs.push(["month", 30]);
  for (const [kind, days] of jobs) {
    if (
      opening &&
      (kind === "pulse" ||
        f.reports?.some((r) => r.kind === kind && r.through === f.today))
    )
      continue;
    const report = compare(f, days, "", "auto"),
      first = report.rows.find((a) => a.now.leads || a.now.spend);
    if (first)
      await store(f.business, kind, kind === "pulse" ? "current" : f.today, {
        title: first.move.title,
        why: first.move.why,
        name: first.name,
        from: report.from || f.start,
        through: f.today,
        issues: report.warnings,
        stats: first.now,
      });
  }
}
