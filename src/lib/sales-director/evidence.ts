// Browser-safe types and pure evidence rules. One lead can have many calls.
// No dispositions are written back to the CRM by the director.
export const OWNER = "d9db9a1a-1c88-4668-9aee-72e2f4c3e66f";
export const canReview = (id?: string | null, role?: string | null) =>
  id === OWNER && role === "admin";
export type Business = "hair" | "legal";
export type Rep = "Bec" | "Nina" | "Peter";
export const repNames = {
  Bec: "Bec Oconnell",
  Nina: "Nina Sinclair",
  Peter: "Peter Semrany",
} as const;
export type Target = "booked" | "paid" | "attended";
export type Qualification = "yes" | "no" | "unknown";
export const topics = [
  "Callback",
  "Discovery",
  "Decision maker",
  "Commitment",
  "Timing",
  "Deposit",
  "Attendance",
  "Qualification",
  "Funding",
] as const;
export type Topic = (typeof topics)[number];
export type Observation = {
  topic: Topic;
  quote: string;
  start: number | null;
  end: number | null;
};
export type Call = {
  id: string;
  lead: string;
  rep: string;
  at: number;
  secs: number;
  status: string;
  outcome: string;
  outbound: boolean;
  recorded: boolean;
};
export type Lead = {
  name?: string;
  id: string;
  created: number;
  status: string;
  paid: number | null;
  due: number | null;
  assigned: string | null;
  booked: number | null;
  bookedBy: string | null;
  attendance: string | null;
  qualified: Qualification;
  source: string | null;
};
const stopped = new Set([
  "cancelled",
  "canceled",
  "do_not_call",
  "do_not_contact",
  "not_interested",
  "dropped",
  "disqualified",
  "did_not_qualify",
  "blacklisted",
  "unsubscribed",
  "already_booked",
  "had_convo_no_sale",
]);
const noContact = new Set([
  "failed",
  "busy",
  "voicemail",
  "no_answer",
  "no-answer",
  "noanswer",
  "missed",
  "cancelled",
  "canceled",
]);
const pending = new Set(["queued", "initiated", "ringing", "in-progress"]);
export function reached(c: Call) {
  if (
    noContact.has(c.status) ||
    noContact.has(c.outcome) ||
    pending.has(c.status)
  )
    return false;
  return c.secs >= 15 || c.outcome === "connected";
}
export const endAt = (c: Call) => c.at + c.secs * 1000;
export const attending = (s: string | null) =>
  ["show", "proceeded", "signed", "showed"].includes(s ?? "");
