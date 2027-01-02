import {
  followThrough,
  processSignals,
  obstacles,
  checkProcessQuality,
} from "./coaching.server";
import { practice, focusTitle } from "./practice";
import { addDays, sydneyMidnight } from "../reporting-period";
import { sydneyTodayISO } from "../timezone";
import { sold } from "./audit.server";
import {
  windows,
  stages,
  goal,
  type Team,
  type Stage,
  type Scored,
  type Lead,
  type BusinessHistory,
  type Priority,
  type Totals,
  type RepStats,
  type RepReview,
  type Recovery,
  type Card,
  type Days,
  type Correction,
  type Sound,
} from "./model";
const unique = (a: Scored[]) => new Set(a.map((c) => c.lead));
const today = (ts: number) => sydneyTodayISO(new Date(ts));
// Share the Sydney boundary for the same day across calls. Cache dates only.
const midnights = new Map<string, number>();
function mid(day: string) {
  const saved = midnights.get(day);
  if (saved !== undefined) return saved;
  const ms = Date.parse(sydneyMidnight(day));
  if (midnights.size >= 800) midnights.clear();
  midnights.set(day, ms);
  return ms;
}
const num = <T>(xs: T[], f: (x: T) => unknown) => xs.filter(f).length;
const noContact =
  /^(do_not_call|do_not_contact|unsubscribed|blacklisted|not_interested|dropped|cancelled|canceled|closed|already_booked|wrong_number|deceased|invalid|opted_out)$/;
