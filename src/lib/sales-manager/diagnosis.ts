import { sydneyTodayISO } from "../timezone";
import { addDays, sydneyMidnight } from "../reporting-period";
import {
  choices,
  dateLabel,
  lengthInDays,
  selectedDates,
  spanKey,
  type Span,
} from "./period";
import {
  pct,
  goal,
  targetBookings,
  type Card,
  type BusinessHistory,
  type ChatTurn,
  type Scored,
} from "./model";

export function questionScope(
  question: string,
  thread: ChatTurn[],
  card: Card,
  today: string,
  roster: string[],
  selected?: string,
) {
  const questions = [question, ...thread.map((x) => x.text).reverse()].map(
    (q) => q.toLowerCase().replace(/\bbeck\b/g, "bec"),
  );
  let reps: string[] = [];
  for (const q of questions) {
    if (/\b(?:all reps|whole team|everyone|team overall)\b/.test(q)) break;
    const words = q.split(/[^a-z]+/);
    reps = roster.filter((r) => words.includes(r.split(" ")[0].toLowerCase()));
    if (reps.length) break;
  }
  if (selected) reps = [selected];
  // Prefer the verified unnumbered rep over same-first-name accounts.
  else
    reps = reps.filter(
      (name) => !name.includes(" #") || !reps.includes(name.split(" #")[0]),
    );
  const periods: Span[] = [];
  const pairs: [number, number][] = [];
  const add = (s: Span) => {
    const match = periods.findIndex((p) => spanKey(p) === spanKey(s));
    return match < 0
      ? periods.push({ from: s.from, through: s.through }) - 1
      : match;
  };
  for (const q of questions) {
    const compare =
      /\b(vs|versus|compared?|comparing|against|down|dropped?|changed?|worse|better|declin\w*|than|fallen|falling|drop|difference|trend)\b/.test(
        q,
      );
    for (const unit of ["week", "month", "quarter", "year"] as const) {
      const prev = q.includes("last " + unit) || q.includes("previous " + unit);
      const now = q.includes("this " + unit);
      if (!prev && !now) continue;
      const prior = selectedDates(`Last ${unit}`, today);
      const before = q.includes(unit + " before") || q.includes("before that");
      if (before && prev)
        pairs.push([
          add(prior),
          add(selectedDates(`Last ${unit}`, prior.from)),
        ]);
      else if (compare || (now && prev))
        pairs.push([add(selectedDates(`This ${unit}`, today)), add(prior)]);
      else add(prev ? prior : selectedDates(`This ${unit}`, today));
    }
    if (q.includes("today") || q.includes("yesterday")) {
      if ((q.includes("today") && q.includes("yesterday")) || compare)
        pairs.push([
          add(selectedDates("Today", today)),
          add(selectedDates("Yesterday", today)),
        ]);
      else
        add(selectedDates(q.includes("today") ? "Today" : "Yesterday", today));
    }
    for (const label of choices)
      if (label.endsWith(" days") && q.includes(label.toLowerCase()))
        add(selectedDates(label, today));
    if (periods.length || /selected (period|dates)|on screen/.test(q)) break;
  }
  if (!periods.length) add(card);
  if (
    periods.length === 1 &&
    /\b(change[ds]?|dropped|down|worse|better|declin\w*|trend|fallen|drop|previous period)\b/.test(
      questions[0],
    )
  ) {
    const p = periods[0];
    pairs.push([
      0,
      add({
        from: addDays(p.from, -lengthInDays(p)),
        through: addDays(p.from, -1),
      }),
    ]);
  }
  if (periods.length > 4) throw new Error("Select up to four periods.");
  return { periods, pairs, reps };
}
export const bands = [
  "Under 24 hours",
  "1 to under 7 days",
  "7 days or older",
  "Age unknown",
];
export function ageGroup(hours: number) {
  return !Number.isFinite(hours) || hours < 0
    ? 3
    : hours < 24
      ? 0
      : hours < 168
        ? 1
        : 2;
}
export type Sample = {
  call: Scored;
  age: number;
  previousDials: number;
  previousAnswers: number;
  returning: boolean;
  canStudy: boolean;
  paid: boolean;
  leadId: string;
  name: string;
};
const unique = (sample: Sample[]) =>
  new Set(sample.map((s) => s.call.lead)).size;
