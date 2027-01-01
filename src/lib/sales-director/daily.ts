import { goal as salesTarget, targetBookings } from "../sales-manager/model";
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
  exchange?: {
    caller: string;
    reply: string;
    from: number;
    to: number;
    echoed: boolean;
  };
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
    const goal = targetBookings(people.length);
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
        : "You hit the " + salesTarget.conversion + "% target.");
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
    // Select a whole exchange, never a checklist score paired with a
    // question from a different part of the script. Count one review per lead.
    const reviewedMoments = opportunities
      .map((c) => ({ c, p: c.script!.read!.practice! }))
      .filter(({ p }) => !p.wording && p.stage !== "Unclear");
    const ranked = reviewedMoments
      .map(({ c, p }) => ({
        c,
        p,
        repeats: reviewedMoments.filter((x) => x.p.stage === p.stage).length,
      }))
      .sort(
        (a, b) =>
          Number(!!b.p.exchange?.echoed) - Number(!!a.p.exchange?.echoed) ||
          Number(!!b.p.exchange) - Number(!!a.p.exchange) ||
          b.repeats - a.repeats ||
          a.c.at - b.c.at,
      );
    const primary = ranked[0];
    const peer = primary?.c.script?.model;
    const priority = pauses.find(
      ({ c }) =>
        !reviewOnly(c) &&
        !c.followThrough?.scheduled &&
        !c.followThrough?.talk &&
        c.label !== "Callback booked",
    );
    const pause = priority ?? pauses[0];
    const unverified = opportunities.find(
      (c) => c.script?.read?.practice?.wording,
    );
    const example =
      primary?.c ?? pause?.c ?? recovered[0]?.c ?? unverified ?? paid[0];
    const practice = primary?.p;
    const exchange = practice?.exchange;
    const decision = primary?.c.script?.read?.decision;
    // With the caller's exact words on screen, skip a redundant opening
    // sentence only when the remaining sentence stands on its own.
    const observation = practice?.observation ?? "";
    const short = exchange
      ? observation.replace(
          /^(?:He|She|They|The caller) (?:said|asked|mentioned|wanted) [^.!?]+[.!?] (?=You )/,
          "",
        )
      : observation;
    const topic = practice
      ? practice.stage
      : pause
        ? pause.plan.title
        : recovered.length
          ? "Learn from the callback"
          : paid.length === people.length
            ? "Target reached"
            : "Check the outcome";
    const insight = practice
      ? short
      : pause
        ? pause.plan.move
        : recovered.length
          ? rep + " turned a return call into a paid booking."
          : unverified
            ? "This is a wording match. Check the call before coaching."
            : paid.length === people.length
              ? "Every enquiry counted here booked and paid."
              : total > reviewed
                ? "Reviews are still pending. Check the available calls."
                : "No clear coaching opportunity in the reviewed calls.";
    const question = practice?.question ?? pause?.plan.say;
    const feedback = primary
      ? "On the " +
        clock.format(primary.c.at) +
        " call, " +
        short.charAt(0).toLowerCase() +
        short.slice(1)
      : pause
        ? pause.plan.move
        : recovered.length
          ? ""
          : insight;
    const win = recovered.length
      ? "You converted " +
        recovered.length +
        " of " +
        (recovered.length + pauses.length) +
        " interrupted enquiries. Keep that follow-through."
      : "";
    const message = [
      stats,
      [
        win,
        feedback,
        question
          ? "Try “" +
            question +
            "”" +
            (practice?.stage === "Discovery"
              ? " Use their answer to explain what the specialist can check."
              : "")
          : "",
      ]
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
      exchange,
      decision,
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