const rejected = /^(did_not_qualify|disqualified|not_qualified|knocked_back)$/;
export function totals(rows: Scored[], paid: number): Totals {
  const live = rows.filter((c) => c.answered),
    dials = rows.filter((c) => c.out),
    called = unique(dials),
    pickup = dials.filter((c) => c.answered);
  return {
    paid,
    won: num(live, (c) => c.won),
    answers: live.length,
    held: num(live, (c) => c.held === true),
    uncertain: num(live, (c) => c.timedByDuration),
    dials: dials.length,
    reached: pickup.length,
    dialled: called.size,
    contacted: unique(pickup).size,
    calledWins: unique(live.filter((c) => c.won && called.has(c.lead))).size,
    estimated: num(live, (c) => c.fallback),
  };
}
export function group(rows: Scored[]) {
  const all = new Map<number, Scored[]>();
  for (const c of rows) {
    if (!all.has(c.lead)) all.set(c.lead, []);
    all.get(c.lead)!.push(c);
  }
  return all;
}
type Case = {
  l: Lead;
  calls: Scored[];
  live: Scored[];
  last: Scored;
  win: boolean;
  marks: Set<Stage>;
};
function journeys(h: BusinessHistory) {
  const histories = group(h.rows),
    out: Case[] = [];
  for (const l of h.leads) {
    const calls = histories.get(l.key) ?? [],
      live = calls.filter((c) => c.answered),
      last = live.at(-1);
    if (!last) continue;
    out.push({
      l,
      calls,
      live,
      last,
      win: sold(l),
      marks: new Set(live.flatMap((c) => c.stages)),
    });
  }
  return out;
}
function recover(cases: Case[], asOf: number, from: number) {
  const items: Recovery[] = [],
    eligible = new Map<string, number[]>(),
    todayISO = today(asOf);
  for (const { l, calls, live, last, win } of cases) {
    if (
      l.noContact ||
      l.blocked ||
      noContact.test(l.status) ||
      rejected.test(l.status) ||
      l.fit === "failed" ||
      (!win && (l.booked || l.paid))
    )
      continue;
    const promise = live
      .slice()
      .reverse()
      .find((c) => c.promisedDay);
    const due = l.due ? today(l.due) : promise?.promisedDay;
    if (due && due >= todayISO) continue;
    const before = due
      ? live
          .slice()
          .reverse()
          .find(
            (c) =>
              c.ts < (l.due ?? mid(addDays(due, 1))) &&
              c.ts >= (l.due ? 0 : promise!.ts),
          )
      : undefined;
    const original =
      due && before
        ? before
        : live.find((c) => c.held && !c.won && !c.fallback && c.obstacle);
    if (!original?.rep) continue;
    const cutoff = due
      ? mid(addDays(due, 1))
      : mid(addDays(today(original.ts), 1));
    if (cutoff > asOf || cutoff < from || (win && l.paid! < cutoff)) continue;
    const follow = calls.filter(
      (c) => c.ts > original.ts && c.ts >= (due ? mid(due) : original.ts),
    );
    const attempt = follow.some(
      (c) =>
        c.out &&
        c.rep === original.rep &&
        !["failed", "cancelled", "canceled", "blocked"].includes(c.status),
    );
    const reached = follow.some((c) => c.answered);
    if (due && reached && follow.some((c) => c.answered && c.ts < cutoff))
      continue;
    const counts = eligible.get(original.rep) ?? [0, 0];
    counts[0]++;
    if (win && l.owner === original.rep) counts[1]++;
    eligible.set(original.rep, counts);
    if (win || reached || last.ts > original.ts) continue;
    const reason = due
      ? attempt
        ? "Called back · no answer"
        : "Missed callback"
      : (original.obstacle ?? "Follow-up");
    items.push({
      caseId: l.id,
      name: l.name || "Lead " + l.key,
      rep: original.rep,
      reason,
      due: due ?? "",
      attempted: attempt,
      at: original.ts,
      action: due
        ? "Check the agreed callback and try to reconnect."
        : original.obstacle === "Cost"
          ? "Ask which part of the cost is still unclear."
          : "Check what they still need to decide.",
    });
  }
  // Prefer overdue commitments, evidence of intent and time waiting. No probability estimate.
  const byId = new Map(cases.map((x) => [x.l.id, x]));
  const rank = (r: Recovery) =>
    Number(!!r.due) * 3 +
    Number(!r.attempted) +
    Number(byId.get(r.caseId)?.marks.has("commitment")) * 2 +
    Math.min(5, (asOf - r.at) / 86400000);
  return {
    items: items.sort((a, b) => rank(b) - rank(a) || a.at - b.at),
    eligible,
  };
}
const topics = Object.keys(stages) as Stage[];
function audioPoint(c: Scored, stage: Stage): Sound {
  const anchor =
    c.turns.find((t) => t.stage === stage && t.who === "rep")?.at ??
    c.anchors?.[stage];
  return {
    callId: c.id,
    rep: c.rep,
    start: anchor == null ? null : Math.max(0, anchor - 5),
    end: anchor == null ? null : Math.min(c.seconds, anchor + 15),
    topic: stage,
  };
}
export function compareExamples(
  cases: Case[],
  stage: Stage,
  from: number,
  asOf: number,
) {
  const usable = (c: Scored) =>
    (c.turns.some((t) => t.who === "rep" && t.stage === stage) ||
      c.anchors?.[stage] != null) &&
    ["Nina", "Bec", "Peter"].includes(c.rep) &&
    c.recorded &&
    !!c.safeAudio &&
    c.held === true &&
    !c.fallback &&
    !!c.rep;
  const loss = cases
    .filter(
      (x) =>
        !x.win &&
        !x.l.paid &&
        !x.l.blocked &&
        !x.l.noContact &&
        x.l.fit !== "failed" &&
        !rejected.test(x.l.status) &&
        !noContact.test(x.l.status) &&
        x.last.ts >= from &&
        x.last.ts < asOf &&
        x.last.obstacle,
    )
    .sort((a, b) => b.last.ts - a.last.ts);
  for (const x of loss) {
    const a = x.live
      .slice()
      .reverse()
      .find(
        (c) =>
          usable(c) &&
          c.obstacle === x.last.obstacle &&
          c.stages.includes(stage),
      );
    if (!a) continue;
    const wins = cases
      .filter(
        (y) =>
          y.win &&
          y.l.fit !== "failed" &&
          !y.l.noContact &&
          y.l.key !== x.l.key &&
          y.live.some((c) => c.won) &&
          y.live.some((c) => c.obstacle === a.obstacle),
      )
      .map((y) =>
        y.live.find(
          (c) =>
            usable(c) && c.stages.includes(stage) && c.obstacle === a.obstacle,
        ),
      )
      .filter((c): c is Scored => !!c)
      .sort((a, b) => b.ts - a.ts);
    if (wins.length >= 3)
      return {
        loss: audioPoint(a, stage),
        win: audioPoint(wins[0], stage),
        count: wins.length,
      };
  }
}
export function learn(cases: Case[], asOf: number) {
  // One enquiry per sample. Hold back the newest third and allow a full week
  // for delayed payment. Never train on lead IDs, counts of repeat calls or deposit collection.
  const mature = cases
    .filter(
      (x) =>
        x.last.ts <= asOf - 7 * 86400000 &&
        x.live.some((c) => c.held && !c.fallback && c.stages.length) &&
        !x.l.blocked &&
        x.l.fit !== "failed" &&
        (!x.l.due || x.l.due < asOf) &&
        !x.l.noContact &&
        !rejected.test(x.l.status) &&
        !noContact.test(x.l.status) &&
        (!x.l.paid || x.win),
    )
    .sort((a, b) => a.last.ts - b.last.ts);
  return patterns(mature);
}
function patterns(mature: Case[]) {
  const cut = Math.floor((mature.length * 2) / 3);
  const folds = [mature.slice(0, cut), mature.slice(cut)];
  return topics
    .filter((k) => !["booking", "funding", "callback", "consult"].includes(k))
    .map((stage) => {
      const sets = folds.map((group) => {
        const paid = group.filter((x) => x.win),
          lost = group.filter((x) => !x.win);
        const hit = num(paid, (x) => x.marks.has(stage)),
          miss = num(lost, (x) => x.marks.has(stage));
        return {
          hit,
          miss,
          paid: paid.length,
          lost: lost.length,
          gap:
            paid.length && lost.length
              ? hit / paid.length - miss / lost.length
              : 0,
        };
      });
      return { stage, sets, margin: Math.min(...sets.map((x) => x.gap)) };
    })
    .filter(
      (x) =>
        x.margin >= 0.1 &&
        x.sets.every(
          (s) =>
            s.hit >= 3 && s.paid >= 5 && s.lost >= 5 && s.lost - s.miss >= 3,
        ),
    )
    .sort((a, b) => b.margin - a.margin);
}
// Describe a topic as something heard on the call. A transcript alone
// cannot establish who said it, its quality or why someone booked.
const topicDescription: Record<Stage, string> = {
  opening: "The original enquiry",
  discovery: "Why the caller enquired now",
  depth: "Follow-up questions about the caller’s situation",
  reflection: "A recap of the caller’s situation",
  education: "An explanation of the options",
  future: "What the caller wanted to change",
  commitment: "Readiness to go ahead",
  consult: "What the consultation covers",
  funding: "Funding options",
  booking: "The booking process",
  callback: "Agreeing a callback",
};
const barriers: Record<string, string> = {
  Cost: "Cost concerns",
  Comparing: "Comparing options or needing time to decide",
  Timing: "Being busy or needing to end the call",
  Deposit: "Questions about the deposit",
  "Another decision maker": "Involving someone else in the decision",
};
function reviewRep(
  cases: Case[],
  rep: string,
  from: number,
  asOf: number,
  t: Totals,
  queue: Recovery[],
  own: Scored[],
) {
  const completed = own.filter((c) => c.status === "completed");
  const unreliable =
    (t.answers > 0 && t.estimated * 10 >= t.answers) ||
    (completed.length > 0 &&
      num(completed, (c) => c.fallback) * 2 >= completed.length);
  // Keep the reporting denominator intact. For coaching, one lead gets one
  // vote. Exclude shared journeys, unresolved payments and pending callbacks.
  const mature: Case[] = [];
  const won: Case[] = [];
  const outstanding: Case[] = [];
  for (const x of cases) {
    const l = x.l;
    if (
      x.last.rep !== rep ||
      x.last.ts < from ||
      x.last.ts > asOf ||
      l.blocked ||
      l.noContact ||
      l.fit === "failed" ||
      rejected.test(l.status) ||
      noContact.test(l.status) ||
      x.live.some((c) => c.rep !== rep)
    )
      continue;
    const live = x.live.filter(
      (c) => c.ts >= from && c.ts <= asOf && !c.fallback,
    );
    if (!live.length) continue;
    if (x.win) {
      if (l.owner !== rep || !live.some((c) => c.won)) continue;
      won.push({ ...x, live });
    } else if (l.paid || l.booked || (l.due && l.due >= asOf)) continue;
    const full = live.filter((c) => c.held);
    if (!full.length || x.last.ts > asOf - 7 * 86400000) continue;
    const readable = full.filter((c) => c.readable);
    if (!x.win) outstanding.push({ ...x, live: full });
    // Do not turn a missing transcript into evidence of a missed step.
    if (readable.length !== full.length) continue;
    mature.push({
      ...x,
      live: readable,
      marks: new Set(readable.flatMap((c) => c.stages)),
    });
  }
  mature.sort((a, b) => a.last.ts - b.last.ts);
  const wins = mature.filter((x) => x.win),
    losses = mature.filter((x) => !x.win);
  const reasons = unreliable ? [] : obstacles(losses);
  const missed = num(
    queue,
    (x) => x.rep === rep && x.reason === "Missed callback",
  );
  const review: RepReview = {
    working: "",
    gap: "",
    next: "",
    booked: wins.length,
    unbooked: losses.length,
  };
  if (unreliable) {
    review.working =
      "There isn’t enough verified call data to assess this rep.";
    review.gap = "Too many calls rely on duration alone. Coaching is paused.";
    return { review, reasons };
  }
  // Apply the same early/late validation used by the team report, but
  // compare only this rep's selected dates and readable enquiries.
  const learned = patterns(mature);
  const pattern = learned[0];
  review.repeatedSignals = learned.map(({ stage, sets }) => ({
    stage,
    earlier: sets[0],
    later: sets[1],
  }));
  const repeat = num(won, (x) => x.live.filter((c) => c.held).length > 1);
  if (pattern) {
    const k = pattern.stage,
      hit = num(wins, (x) => x.marks.has(k)),
      other = num(losses, (x) => x.marks.has(k));
    review.working =
      topicDescription[k] +
      " came up in " +
      hit +
      " of " +
      wins.length +
      " booked enquiries, compared with " +
      other +
      " of " +
      losses.length +
      " unbooked.";
    review.stage = k;
    review.match = compareExamples(mature, k, from, asOf);
  } else if (won.length >= 3) {
    const single = won.length - repeat;
    review.working =
      repeat > single
        ? repeat +
          " of " +
          won.length +
          " bookings involved more than one conversation."
        : single +
          " of " +
          won.length +
          " bookings came from a single conversation in these dates.";
  } else if (t.held >= 5 && t.won * 100 >= goal.conversion * t.held) {
    review.working =
      t.won +
      " of " +
      t.held +
      " conversations converted, meeting the " +
      goal.conversion +
      "% goal.";
  } else if (t.answers >= 5 && t.held * 100 >= goal.hold * t.answers) {
    review.working =
      t.held +
      " of " +
      t.answers +
      " answers became conversations, meeting the " +
      goal.hold +
      "% goal.";
  } else {
    review.working = t.won
      ? "Too few comparable bookings to identify a repeatable strength."
      : "No matched bookings in these dates to compare yet.";
  }
  const reason = reasons[0];
  if (reason && reason.count >= 2) {
    review.gap =
      (barriers[reason.label] ?? reason.label) +
      " came up in " +
      reason.count +
      " of " +
      losses.length +
      " unbooked enquiries.";
    review.next = reason.next;
  } else if (missed) {
    review.gap =
      missed === 1
        ? "One agreed callback was missed."
        : missed + " agreed callbacks were missed.";
    review.next =
      "Check the overdue callbacks below and agree on a specific time to reconnect.";
  } else if (t.answers >= 5 && t.held * 100 < goal.hold * t.answers) {
    review.gap =
      t.answers -
      t.held +
      " of " +
      t.answers +
      " answered calls ended before two minutes without a booking on that call.";
    review.next =
      "Ask if they have a moment. If they’re busy, agree on a time to call back.";
  } else if (outstanding.length >= 3) {
    const repeated = num(outstanding, (x) => x.live.length > 1);
    review.gap =
      repeated >= 2
        ? repeated +
          " leads had multiple conversations and still hadn’t booked."
        : outstanding.length +
          " leads were still unbooked after at least a week.";
    review.next = pattern
      ? practice[pattern.stage]
      : repeated >= 2
        ? "Ask what’s still unresolved from the previous conversation."
        : practice.commitment;
  } else {
    review.gap = "Too few comparable unbooked enquiries to identify a pattern.";
    review.next = pattern ? practice[pattern.stage] : "";
  }
  return { review, reasons };
}

