import type { Topic } from "./evidence";

export const stages = [
  "Mindset",
  "Opening",
  "Discovery",
  "Amplification",
  "Education",
  "Audiobook Moment",
  "Commitment",
  "Price & The Specialist",
  "Finance Check",
  "Deposit & Book",
] as const;
export const moments = [0, 40, 202, 782, 855, 1700, 2054, 2057, 2210, 2068];
export const stageTopic: Topic[] = [
  "Discovery",
  "Discovery",
  "Discovery",
  "Discovery",
  "Discovery",
  "Discovery",
  "Commitment",
  "Funding",
  "Funding",
  "Deposit",
];
export const issues = [
  "Cost concern",
  "Timing",
  "Deposit concern",
  "Other decision maker",
  "Comparing options",
  "Unanswered question",
  "Readiness",
  "Suitability",
  "Callback agreed",
  "Declined",
  "Booking discussed",
  "No clear reason",
] as const;
export const actions = [
  "Explore why now",
  "Reflect their words",
  "Check understanding",
  "Personalise the example",
  "Check readiness",
  "Explain the match",
  "Clarify cost",
  "Involve decision maker",
  "Agree a callback",
  "Explain the deposit",
  "Offer a time",
  "Respect a boundary",
  "Keep this approach",
  "Check the recording",
] as const;
export type Diagnosis = {
  issue: (typeof issues)[number];
  stage: number;
  action: (typeof actions)[number];
  observed: string;
  quote: string;
  reply: string;
  keep: string;
  change: string;
  line: string;
  check: string;
  plan: string;
  superInfo: string;
  barrier: string;
  evidence: Record<string, string>;
};
export const behaviours = {
  why: "Asked why now",
  link: "Reused a personal detail",
  ready: "Checked readiness",
  time: "Offered a specific time",
  hold: "Explained the refundable deposit",
};
export type ReviewState =
  | { state: "ready"; result: Diagnosis }
  | { state: "queued" | "running" | "skipped" | "error"; result: null };
export function coachingFocus(d: Diagnosis): Topic {
  if (d.action === "Agree a callback") return "Callback";
  if (d.action === "Involve decision maker") return "Decision maker";
  if (d.action === "Offer a time") return "Timing";
  return stageTopic[d.stage] ?? "Discovery";
}
export const isPractice = (d: Diagnosis) =>
  !["Keep this approach", "Check the recording", "Respect a boundary"].includes(
    d.action,
  ) &&
  !!d.change &&
  !!d.quote;

export type PaidMoment = {
  id: string;
  at: number;
  rep: string;
  age: string | null;
  outbound: boolean;
  lead: string;
  skill: string;
  words: string;
};
export function relevantExample(
  d: Diagnosis,
  call: { age: string | null; outbound: boolean; rep: string; lead: string },
  examples: PaidMoment[],
) {
  const key =
    d.issue === "Deposit concern"
      ? "hold"
      : (
          {
            "Explore why now": "why",
            "Reflect their words": "link",
            "Check understanding": "link",
            "Personalise the example": "link",
            "Check readiness": "ready",
            "Explain the match": "link",
            "Offer a time": "time",
            "Explain the deposit": "hold",
          } as Record<string, string>
        )[d.action];
  if (!key || !call.age || !isPractice(d)) return;
  return examples
    .filter(
      (x) =>
        !x.words.includes("[") &&
        x.words.split(/\s+/).length >= 5 &&
        (key !== "link" ||
          /\b(?:you (?:mentioned|said|told me)|you were saying|because you)\b/i.test(
            x.words,
          )) &&
        (key !== "hold" || /\brefund/i.test(x.words)) &&
        (key !== "ready" || x.words.includes("?")),
    )
    .sort(
      (a, b) =>
        Number(/secure your/i.test(b.words)) -
        Number(/secure your/i.test(a.words)),
    )
    .find(
      (x) =>
        x.skill === key &&
        x.rep !== call.rep &&
        x.lead !== call.lead &&
        x.age === call.age &&
        x.outbound === call.outbound,
    );
}
