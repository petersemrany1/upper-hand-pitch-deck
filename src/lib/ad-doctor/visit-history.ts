import type { Reason } from "./attendance";

export type TextItem = {
  at: string;
  body: string;
  kind: "reminder" | "reply" | "inbound" | "failed" | "unverified" | "ack";
  status?: string;
  phase?: string;
  purpose?: string;
};
export type SmsHistory = {
  label: string;
  items: TextItem[];
  highlight?: TextItem;
};
export type VisitCall = {
  status: string | null;
  outcome?: string | null;
  disposition?: string | null;
  seconds: number;
  text: string;
};
const negative =
  /\b(?:unanswered|no[ _-]?answer|missed|voicemail|voice mail|busy|failed|cancelled|canceled|ringing|initiated|in.progress|queued|not.connected|machine|no.contact|wrong.number)\b/i;
const machine =
  /\b(?:leave (?:me |us )?(?:a |your )?(?:short )?message|after (?:the )?(?:tone|beep)|messagebank|voice ?mail(?:box)?|cannot take your call|is (?:currently )?(?:unavailable|not available) (?:to |right now)|voice message is being converted|press (?:one|1) to|the (?:person|number) you (?:have )?(?:called|dialled|dialed)|tell me your name and reason for calling|record your message)\b/i;