// Filter actual calls before ranking. Never pad an age-specific sample with
// examples from another age group, even if those have richer transcripts.
export function ageFilter(q: string, thread: ChatTurn[] = []) {
  const questions = [q, ...thread.map((t) => t.text).reverse()];
  for (const text of questions) {
    if (
      /\b(all leads|all ages|any age|all calls|regardless of age)\b/i.test(text)
    )
      return;
    const bounds = text.match(
      /\b(at least|older than|over|more than|younger than|less than|under|within)\s+(\d{1,3})\s*(hours?|days?|weeks?)\b/i,
    );
    const plus = text.match(
      /\b(\d{1,3})\s*(?:\+\s*(days?|hours?|weeks?)|(days?|hours?|weeks?)\s*(?:\+|or older|and older|old\b))/i,
    );
    const old =
      /\b(old|older|stale|aged|cold|recycled)\s+(?:leads?|enquir(?:y|ies)|calls?)\b|\bleads? (?:that |who )?(?:were |are )?(?:old|older|stale)\b|\bolder ones\b/i.test(
        text,
      );
    const fresh =
      /\b(fresh|new|newer)\s+(leads?|ones|enquir(?:y|ies)|calls?)\b/i.test(
        text,
      );
    if (old && fresh) return;
    if (
      (bounds || plus) &&
      /\b(leads?|ages?|aged|old|older|fresh|enquir(?:y|ies))\b/i.test(text)
    ) {
      const units = (
        bounds?.[3] ||
        plus?.[2] ||
        plus?.[3] ||
        "days"
      ).toLowerCase();
      const n = Number(bounds?.[2] || plus?.[1]),
        hours =
          n *
          (units.startsWith("day") ? 24 : units.startsWith("week") ? 168 : 1);
      const cmp = bounds?.[1]?.toLowerCase();
      const under = /under|less than|younger than|within/.test(cmp || "");
      const strict = /older than|more than|over/.test(cmp || "");
      return {
        label:
          (under ? "Under " : strict ? "Over " : "At least ") + n + " " + units,
        matches: (s: Sample) =>
          Number.isFinite(s.age) &&
          s.age >= 0 &&
          (under ? s.age < hours : strict ? s.age > hours : s.age >= hours),
      };
    }
    if (old || fresh) {
      const band = old ? 2 : 0;
      return {
        label: bands[band],
        matches: (s: Sample) => ageGroup(s.age) === band,
      };
    }
    if (
      !/\b(those|these|them|that|more|examples?|follow.up|transcripts?|evidence|proof|the calls|what about|same|call \d|their|they|she|he)\b/i.test(
        text,
      )
    )
      return;
  }
}

