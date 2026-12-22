import {
  canFollowUp,
  endAt,
  reached,
  status,
  type Call,
  type Story,
  type Topic,
} from "./evidence";
import { paymentRisk } from "./matching";

// These are review prompts. A phrase can come from either speaker and can
// describe a concern that was resolved later in the call.
const prompts = {
  Price: [
    "Funding",
    "Check whether the concern was the total cost or paying it all at once. Ask which part needs clarifying.",
  ],
  Deposit: [
    "Deposit",
    "Listen for what was agreed before the hold came up. Check the explanation of when the deposit is refunded.",
  ],
  Timing: [
    "Timing",
    "Check which times were ruled out. Offer two available alternatives only after the person agrees to look at dates.",
  ],
  "Needs time": [
    "Commitment",
    "Listen for what was still undecided. Try asking “What would you like to know before deciding?”",
  ],
  "Another decision maker": [
    "Decision maker",
    "Check whose input was needed and how the person wanted to involve them.",
  ],
  "Other provider": [
    "Discovery",
    "Check what they were comparing and whether another consultation would add anything.",
  ],
  Travel: [
    "Timing",
    "Check whether the location was workable before discussing dates.",
  ],
  Callback: [
    "Callback",
    "Listen to the close. Did both people agree on who would call, a safe time and the purpose of the call?",
  ],
  Fit: [
    "Qualification",
    "Listen for the facts behind the decision. Compare them with the qualification criteria.",
  ],
  Declined: [
    "Commitment",
    "Check what happened just before the refusal. Respect the decision and any contact restrictions.",
  ],
} as const satisfies Record<string, readonly [Topic, string]>;
type Signal = keyof typeof prompts;
export type SignalEvidence = {
  label: Signal;
  skill: Topic;
  prompt: string;
  quote: string | null;
  suggested?: string;
  start: number | null;
  end: number | null;
};
// Capture only the actual match, never unbounded surrounding speech, a
// summary, contact information, payment collection or a guessed timestamp.
const phrases: [Signal, RegExp][] = [
  [
    "Declined",
    /\b(?:i(?:'m| am) (?:really |just )?not interested|please (?:don't|do not) call me|i don't want to (?:go ahead|book|proceed))\b/i,
  ],
  [
    "Deposit",
    /\b(?:i (?:can't|cannot|don't want to|won't|wouldn't|am not going to) (?:pay|put down|leave) (?:a |the |that )?(?:\$?75 |seventy.five dollar )?(?:deposit|hold|fee)|i thought (?:it|that|this|the consultation) was free)\b/i,
  ],
  [
    "Price",
    /\b(?:i (?:just |really )?(?:can't|cannot|couldn't) afford (?:it|that|this|the (?:cost|fees?|price))|(?:that(?:'s| is)|it(?:'s| is)|that's just|it is just) (?:a bit |way |too |a little |far |really ){0,3}(?:too expensive|too much (?:money|for me)|out of my (?:budget|price range)|more than i (?:thought|expected))|i (?:need|would need) a payment plan)\b/i,
  ],
  [
    "Another decision maker",
    /\bi(?:'ll| would| might)? (?:just |really )?(?:need to|have to|want to) (?:speak (?:with|to)|talk (?:with|to)|check with|discuss (?:it |this )?with|run (?:it|this) (?:past|by)) my (?:wife|partner|husband|family)\b/i,
  ],
  [
    "Other provider",
    /\b(?:i(?:'m| am) (?:already |just )?(?:shopping around|comparing (?:quotes|prices|clinics|lawyers|firms)|booked (?:in )?(?:elsewhere|with another (?:clinic|firm|lawyer)))|i (?:already have|have already got) (?:a lawyer|an appointment elsewhere))\b/i,
  ],
  [
    "Travel",
    /\b(?:it(?:'s| is)|that(?:'s| is)) (?:a bit |way |just )?too far(?: (?:away|to (?:travel|drive)|for me))?\b/i,
  ],
  [
    "Timing",
    /\b(?:i (?:can't|cannot|couldn't) (?:make (?:it|that|those times)|(?:get|take) (?:the )?time off(?: work)?)|i(?:'m| am) (?:too busy|going (?:away|on holiday)|away (?:for work|next week))|(?:that time|those (?:days|times)) (?:doesn't|don't|won't) work(?: for me)?)\b/i,
  ],
  [
    "Needs time",
    /\b(?:i(?:'ll| would)? (?:just |really )?(?:need to|have to|want to) (?:think about (?:it|this|that)|do (?:some |a bit |more |of ){0,3}research)|i(?:'m| am) (?:just (?:looking|researching)|not (?:quite |really )?ready(?: (?:yet|to (?:book|commit|go ahead)))?))\b/i,
  ],
  [
    "Callback",
    /\b(?:(?:can|could|would) you (?:please )?(?:give me a call|call me|ring me)(?: back)?(?: (?:later|tomorrow|this afternoon|next week))?|i(?:'m| am) (?:just |actually |currently )?(?:driving|at work|in a meeting))\b/i,
  ],
];
// Map saved AI tags to fixed text. Hair tags can include earlier calls on
// the enquiry. They are never presented as a quote from this recording.
const tags: [Signal, string[]][] = [
  ["Deposit", ["deposit objection", "doesn't want to pay a deposit"]],
  [
    "Price",
    [
      "price too high",
      "didn't expect the cost",
      "needs payment plan",
      "payment plan terms don't work",
      "wants to save up first",
      "financial difficulty",
      "worried about cost",
      "can't afford fees right now",
      "wants fixed fee certainty",
    ],
  ],
  [
    "Another decision maker",
    [
      "needs to discuss with partner",
      "partner is against it",
      "partner wants to attend consultation",
      "needs to talk to family first",
    ],
  ],
  [
    "Other provider",
    [
      "comparing prices with other clinics",
      "cheaper overseas",
      "booked with another clinic",
      "had consultation elsewhere",
      "going overseas for it",
      "comparing firms",
      "already has a lawyer",
    ],
  ],
  [
    "Travel",
    ["firm location too far", "clinic too far away", "lives interstate"],
  ],
  [
    "Timing",
    [
      "too busy with work",
      "going on holiday soon",
      "can't get time off work",
      "can't make appointment times",
      "waiting for life event",
      "big event coming up",
    ],
  ],
  [
    "Needs time",
    [
      "needs more time to think",
      "needs more research",
      "not ready mentally",
      "not ready emotionally",
      "just researching for now",
      "thinks it's too early",
    ],
  ],
  ["Fit", ["not sure if they're a candidate", "thinks assets are too small"]],
  ["Callback", ["called at bad time"]],
];
function evidence(
  label: Signal,
  quote: string | null,
  start: number | null = null,
  end: number | null = null,
): SignalEvidence {
  const [skill, prompt] = prompts[label];
  return { label, skill, prompt, quote, start, end };
}

export function callSignals(raw: string, analysis: unknown, seconds: number) {
  const found = new Map<Signal, SignalEvidence>();
  for (const line of raw.split(/\r?\n/)) {
    const stamp = line.match(
      /^\[(\d+(?:\.\d+)?)[–-](\d+(?:\.\d+)?)\]\s*Speaker [\w-]+:\s*/i,
    );
    const timed =
      stamp &&
      +stamp[1] < +stamp[2] &&
      +stamp[2] <= seconds &&
      +stamp[2] - +stamp[1] <= 40;
    const text = line.slice(stamp?.[0].length ?? 0).replaceAll("’", "'");
    for (const [label, pattern] of phrases) {
      const m = pattern.exec(text);
      if (
        !m ||
        paymentRisk.test(
          text.slice(Math.max(0, m.index - 100), m.index + m[0].length + 100),
        )
      )
        continue;
      const quote = line.slice(
        (stamp?.[0].length ?? 0) + m.index,
        (stamp?.[0].length ?? 0) + m.index + m[0].length,
      );
      found.set(
        label,
        evidence(
          label,
          quote,
          timed ? +stamp[1] : null,
          timed ? +stamp[2] : null,
        ),
      );
    }
  }
  if (found.size)
    return phrases.flatMap(([label]) => found.get(label) ?? []).slice(0, 3);
  const a = analysis as {
    structured?: { no_sale_reasons?: unknown };
    no_sale_reasons?: unknown;
  } | null;
  const reasons = a?.structured?.no_sale_reasons ?? a?.no_sale_reasons;
  if (!Array.isArray(reasons)) return [];
  return tags
    .flatMap(([label, values]) => {
      const suggested = values.find((v) => reasons.includes(v));
      return suggested ? [{ ...evidence(label, null), suggested }] : [];
    })
    .slice(0, 3);
}

export function disposition(row: Story, c: Call, now: number, hair = false) {
  const l = row.l,
    state = status(l);
  const later = row.all.filter((x) => x.at >= endAt(c) && x.id !== c.id);
  const last = row.last?.id === c.id;
  const result = (label: string, action: string, priority = 3) => ({
    label,
    action,
    priority,
  });
  if (state === "Disqualified" || state === "No-show" || state === "Cancelled")
    return result(
      state,
      l.booked ? "Check the booking outcome" : "Review the recorded decision",
    );
  if (l.booked && l.paid)
    return result(
      Math.max(l.booked, l.paid) > endAt(c) + 180000
        ? "Paid later"
        : "Booked & paid",
      state === "Attended" ? "Attended" : "Compare the close",
      4,
    );
  if (l.booked) return result("Booked · unpaid", "Check deposit status", 1);
  if (l.paid) return result("Deposit only", "Reconcile the booking", 1);
  if (!canFollowUp(l) || l.status === "had_convo_no_sale") {
    const closed: Record<string, string> = {
      not_interested: "Not interested",
      dropped: "Dropped",
      do_not_call: "Do not call",
      do_not_contact: "Do not contact",
      unsubscribed: "Opted out",
      had_convo_no_sale: "No sale",
      blacklisted: "Do not contact",
      disqualified: "Disqualified",
    };
    return result(
      closed[l.status] ?? (l.qualified === "no" ? "Unqualified" : "Closed"),
      "Review the decision only",
    );
  }
  if (row.reassigned) return result("Reassigned", "Check current ownership", 3);
  if (last && row.overdue)
    return result("Callback overdue", "Check for contact elsewhere", 0);
  if (l.due && l.due > now)
    return result("Callback booked", "Wait for the agreed time", 3);
  if (last && row.missingTime)
    return result("No time set", "Check the callback agreement", 1);
  if (hair && later.length) {
    if (later.some((x) => reached(x) && x.secs > 120))
      return result("Later call over 2 min", "Check the later conversation", 2);
    if (later.some(reached))
      return result("Short follow-up", "Check the outcome", 2);
    return result(
      later.some((x) => x.outbound) ? "Attempt only" : "Later call logged",
      "Contact unconfirmed",
      2,
    );
  }
  if (later.length) return result("Follow-up logged", "Check the next call", 2);
  if (l.status === "on_hold")
    return result("On hold", "Check the reason for the hold", 3);
  return result("Open", "Check the agreed next step", 2);
}
