import {
  attending,
  specificReturn,
  clean,
  cues,
  endAt,
  status,
  type Lead,
  type Call,
  type Observation,
  type Topic,
} from "./evidence";
const day = 86400000;
export function enquiryAge(c: Call, l: Lead) {
  const elapsed = c.at - l.created;
  return elapsed < 0
    ? null
    : elapsed <= day
      ? "Within 24 hours"
      : elapsed <= day * 7
        ? "Over 24 hours to 7 days"
        : "Over 7 days";
}
// No excerpt or timestamp is forwarded to the language model. Suppress cues
// in payment collection passages and only show short extracts to the owner.
export const paymentRisk =
  /(?:card (?:number|details|expiry)|credit card|debit card|cvv|cvc|expiry|security (?:code|number)|back of (?:the|your) card|bank account|bsb|(?:\d[., -]*){12,}|(?:(?:one|two|three|four|five|six|seven|eight|nine|oh|zero)[\s.,-]+){6,})/i;
export function extract(text: string, cue: Observation) {
  const i = text.toLowerCase().indexOf(cue.quote.toLowerCase());
  if (i < 0) return cue.quote;
  const surrounding = text.slice(
    Math.max(0, i - 130),
    i + cue.quote.length + 130,
  );
  if (paymentRisk.test(surrounding)) return cue.quote;
  const sentence =
    text
      .slice(0, i)
      .replace(/\[[\d.]+[–-][\d.]+\]\s*Speaker [\w-]+:/gi, "\n")
      .split(/[.!?\n]/)
      .at(-1)!
      .replace(/^\s*\[.*?\]\s*Speaker [\w-]+:\s*/i, "") +
    text.slice(i).split(/[.!?\n]/)[0];
  const safe = clean(sentence).trim();
  if (
    !safe ||
    safe.length > 210 ||
    safe.includes("[private]") ||
    paymentRisk.test(safe) ||
    /address|phone number|birth|\bemail\b/i.test(safe)
  )
    return cue.quote;
  return safe;
}
export type Ref = {
  call: Call;
  age: string | null;
  passages: Observation[];
  missingTime: boolean;
  overdue: boolean;
  focus: Topic | null;
  state: string;
};
export type Candidate = {
  c: Call;
  l: Lead;
  transcript: string;
  retry?: number | null;
};
export function returnDial(c: Call, l: Lead, history: Call[]) {
  const stop = Math.min(l.paid ?? Infinity, l.booked ?? Infinity);
  return (
    history
      .filter(
        (x) =>
          x.lead === c.lead &&
          x.id !== c.id &&
          x.rep === c.rep &&
          x.outbound &&
          x.at >= endAt(c) &&
          x.at <= stop &&
          ![
            "queued",
            "initiated",
            "ringing",
            "in-progress",
            "canceled",
            "cancelled",
            "failed",
          ].includes(x.status),
      )
      .sort((a, b) => a.at - b.at)[0]?.at ?? null
  );
}
export function eligible(ref: Ref, c: Call, l: Lead, booker: string) {
  return (
    !!ref.age &&
    ref.call.lead !== l.id &&
    c.lead === l.id &&
    c.rep !== ref.call.rep &&
    c.rep === booker &&
    l.bookedBy === booker &&
    !!l.paid &&
    !!l.booked &&
    l.qualified !== "no" &&
    c.secs >= 120 &&
    c.recorded &&
    c.outbound === ref.call.outbound &&
    (status(l) === "Booked and paid" || status(l) === "Attended") &&
    ![
      "blacklisted",
      "do_not_call",
      "do_not_contact",
      "unsubscribed",
      "disqualified",
      "not_interested",
    ].includes(l.status) &&
    c.at <= Math.min(l.paid, l.booked) &&
    Math.max(l.paid, l.booked) <= c.at + 7 * day &&
    enquiryAge(c, l) === ref.age
  );
}
export function bestExample(
  ref: Ref,
  candidates: Candidate[],
  booker: string,
  chosen?: Topic,
) {
  const targets: Topic[] = [];
  if (chosen) targets.push(chosen);
  else {
    if (ref.overdue || ref.missingTime) targets.push("Callback");
    if (ref.state === "No-show") targets.push("Attendance");
    if (ref.state === "Disqualified") targets.push("Qualification");
    if (ref.focus) targets.push(ref.focus);
    for (const t of [
      "Callback",
      "Deposit",
      "Timing",
      "Funding",
      "Qualification",
      "Commitment",
      "Decision maker",
      "Discovery",
      "Attendance",
    ] as const)
      if (ref.passages.some((x) => x.topic === t)) targets.push(t);
  }
  const shortlist = candidates.flatMap(({ c, l, transcript, retry }) => {
    if (!eligible(ref, c, l, booker) || transcript.trim().length < 180)
      return [];
    const marks = cues(transcript, c.secs).filter(
      (m) =>
        m.topic !== "Callback" ||
        (retry &&
          retry >= endAt(c) &&
          retry <= Math.min(l.paid!, l.booked!) &&
          specificReturn.test(m.quote)),
    );
    const match = targets
      .map((t) => marks.find((m) => m.topic === t))
      .find(Boolean);
    if (!match) return [];
    const overlap = marks.filter((m) =>
      ref.passages.some((x) => x.topic === m.topic),
    ).length;
    const later = Math.max(l.paid!, l.booked!) > endAt(c) + 180000;
    // For coaching, prefer an offer to ring the prospect to a request that
    // someone else ring back. The phrasing is not speaker identification.
    const offer =
      match.topic === "Callback" &&
      /\b(?:call you|ring you|give you a call)\b/i.test(match.quote);
    const score =
      1000 * targets.indexOf(match.topic) -
      (attending(l.attendance) ? 100 : 0) -
      (later ? 0 : 45) -
      (offer ? 30 : 0) -
      overlap * 4 +
      Math.min(15, Math.abs(c.secs - ref.call.secs) / 60);
    return [
      {
        score,
        canTime:
          !paymentRisk.test(transcript) && !marks.some((m) => m.start !== null),
        callId: c.id,
        at: c.at,
        secs: c.secs,
        topic: match.topic,
        passage: match,
        retry: match.topic === "Callback" ? (retry ?? null) : null,
        paidAt: l.paid,
        excerpt: extract(transcript, match),
        attended: attending(l.attendance),
        later,
        age: ref.age,
      },
    ];
  });
  const winner = shortlist.sort((a, b) => a.score - b.score || b.at - a.at)[0];
  if (!winner) return null;
  const { score, ...example } = winner;
  return example;
}
export function timedMarks(
  segments: { start: number; end: number; text: string }[],
  seconds: number,
) {
  return cues(
    segments
      .filter(
        (s) =>
          typeof s.text === "string" &&
          Number.isFinite(s.start) &&
          Number.isFinite(s.end) &&
          s.start >= 0 &&
          s.end > s.start &&
          s.end <= seconds + 2 &&
          s.end - s.start <= 40 &&
          !paymentRisk.test(s.text),
      )
      .map(
        (s) =>
          "[" +
          s.start +
          "–" +
          s.end +
          "] Speaker Unknown: " +
          s.text.replace(/[\r\n]+/g, " "),
      )
      .join("\n"),
    seconds,
  ).filter((c) => c.start !== null && c.end !== null);
}
