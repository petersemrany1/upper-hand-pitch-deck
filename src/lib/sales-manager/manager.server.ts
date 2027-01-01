import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { addDays, sydneyMidnight } from "../reporting-period";
import { scoreAt, prepareCalendar } from "./calendar.server";
import { lengthInDays, validSpan, spanKey, type Span } from "./period";
import { sydneyTodayISO } from "../timezone";
import { clean } from "../sales-director/evidence";
import { consult, selectCalls, example } from "./analyst.server";
import {
  ageFilter,
  breakdown,
  questionScope,
  diagnose,
  ageEffect,
  type Sample,
} from "./diagnosis";
import type { Line } from "../sales-director/script";
import { linkReviewNames, score, unpack, type Packet } from "./audit.server";
import { buildReport } from "./insights.server";
import { enrich, checkEligibility } from "./process.server";
import { answerLocal, interpret } from "./conversation";
import {
  teams,
  refreshAge,
  type BusinessHistory,
  type ChatTurn,
  type Board,
  type CallRates,
  type Card,
  type Team,
  type Days,
  type Message,
  type Correction,
  type Call,
  type Review,
} from "./model";

const db = supabaseAdmin as unknown as SupabaseClient;
const report = () => db.from("sales_manager_report");
const feedback = () => db.from("sales_manager_feedback");
const iso = (ts: number) => new Date(ts).toISOString();
// The private cache contains derived labels and times only. Its key covers
// transcript, linked lead, reported duration and any channel correction.
type Feature = Pick<
  Call,
  | "revision"
  | "readable"
  | "requestStop"
  | "price"
  | "conflict"
  | "stages"
  | "obstacle"
  | "turns"
  | "safeAudio"
  | "anchors"
  | "humanStart"
  | "promisedDay"
