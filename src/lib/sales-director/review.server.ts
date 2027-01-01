import {
  bestExample,
  returnDial,
  eligible,
  enquiryAge,
  paymentRisk,
  timedMarks,
  type Candidate,
} from "./matching";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { addDays, sydneyMidnight } from "@/lib/reporting-period";
import { sydneyTodayISO } from "@/lib/timezone";
import {
  attending,
  canReview,
  matureCases,
  compareWindows,
  cues,
  overview,
  reached,
  repNames,
  reviewedOutcome,
  status,
  story,
  type Business,
  type Rep,
  type Call,
  type Lead,
  type Target,
  type Topic,
  type Qualification,
  implementation,
  type FollowCheck,
} from "./evidence";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  recoveredPause,
  followThrough,
  messageFlag,
  type MessageFlag,
} from "./recovery";
import { callSignals, disposition } from "./signals";
import { relevantExample, type PaidMoment } from "./diagnosis";
import { matchQuestion, paidQuestions } from "./example.server";
import { legalEnv } from "@/legal/runtime/env";

export type Filter = {
  biz: Business;
  rep: Rep;
  days: number;
  target: Target;
  yesterday?: boolean;
  through?: string;
  day?: string;
};
export type Note = {
  business: Business;
  rep_id: string;
  call_id: string;
  lead_id: string;
  created_at: string;
  skill: Topic;
  action:
    | "approve"
    | "reject"
    | "correct"
    | "coached"
    | "applied"
    | "missed"
    | "no_opportunity"
    | "unclear"
    | "qualify"
    | "exclude"
    | "reset";
  note: string;
};
const pageSize = 400;
async function paged<T>(
  page: (
    a: number,
    b: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const out: T[] = [];
  for (let start = 0; ; ) {
    const { data, error } = await page(start, start + pageSize - 1);
    if (error || !data)
      throw new Error(
        "The portal could not verify all records. No partial figures shown.",
      );
    out.push(...data);
    if (!data.length || data.length < pageSize) break;
    start += data.length;
  }
  return out;
}
const date = (s: string | null) => (s ? Date.parse(s) : null);
// Do not trust user-supplied email, role, rep names, or model-generated IDs.
export async function authorize(id: string, token: string) {
  if (!canReview(id, "admin")) throw new Error("Private review only");
  const { data, error } = await db.auth.getUser(token);
  if (error || data.user?.id !== id || !data.user?.email)
    throw new Error("Session expired");
  const me = await db
    .from("sales_reps")
    .select("role,is_active")
    .eq("email", data.user.email)
    .single();
  if (me.error || !me.data?.is_active || !canReview(id, me.data.role))
    throw new Error("Private review only");
}
export async function repId(biz: Business, rep: Rep) {
  const row = await db
    .from(biz === "hair" ? "sales_reps" : "legal_sales_reps")
    .select("id")
    .eq("name", biz === "legal" && rep === "Peter" ? "Peter" : repNames[rep])
    .single();
  if (row.error || !row.data)
    throw new Error("Could not verify this rep in this business");
  return row.data.id;
}
async function calls(
  biz: Business,
  from: string,
  to: string,
  rep: string,
  lead?: string | string[],
): Promise<Call[]> {
  if (biz === "hair") {
    const q = () =>
      db
        .from("call_records")
        .select(
          "id,lead_id,rep_id,called_at,duration_seconds,duration,status,outcome,direction,recording_sid,recording_url",
        )
        .not("lead_id", "is", null)
        .gte("called_at", from)
        .lt("called_at", to)
        .order("called_at")
        .order("id");
    const rows = await paged((a, b) =>
      (lead
        ? q().in("lead_id", typeof lead === "string" ? [lead] : lead)
        : q().eq("rep_id", rep)
      ).range(a, b),
    );
    return rows.map((c) => ({
      id: c.id,
      lead: c.lead_id!,
      rep: c.rep_id ?? "",
      at: Date.parse(c.called_at),
      secs: c.duration_seconds ?? c.duration ?? 0,
      status: c.status ?? "",
      outcome: c.outcome ?? "",
      outbound: c.direction === "outbound",
      recorded: !!(c.recording_sid || c.recording_url),
    }));
  }
  const q = () =>
    db
      .from("legal_call_records")
      .select(
        "id,lead_id,rep_id,created_at,duration_seconds,call_status,direction,recording_sid,recording_url",
      )
      .not("lead_id", "is", null)
      .gte("created_at", from)
      .lt("created_at", to)
      .order("created_at")
      .order("id");
  const rows = await paged((a, b) =>
    (lead
      ? q().in("lead_id", typeof lead === "string" ? [lead] : lead)
      : q().eq("rep_id", rep)
    ).range(a, b),
  );
  return rows.map((c) => ({
    id: c.id,
    lead: c.lead_id!,
    rep: c.rep_id ?? "",
    at: Date.parse(c.created_at),
    secs: c.duration_seconds ?? 0,
    status: c.call_status ?? "",
    outcome: "",
    outbound: c.direction === "outbound",
    recorded: !!(c.recording_sid || c.recording_url),
  }));
}
async function leads(biz: Business, ids: string[], notes: Note[]) {
  const out: Lead[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const batch = ids.slice(i, i + 90);
    const [people, appointments] = await Promise.all([
      paged((a, b) =>
        db
          .from(biz === "hair" ? "meta_leads" : "legal_client_leads")
          .select(
            "id,first_name,last_name,created_at,status,ad_name,rep_id,deposit_paid_at,callback_scheduled_at",
          )
          .in("id", batch)
          .order("id")
          .range(a, b),
      ),
      biz === "hair"
        ? paged((a, b) =>
            db
              .from("clinic_appointments")
              .select(
                "id,lead_id,booking_rep_id,booked_at,outcome,disqualified_at",
              )
              .in("lead_id", batch)
              .order("booked_at")
              .order("id")
              .range(a, b),
          )
        : paged((a, b) =>
            db
              .from("legal_firm_appointments")
              .select(
                "id,lead_id,booking_rep_id,created_at,status,outcome,disqualified_at",
              )
              .in("lead_id", batch)
              .order("created_at")
              .order("id")
              .range(a, b),
          ),
    ]);
    for (const l of people) {
      if (
        /\b(test|demo)\b/i.test([l.first_name, l.last_name].join(" ")) ||
        l.status === "already_booked"
      )
        continue;
      const ap = appointments.find((a) => a.lead_id === l.id);
      const result =
        ap && "status" in ap && ap.status === "cancelled"
          ? "cancelled"
          : ap?.disqualified_at
            ? "disqualified"
            : (ap?.outcome ?? (ap && "status" in ap ? ap.status : null));
      const manual = notes.find(
        (n) =>
          n.lead_id === l.id &&
          ["qualify", "exclude", "reset"].includes(n.action),
      );
      const qualified: Qualification =
        manual?.action === "qualify"
          ? "yes"
          : manual?.action === "exclude" ||
              (!manual &&
                (l.status === "did_not_qualify" || result === "disqualified"))
            ? "no"
            : "unknown";
      out.push({
        id: l.id,
        name:
          [
            l.first_name?.trim().split(/\s+/)[0],
            l.last_name?.trim().slice(0, 1),
          ]
            .filter(Boolean)
            .join(" ") || "Unnamed enquiry",
        status: l.status,
        assigned: l.rep_id,
        created: Date.parse(l.created_at),
        due: date(l.callback_scheduled_at),
        paid: date(l.deposit_paid_at),
        source: l.ad_name,
        booked: ap
          ? date("booked_at" in ap ? ap.booked_at : ap.created_at)
          : null,
        bookedBy: ap?.booking_rep_id ?? null,
        attendance: result,
        qualified,
      });
    }
  }
  return out;
}
const journal = () =>
  (db as unknown as SupabaseClient).from("sales_director_reviews");
async function memory(biz: Business, id: string) {
  const { error } = await journal().select("call_id").limit(0);
  if (error && ["42P01", "PGRST205"].includes(error.code)) return null;
  if (error) throw new Error("Private notes unavailable");
  return paged<Note>((a, b) =>
    journal()
      .select("business,rep_id,call_id,lead_id,created_at,skill,action,note")
      .eq("business", biz)
      .eq("rep_id", id)
      .order("created_at", { ascending: false })
      .order("id")
      .range(a, b),
  );
}
export function reportingWindow(
  filter: Pick<Filter, "yesterday" | "days" | "day" | "through">,
  now: Date,
) {
  const today = sydneyTodayISO(now);
  if (filter.through) {
    const date = filter.through;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date > today ||
      addDays(date, 0) !== date ||
      filter.days < 1 ||
      filter.days > 366
    )
      throw Error("Invalid range.");
    return {
      from: sydneyMidnight(addDays(date, 1 - filter.days)),
      end: date === today ? +now : Date.parse(sydneyMidnight(addDays(date, 1))),
    };
  }
  if (
    filter.day &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(filter.day) ||
      filter.day > today ||
      filter.day < addDays(today, -59) ||
      addDays(filter.day, 0) !== filter.day)
  )
    throw Error("Choose a day in the last 60 days.");
  const day = filter.day || (filter.yesterday ? addDays(today, -1) : undefined);
  return {
    from: sydneyMidnight(day ?? addDays(today, 1 - filter.days)),
    end:
      day && day < today ? Date.parse(sydneyMidnight(addDays(day, 1))) : +now,
  };
}
async function loadRows(filter: Filter, now = new Date()) {
  const { biz, rep } = filter,
    id = await repId(biz, rep);
  const { from, end } = reportingWindow(filter, now);
  const [history, stored] = await Promise.all([
    calls(biz, from, new Date(end).toISOString(), id),
    memory(biz, id),
  ]);
  const cohort = history;
  const notes = stored ?? [],
    people = await leads(biz, [...new Set(cohort.map((c) => c.lead))], notes);
  const index = new Map<string, Call[]>();
  for (const c of history) {
    const list = index.get(c.lead) ?? [];
    list.push(c);
    index.set(c.lead, list);
  }
  // Look for another rep's return call before flagging a dropped next step.
  const needsTrail = people
    .filter(
      (l) =>
        index.get(l.id)?.some((c) => reached(c) && c.secs >= 120) ||
        l.due ||
        l.status === "had_convo_chase_up" ||
        l.status === "callback_scheduled",
    )
    .map((l) => l.id);
  for (let i = 0; i < needsTrail.length; i += 80) {
    const rows = await calls(
      biz,
      from,
      now.toISOString(),
      id,
      needsTrail.slice(i, i + 80),
    );
    for (const c of rows)
      if (c.rep !== id || c.at >= end) index.get(c.lead)?.push(c);
  }
  const rows = people.map((l) => {
    const full = story(l, index.get(l.id) ?? [], id, +now, biz === "hair");
    return {
      ...full,
      mine: full.mine.filter((c) => c.at < end),
      conversations: full.conversations.filter((c) => c.at < end),
    };
  });
  return { rows, id, now, from, end, notes, cohort, stored };
}
export async function compare(filter: Filter) {
  const { rows, id, now } = await loadRows(filter);
  const cases = matureCases(rows, +now);
  const text = new Map<string, string>();
  for (let i = 0; i < cases.length; i += 25) {
    const ids = cases.slice(i, i + 25).map((c) => c.callId);
    const result =
      filter.biz === "hair"
        ? await db
            .from("call_records")
            .select("id,call_analysis")
            .eq("rep_id", id)
            .in("id", ids)
        : await db
            .from("legal_call_records")
            .select("id,transcript")
            .eq("rep_id", id)
            .in("id", ids);
    if (result.error || !result.data)
      throw new Error("Cannot compare transcripts");
    for (const c of result.data) {
      const t =
        "transcript" in c
          ? c.transcript
          : (c.call_analysis as { transcript?: string } | null)?.transcript;
      if (typeof t === "string") text.set(c.id, t);
    }
  }
  return compareWindows(cases, text);
}
// Fetch only eligible calls, in bounded batches. No raw transcript or free
// text AI summary goes into the queue. Keep the call accessible even when
// an analysis is missing or a batch cannot be read.
async function evidenceFor(biz: Business, id: string, ids: string[]) {
  const snippets = new Map<string, { text: string; analysis: unknown }>();
  const batch = 25;
  async function read(group: string[]) {
    const result =
      biz === "hair"
        ? await db
            .from("call_records")
            .select("id,call_analysis")
            .eq("rep_id", id)
            .in("id", group)
        : await db
            .from("legal_call_records")
            .select("id,transcript,call_analysis")
            .eq("rep_id", id)
            .in("id", group);
    if (result.error) return;
    for (const item of result.data) {
      const raw =
        "transcript" in item
          ? item.transcript
          : (item.call_analysis as { transcript?: string } | null)?.transcript;
      snippets.set(item.id, {
        text: typeof raw === "string" ? raw : "",
        analysis: item.call_analysis,
      });
    }
  }
  for (let i = 0; i < ids.length; i += batch * 2) {
    await Promise.allSettled(
      [ids.slice(i, i + batch), ids.slice(i + batch, i + batch * 2)]
        .filter((a) => a.length)
        .map(read),
    );
  }
  return snippets;
}
// Match paid examples from recorded, rep-attributed conversations.
// Re-check the booking and deposit every time. Do not count several dials as wins.
async function paidMoments(rep: Rep, now: Date): Promise<PaidMoment[]> {
  const id = await repId("hair", rep);
  const from = new Date(+now - 21 * 86400000).toISOString();
  const ap = await db
    .from("clinic_appointments")
    .select("lead_id")
    .eq("booking_rep_id", id)
    .gte("booked_at", from)
    .order("booked_at", { ascending: false })
    .limit(60);
  if (ap.error || !ap.data.length) return [];
  const ids = [
    ...new Set(ap.data.flatMap((a) => (a.lead_id ? [a.lead_id] : []))),
  ];
  if (!ids.length) return [];
  const [history, stored] = await Promise.all([
    calls("hair", from, now.toISOString(), id, ids),
    memory("hair", id),
  ]);
  const people = await leads("hair", ids, stored ?? []);
  const candidates = people
    .flatMap((l) => {
      const row = story(l, history, id, +now, true),
        c = row.last;
      if (
        !row.paid ||
        !c ||
        !c.recorded ||
        !l.paid ||
        !l.booked ||
        l.qualified === "no" ||
        !["Booked and paid", "Attended"].includes(status(l)) ||
        Math.max(l.paid, l.booked) > c.at + 7 * 86400000
      )
        return [];
      return [{ l, c }];
    })
    .sort((a, b) => b.c.at - a.c.at);
  const snippets = await evidenceFor(
    "hair",
    id,
    candidates.map((x) => x.c.id),
  );
  const reviews = await (
    await import("./diagnosis.server")
  ).readReviews(id, snippets);
  return candidates.flatMap(({ l, c }) =>
    [
      ...Object.entries(reviews.get(c.id)?.result?.evidence ?? {}),
      ...paidQuestions(snippets.get(c.id)?.text ?? "", [
        l.name ?? "",
        ...Object.values(repNames),
      ]).map(({ skill, words }) => [skill, words] as const),
    ].map(([skill, words]) => ({
      skill,
      words,
      rep,
      lead: l.id,
      id: c.id,
      at: c.at,
      age: enquiryAge(c, l),
      outbound: c.outbound,
    })),
  );
}
export async function teamReport(filter: Omit<Filter, "rep">) {
  const now = new Date();
  const [reports, examples] = await Promise.all([
    Promise.all(
      (Object.keys(repNames) as Rep[]).map((rep) =>
        report({ ...filter, rep }, now),
      ),
    ),
    filter.biz === "hair"
      ? Promise.all([
          paidMoments("Nina", now).catch(() => []),
          paidMoments("Bec", now).catch(() => []),
        ]).then((xs) => xs.flat())
      : Promise.resolve([]),
  ]);
  for (const r of reports)
    for (const c of r.queue) {
      if (c.script?.read)
        c.script.model = matchQuestion(
          c.script.read.practice,
          c.rep,
          c.lead,
          examples,
        );
      const diagnosis = c.assessment?.result;
      if (diagnosis && !c.paid)
        c.example = relevantExample(diagnosis, c, examples);
    }
  return reports;
}
export async function report(filter: Filter, asOf = new Date()) {
  const { biz, target, rep } = filter;
  const { rows, id, now, from, end, notes, cohort, stored } = await loadRows(
    filter,
    asOf,
  );
  const snippets = await evidenceFor(
    biz,
    id,
    rows.flatMap((row) => row.conversations.map((c) => c.id)),
  );
  const [assessments, scripts] =
    biz === "hair" && snippets.size
      ? await Promise.all([
          import("./diagnosis.server")
            .then((m) => m.readReviews(id, snippets))
            .catch(() => null),
          import("./scripts.server")
            .then((m) =>
              m.summaries(
                id,
                snippets,
                new Map(rows.map(({ l }) => [l.id, l.name ?? ""])),
              ),
            )
            .catch(() => null),
        ])
      : ([null, null] as const);
  // Only read delivered outgoing messages for the interrupted Hair enquiries.
  // Optional SMS evidence must never hide the call history or delay other businesses.
  const flags = new Map<string, MessageFlag[]>();
  const interrupted = rows
    .filter(
      (row) =>
        !(row.l.paid && row.l.booked) &&
        row.conversations.some(
          (c) =>
            scripts?.get(c.id)?.pause && scripts.get(c.id)?.lead === row.l.id,
        ),
    )
    .map((row) => row.l.id);
  for (let i = 0; i < interrupted.length; i += 60) {
    const batch = interrupted.slice(i, i + 60);
    const messages = await paged((a, b) =>
      db
        .from("sms_messages")
        .select("lead_id,created_at,sent_at,auto_text_kind,body,status")
        .in("lead_id", batch)
        .eq("direction", "outbound")
        .eq("status", "delivered")
        .gte("created_at", from)
        .lt("created_at", now.toISOString())
        .order("id")
        .range(a, b),
    ).catch(() => []);
    for (const m of messages) {
      const flag = messageFlag(m);
      if (!m.lead_id || !flag) continue;
      const store = flags.get(m.lead_id) ?? [];
      store.push(flag);
      flags.set(m.lead_id, store);
    }
  }
  const stats = overview(rows, target);
  const focus = notes.find((n) => n.action === "coached");
  const allChecks = notes
    .filter((n) =>
      ["applied", "missed", "unclear", "no_opportunity"].includes(n.action),
    )
    .reverse();
  const checks: FollowCheck[] = allChecks.flatMap((n) => {
    const c = cohort.find((c) => c.id === n.call_id);
    return c && reached(c)
      ? [
          {
            id: c.id,
            rep: id,
            at: c.at,
            biz,
            skill: n.skill,
            result: n.action as FollowCheck["result"],
          },
        ]
      : [];
  });
  const progress = focus
    ? implementation(
        { at: Date.parse(focus.created_at), rep: id, biz, skill: focus.skill },
        checks,
      )
    : null;
  const queue = rows
    .flatMap((row) =>
      row.conversations.map((c) => {
        const snippet = snippets.get(c.id);
        const { l } = row;
        const saleAt = l.booked && l.paid ? Math.max(l.booked, l.paid) : null;
        return {
          id: c.id,
          rep,
          lead: l.id,
          name: l.name ?? "Unnamed enquiry",
          at: c.at,
          secs: c.secs,
          recorded: c.recorded,
          outbound: c.outbound,
          won: row.paid,
          paid: !!saleAt,
          booked: !!l.booked,
          attended: attending(l.attendance),
          later: !!saleAt && saleAt >= end && end < +now,
          due: l.due,
          qualified: l.qualified,
          attributed: row.credited,
          ...disposition(row, c, +now, biz === "hair"),
          recovered:
            scripts?.get(c.id)?.lead === l.id
              ? recoveredPause(row, c, scripts.get(c.id)?.pause)
              : undefined,
          followThrough:
            !saleAt &&
            scripts?.get(c.id)?.pause &&
            scripts.get(c.id)?.lead === l.id
              ? followThrough(row, c, +now, flags.get(l.id))
              : undefined,
          script:
            !saleAt && scripts?.get(c.id)?.lead === l.id
              ? scripts.get(c.id)
              : undefined,
          assessment: assessments?.get(c.id),
          example: undefined as PaidMoment | undefined,
          age: enquiryAge(c, l),
          signals: snippet
            ? callSignals(snippet.text, snippet.analysis, c.secs)
            : [],
          evidence: !snippet
            ? "Unavailable"
            : snippet.text.trim()
              ? "Transcript"
              : "No transcript",
          follow: !!focus && c.at > Date.parse(focus.created_at),
          saved: notes.find((n) => n.call_id === c.id)?.action ?? null,
        };
      }),
    )
    .sort((a, b) => b.at - a.at);
  const ads = [
    ...new Set(
      rows
        .filter((r) => r.mine.length)
        .map((r) => r.l.source || "Unattributed"),
    ),
  ]
    .map((source) => {
      const same = rows.filter(
        (r) => (r.l.source || "Unattributed") === source && r.mine.length,
      );
      return {
        source,
        leads: same.length,
        unreached: same.filter((r) => !r.mine.some(reached)).length,
        paid: same.filter((r) => r.paid).length,
      };
    })
    .sort((a, b) => b.leads - a.leads);
  return {
    rep,
    end,
    stats,
    queue,
    ads,
    from,
    asOf: +now,
    enabled: !!(biz === "hair" ? process.env : legalEnv).OPENAI_API_KEY,
    focus: focus
      ? {
          skill: focus.skill,
          note: focus.note,
          at: Date.parse(focus.created_at),
        }
      : null,
    progress,
    notesReady: !!stored,
    coachingReady: !!assessments,
  };
}
export async function fetchCall(biz: Business, rep: Rep, callId: string) {
  const id = await repId(biz, rep);
  const row =
    biz === "hair"
      ? await db
          .from("call_records")
          .select("call_analysis,lead_id,recording_sid,recording_url")
          .eq("rep_id", id)
          .eq("id", callId)
          .single()
      : await db
          .from("legal_call_records")
          .select(
            "transcript,call_analysis,lead_id,recording_sid,recording_url",
          )
          .eq("rep_id", id)
          .eq("id", callId)
          .single();
  if (row.error || !row.data?.lead_id) throw new Error("Call unavailable");
  const item = row.data;
  const text =
    "transcript" in item
      ? item.transcript
      : (item.call_analysis as { transcript?: string } | null)?.transcript;
  return {
    id,
    lead: row.data.lead_id,
    analysis: item.call_analysis,
    transcript: typeof text === "string" ? text : "",
    sid:
      item.recording_sid ??
      item.recording_url?.match(/\/Recordings\/(RE[a-f0-9]{32})/i)?.[1],
  };
}
export type Selection = Pick<Filter, "biz" | "rep"> & { callId: string };
export async function detail(sel: Selection, internal = false) {
  const { biz, rep, callId } = sel;
  const { id, lead, transcript, analysis } = await fetchCall(biz, rep, callId);
  const now = new Date();
  const [history, store] = await Promise.all([
    calls(biz, "1970-01-01", now.toISOString(), id, lead),
    memory(biz, id),
  ]);
  const notes = store ?? [],
    [l] = await leads(biz, [lead], notes);
  const call = history.find((c) => c.id === callId);
  if (!l || !call || !reached(call) || call.secs < 120)
    throw new Error("Not an eligible sales call");
  const r = story(l, history, id, +now, biz === "hair");
  if (!r.conversations.some((c) => c.id === callId))
    throw new Error("Excluded service call");
  const passages = cues(transcript, call.secs);
  const trail = r.all.map((c) => ({
    sameRep: c.rep === id,
    id: c.id,
    at: c.at,
    secs: c.secs,
    outbound: c.outbound,
    answered: reached(c),
    recorded: c.recorded,
  }));
  const focus = notes.find(
    (n) => n.action === "coached" && Date.parse(n.created_at) < call.at,
  );
  const script =
    !internal && biz === "hair"
      ? await (
          await import("./scripts.server")
        ).scriptFor(callId, id, lead, transcript, l.name ?? "")
      : null;
  return {
    call,
    script:
      l.booked && l.paid && script?.read?.practice?.bucket !== "timing"
        ? null
        : script,
    signals: callSignals(transcript, analysis, call.secs),
    disposition: disposition(r, call, +now, biz === "hair"),
    trail,
    passages,
    age: enquiryAge(call, l),
    canTime:
      !!transcript.trim() &&
      !paymentRisk.test(transcript) &&
      call.recorded &&
      !passages.some((x) => x.start !== null),
    hasText: !!transcript.trim(),
    outcome: reviewedOutcome(l, call, +now),
    state: status(l),
    due: l.due,
    paid: l.paid,
    booked: l.booked,
    qualified: l.qualified,
    assignedElsewhere: r.reassigned,
    overdue: r.overdue,
    missingTime: r.missingTime,
    focus: focus?.skill ?? null,
    allowDraft:
      r.missed &&
      l.status === "had_convo_chase_up" &&
      !!l.assigned &&
      l.qualified === "yes" &&
      r.last?.id === call.id &&
      r.all.at(-1)?.id === call.id,
    feedback: notes
      .filter((n) => n.call_id === callId)
      .map((n) => ({
        note: n.note,
        action: n.action,
        at: n.created_at,
        skill: n.skill,
      })),
  };
}
export async function remember(
  sel: Selection,
  action: Note["action"],
  skill: Topic,
  note: string,
) {
  const d = await detail(sel);
  if (["correct", "coached"].includes(action) && !note.trim())
    throw new Error("Add the exact change you want to remember");
  if (
    ["applied", "missed", "no_opportunity", "unclear"].includes(action) &&
    skill !== d.focus
  )
    throw new Error("Select the skill previously coached");
  const { error } = await journal().insert({
    business: sel.biz,
    rep_id: d.call.rep,
    lead_id: d.call.lead,
    call_id: d.call.id,
    action,
    skill,
    note: note.trim(),
  });
  if (error) throw new Error("Could not save your private review");
  return { saved: true };
}
export async function audio(sel: Selection) {
  await detail(sel);
  const { sid } = await fetchCall(sel.biz, sel.rep, sel.callId);
  const env = sel.biz === "hair" ? process.env : legalEnv;
  const account = env.TWILIO_ACCOUNT_SID,
    token = env.TWILIO_AUTH_TOKEN;
  if (
    !account ||
    !/^AC[a-f0-9]{32}$/i.test(account) ||
    !token ||
    !sid ||
    !/^RE[a-f0-9]{32}$/i.test(sid)
  )
    throw new Error("No verified recording available");
  const res = await fetch(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      account +
      "/Recordings/" +
      sid +
      ".mp3",
    {
      headers: { Authorization: "Basic " + btoa(account + ":" + token) },
      signal: AbortSignal.timeout(25000),
    },
  );
  if (!res.ok || !res.headers.get("Content-Type")?.includes("audio/"))
    throw new Error("The recording could not be opened");
  return new Response(res.body, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export type Report = Awaited<ReturnType<typeof report>>;
export type Detail = Awaited<ReturnType<typeof detail>>;

export async function example(sel: Selection, d: Detail, topic?: Topic) {
  const biz = sel.biz,
    rep: Rep = sel.rep === "Nina" ? "Bec" : "Nina";
  if (
    !d.age ||
    (!topic &&
      !d.passages.length &&
      !d.overdue &&
      !d.missingTime &&
      !d.focus &&
      d.state !== "No-show" &&
      d.state !== "Disqualified")
  )
    return null;
  const id = await repId(biz, rep);
  const now = new Date(),
    from = new Date(+now - 120 * 86400000).toISOString();
  const callback =
    topic === "Callback" ||
    (!topic &&
      (d.missingTime ||
        d.overdue ||
        d.focus === "Callback" ||
        d.passages.some((p) => p.topic === "Callback")));
  const limit = callback ? 240 : 80;
  const ap =
    biz === "hair"
      ? await db
          .from("clinic_appointments")
          .select("lead_id")
          .eq("booking_rep_id", id)
          .gte("booked_at", from)
          .order("booked_at", { ascending: false })
          .limit(limit)
      : await db
          .from("legal_firm_appointments")
          .select("lead_id")
          .eq("booking_rep_id", id)
          .gte("created_at", from)
          .order("created_at", { ascending: false })
          .limit(limit);
  if (ap.error) throw new Error("Unable to check paid examples");
  const ids = [
    ...new Set(
      ap.data.flatMap((a) =>
        a.lead_id && a.lead_id !== d.call.lead ? [a.lead_id] : [],
      ),
    ),
  ];
  if (!ids.length) return null;
  const [history, stored] = await Promise.all([
    Promise.all(
      Array.from({ length: Math.ceil(ids.length / 75) }, (_, i) =>
        calls(
          biz,
          from,
          now.toISOString(),
          id,
          ids.slice(i * 75, (i + 1) * 75),
        ),
      ),
    ).then((chunks) => chunks.flat()),
    memory(biz, id),
  ]);
  const people = await leads(biz, ids, stored ?? []);
  const pool = people
    .flatMap((l) =>
      story(l, history, id, +now)
        .conversations.filter((c) => eligible(d, c, l, id))
        .map((c) => ({ c, l, retry: returnDial(c, l, history) })),
    )
    .sort(
      (a, b) =>
        (callback ? Number(!!b.retry) - Number(!!a.retry) : 0) ||
        b.c.at - a.c.at,
    )
    .slice(0, 55);
  const matches: Candidate[] = [];
  for (let i = 0; i < pool.length; i += 20) {
    const group = pool.slice(i, i + 20);
    const callIds = group.map((x) => x.c.id);
    const result =
      biz === "hair"
        ? await db
            .from("call_records")
            .select("id,call_analysis")
            .eq("rep_id", id)
            .in("id", callIds)
        : await db
            .from("legal_call_records")
            .select("id,transcript")
            .eq("rep_id", id)
            .in("id", callIds);
    if (result.error) throw new Error("Unable to check comparable calls");
    for (const row of result.data) {
      const entry = group.find((x) => x.c.id === row.id);
      const t =
        "transcript" in row
          ? row.transcript
          : (row.call_analysis as { transcript?: string } | null)?.transcript;
      if (entry && typeof t === "string")
        matches.push({ ...entry, transcript: t });
    }
  }
  const found = bestExample(d, matches, id, topic);
  return found ? { ...found, rep } : null;
}
export async function paired(sel: Selection, topic?: Topic) {
  const d = await detail(sel);
  return example(sel, d, topic);
}
// Timing is explicit and owner-initiated. Use the portal's transcription
// provider, never approximate clip position from transcript length.
export async function locate(sel: Selection) {
  const key = (sel.biz === "hair" ? process.env : legalEnv).OPENAI_API_KEY;
  const d = await detail(sel);
  if (!key || !d.canTime) throw new Error("Timing unavailable");
  const blob = await (await audio(sel)).blob();
  if (blob.size > 24000000) throw new Error("Recording too large");
  const data = new FormData();
  data.set("model", "whisper-1");
  data.set("response_format", "verbose_json");
  data.append("timestamp_granularities[]", "segment");
  data.set("language", "en");
  data.set("file", blob, "call.mp3");
  const response = await fetch(
    "https://api.openai.com/v1/audio/transcriptions",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + key },
      body: data,
      signal: AbortSignal.timeout(95000),
    },
  );
  if (!response.ok) throw new Error("Timing unavailable");
  const result = (await response.json()) as {
    segments?: { start: number; end: number; text: string }[];
  };
  return timedMarks(result.segments ?? [], d.call.secs);
}
