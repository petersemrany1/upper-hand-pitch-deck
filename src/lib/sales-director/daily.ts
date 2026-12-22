import { interruption, type FollowThrough, type Recovered } from "./recovery";
import type { ScriptBrief } from "./script";
import type { Rep } from "./evidence";

export const buckets = {
  price: "Price",
  comparing: "Still deciding",
  outcome: "Unclear result",
  value: "Consult or deposit",
  timing: "Interrupted or busy",
  funding: "Finance on hold",
  fit: "Different service or goal",
  declined: "Declined",
  pending: "Next step agreed",
  unknown: "Unconfirmed",
};
export type Bucket = keyof typeof buckets;
export const steps = {
  intro: "Name and company",
  enquiry: "Reason for the call",
  timing: "Why call now",
  invite: "Invite their story",
  why: "Why enquire now",
  impact: "Day-to-day impact",
  reflect: "Amplification",
  future: "Audiobook moment",
};
export type Step = keyof typeof steps;
export const keys = Object.keys(steps) as Step[];
export const stages = [
  "Opening",
  "Discovery",
  "Impact",
  "Amplification",
  "Audiobook",
  "Price",
  "Consult",
  "Timing",
  "Fit",
  "Unclear",
] as const;
export type Practice = {
  wording?: boolean;
  bucket: Bucket;
  stage: (typeof stages)[number];
  // One-based evidence pointers. 0 = not heard, -1 = not assessable.
  marks: Record<Step, number>;
  early: number;
  observation: string;
  question: string;
};
export type Example = {
  id: string;
  rep: Rep;
  at: number;
  words: string;
  skill: string;
};
export const opening = keys.slice(0, 4);
export const checks = [
  ["Opening", opening],
  ...keys.slice(4).map((k) => [steps[k], [k]]),
] as [string, Step[]][];
export const coachable = new Set<Bucket>([
  "price",
  "comparing",
  "outcome",
  "value",
]);
const day = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  year: "numeric",
});
export const clock = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  hour: "numeric",
  minute: "2-digit",
});
type DailyCall = {
  at: number;
  rep: string;
  lead: string;
  paid: boolean;
  won?: boolean;
  later?: boolean;
  script?: ScriptBrief;
  label?: string;
  followThrough?: FollowThrough;
  recovered?: Recovered;
};
const count = (n: number, s: string, plural = s + "s") =>
  n + " " + (n === 1 ? s : plural);
export const groupAdvice: Record<Bucket, string> = {
  price: "Give the range first. Ask what result would make it worthwhile.",
  comparing: "Ask what they still need to compare before choosing.",
  outcome: "Find out what result would make the consult worth their time.",
  value: "Explain what’s free, what’s paid and when it’s refunded.",
  timing: "Agree who calls, when and where to resume.",
  funding:
    "Respect the wait. Check eligibility before discussing alternatives.",
  fit: "Confirm what the clinic can offer. Respect a mismatch.",
  declined: "Respect their decision. Stop here.",
  pending: "Check who owns the next step and the agreed time.",
  unknown: "Verify the exchange before judging the call.",
};
const reviewOnly = (c: DailyCall) =>
  !!c.label &&
  ![
    "Open",
    "Callback overdue",
    "No time set",
    "Callback booked",
    "Attempt only",
    "Later call logged",
    "Short follow-up",
    "Later call over 2 min",
    "Follow-up logged",
  ].includes(c.label);