export function conversation(c: VisitCall) {
  const result = [c.status, c.outcome, c.disposition].filter(Boolean).join(" ");
  const text = c.text.trim();
  if (
    c.seconds <= 0 ||
    negative.test(result) ||
    machine.test(text.slice(0, 550))
  )
    return false;
  // A completed Twilio leg, a recording, or a long duration alone can all be voicemail.
  const labels = new Set(
    [
      ...text.matchAll(
        /(?:^|\n)\s*(?:\[[^\]\n]{1,20}\]\s*)?(speaker[ _-]?[a-z0-9]+|agent|rep|caller|customer|client|patient|advisor|adviser|lead|peter|bec|nina)\s*:\s*\S/gim,
      ),
    ].map((m) => m[1].toLowerCase()),
  );
  if (labels.size >= 2) return true;
  if (labels.size === 1) return false;
  if (
    /^(connected|spoke|booked|appointment.set|callback.scheduled|not.interested)$/i.test(
      c.outcome ?? "",
    ) &&
    text.length >= 20
  )
    return true;
  // Older clinic transcripts are unlabelled. Look for exchanges within this
  // recording. The patient summary can be cumulative across multiple dials.
  const replies =
    text.match(
      /\?\s*(?:yes|yeah|yep|no|nah|nope|sure|ok(?:ay)?|correct|i\b|i'm|i’ve|we\b|absolutely|fine|good|that|it|probably|maybe|not|around|about|um|uh|hi|hello|speaking|yup|pretty|perfect|great|all right|alright|a couple|roughly|thanks|look|well|just|so|right)\b/gi,
    ) ?? [];
  const turns =
    text.match(
      /[.!?]\s+(?:yeah|yes|yep|no|nah|no worries|okay|that's right|correct|absolutely|sure|perfect|thanks|all right|alright)\b/gi,
    ) ?? [];
  return (
    replies.length >= 2 ||
    (replies.length >= 1 && turns.length >= 2) ||
    (c.seconds >= 45 &&
      text.length >= 200 &&
      turns.length >= 4 &&
      text.includes("?"))
  );
}

export const barriers: [Reason, RegExp][] = [
  [
    "travel",
    /\b(too far|can.t get there|can.t get to|long (?:drive|way)|no (?:car|transport)|too much travel|trouble getting there|car broke down|missed (?:the|my) (?:bus|train|flight))\b/i,
  ],
  [
    "schedule",
    /\b(can.t make (?:it|that)|cannot make (?:it|that)|won.t (?:be able to )?(?:attend|make it)|unable to (?:attend|make it)|have to (?:work|reschedule)|need to (?:reschedule|check my (?:diary|roster))|can.t get (?:time|the day) off|clashes with|school pick.?up|may not make it|called (?:in|into) (?:to )?work|stuck at work|double.booked)\b/i,
  ],
  [
    "doubt",
    /\b(?:just (?:doing (?:some )?research|shopping around|looking around)|not ready|still deciding|need to (?:think about it|speak to my (?:partner|wife|husband)))\b/i,
  ],
  [
    "cost",
    /\b(?:can.t afford|too expensive|out of my (?:budget|price range)|more than (?:I|we) (?:expected|can afford)|don.t have the money)\b/i,
  ],
  [
    "change",
    /\b(?:need to cancel|please cancel|have to cancel|can we (?:reschedule|change|move)|could (?:we|i) (?:move|reschedule)|can i (?:reschedule|change)|reschedule please|won.t be coming|not coming|cancel my appointment|can.t come)\b/i,
  ],
  [
    "followup",
    /\b(?:i forgot|totally forgot|sorry i missed|sorry for missing|slept (?:in|through)|family emergency|i.m sick|i am sick|come down with|not feeling well|i was sick|something (?:came|has come) up|in hospital)\b/i,
  ],
];

export function quotes(text: string) {
  const result: { topic: Reason; quote: string }[] = [];
  for (const [topic, pattern] of barriers) {
    const m = [...text.matchAll(new RegExp(pattern.source, "gi"))].find(
      (hit) => {
        const lead = text.slice(Math.max(0, hit.index - 120), hit.index);
        // Exclude the common rescheduling script and labelled rep questions.
        if (
          /\b(?:if|unless|in case)\b[^?.!\n]{0,65}$/i.test(lead) ||
          /(?:rep|agent|advisor|adviser|peter|nina|bec):[^\n]*$/i.test(lead)
        )
          return false;
        return !/\b(?:you|they|someone|people)\s+(?:ever |just )?$/i.test(lead);
      },
    );
    if (!m) continue;
    // Preserve a contiguous, verbatim run of the stored transcript, including
    // surrounding context, without assigning an unlabelled line to the patient.
    const before = text.slice(0, m.index),
      end = m.index + m[0].length;
    const left =
      Math.max(
        before.lastIndexOf("\n"),
        before.lastIndexOf(". "),
        before.lastIndexOf("? "),
        before.lastIndexOf("! "),
      ) + 1;
    const boundary = text.slice(end).search(/[.!?\n](?=\s|$)/);
    const quote = text
      .slice(
        Math.max(left, m.index - 145),
        end + (boundary < 0 ? 160 : Math.min(160, boundary + 1)),
      )
      .trim();
    if (quote && !result.some((r) => r.quote === quote))
      result.push({ topic, quote });
  }
  return result;
}
export const delivery = (
  status: string | null,
  hasSid: boolean,
): TextItem["kind"] => {
  if (
    /^(failed|undelivered|rejected|cancelled|canceled|blocked|error)\b/i.test(
      status ?? "",
    )
  )
    return "failed";
  return /^(sent|delivered|read|success)$/i.test(status ?? "")
    ? "reminder"
    : hasSid && !status
      ? "reminder"
      : "unverified";
};
export function smsHistory(items: TextItem[], confirmed = false): SmsHistory {
  const ordered = items
    .filter((x) => Number.isFinite(Date.parse(x.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const inbound = ordered.filter(
    (x) => x.kind === "reply" || x.kind === "inbound",
  );
  const reply = inbound.some((x) => x.kind === "reply");
  const highlight =
    [...inbound].reverse().find((t) => quotes(t.body).length) ?? inbound.at(-1);
  let label = reply
    ? "Replied to reminder"
    : inbound.length
      ? "Texted after reminder"
      : ordered.some((x) => x.kind === "reminder")
        ? "No reply found after reminder"
        : ordered.some((x) => x.kind === "unverified")
          ? "Reminder delivery unverified"
          : ordered.some((x) => x.kind === "failed")
            ? "Reminder failed"
            : "No sent reminder found";
  if (confirmed)
    label = reply
      ? "Confirmed · replied to reminder"
      : "Confirmation recorded · " + label.toLowerCase();
  return { items: ordered, label, highlight };
}