>;
type Cache = Record<string, Feature>;
function feature(c: Call): Feature {
  const {
    revision,
    readable,
    requestStop,
    price,
    conflict,
    stages,
    obstacle,
    turns,
    safeAudio,
    anchors,
    humanStart,
    promisedDay,
  } = c;
  return {
    revision,
    readable,
    requestStop,
    price,
    conflict,
    stages,
    obstacle,
    turns: turns.filter((t) => !!t.stage),
    safeAudio,
    anchors,
    humanStart,
    promisedDay,
  };
}
const assertion = (ok: boolean) => {
  if (!ok) throw Error("The private report could not be verified.");
};
async function batches<T>(items: T[], run: (batch: T[]) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (i < items.length) {
        const start = i;
        i += 72;
        await run(items.slice(start, start + 72));
      }
    }),
  );
}
async function analyse(
  packets: Packet[],
  biz: Team,
  from: number,
  asOf: number,
  memory: Correction[],
  old: Cache,
  updated: Cache,
  calendar: NonNullable<Board["calendar"]>,
  selected?: number,
) {
  const source = unpack(packets, biz, from, asOf);
  await linkReviewNames(source, biz, async (b, name) =>
    (await import("../sales-director/review.server")).repId(b, name),
  );
  const initial = score(biz, source),
    byId = new Map(source.calls.map((c) => [c.id, c]));
  const legal = biz === "legal";
  const crm = initial.leads.filter(
    (l) =>
      l.paid || l.status === "did_not_qualify" || l.status === "disqualified",
  );
  const leads = new Map(source.leads.map((l) => [l.key, l]));
  const current = initial.rows.filter((c) => c.answered);
  // Fetch only answered sales calls. Derive observations in memory and discard
  // transcript and channel text before returning a card or writing a snapshot.
  const changed = current.filter((c) => {
    const previous = old[biz + ":" + c.id];
    if (!previous || !c.revision || previous.revision !== c.revision)
      return true;
    Object.assign(byId.get(c.id)!, previous);
    return false;
  });
  await batches(changed, async (calls) => {
    const ids = calls.map((c) => c.id);
    const [raw, marks] = await Promise.all([
      db
        .from(legal ? "legal_call_records" : "call_records")
        .select(
          legal
            ? "id,lead_id,transcript,body:call_analysis->>transcript"
            : "id,lead_id,body:call_analysis->>transcript",
        )
        .in("id", ids),
      legal
        ? Promise.resolve({ data: [], error: null })
        : db
            .from("sales_director_scripts")
            .select("call_id,lead_id,source_hash,turns")
            .eq("state", "ready")
            .in("call_id", ids),
    ]);
    assertion(!raw.error && !marks.error && raw.data?.length === ids.length);
    const lines = new Map((marks.data ?? []).map((m) => [m.call_id, m]));
    for (const row of (raw.data ?? []) as unknown as {
      id: string;
      lead_id: string;
      transcript?: string;
      body?: string;
    }[]) {
      const c = byId.get(row.id)!;
      assertion(leads.get(c.lead)?.id === row.lead_id);
      const text = row.transcript?.trim() || row.body || "",
        m = lines.get(row.id);
      const verified =
        m &&
        m.lead_id === row.lead_id &&
        Array.isArray(m.turns) &&
        m.source_hash === createHash("sha256").update(text).digest("hex");
      enrich(c, text, verified ? (m.turns as Line[]) : []);
    }
  });
  if (legal)
    await batches(crm, async (rows) => {
      const ids = rows.map((l) => l.id);
      const [records, assets] = await Promise.all([
        db.from("legal_client_leads").select("id,call_notes").in("id", ids),
        db
          .from("legal_client_asset_calculations")
          .select("lead_id,calculation")
          .in("lead_id", ids),
      ]);
      assertion(
        !records.error && !assets.error && records.data?.length === ids.length,
      );
      for (const l of rows) {
        const entries = assets.data!.filter((a) => a.lead_id === l.id);
        if (entries.length === 1)
          checkEligibility(
            biz,
            leads.get(l.key)!,
            records.data!.find((n) => n.id === l.id)?.call_notes ?? "",
            entries[0].calculation,
          );
      }
    });
  for (const c of current) updated[biz + ":" + c.id] = feature(byId.get(c.id)!);
  const history = score(biz, source);
  rememberScores(biz, asOf, from, history);
  const notes = await db
    .from("sales_director_reviews")
    .select("created_at,call_id,rep_id,skill,action")
    .eq("business", biz)
    .in("action", ["coached", "missed", "applied", "no_opportunity", "unclear"])
    .order("created_at", { ascending: false })
    .limit(1000);
  assertion(!notes.error && !!notes.data);
  history.reviews = notes.data!.map((r) => ({
    at: Date.parse(r.created_at),
    repId: r.rep_id,
    callId: r.call_id,
    skill: r.skill,
    action: r.action as Review["action"],
  }));
  if (selected) history.reviews = history.reviews.filter((r) => r.at <= asOf);
  const result = buildReport(history, asOf, memory, selected);
  if (!selected) prepareCalendar(source, history, asOf, from, memory, calendar);
  return result;
}
async function readMemory(biz: Team) {
  const { data, error } = await feedback()
    .select("decision,message")
    .eq("business", biz)
    .order("created_at", { ascending: false })
    .limit(100);
  assertion(!error && !!data);
  return (data as { decision: Correction; message: Message }[]).reverse();
}
// Use the same exclusions, paid attribution and cutoff as the displayed report.
// Keep only a small per-snapshot working set on this server, never transcripts.
const recentScores = new Map<
  string,
  { from: number; history: BusinessHistory }