export function pausePlan(c: DailyCall) {
  const pause = c.script?.pause ?? interruption(c.script?.read ?? null);
  if (!pause) return;
  const trace = c.followThrough;
  const status = reviewOnly(c)
    ? c.label + " · Review only"
    : (trace?.after ?? c.label ?? "Check the history");
  const next = reviewOnly(c)
    ? "Review the original conversation only. Check the current status before any action."
    : trace?.talk
      ? "Review the newer conversation first. Their decision may have changed."
      : trace?.scheduled || c.label === "Callback booked"
        ? "Keep the scheduled callback. " + pause.resume
        : trace?.generic
          ? "Check for a reply before any further contact. " + pause.resume
          : "Check for a reply and permission first. " + pause.resume;
  return { ...pause, status, next };
}
function groupOf(c: DailyCall): Bucket {
  const r = c.script?.read;
  if (r?.practice) return r.practice.bucket;
  // Legacy results may only have a decision, not enough to infer a coaching gap.
  if (r?.focus === "Respect a no") return "declined";
  if (r?.focus === "Price") return "price";
  return "unknown";
}
export function coachingDays<T extends DailyCall>(calls: T[]) {
  const days = new Map<string, T[]>();
  for (const c of [...calls].sort((a, b) => b.at - a.at)) {
    const label = c.rep + " · " + day.format(c.at);
    const g = days.get(label) ?? [];
    g.push(c);
    days.set(label, g);
  }
  return Array.from(days, ([label, group]) => {
    const rep = group[0].rep;
    const byLead = new Map<string, T[]>();
    for (const c of group) {
      const list = byLead.get(c.lead) ?? [];
      list.push(c);
      byLead.set(c.lead, list);
    }
    // One outcome per person. A later reconnection supersedes a cut-off,
    // while the first call still supplies the evidence for its opening.
    const people = [...byLead.values()].map(
      (g) => g.find((c) => c.paid && c.won) ?? g.find((c) => c.paid) ?? g[0],
    );
    const paid = people.filter((c) => c.paid && c.won);
    const other = people.filter((c) => c.paid && !c.won).length;
    const recovered = paid.flatMap((c) => {
      const original = byLead.get(c.lead)?.find((x) => x.recovered);
      return original?.recovered
        ? [{ c: original, win: original.recovered }]
        : [];
    });
    const later = paid.filter((c) =>
      c.recovered
        ? day.format(c.recovered.paidAt) !== day.format(c.at)
        : c.later,
    ).length;
    const unsold = people.filter((c) => !c.paid);
    const total = group.filter((c) => !c.paid).length;
    const reviewed = group.filter((c) => !c.paid && c.script?.read).length;
    const groups = (Object.keys(buckets) as Bucket[])
      .map((id) => ({
        id,
        label: buckets[id],
        people: unsold.filter((c) => groupOf(c) === id),
      }))
      .filter((g) => g.people.length);
    const opportunities = groups
      .filter((g) => coachable.has(g.id))
      .flatMap((g) => g.people)
      .filter((c) => !!c.script?.read?.practice);
    const scored = unsold.filter((c) => c.script?.read?.practice);
    function mark(c: T, key: Step) {
      const chain = byLead.get(c.lead)!;
      const scores = chain.map(
        (item) => item.script?.read?.practice?.marks[key] ?? -1,
      );
      if (opening.includes(key))
        return scores.reverse().find((n) => n >= 0) ?? -1;
      return Math.max(...scores);
    }
    const wording = scored.filter(
      (c) => c.script?.read?.practice?.wording,
    ).length;
    const scores = checks.map(([name, items]) => {
      const eligible = scored.filter((c) =>
        items.every((k) => mark(c, k) >= 0),
      );
      const done = eligible.filter((c) => items.every((k) => mark(c, k) > 0));
      const missed = eligible.filter((c) => !done.includes(c));
      return { name, done, missed, total: eligible.length };
    });
    const goal = Math.ceil(people.length / 2);
    const gap = goal - paid.length;
    const stats =
      rep +
      ", " +
      count(group.length, "call") +
      " with " +
      count(people.length, "person", "people") +
      ". " +
      paid.length +
      "/" +
      people.length +
      " booked and paid with you" +
      (later ? " (" + later + " paid later)" : "") +
      ". " +
      (gap > 0
        ? "Our 50% target is " + goal + ". That’s " + gap + " short."
        : "You hit the 50% target of " + goal + ".") +
      (other ? " " + other + " paid without credit to you." : "");
    const questions = groups.filter((g) => coachable.has(g.id));
    const nQuestions = questions.reduce((n, g) => n + g.people.length, 0);
    const pauses =
      groups
        .find((g) => g.id === "timing")
        ?.people.map((c) => ({ c, plan: pausePlan(c)! }))
        .sort((a, b) => a.plan.rank - b.plan.rank || a.c.at - b.c.at) ?? [];
    const otherGroups = groups.filter(
      (g) => !coachable.has(g.id) && g.id !== "timing",
    );
    const advanced = pauses.filter(({ plan }) => plan.rank <= 1).length;
    const practiceOnly = questions
      .flatMap((g) => g.people)
      .filter(reviewOnly).length;
    const scheduled = questions
      .flatMap((g) => g.people)
      .filter((c) => c.label === "Callback booked").length;
    const stillOpen =
      nQuestions -
      practiceOnly +
      pauses.filter(({ c }) => !reviewOnly(c)).length;
    const remaining = Math.max(0, gap);
    const reality =
      practiceOnly && remaining > stillOpen
        ? "Only " +
          stillOpen +
          " remain open across both groups. Even if each paid, you’d be " +
          (remaining - stillOpen) +
          " short. Focus on the first conversation."
        : "";
    const minimum = Math.max(0, remaining - nQuestions);
    const illustration =
      minimum && pauses.length && minimum <= pauses.length && nQuestions
        ? "If all " +
          nQuestions +
          " with questions paid, we’d still need " +
          minimum +
          " from interruptions."
        : remaining > nQuestions + pauses.length &&
            nQuestions + pauses.length > 0
          ? "Even if both groups booked and paid, we’d still be " +
            (remaining - nQuestions - pauses.length) +
            " short."
          : "";
    const ranked = opportunities
      .map((c) => {
        const p = c.script!.read!.practice!;
        const repeats = opportunities.filter(
          (x) => groupOf(x) === p.bucket,
        ).length;
        return { c, p, repeats };
      })
      .sort(
        (a, b) =>
          b.repeats - a.repeats ||
          Number(!!b.c.script?.model) - Number(!!a.c.script?.model) ||
          a.c.at - b.c.at,
      );
    const primary = ranked[0];
    const peer = primary?.c.script?.model;
    const paidLine = peer
      ? "From " + peer.rep + "’s paid call — “" + peer.words + "”"
      : "";
    const evidence =
      primary && !primary.p.wording
        ? clock.format(primary.c.at) + " · " + primary.p.observation
        : "";
    const next = primary ? "Try “" + primary.p.question + "”" : "";
    const future = opportunities.filter((c) => mark(c, "future") >= 0);
    const linked = future.filter((c) => mark(c, "future") > 0).length;
    const assessed = opportunities.filter((c) => mark(c, "why") >= 0);
    const asked = assessed.filter((c) => mark(c, "why") > 0).length;
    const reflections = opportunities.filter((c) => mark(c, "reflect") >= 0);
    const reflected = reflections.filter((c) => mark(c, "reflect") > 0).length;
    const strength = wording
      ? ""
      : [
          assessed.length
            ? "You asked why now on " + asked + "/" + assessed.length + "."
            : "",
          reflections.length
            ? "You repeated their goal and checked it on " +
              reflected +
              "/" +
              reflections.length +
              "."
            : "",
        ]
          .filter(Boolean)
          .join(" ");
    const futureLine =
      !wording && future.length && linked < future.length
        ? "You personalised the audiobook moment on " +
          linked +
          "/" +
          future.length +
          ". Ask them to picture the change they described."
        : "";
    const open = scores[0];
    const openingGap = opening
      .map((k) => ({
        k,
        n: open.missed.filter((c) => mark(c, k) === 0).length,
      }))
      .sort((a, b) => b.n - a.n)[0];
    const opener =
      !wording && open.total && openingGap.n >= 2
        ? "In " +
          openingGap.n +
          "/" +
          open.total +
          " openings I couldn’t hear " +
          (
            {
              intro: "your name and company",
              enquiry: "what prompted the call",
              timing: "why you were calling then",
              invite: "an invitation to tell their story",
            } as Partial<Record<Step, string>>
          )[openingGap.k] +
          "."
        : "";
    const generic = pauses.filter((x) => x.c.followThrough?.generic).length;
    const practice = [
      opener,
      strength,
      futureLine,
      [evidence, next].filter(Boolean).join(" "),
      paidLine,
    ].filter(Boolean);
    const breakdown = [
      nQuestions
        ? nQuestions +
          " with questions — " +
          questions
            .map((g) => g.people.length + " " + g.label.toLowerCase())
            .join(", ") +
          "."
        : "",
      recovered.length
        ? "You converted " +
          recovered.length +
          " of " +
          (recovered.length + pauses.length) +
          " interrupted enquiries. Keep that follow-through."
        : "",
      pauses.length
        ? pauses.length +
          (recovered.length ? " interruptions still unpaid" : " interrupted") +
          (advanced
            ? " — " + advanced + " reached scheduling or the deposit step."
            : ".")
        : "",
      ...otherGroups.map((g) => g.people.length + " · " + g.label),
    ].filter(Boolean);
    const handover = pauses.length
      ? [
          clock.format(pauses[0].c.at) +
            " · " +
            pauses[0].plan.title +
            ". Try “" +
            pauses[0].plan.say +
            "”",
          generic
            ? "A generic text went to " +
              generic +
              " after the interruption. Check for replies and pick up where you left off."
            : "",
        ].filter(Boolean)
      : [];
    const finish = [
      asked &&
      asked === assessed.length &&
      !wording &&
      reflected < reflections.length
        ? "You’re getting them talking. Stay with their answer for one more question."
        : "",
      pauses.length
        ? "Tomorrow, agree who calls, when and what you’ll finish. If they’re driving, let them go safely."
        : paid.length === people.length
          ? "Keep that standard. Pick one question that helped someone decide and repeat it tomorrow."
          : !primary && total > reviewed
            ? "Some calls still need review. Hold off on judging those."
            : "",
    ]
      .filter(Boolean)
      .join(" ");
    const bullets = (xs: string[]) => xs.map((x) => "• " + x).join("\n");
    const message = [
      stats,
      bullets(breakdown),
      reality || illustration,
      bullets(practice),
      bullets(handover),
      finish,
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      label,
      rep,
      group,
      total,
      reviewed,
      scores,
      groups,
      questions,
      nQuestions,
      pauses,
      advanced,
      recovered,
      practiceOnly,
      scheduled,
      stillOpen,
      reality,
      otherGroups,
      remaining,
      strength,
      people,
      paid,
      other,
      goal,
      opportunities,
      peer,
      message,
      scored,
      wording,
    };
  });
}
