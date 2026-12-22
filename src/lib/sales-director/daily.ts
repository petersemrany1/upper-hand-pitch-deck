import { interruption, type FollowThrough, type Recovered } from "./recovery";
import type { ScriptBrief } from "./script";
import type { Rep } from "./evidence";

export const buckets = {
  price: "Price",
  comparing: "Still deciding",
  outcome: "Unsure about results",
  value: "Consult or deposit",
  timing: "Interrupted or busy",
  funding: "Finance on hold",
  fit: "Not a fit",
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
      " booked and paid" +
      (later ? " (" + later + " later)" : "") +
      ". " +
      (gap > 0
        ? "Target " + goal + ". " + gap + " short."
        : "You hit the 50% target.");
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
    // Choose a single example that actually missed the step we're coaching.
    // Wording matches alone do not support a claim that someone skipped it.
    const verified = ranked.filter(({ p }) => !p.wording);
    const gaps = (["reflect", "why", "impact", "future"] as const)
      .map((key) => {
        const assessed = verified.filter(({ c }) => mark(c, key) >= 0);
        const missed = assessed.filter(({ c }) => mark(c, key) === 0);
        return {
          key,
          missed,
          total: assessed.length,
          done: assessed.length - missed.length,
        };
      })
      .filter((x) => x.missed.length)
      .sort((a, b) => b.missed.length - a.missed.length);
    const focus = gaps[0];
    const primary = focus?.missed[0] ?? verified[0] ?? ranked[0];
    const peer =
      primary?.c.script?.model ??
      ranked.find((x) => x.c.script?.model)?.c.script?.model;
    const priority = pauses.find(
      ({ c }) =>
        !reviewOnly(c) &&
        !c.followThrough?.scheduled &&
        !c.followThrough?.talk &&
        c.label !== "Callback booked",
    );
    const example =
      primary?.c ?? priority?.c ?? pauses[0]?.c ?? recovered[0]?.c ?? paid[0];
    const topic = focus
      ? {
          reflect: "Ask one more question before moving on",
          why: "Ask what prompted the enquiry",
          impact: "Ask how it affects their day",
          future: "Make the outcome personal",
        }[focus.key]
      : primary
        ? primary.p.wording
          ? "Check the exchange"
          : buckets[primary.p.bucket]
        : pauses.length
          ? "Agree on the next step"
          : recovered.length
            ? "Learn from the callback"
            : paid.length === people.length
              ? "Target reached"
              : "Check the outcome";
    const insight = focus
      ? rep +
        " " +
        {
          reflect: "repeated and confirmed the caller’s goal",
          why: "asked why the caller enquired now",
          impact: "explored the impact on daily life",
          future: "described the result in the caller’s own terms",
        }[focus.key] +
        " in " +
        focus.done +
        " of " +
        focus.total +
        " " +
        (focus.total === 1 ? "conversation" : "conversations") +
        "."
      : primary
        ? primary.p.wording
          ? "This is a wording match. Check the call before coaching."
          : primary.p.observation
        : pauses.length
          ? (priority ?? pauses[0]).plan.move
          : recovered.length
            ? rep + " turned a return call into a paid booking."
            : paid.length === people.length
              ? "Every enquiry counted here booked and paid."
              : total > reviewed
                ? "Reviews are still pending. Check the available calls."
                : "Review the caller’s decision before suggesting a follow-up.";
    const question = primary?.p.question ?? (priority ?? pauses[0])?.plan.say;
    const feedback = focus
      ? {
          reflect:
            "You confirmed the caller’s goal in " +
            focus.done +
            " of " +
            focus.total +
            ". Repeat their words and ask if you’ve got it right.",
          why:
            "You asked why now on " +
            focus.done +
            " of " +
            focus.total +
            ". Ask what changed before describing the procedure.",
          impact:
            "You explored daily impact on " +
            focus.done +
            " of " +
            focus.total +
            ". Ask when they notice it most.",
          future:
            "You personalised the audiobook moment on " +
            focus.done +
            " of " +
            focus.total +
            ". Use their words to describe the change.",
        }[focus.key]
      : primary
        ? groupAdvice[primary.p.bucket]
        : priority
          ? priority.plan.move
          : pauses.length
            ? "Check the agreed next step before any follow-up."
            : paid.length === people.length
              ? "Keep that standard. Repeat the question that helped someone decide."
              : total > reviewed
                ? "Some calls are still under review."
                : "Check fit and respect the caller’s decision.";
    const win = recovered.length
      ? "You converted " +
        recovered.length +
        " of " +
        (recovered.length + pauses.length) +
        " interrupted enquiries. Keep that follow-through."
      : "";
    const message = [
      stats,
      [win, feedback, question ? "Try “" + question + "”" : ""]
        .filter(Boolean)
        .map((x) => "• " + x)
        .join("\n"),
    ].join("\n\n");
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
      topic,
      insight,
      question,
      example,
      priority,
      illustration,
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
