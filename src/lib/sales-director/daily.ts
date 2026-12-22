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
};
const count = (n: number, s: string, plural = s + "s") =>
  n + " " + (n === 1 ? s : plural);
const list = (parts: string[]) =>
  parts.length < 2
    ? parts.join("")
    : parts.slice(0, -1).join(", ") + " and " + parts.at(-1);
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
    const later = paid.filter((c) => c.later).length;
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
      (later ? " (" + later + " after the report period)" : "") +
      ". " +
      (gap > 0
        ? "Our 50% target is " + goal + ". That’s " + gap + " short."
        : "You hit the 50% target of " + goal + ".") +
      (other ? " " + other + " paid without credit to you." : "");
    const split = groups.map(
      (g) =>
        g.people.length +
        " " +
        {
          price: "concerned about price",
          comparing: "still deciding",
          outcome: "unsure about the result",
          value: "with questions about the consult or deposit",
          timing: "interrupted or busy",
          funding: "with finance on hold",
          fit: "with a different service or goal",
          declined: "who said no",
          pending: "with a next step agreed",
          unknown: "with no confirmed grouping",
        }[g.id],
    );
    const tally = split.length
      ? count(unsold.length, "person", "people") +
        " without a sale — " +
        list(split) +
        "."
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
    const primary =
      ranked[0] ?? scored.map((c) => ({ c, p: c.script!.read!.practice! }))[0];
    const peer = primary?.c.script?.model;
    const paidLine = peer
      ? "From " + peer.rep + "’s paid call — “" + peer.words + "”"
      : "";
    const evidence = primary
      ? "At " +
        clock.format(primary.c.at) +
        ", " +
        primary.p.observation.replace(
          /^(You|The|A |They|It |When|After|Before|He |She )/,
          (x) => x.toLowerCase(),
        )
      : "";
    const issue = primary?.p.bucket;
    const next = primary ? "Try “" + primary.p.question + "”" : "";
    const future = opportunities.filter((c) => mark(c, "future") >= 0);
    const linked = future.filter((c) => mark(c, "future") > 0).length;
    const point =
      issue === "price"
        ? "Give the price guide early, then ask what would make it worthwhile."
        : issue === "comparing"
          ? "Ask what they still need to compare before offering a time."
          : issue === "outcome"
            ? "Find out what an acceptable result means to them before asking for a decision."
            : issue === "value"
              ? "Ask what they want the consult to settle before you explain the deposit."
              : "";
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
            ? "You reflected their goal and checked it on " +
              reflected +
              "/" +
              reflections.length +
              "."
            : "",
          future.length
            ? "You personalised the audiobook moment on " +
              linked +
              "/" +
              future.length +
              " where it applied."
            : "",
        ]
          .filter(Boolean)
          .join(" ");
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
    const boundary = groups
      .filter((g) => ["fit", "timing", "funding", "declined"].includes(g.id))
      .reduce((n, g) => n + g.people.length, 0);
    const focus =
      opportunities.length && boundary
        ? "Let’s work on " + count(opportunities.length, "conversation") + "."
        : "";
    const drill =
      issue === "price"
        ? "Tomorrow, take their answer one question deeper. Then play it back and ask if you got it right."
        : "Tomorrow, give their answer one more question before you move on.";
    const positive =
      !wording &&
      asked > 0 &&
      asked === assessed.length &&
      reflected < reflections.length
        ? "You’re getting them talking. "
        : "";
    const message = [
      stats,
      tally,
      [focus, opener, strength, evidence].filter(Boolean).join(" "),
      [paidLine, point, next].filter(Boolean).join(" "),
      primary && coachable.has(primary.p.bucket)
        ? positive + drill
        : paid.length === people.length
          ? "Keep that standard. Pick one question that helped someone decide and repeat it tomorrow."
          : !primary && total > reviewed
            ? "Some calls still need review. Hold off on judging those."
            : "",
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