function drop(now: Totals, prior: Totals) {
  const change = (a: number, b: number, c: number, d: number) =>
    b && d ? Math.max(0, c / d - a / b) : 0;
  return {
    hold: change(now.held, now.answers, prior.held, prior.answers),
    conversion: change(now.won, now.held, prior.won, prior.held),
  };
}
export function buildReport(
  h: BusinessHistory,
  asOf: number,
  corrections: Correction[] = [],
  selected?: number,
) {
  checkProcessQuality(h);
  const offsets: Record<number, number> = {};
  const through = today(asOf),
    since = (n: number) => (offsets[n] ??= mid(addDays(through, 1 - n))),
    cases = journeys(h);
  const rolling = Array.from(
    new Set<number>(selected ? [...windows, selected] : windows),
  ).map((days) => {
    const from = since(days),
      rows = h.rows.filter((c) => c.ts >= from && c.ts <= asOf),
      booked = h.leads.filter(
        (l) => sold(l) && l.paid! >= from && l.paid! <= asOf,
      );
    return { days, from, rows, booked, total: totals(rows, booked.length) };
  });
  const learnings = learn(cases, asOf);
  const week = rolling[0].total,
    prior = totals(
      h.rows.filter((c) => c.ts >= since(14) && c.ts < since(7)),
      0,
    );
  const change = drop(week, prior);
  const actionable =
    week.held >= 10 &&
    prior.held >= 10 &&
    change.conversion >= 0.1 &&
    drop(
      totals(
        h.rows.filter((c) => c.ts >= since(14) && c.ts < since(7)),
        0,
      ),
      totals(
        h.rows.filter((c) => c.ts >= since(21) && c.ts < since(14)),
        0,
      ),
    ).conversion > 0;
  const alerts: (Card["alerts"][number] & { event?: number })[] = [];
  const lastCall = new Map<number, number>();
  for (const row of h.rows)
    if (row.answered)
      lastCall.set(row.lead, Math.max(row.ts, lastCall.get(row.lead) ?? 0));
  const eventTime = (l: (typeof h.leads)[number]) =>
    sold(l) ? l.paid! : (lastCall.get(l.key) ?? l.created);
  for (const l of h.leads) {
    if (l.fit === "failed" && sold(l) && l.paid! >= since(30))
      alerts.push({
        title: "A paid booking may not meet the criteria",
        event: eventTime(l),
        detail:
          (l.name || "Enquiry") +
          " · " +
          l.fitReason +
          ". Check the record before acting.",
        serious: true,
      });
    if (l.fit === "passed" && rejected.test(l.status) && !sold(l))
      alerts.push({
        title: "A rejected lead may qualify",
        event: eventTime(l),
        detail:
          (l.name || "Enquiry") +
          " · " +
          l.fitReason +
          ". Verify the other requirements.",
        serious: false,
      });
  }
  if (actionable)
    alerts.push({
      title: "Conversion has fallen for two weeks",
      detail: "Compare the last three weeks before deciding what changed.",
      serious: false,
    });
  const currentMonday = addDays(
    through,
    -((new Date(through + "T12:00Z").getUTCDay() + 6) % 7),
  );
  const weeks = [0, 1].map((n) => {
    const until = mid(addDays(currentMonday, -7 * n)),
      start = mid(addDays(currentMonday, -7 * n - 7));
    const paid = num(
      h.leads,
      (l) => sold(l) && l.paid! >= start && l.paid! < until,
    );
    const { won, held, uncertain, answers } = totals(
      h.rows.filter((c) => c.ts >= start && c.ts < until),
      paid,
    );
    return {
      through: addDays(currentMonday, -7 * n - 1),
      paid,
      won,
      held,
      uncertain,
      answers,
    };
  });
  for (const l of h.leads)
    if (
      l.qualityNote &&
      (sold(l) ? l.paid! >= since(30) : rejected.test(l.status))
    ) {
      alerts.push({
        title: sold(l)
          ? "A paid booking may not meet the criteria"
          : "A rejected lead may qualify",
        event: eventTime(l),
        detail: (l.name || "Enquiry") + " · " + l.qualityNote,
        serious: sold(l),
      });
    }
  if (week.answers >= 10 && prior.answers >= 10 && change.hold >= 0.1) {
    alerts.push({
      title: "Hold rate has fallen",
      detail:
        "Check this week’s pickup and early exits against the previous seven days.",
      serious: false,
    });
  }
  const wonLeads = new Set(h.rows.filter((c) => c.won).map((c) => c.lead));
  const result = {} as Record<Days, Card>;
  for (const { days, from, rows, booked, total } of rolling) {
    if (selected && days !== selected) continue;
    const incoming = h.leads.filter(
        (l) => l.created >= from && l.created <= asOf,
      ),
      fresh = incoming.filter((l) => l.kind === "new");
    const open = cases.filter(
      (x) =>
        !x.win &&
        !x.l.paid &&
        !x.l.noContact &&
        !x.l.blocked &&
        x.l.fit !== "failed" &&
        !rejected.test(x.l.status) &&
        !noContact.test(x.l.status) &&
        x.live.some((c) => c.ts >= from && !c.fallback),
    );
    const long = open.filter((x) =>
      x.live.some((c) => c.ts >= from && !c.fallback && c.held),
    );
    const short = open.filter((x) => x.live.every((c) => c.held === false));
    const repeat = num(
      long,
      (x) => num(x.live, (c) => c.ts >= from && c.held && !c.fallback) > 1,
    );
    const ten = num(long, (x) =>
      x.live.some(
        (c) =>
          c.ts >= from &&
          c.held &&
          !c.fallback &&
          c.seconds >= 600 &&
          !c.screen,
      ),
    );
    const { items, eligible } = recover(cases, asOf, from);
    const reps: RepStats[] = Array.from(
      new Set([
        ...rows.filter((c) => c.out || c.answered).map((c) => c.rep),
        ...booked.map((l) => l.owner),
        ...eligible.keys(),
      ]),
    )
      .filter((r): r is string => !!r)
      .map((rep) => {
        const own = rows.filter((c) => c.rep === rep);
        const [recoveries, recovered] = eligible.get(rep) ?? [0, 0];
        const verified = own.filter((c) =>
          c.turns.some((t) => t.who === "rep"),
        );
        const skills = topics
          .map((stage) => ({
            stage,
            observed: num(verified, (c) =>
              c.turns.some((t) => t.stage === stage && t.who === "rep"),
            ),
            reviewed: verified.length,
          }))
          .filter((x) => x.observed);
        const trend = rolling.map((w) => {
          const { won, held, uncertain, paid } = totals(
            w.rows.filter((c) => c.rep === rep),
            num(w.booked, (l) => l.owner === rep),
          );
          return { days: w.days, won, held, uncertain, paid };
        });
        const stats = totals(
          own,
          num(booked, (l) => l.owner === rep),
        );
        const assessment = reviewRep(cases, rep, from, asOf, stats, items, own);
        return {
          rep,
          ...stats,
          review: assessment.review,
          checkpoint: followThrough(h, rep, asOf, totals),
          process: processSignals(own),
          reasons: assessment.reasons,
          recoveries,
          recovered,
          skills,
          trend,
        };
      })
      .sort((a, b) => b.paid - a.paid || b.won - a.won);
    const warnings = [...h.warnings];
    // Only warn about records in the selected window.
    const excluded = num(
      h.leads,
      (l) => !!l.blocked && l.paid != null && l.paid >= from && l.paid <= asOf,
    );
    if (excluded)
      warnings.push(
        excluded === 1
          ? "One deposit is excluded because it has no unique booking match."
          : excluded +
              " deposits lack a unique booking match and are excluded.",
      );
    const unknown = (h.unknownCalls ?? []).filter(
      (ts) => ts >= from && ts <= asOf,
    ).length;
    if (unknown)
      warnings.push(
        unknown === 1
          ? "One call had no verifiable connection or final status."
          : unknown + " calls had no verifiable connection or final status.",
      );
    const reasons = obstacles(open);
    const readable = num(rows, (c) => c.held && c.readable && !c.fallback);
    const quality = {
      checked: num(booked, (l) => l.fit === "failed" || l.fit === "passed"),
      unverified: num(booked, (l) => l.fit !== "failed" && l.fit !== "passed"),
    };
    const attention: Card["alerts"] = [];
    for (const r of reps) {
      if (r.checkpoint?.repeated)
        attention.push({
          title: r.rep + " · coaching follow-up",
          detail:
            r.checkpoint.skill +
            " was marked missed on the last two checked calls.",
          serious: false,
        });
      const recent = totals(
        h.rows.filter((c) => c.rep === r.rep && c.ts >= since(7)),
        0,
      );
      const earlier = totals(
        h.rows.filter(
          (c) => c.rep === r.rep && c.ts >= since(14) && c.ts < since(7),
        ),
        0,
      );
      const changes = drop(recent, earlier);
      if (recent.held >= 10 && earlier.held >= 10 && changes.conversion >= 0.1)
        attention.push({
          title: r.rep + " · check conversion",
          detail:
            "The latest seven days fell at least 10 percentage points against the previous seven. Check delayed deposits before coaching.",
          serious: false,
        });
    }
    const unassigned = num(booked, (l) => !l.owner);
    const unmatched = num(booked, (l) => !wonLeads.has(l.key));
    if (unmatched)
      warnings.push(
        unmatched === 1
          ? "One paid booking has no matched conversation."
          : unmatched + " paid bookings have no matched conversation.",
      );
    if (total.uncertain)
      warnings.push(
        total.uncertain +
          " screened calls used recorded duration because pickup time was unavailable.",
      );
    const completed = rows.filter((c) => c.status === "completed");
    const outage =
      (total.answers > 0 && total.estimated * 10 >= total.answers) ||
      (completed.length > 0 &&
        num(completed, (c) => c.fallback) * 2 >= completed.length);
    const gaps = {
      conversion: total.held
        ? Math.max(0, goal.conversion / 100 - total.won / total.held)
        : 0,
      hold: total.answers
        ? Math.max(0, goal.hold / 100 - total.held / total.answers)
        : 0,
    };
    const vote = (a: number, b: number) => (a > b ? 1 : a < b ? -1 : 0);
    const preferHold =
      !!short.length &&
      gaps.hold > 0 &&
      (!gaps.conversion ||
        !long.length ||
        vote(short.length, long.length) +
          vote(gaps.hold, gaps.conversion) +
          vote(change.hold, change.conversion) >
          0);
    const focus = preferHold ? "hold" : "conversion";
    const context = preferHold
      ? short.length + " unbooked leads had only short answers."
      : long.length + " leads had a full conversation without booking.";
    const reviewRepeat = !!repeat && (h.biz === "hair" || !ten);
    let priority: Priority = {
      key: focus,
      headline: preferHold
        ? "Keep the opening conversational"
        : reviewRepeat
          ? "Revisit the first concern"
          : "Check how longer calls end",
      detail: preferHold
        ? context
        : reviewRepeat
          ? repeat + " leads had two or more conversations without booking."
          : ten
            ? ten + " unbooked leads had a call lasting at least 10 minutes."
            : context,
      action: preferHold
        ? practice.opening
        : reviewRepeat
          ? "On the next call, ask what’s still unresolved from the first one."
          : h.biz === "legal"
            ? "Ask what they want the lawyer to help them decide."
            : practice.commitment,
      support: preferHold
        ? "Check whether the caller had time to talk."
        : context + " Check the full enquiry before assuming why.",
    };
    const learned = learnings[0];
    if (learned && !preferHold && long.length) {
      const s = learned.sets[1];
      priority = {
        key: learned.stage,
        headline: focusTitle[learned.stage],
        detail: context,
        action: practice[learned.stage],
        support:
          "In a separate set of calls, this came up for " +
          s.hit +
          " of " +
          s.paid +
          " booked leads and " +
          s.miss +
          " of " +
          s.lost +
          " unbooked leads. This association needs further checking.",
      };
    }
    // Apply corrections in order so a second correction can supersede the first.
    let revision: Correction | undefined;
    for (const change of [...corrections].sort((a, b) => a.at - b.at)) {
      if (
        change.biz === h.biz &&
        change.scope === "pattern" &&
        change.target &&
        (change.focus === priority.key ||
          change.focus === focus ||
          change.focus === revision?.target)
      )
        revision = change;
    }
    if (revision?.target)
      priority = {
        ...priority,
        key: revision.target,
        headline: focusTitle[revision.target],
        action: practice[revision.target],
        support:
          "Based on your earlier feedback. Check the full enquiry history before drawing conclusions.",
      };
    if (
      !total.answers ||
      (!long.length && !short.length) ||
      (!gaps.hold && !gaps.conversion && !actionable)
    )
      priority = {
        key: "quiet",
        headline: !total.answers
          ? "No conversations to assess"
          : "No clear issue to flag",
        detail: !total.answers
          ? "Try a longer period to see earlier calls."
          : "There is no supported coaching priority for these dates.",
        action: "",
        support: "",
      };
    if (outage) {
      warnings.push("Too many calls relied on duration alone.");
      priority = {
        key: "data",
        headline: "Check the call data first",
        detail:
          "Too many answers rely on duration alone. Coaching is paused for this period.",
        action: "",
        support: "",
      };
    }
    if (
      priority.action &&
      h.queue &&
      rows.some((c) => c.readable !== undefined) &&
      total.held >= 3 &&
      !readable
    ) {
      warnings.push(
        "No usable sales transcripts for confirmed full conversations.",
      );
      priority = {
        key: "data",
        headline: "Check transcript coverage",
        detail: "Calls are counted, but there is too little evidence to coach.",
        support: "",
        action: "",
      };
    }
    if (priority.action) {
      const stage =
        priority.key in stages
          ? (priority.key as Stage)
          : preferHold
            ? "opening"
            : "commitment";
      priority.match = compareExamples(cases, stage, from, asOf);
    }
    result[days] = {
      ...total,
      process: processSignals(rows),
      reasons,
      coverage: { readable, total: total.held },
      quality,
      study:
        learned && !outage
          ? { stage: learned.stage, ...learned.sets[1], validated: true }
          : undefined,
      show: {
        attended: num(booked, (l) => l.show === "attended"),
        resolved: num(booked, (l) => !!l.show),
      },
      weeks,
      biz: h.biz,
      days,
      from: today(from),
      through,
      lastDay: rows.length ? today(rows.at(-1)!.ts) : null,
      incoming: incoming.length,
      fromIncoming: num(incoming, sold),
      fresh: fresh.length,
      fromFresh: num(fresh, sold),
      unassigned,
      warnings,
      reps,
      priority,
      recover: items,
      verifiedQueue: h.queue,
      alerts: [
        ...alerts
          .filter(
            (a) =>
              a.event === undefined || (a.event >= from && a.event <= asOf),
          )
          .map(({ title, detail, serious }) => ({ title, detail, serious })),
        ...attention,
      ],
    };
  }
  return result;
}
