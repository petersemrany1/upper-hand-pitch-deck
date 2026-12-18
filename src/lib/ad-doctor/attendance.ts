import { cues } from "../sales-director/evidence";
import type { Call } from "./engine";

export const issues = {
  travel: [
    "Travel",
    "Getting there came up as a possible obstacle.",
    "Confirm the location and ask how they plan to get there.",
  ],
  schedule: [
    "Timing",
    "The conversation suggests a possible timing conflict.",
    "Check whether the agreed time works around other commitments.",
  ],
  doubt: [
    "Readiness",
    "The caller may have needed more time to decide.",
    "Ask what they still need to know before committing.",
  ],
  cost: [
    "Cost",
    "The caller raised a possible affordability concern.",
    "Clarify costs and check that the next step still suits them.",
  ],
  expectations: [
    "Visit expectations",
    "The appointment wasn’t marked as explained.",
    "Check that they know who they’re seeing and what happens at the visit.",
  ],
  confirmation: [
    "Attendance check",
    "I couldn’t verify a final attendance check in the call text.",
    "Ask them to confirm the day, time and location in their own words.",
  ],
  deposit: [
    "Booking deposit",
    "The call text doesn’t establish how the booking deposit works.",
    "Check that the hold and refund on arrival were explained.",
  ],
  unclear: [
    "Unclear",
    "The available evidence doesn’t explain the absence.",
    "Check the confirmation and any later reply before assigning a cause.",
  ],
  missing: [
    "No call evidence",
    "No usable call text was found before the visit.",
    "Check the recording or the appointment notes.",
  ],
} as const;
export type Reason = keyof typeof issues;
export type Finding = {
  cause: Reason;
  signals: Reason[];
  reviewed: number;
  hasCall: boolean;
  hasRecording: boolean;
  steps: string[];
};
export type Miss = {
  id: string;
  lead: string;
  name: string;
  day: string;
  finding: Finding;
  calls: Call[];
  recovered: boolean;
};
export type EvidenceCall = {
  text: string;
  seconds: number;
  recorded: boolean;
  date: string;
};
const barriers: [Reason, RegExp][] = [
  [
    "travel",
    /\b(too far|can.t get there|can.t get to|long (?:drive|way)|no (?:car|transport)|too much travel|trouble getting there)\b/i,
  ],
  [
    "schedule",
    /\b(can.t make (?:it|that)|have to (?:work|reschedule)|need to (?:reschedule|check my (?:diary|roster))|can.t get (?:time|the day) off|clashes with|school pick.?up|may not make it)\b/i,
  ],
  [
    "doubt",
    /\b(?:just (?:doing (?:some )?research|shopping around|looking around)|not ready|still deciding|need to (?:think about it|speak to my (?:partner|wife|husband)))\b/i,
  ],
  [
    "cost",
    /\b(?:can.t afford|too expensive|out of my (?:budget|price range)|more than (?:I|we) (?:expected|can afford)|don.t have the money)\b/i,
  ],
];
export function checkVisit(
  day: string,
  calls: EvidenceCall[],
  expectations: boolean | null,
): Finding {
  // Calendar-day cutoff is deliberately conservative where the call and the appointment have different local zones.
  const prior = calls.filter((c) => c.date < day);
  const supported = prior.filter(
    (c) => c.text.trim().length >= 120 && c.seconds >= 30,
  );
  const steps = [
    ...new Set(
      supported.flatMap((c) => cues(c.text, c.seconds).map((x) => x.topic)),
    ),
  ];
  const signals: Reason[] = barriers
    .filter(([, re]) => supported.some((c) => re.test(c.text)))
    .map(([k]) => k);
  if (expectations === false) signals.push("expectations");
  const substantial = supported.some(
    (c) => c.seconds >= 120 && c.text.trim().length >= 600,
  );
  if (
    substantial &&
    !steps.includes("Attendance") &&
    !supported.some((c) =>
      /\b(see you (?:then|there)|i.ll be there|confirmed for|all booked|you.re booked (?:in|for)|text (?:with|you) (?:the|your) (?:address|details))\b/i.test(
        c.text,
      ),
    )
  )
    signals.push("confirmation");
  if (
    substantial &&
    !steps.includes("Deposit") &&
    !supported.some((c) => /\b(75|seventy.five)\b/i.test(c.text))
  )
    signals.push("deposit");
  return {
    cause: signals[0] ?? (supported.length ? "unclear" : "missing"),
    signals,
    steps,
    reviewed: supported.length,
    hasCall: prior.length > 0,
    hasRecording: prior.some((c) => c.recorded),
  };
}
export function patterns(visits: Miss[]) {
  const counts = new Map<Reason, Set<string>>();
  const people = new Set<string>();
  for (const { lead, finding } of visits) {
    if (!finding.reviewed && !finding.signals.length) continue;
    people.add(lead);
    for (const k of finding.signals) {
      if (!counts.has(k)) counts.set(k, new Set());
      counts.get(k)!.add(lead);
    }
  }
  return [...counts]
    .map(([cause, ids]) => ({ cause, n: ids.size, total: people.size }))
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n);
}
// No names, excerpts, IDs, appointment dates, notes or contact details leave the portal.
export function coachFacts(f: Finding) {
  return {
    steps: f.steps,
    signals: f.signals,
    usableCalls: f.reviewed,
    recorded: f.hasRecording,
  };
}