export function breakdown(sample: Sample[]) {
  const dials = sample.filter((s) => s.call.out);
  const answers = sample.filter((s) => s.call.answered);
  const held = answers.filter((s) => s.call.held);
  const won = held.filter((s) => s.call.won).length;
  return {
    dials: dials.length,
    uniqueDialled: unique(dials),
    pickedUp: dials.filter((s) => s.call.answered).length,
    answers: answers.length,
    held: held.length,
    distinctHeld: unique(held),
    won,
    conversion: pct(won, held.length),
    hold: pct(held.length, answers.length),
  };
}
export function diagnose(
  c: Card,
  rep: string | undefined,
  h?: BusinessHistory,
  asOf = Date.now(),
) {
  const r = rep ? c.reps.find((x) => x.rep === rep) : undefined;
  const t = rep ? r : c;
  const answers = t?.answers ?? 0,
    held = t?.held ?? 0,
    won = t?.won ?? 0;
  const label = (rep || "Team") + " · " + dateLabel(c);
  const math = [
    label,
    held
      ? `Conversion  ${won} ÷ ${held} = ${pct(won, held)}`
      : "No full conversations",
    answers
      ? `Hold  ${held} ÷ ${answers} = ${pct(held, answers)}`
      : "No answered sales calls",
  ];
  const leads = new Map(h?.leads.map((l) => [l.key, l]));
  const start = Date.parse(sydneyMidnight(c.from));
  const rows: Sample[] = [];
  // Count attempts from ANY rep, strictly before this call, using a fixed
  // 30-day lookback even when the cached source has more history.
  const prior = new Map<number, Scored[]>();
  const seenBy = new Map<number, Set<string>>();
  const last = new Map<number, number>();
  const cutoff = Math.min(
    asOf,
    Date.parse(sydneyMidnight(addDays(c.through, 1))) - 1,
  );
  for (const row of h?.rows ?? []) {
    if (!row.answered) continue;
    const seen = seenBy.get(row.lead) ?? new Set<string>();
    seen.add(row.rep);
    seenBy.set(row.lead, seen);
    last.set(row.lead, row.ts);
  }
  for (const call of h?.rows ?? []) {
    const previous = (prior.get(call.lead) ?? []).filter(
      (c) => c.ts >= call.ts - 30 * 86400000,
    );
    prior.set(call.lead, [...previous, call]);
    if (call.ts < start || (rep && call.rep !== rep)) continue;
    const l = leads.get(call.lead);
    if (!l) continue;
    rows.push({
      call,
      previousDials: previous.filter((x) => x.out && x.ts < call.ts).length,
      previousAnswers: previous.filter((x) => x.answered && x.ts < call.ts)
        .length,
      returning: l.kind === "returning",
      canStudy:
        seenBy.get(call.lead)?.size === 1 &&
        (last.get(call.lead) ?? Infinity) <= cutoff - 7 * 86400000 &&
        !l.blocked &&
        !l.noContact &&
        l.fit !== "failed" &&
        !/^(did_not_qualify|disqualified|not_qualified|knocked_back|do_not_call|do_not_contact|unsubscribed|blacklisted|not_interested|dropped|cancelled|canceled|closed|already_booked|wrong_number|deceased|invalid|opted_out)$/.test(
          l.status,
        ) &&
        ((!!l.paid && !!l.booked) ||
          (!l.paid && !l.booked && (!l.due || l.due < cutoff))),
      age: (call.ts - l.created) / 3600000,
      paid: !!l.paid,
      leadId: l.id,
      name: l.name,
    });
  }
  const result = breakdown(rows);
  const checked =
    !!h &&
    result.answers === answers &&
    result.held === held &&
    result.won === won &&
    result.dials === (t?.dials ?? 0);
  const dialDays = checked
    ? Array.from(
        new Set(
          rows
            .filter((s) => s.call.out)
            .map((s) => sydneyTodayISO(new Date(s.call.ts))),
        ),
      ).sort()
    : [];
  if (dialDays.length)
    math.push(
      dialDays.length + " days with sales dials · Latest " + dialDays.at(-1),
    );
  const byAge = checked
    ? bands.map((age, i) => {
        const group = breakdown(rows.filter((s) => ageGroup(s.age) === i));
        const share = pct(group.held, held);
        if (group.answers || group.dials)
          math.push(
            `${age} · ${group.dials} dials · ${group.answers} answers · Hold ${group.held} of ${group.answers} (${group.hold}) · ${share} of conversations · Conversion · ${group.held ? group.won + " ÷ " + group.held + " = " + group.conversion : "No full conversations"}`,
          );
        return { age, ...group, share };
      })
    : undefined;
  const extra = Math.max(0, targetBookings(held) - won);
  if (held)
    math.push(
      `Bookings short of target  max(0, round up(${held} × 56%) − ${won}) = ${extra}`,
    );
  if (!checked)
    math.push(
      "Lead ages and call examples could not be reconciled with this report.",
    );
  const open = checked ? rows.filter((s) => s.call.held && !s.paid) : [];
  const stages = (paid: boolean) => {
    const group = rows.filter(
      (s) =>
        s.call.held &&
        s.call.readable &&
        !s.call.fallback &&
        (paid ? s.call.won : !s.paid),
    );
    const counts: Record<string, number> = {};
    for (const s of group)
      for (const stage of new Set(s.call.stages))
        counts[stage] = (counts[stage] ?? 0) + 1;
    return { reviewableCalls: group.length, topicMentions: counts };
  };
  return {
    math,
    rows: checked ? rows : [],
    facts: {
      label,
      answers,
      held,
      won,
      conversion: pct(won, held),
      hold: pct(held, answers),
      extraBookingsTo56: held ? extra : null,
      extraHoldsTo85: answers
        ? Math.max(0, Math.ceil((answers * goal.hold) / 100) - held)
        : null,
      paidBookings: t?.paid ?? 0,
      dials: t?.dials ?? 0,
      outboundAnswered: t?.reached ?? 0,
      uniqueLeadsDialled: t?.dialled ?? 0,
      uniqueLeadsReached: t?.contacted ?? 0,
      durationFallbacks: t?.uncertain,
      byAge,
      ageVerified: checked,
      daysWithOutboundDials: checked ? dialDays.length : null,
      latestOutboundDay: dialDays.at(-1) ?? null,
      process: checked
        ? {
            paidCalls: stages(true),
            unpaidCalls: stages(false),
            unpaidHeldCalls: open.length,
          }
        : undefined,
      checkpoint: r?.checkpoint,
      confirmedRepSpeakers: r?.skills,
      repeatedSignals: r?.review?.repeatedSignals,
      repReview: r?.review && {
        working: r.review.working,
        gap: r.review.gap,
        next: r.review.next,
      },
      topics: rep ? r?.reasons : c.reasons,
      recoverable: rep ? r?.recoveries : c.recover.length,
      team: rep
        ? undefined
        : {
            incoming: c.incoming,
            bookedFromIncoming: c.fromIncoming,
            show: c.show,
            qualification: c.quality,
            validatedComparison: c.study,
            reps: c.reps.map((x) => ({
              rep: x.rep,
              answers: x.answers,
              held: x.held,
              won: x.won,
              paid: x.paid,
              repeatedSignals: x.review?.repeatedSignals,
              checkpoint: x.checkpoint,
            })),
          },
    },
  };
}
export type Diagnosis = ReturnType<typeof diagnose>;
export function ageEffect(now: Diagnosis["facts"], prior: Diagnosis["facts"]) {
  const label = now.label + " compared with " + prior.label;
  if (!now.held || !prior.held)
    return {
      label,
      reason:
        "No conversion comparison. At least one period has no full conversations.",
    };
  const before = (100 * prior.won) / prior.held,
    after = (100 * now.won) / now.held;
  const changePoints = +(after - before).toFixed(2);
  const a = now.byAge,
    b = prior.byAge;
  if (
    !a ||
    !b ||
    a[3].held ||
    b[3].held ||
    a.some(
      (g, i) =>
        (g.held || b[i].held) && (g.distinctHeld < 5 || b[i].distinctHeld < 5),
    )
  )
    return {
      label,
      changePoints,
      reason:
        "Age effect unknown. Need known ages and five distinct leads with full conversations per active band in each period.",
    };
  const active = a.map((g, i) => ({ g, p: b[i] })).filter(({ g }) => g.held);
  const expected =
    (active.reduce((n, { g, p }) => n + (g.held * p.won) / p.held, 0) * 100) /
    now.held;
  return {
    label,
    changePoints,
    priorRatesAtCurrentMix: expected.toFixed(2) + "%",
    mixPoints: +(expected - before).toFixed(2),
    withinBandPoints: +(after - expected).toFixed(2),
    calculation:
      "(" +
      active
        .map(({ g, p }) => g.held + " × " + p.won + " ÷ " + p.held)
        .join(" + ") +
      ") ÷ " +
      now.held +
      " × 100 = " +
      expected.toFixed(2) +
      "%",
  };
}