export function status(l: Lead) {
  if (l.attendance === "noshow" || l.attendance === "no_show") return "No-show";
  if (l.attendance === "disqualified" || l.status === "did_not_qualify")
    return "Disqualified";
  if (attending(l.attendance)) return "Attended";
  if (l.attendance === "cancelled" || l.status === "cancelled")
    return "Cancelled";
  if (l.paid && l.booked) return "Booked and paid";
  if (l.paid) return "Payment to reconcile";
  if (l.booked) return "Booking recorded";
  if (stopped.has(l.status)) return "Closed";
  return "Open";
}
export function canFollowUp(l: Lead) {
  return status(l) === "Open" && l.qualified !== "no" && !stopped.has(l.status);
}
export function story(
  l: Lead,
  history: Call[],
  rep: string,
  now: number,
  hair = false,
) {
  const all = history
    .filter((c) => c.lead === l.id && c.at <= now && !pending.has(c.status))
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const firstSuccess = Math.min(l.booked ?? Infinity, l.paid ?? Infinity);
  const sales = all.filter((c) =>
    hair
      ? c.at <= (l.booked && l.paid ? Math.max(l.booked, l.paid) : Infinity)
      : c.at <= firstSuccess,
  );
  const mine = sales.filter((c) => c.rep === rep);
  const conversations = mine.filter(
    (c) => reached(c) && (hair ? c.secs > 120 : c.secs >= 120),
  );
  const last = conversations.at(-1);
  const author = l.bookedBy;
  const credited = !!last && author === rep && !!l.booked && l.booked <= now;
  const paid = credited && !!l.paid && l.paid <= now;
  const attended = credited && attending(l.attendance);
  const callbackDue = l.due !== null && l.due <= now;
  const retry = all.find((c) => l.due !== null && c.at >= l.due && c.outbound);
  const reassigned = !!l.assigned && l.assigned !== rep;
  const open = canFollowUp(l) && !reassigned;
  const overdue =
    !!last &&
    last.secs > 120 &&
    open &&
    callbackDue &&
    !retry &&
    !all.some((c) => c.at >= l.due! && reached(c));
  const missingTime =
    !!last &&
    last.secs > 120 &&
    open &&
    !l.due &&
    ["callback_scheduled", "had_convo_chase_up"].includes(l.status) &&
    !all.some((c) => c.at >= endAt(last) && c.id !== last.id);
  const missed =
    !!last &&
    open &&
    last.secs > 120 &&
    (!l.due || callbackDue) &&
    !retry &&
    all.at(-1)?.id === last.id;
  return {
    l,
    mine,
    conversations,
    credited,
    paid,
    attended,
    last,
    overdue,
    missingTime,
    missed,
    reassigned,
    all,
    author,
  };
}
export type Story = ReturnType<typeof story>;
export const ratio = (n: number, d: number) => ({
  n,
  d,
  value: d > 0 ? n / d : null,
});
export function overview(rows: Story[], target: Target) {
  const talks = rows.filter((x) => x.conversations.length);
  const unattributed = talks.filter((x) => x.l.booked && !x.author).length;
  const qualified = talks.filter((x) => x.l.qualified === "yes");
  const calls = rows.flatMap((x) => x.mine).filter((c) => c.outbound);
  const won = (x: Story) => (target === "booked" ? x.credited : x[target]);
  const rate = (xs: Story[]) => ratio(xs.filter(won).length, xs.length);
  const windows = [0, 10, 12, 14, 16, 18, 24];
  const clock = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const hours = windows.slice(0, -1).map((h, i) => {
    const slot = calls.filter((c) => {
      const hr = Number(clock.format(c.at));
      return hr >= h && hr < windows[i + 1];
    });
    return {
      from: h,
      to: windows[i + 1],
      rate: ratio(slot.filter(reached).length, slot.length),
    };
  });
  return {
    unattributed,
    all: rate(talks),
    qualified: rate(qualified),
    unknown: talks.filter((x) => x.l.qualified === "unknown").length,
    booked: talks.filter((x) => x.credited).length,
    paid: talks.filter((x) => x.paid).length,
    attended: talks.filter((x) => x.attended).length,
    reached: ratio(calls.filter(reached).length, calls.length),
    failed: calls.filter((x) => x.status === "failed").length,
    due: talks.filter((x) => x.overdue).length,
    loose: talks.filter((x) => x.missingTime).length,
    unreached: rows.filter((x) => x.mine.length && !x.mine.some(reached))
      .length,
    hours,
  };
}
// Match service-specific language. A property deposit or a funding discussion
// is not by itself evidence of a consultation fee. Triggers are review cues,
// not speaker attribution, outcomes or proof of a coaching failure.
const patterns: [Topic, RegExp][] = [
  [
    "Callback",
    /\b(?:call (?:me|you) back|give (?:me|you) a call (?:back|tomorrow|later|at|in|on)|ring (?:me|you) back|call (?:you|me) (?:tomorrow|later|on)|call back|(?:i(?:'m| am)|you(?:'re| are)|while (?:i.m|you.re)|currently|still) (?:just |actually )?driving(?! (?:it|the|your|this|that|my|their|his|her)\b)|pull over|when i get (?:back|home)|when (?:you are|you're) parked)\b/i,
  ],
  [
    "Discovery",
    /\b(?:why now|reason (?:that )?you|what.s (?:made|prompted)|how does that (?:make you )?feel|how long have you|have i (?:got|understood) that right)\b/i,
  ],
  [
    "Decision maker",
    /who.{0,25}making (?:this|the) (?:call|decision)|someone else (?:involved|in it)|both come in/i,
  ],
  [
    "Commitment",
    /where are you at with|want to get (?:it|this|that) sorted|ready to (?:move|go ahead)/i,
  ],
  [
    "Timing",
    /morning or (?:the )?afternoon|afternoon or (?:the )?morning|prefer (?:a |the )?(?:morning|afternoon)|what (?:day|time) (?:would|works)|which (?:one|time|day) (?:suits|works)/i,
  ],
  [
    "Deposit",
    /(?:refundable|holding|consultation|(?<!\d)\$?75|seventy.five) (?:holding )?(?:deposit|fee)|(?:deposit|holding fee).{0,80}(?:fully refund|secure (?:that|your|the) (?:spot|appointment)|refunded (?:back |to you )?when)|(?:refund|give).{0,28}(?:when you (?:arrive|show up|come in))/i,
  ],
  [
    "Attendance",
    /when you (?:get|arrive) (?:to|at) the (?:clinic|firm)|confirmation (?:text|message)|if you need to reschedule|see you (?:tomorrow|on |next )/i,
  ],
  [
    "Qualification",
    /net asset pool|assets? (?:and|minus) (?:the )?(?:debts|liabilities)|parenting only|your own savings|norwood (?:scale|level)/i,
  ],
  ["Funding", /payment plan|litigation funding|hourly rate|funding options/i],
];
const risk =
  /\b(?:card (?:number|details|expiry)|credit card|debit card|cvv|cvc|expiry|security (?:code|number)|back of (?:the|your) card|date of birth|email address|bank account|bsb)\b/i;
export function clean(text: string) {
  return text
    .replace(/\b(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, "[private]")
    .replace(
      /\b(?:(?:oh|zero|one|two|three|four|five|six|seven|eight|nine|double|triple)[ .,-]*){3,}\b/gi,
      "[private]",
    )
    .replace(/(?:\d[\s.,/-]*){3,}/g, "[private] ")
    .trim();
}
// Prefer a proposed time to the introductory script ("I won't be able
// to call you back later") or a statement about driving a vehicle.
export const specificReturn =
  /\b(?:(?:call|ring) (?:me |you )?(?:back )?|give (?:me|you) a call (?:back )?)(?:(?:in |after |around |at |on |about |within ){1,2}(?:an? |half |another |the |next |about )?(?:\d{1,2}(?::\d\d)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|half|hour|minute|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|lunch|work)|tomorrow|this afternoon|tonight)(?: (?:hours?|minutes?|days?|o.clock|am|pm|morning|afternoon))?\b/i;
export function cues(raw: string, seconds: number): Observation[] {
  const out: Observation[] = [];
  const seen = new Set<Topic>();
  for (const line of raw.split(/\r?\n/)) {
    const stamp = line.match(
      /^\[(\d+(?:\.\d+)?)[–-](\d+(?:\.\d+)?)\]\s*Speaker [\w-]+:\s*/i,
    );
    const valid =
      !!stamp &&
      +stamp[1] >= 0 &&
      +stamp[1] < +stamp[2] &&
      +stamp[2] <= seconds + 2;
    const sentences = line.slice(stamp?.[0].length ?? 0).split(/(?<=[.!?])\s+/);
    for (const phrase of sentences) {
      if (risk.test(phrase)) continue;
      for (const [topic, regex] of patterns) {
        const offer = topic === "Callback" ? specificReturn.exec(phrase) : null;
        const match = offer ?? regex.exec(phrase);
        if (!match) continue;
        if (
          topic === "Callback" &&
          /(?:won['’]?t|can['’]t|unable|couldn['’]?t|wasn['’]?t|didn['’]?t|don['’]?t|not able|missed|sorry|forgot|thanks for|thank you for|tried to|meant to|just returning|if i don['’]?t call).{0,55}$/i.test(
            phrase.slice(0, match.index),
          )
        )
          continue;
        const prior = out.find((x) => x.topic === topic);
        if (
          seen.has(topic) &&
          (!offer || !prior || specificReturn.test(prior.quote))
        )
          continue;
        const quote = clean(match[0]);
        if (quote.includes("[private]")) continue;
        if (prior) out.splice(out.indexOf(prior), 1);
        seen.add(topic);
        out.push({
          topic,
          quote,
          start: valid ? +stamp[1] : null,
          end: valid ? +stamp[2] : null,
        });
      }
    }
  }
  return out;
}
export function reviewedOutcome(l: Lead, c: Call, now: number) {
  if (l.paid && l.booked && Math.max(l.paid, l.booked) > endAt(c) + 180000)
    return "Converted later";
  if (l.due && l.due > now && canFollowUp(l)) return "Callback pending";
  return status(l);
}
// Only score after the owner explicitly records that coaching was delivered.
export type FollowCheck = {
  id: string;
  at: number;
  rep: string;
  biz: Business;
  skill: string;
  result: "applied" | "missed" | "no_opportunity" | "unclear";
};
export function implementation(
  given: { at: number; rep: string; biz: Business; skill: string } | null,
  checks: FollowCheck[],
) {
  if (!given) return null;
  const next = new Map(
    checks
      .filter(
        (c) =>
          c.at > given.at &&
          c.biz === given.biz &&
          c.rep === given.rep &&
          c.skill === given.skill,
      )
      .map((c) => [c.id, c]),
  );
  const eligible = [...next.values()].filter(
    (c) => c.result === "applied" || c.result === "missed",
  );
  return {
    ...ratio(
      eligible.filter((c) => c.result === "applied").length,
      eligible.length,
    ),
    excluded: next.size - eligible.length,
    repeated:
      eligible
        .sort((a, b) => b.at - a.at)
        .slice(0, 2)
        .filter((c) => c.result === "missed").length === 2,
  };
}

// Script comparisons use the first conversation in the selected period. Allow
// a full week for every outcome so today's open leads never inflate losses.
export function matureCases(rows: Story[], now: number) {
  const day = 86400000;
  return rows.flatMap((row) => {
    const first = row.conversations[0];
    if (!first || first.at + 7 * day > now || first.at < row.l.created)
      return [];
    const age = first.at - row.l.created;
    return [
      {
        callId: first.id,
        age:
          age <= day
            ? "Within 24 hours"
            : age <= day * 7
              ? "Over 24 hours to 7 days"
              : "Over 7 days",
        paid:
          row.paid &&
          Math.max(row.l.booked!, row.l.paid!) <= first.at + 7 * day,
      },
    ];
  });
}
export function compareWindows(
  cases: ReturnType<typeof matureCases>,
  text: Map<string, string>,
) {
  const phrase =
    /\b(?:morning or (?:the )?afternoon|afternoon or (?:the )?morning)\b/i;
  return ["Within 24 hours", "Over 24 hours to 7 days", "Over 7 days"].map(
    (age) => {
      const group = cases.filter((c) => c.age === age);
      const usable = group.filter(
        (c) => (text.get(c.callId) ?? "").trim().length > 180,
      );
      const rate = (xs: typeof group) =>
        ratio(xs.filter((x) => x.paid).length, xs.length);
      return {
        age,
        all: rate(group),
        withPhrase: rate(
          usable.filter((c) => phrase.test(text.get(c.callId)!)),
        ),
        withoutPhrase: rate(
          usable.filter((c) => !phrase.test(text.get(c.callId)!)),
        ),
        missing: group.length - usable.length,
      };
    },
  );
}