>();
function rememberScores(
  biz: Team,
  end: number,
  from: number,
  h: BusinessHistory,
) {
  const key = biz + ":" + end;
  if (recentScores.size >= 6)
    recentScores.delete(recentScores.keys().next().value!);
  recentScores.set(key, {
    from,
    history: { ...h, rows: h.rows.map((c) => ({ ...c, cue: "" })) },
  });
}
async function scoreWindows(biz: Team, asOf: number, periods: Span[]) {
  const ends = periods.map((p) =>
    Math.min(asOf, Date.parse(sydneyMidnight(addDays(p.through, 1))) - 1),
  );
  const cached = ends.map((end, i) => {
    const entry = recentScores.get(biz + ":" + end);
    return entry && entry.from <= Date.parse(sydneyMidnight(periods[i].from))
      ? entry.history
      : undefined;
  });
  if (cached.every(Boolean)) return cached;
  const from = Math.min(
    ...periods.map((p) => Date.parse(sydneyMidnight(addDays(p.from, -30)))),
  );
  const [cache, packets] = await Promise.all([
    report().select("features").eq("singleton", true).single(),
    db.rpc("sales_manager_snapshot", { p_from: iso(from), p_until: iso(asOf) }),
  ]);
  assertion(!cache.error && !packets.error && Array.isArray(packets.data));
  const features: Cache = cache.data?.features ?? {};
  const source = unpack(packets.data as Packet[], biz, from, asOf);
  await linkReviewNames(source, biz, async (b, name) =>
    (await import("../sales-director/review.server")).repId(b, name),
  );
  for (const c of source.calls) {
    const match = features[biz + ":" + c.id];
    if (c.revision && match?.revision === c.revision) Object.assign(c, match);
  }
  return ends.map((end, i) => {
    if (cached[i]) return cached[i];
    const h = scoreAt(biz, source, end);
    rememberScores(biz, end, from, h);
    return h;
  });
}
async function evidenceFor(biz: Team, samples: Sample[], text: string) {
  if (!samples.length) return [];
  const legal = biz === "legal";
  const raw = await db
    .from(legal ? "legal_call_records" : "call_records")
    .select(
      legal
        ? "id,rep_id,lead_id,transcript,body:call_analysis->>transcript"
        : "id,rep_id,lead_id,body:call_analysis->>transcript",
    )
    .in(
      "id",
      samples.map((s) => s.call.id),
    );
  const result = (raw.error ? [] : (raw.data ?? [])) as unknown as {
    id: string;
    lead_id: string;
    rep_id: string;
    transcript?: string;
    body?: string;
  }[];
  return samples.map((s) => {
    const row = result.find(
      (r) =>
        r.id === s.call.id &&
        r.lead_id === s.leadId &&
        r.rep_id === s.call.repId,
    );
    return example(s, row?.transcript?.trim() || row?.body || "", text);
  });
}
async function calculate(
  asOf: number,
  updated: Cache,
  selected?: number,
): Promise<Board> {
  const through = sydneyTodayISO(new Date(asOf));
  const from = Date.parse(
    sydneyMidnight(addDays(through, -Math.max(119, (selected ?? 90) + 29))),
  );
  const [cache, { data, error }] = await Promise.all([
    report().select("features").eq("singleton", true).single(),
    db.rpc("sales_manager_snapshot", { p_from: iso(from), p_until: iso(asOf) }),
  ]);
  assertion(!cache.error && !!cache.data);
  const old: Cache = cache.data!.features ?? {};
  assertion(!error && Array.isArray(data));
  const reports = {} as Board["reports"];
  const calendar = { hair: {}, legal: {} };
  await Promise.all(
    teams.map(async (biz) => {
      const memory = await readMemory(biz);
      reports[biz] = await analyse(
        data as Packet[],
        biz,
        from,
        asOf,
        memory.map((m) => m.decision),
        old,
        updated,
        calendar,
        selected,
      );
    }),
  );
  if (selected) return { asOf, reports, version: 3 };
  // Keep the first observation of each complete Sydney week. The next
  // snapshot may have more information about late deposits.
  const complete = reports.hair[7].weeks![0];
  const saved = await db.from("sales_manager_weeks").upsert(
    {
      week: complete.through,
      metrics: { hair: complete, legal: reports.legal[7].weeks![0] },
    },
    { onConflict: "week", ignoreDuplicates: true },
  );
  assertion(!saved.error);
  return { asOf, reports, calendar, version: 3, hasRepReviews: true };
}

async function state(activate = false) {
  const { data, error } = await report()
    .select("report")
    .eq("singleton", true)
    .maybeSingle();
  assertion(!error);
  if (!data && activate) {
    const start = await report().upsert(
      { singleton: true },
      { onConflict: "singleton", ignoreDuplicates: true },
    );
    assertion(!start.error);
  }
  return { board: (data?.report ?? null) as Board | null };
}
async function refresh(owner: boolean, savedFirst = false) {
  const { board } = await state(owner),
    now = Date.now();
  // An owner page can render the latest completed snapshot immediately.
  // A separate guarded call handles stale snapshots. Scheduled jobs always refresh.
  if (
    owner &&
    board?.version === 3 &&
    (savedFirst ||
      (board.calendar && board.hasRepReviews && now - board.asOf < refreshAge))
  )
    return board;
  const lease = randomUUID();
  const claim = await report()
    .update({ lease, leased_at: iso(now) })
    .eq("singleton", true)
    .or("leased_at.is.null,leased_at.lt." + iso(now - 240000))
    .select("singleton")
    .maybeSingle();
  assertion(!claim.error);
  if (!claim.data) {
    if (board?.version === 3) return board;
    throw Error("Refresh already running");
  }
  try {
    const features: Cache = {};
    const result = await calculate(now, features);
    const saved = await report()
      .update({
        report: result,
        features,
        as_of: iso(now),
        lease: null,
        leased_at: null,
      })
      .eq("lease", lease)
      .select("singleton")
      .single();
    assertion(!saved.error && !!saved.data);
    return result;
  } catch (error) {
    await report().update({ lease: null, leased_at: null }).eq("lease", lease);
    throw error;
  }
}
// The home page only needs the counts behind the two rates. Never send
// individual records, coaching, alerts or the full calendar to the dashboard.
export async function ownerCallRates(
  span?: Span,
): Promise<Record<Team, CallRates>> {
  const live = await refresh(true);
  const board = span ? await forDates(live, span) : live;
  const n = span ? lengthInDays(span) : 90;
  const select = (biz: Team) => {
    const { answers, held, won, from, through } = board.reports[biz][n];
    if (span && (from !== span.from || through !== span.through))
      throw Error("Mismatched report dates");
    return { answers, held, won, from, through };
  };
  return { hair: select("hair"), legal: select("legal") };
}

export async function managerBoard() {
  const board = await refresh(true, true);
  return { ...board, notices: attentionKeys(board) };
}
export async function refreshManagerBoard() {
  const board = await refresh(true);
  return { ...board, notices: attentionKeys(board) };
}
// Calendar requests never replace the current report, its lease or weekly checkpoints.
// Only authorised requests reach this cache. A new live snapshot invalidates all dates.
const dated = new Map<string, Promise<Board>>();
async function forDates(board: Board, span: Span) {
  const today = sydneyTodayISO(new Date(board.asOf));
  if (!validSpan(span, today)) throw Error("Invalid dates.");
  const days = lengthInDays(span);
  if (span.through === today && board.reports.hair[days]) return board;
  const id = spanKey(span);
  if (board.calendar?.hair[id] && board.calendar.legal[id]) {
    return {
      asOf: board.asOf,
      reports: {
        hair: { [days]: board.calendar.hair[id] },
        legal: { [days]: board.calendar.legal[id] },
      },
    };
  }
  const key = board.asOf + ":" + span.from + ":" + span.through;
  const prior = dated.get(key);
  if (prior) return prior;
  const end = Math.min(
    board.asOf,
    Date.parse(sydneyMidnight(addDays(span.through, 1))) - 1,
  );
  const request = calculate(end, {}, days).catch((e) => {
    dated.delete(key);
    throw e;
  });
  if (dated.size >= 4) dated.delete(dated.keys().next().value!);
  dated.set(key, request);
  return request;
}
export async function managerDates(span: Span) {
  const board = await managerBoard();
  const result = await forDates(board, span);
  const n = lengthInDays(span);
  return {
    hair: result.reports.hair[n],
    legal: result.reports.legal[n],
    asOf: board.asOf,
  };
}
function attentionKeys(board: Board) {
  // The owner sees alerts and missed calls. A past sales objection alone doesn't warrant a notification.
  return teams.flatMap((biz) => {
    const c = board.reports[biz][90];
    return [
      ...c.alerts.map((a) => [a.title, a.detail]),
      ...c.recover
        .filter((r) => r.reason === "Missed callback")
        .map((r) => [r.caseId, r.due, String(r.at)]),
    ].map((items) =>
      createHash("sha256")
        .update(JSON.stringify([biz, ...items]))
        .digest("hex"),
    );
  });
}
export async function managerAttention() {
  const { board } = await state();
  if (board?.version !== 3) return { asOf: 0, keys: [] as string[] };
  return { asOf: board.asOf, keys: attentionKeys(board) };
}
export async function runTicket(ticket: string) {
  const claim = await db
    .from("sales_manager_jobs")
    .delete()
    .eq("ticket", ticket)
    .gte("created_at", iso(Date.now() - 300000))
    .select("ticket")
    .maybeSingle();
  if (claim.error || !claim.data) return;
  await refresh(false);
}
export async function askManager(
  biz: Team,
  days: Days,
  question: string,
  asOf: number,
  span?: Span,
  selectedRep?: string,
  thread: ChatTurn[] = [],
): Promise<Message> {
  const { board } = await state();
  if (
    !board ||
    board.asOf < asOf ||
    sydneyTodayISO(new Date(asOf)) !== sydneyTodayISO(new Date(board.asOf))
  )
    throw Error("Refresh the private report first.");
  asOf = board.asOf;
  const view = span ? await forDates(board, span) : board;
  const c = view.reports[biz][days];
  if (!c || (span && (c.from !== span.from || c.through !== span.through)))
    throw Error("Refresh the selected dates.");
  const chosen = selectedRep
    ? c.reps.find((r) => r.rep === selectedRep)
    : undefined;
  if (
    selectedRep &&
    !chosen &&
    !board.reports[biz][90].reps.some((r) => r.rep === selectedRep)
  )
    throw Error("No report for this rep.");
  const text = clean(question).trim().slice(0, 1800);
  assertion(!!text);
  if (text.toLowerCase() === "run private checks") {
    const { checkReport } = await import("./checks.server");
    return {
      text,
      at: Date.now(),
      answer: checkReport(c),
      focus: c.priority.key,
    };
  }
  const at = Date.now(),
    focus = c.priority.key;
  const roster = Array.from(
    new Set(
      [...c.reps, ...board.reports[biz][90].reps]
        .map((r) => r.rep)
        .concat(["Bec", "Nina", "Peter"]),
    ),
  );
  const { periods, pairs, reps } = questionScope(
    text,
    thread,
    c,
    sydneyTodayISO(new Date(asOf)),
    roster,
    selectedRep,
  );
  const decision = interpret(c, text, at);
  if (
    decision.scope !== "question" &&
    /^(?:no\b|nah\b|wrong\b|actually\b|(?:i )?disagree|you missed|that's wrong|focus on|instead\b|remember\b|always\b|stop\b|don't\b|dont\b|never\b)/i.test(
      text,
    ) &&
    !text.includes("?")
  ) {
    const subject = selectedRep ?? (reps.length === 1 ? reps[0] : undefined);
    if (subject) {
      decision.rep = subject;
      decision.scope = "case";
      decision.target = null;
    }
    const answer =
      answerLocal(c, text, [], decision, false, subject) ||
      "I’ve saved that as private feedback. Your process is unchanged.";
    const message = { text, answer, focus, at };
    const saved = await feedback().insert({ business: biz, decision, message });
    assertion(!saved.error);
    return message;
  }
  if (
    (biz === "hair" && /\blegal\b/i.test(text) && !/\bhair\b/i.test(text)) ||
    (biz === "legal" && /\bhair\b/i.test(text) && !/\blegal\b/i.test(text))
  )
    return {
      text,
      at,
      focus,
      answer:
        "Switch to " +
        (biz === "hair" ? "Legal" : "Hair") +
        " to ask about that business.",
    };
  const [reports, histories, memory] = await Promise.all([
    Promise.all(
      periods.map(async (p) =>
        p.from === c.from && p.through === c.through
          ? c
          : (await forDates(board, p)).reports[biz][lengthInDays(p)],
      ),
    ),
    scoreWindows(biz, asOf, periods).catch(() => []),
    readMemory(biz),
  ]);
  const subjects = reps.length ? reps : [undefined];
  const groups = reports.map((report, i) =>
    subjects.map((rep) => diagnose(report, rep, histories[i])),
  );
  const diagnoses = groups.flat();
  const comparisons = pairs.flatMap(([a, b]) =>
    subjects.map((_, i) => ageEffect(groups[a][i].facts, groups[b][i].facts)),
  );
  const filter = ageFilter(text, thread);
  const matchedAge = filter
    ? diagnoses
        .filter((d) => d.facts.ageVerified)
        .map((d) => ({
          label: d.facts.label + " · " + filter.label,
          ...breakdown(d.rows.filter(filter.matches)),
        }))
    : undefined;
  const math = [
    ...(matchedAge ?? []).map(
      (m) =>
        m.label +
        " · " +
        m.dials +
        " dials · Hold " +
        m.held +
        " of " +
        m.answers +
        " (" +
        m.hold +
        ") · Conversion " +
        m.won +
        " of " +
        m.held +
        " (" +
        m.conversion +
        ")",
    ),
    ...diagnoses.flatMap((d) => d.math),
    ...comparisons.map((x) =>
      x.calculation
        ? "Prior conversion rates at the new mix  " +
          x.calculation +
          " · Mix " +
          x.mixPoints +
          " points · Within age groups " +
          x.withinBandPoints +
          " points"
        : x.reason!,
    ),
  ];
  const examples = selectCalls(diagnoses, text, thread);
  const evidence = await evidenceFor(biz, examples, text);
  assertion(!filter || examples.every(filter.matches));
  const corrections = memory
    .filter(
      (m) =>
        m.decision.scope !== "question" &&
        (!m.decision.rep || reps.includes(m.decision.rep)),
    )
    .slice(-6)
    .map((m) => ({ rep: m.decision.rep, feedback: clean(m.message.text) }));
  const answer = await consult(biz, {
    asOfSydney: sydneyTodayISO(new Date(asOf)),
    filteredRep: selectedRep,
    reports: diagnoses.map((d) => d.facts),
    matchedAge,
    comparisons,
    corrections,
    thread: thread.map((t) => ({
      question: clean(t.text),
      answer: clean(t.answer),
    })),
    calls: evidence.map(({ rep, date, outcome, age, seconds, excerpt }, i) => ({
      number: i + 1,
      rep,
      date,
      outcome,
      leadAge: age,
      seconds,
      redactedExcerpt: excerpt,
      topics: examples[i].call.stages,
      obstacle: examples[i].call.obstacle,
    })),
    question: text,
  }).catch(() => null);
  if (answer) return { text, at, focus, ...answer, math, evidence };
  const local =
    periods.length === 1 && reports[0] === c && reps.length <= 1
      ? answerLocal(
          c,
          text,
          memory.map((m) => m.message),
          { ...decision, scope: "question", target: null },
          false,
          selectedRep,
        )
      : null;
  const facts = diagnoses.map((d) => d.math.slice(0, 3).join(" · ")).join("\n");
  return {
    at,
    focus,
    text,
    answer: local || facts,
    model: "data",
    math,
    evidence,
  };
}
