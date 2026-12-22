import { coachable, type Practice } from "./daily";
import { paymentRisk } from "./matching";
import { withProcess } from "./process.server";
import { redact } from "./redact.server";
import type { Line, Readout } from "./script";

// The daily report must not ship the transcript. Only return a short, safe
// exchange from the same passage as the coaching question. An inferred speaker
// or an intervening substantive turn belongs in the full review instead.
const acknowledgement =
  /^(?:(?:yeah|yes|ok(?:ay)?|yep|right|sure|fair enough|alright|of course|uh|um|mm)[ ,.!]*)+$/i;
const restricted =
  /[\d@[\]$]|https?:|\b(?:surname|email|address|card|phone|account|passport|name|doctor|medical|credit|visa|citizen|residency|super|diagnosis|medication)\b/i;
const normal = (s: string) =>
  " " +
  s
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim() +
  " ";
function exchange(p: Practice, lines: Line[], names: string[]) {
  const index = p.early - 1;
  const caller = lines[index];
  if (
    !caller ||
    caller.who !== "caller" ||
    caller.source !== "channel" ||
    caller.at === null ||
    acknowledgement.test(caller.text)
  )
    return;
  const reply = lines
    .slice(index + 1, index + 4)
    .find((l) => l.who === "caller" || !acknowledgement.test(l.text));
  if (
    !reply ||
    reply.who !== "rep" ||
    reply.source !== "channel" ||
    reply.at === null ||
    reply.at < caller.at ||
    reply.at - caller.at > 30 ||
    reply.text.length > 110 ||
    !reply.text.endsWith("?")
  )
    return;
  const pair = caller.text + " " + reply.text;
  if (paymentRisk.test(pair) || restricted.test(pair)) return;
  const words = caller.text.trim().split(/\s+/);
  // A long turn can end with the caller's key phrase. Never cut away a
  // qualification or negation, or splice non-contiguous text into a quote.
  const shorten = words.length > 12;
  if (
    shorten &&
    /\b(?:not|no|never|without|except|unless|but|if only)\b|n['’]t\b/i.test(
      words.slice(0, -6).join(" "),
    )
  )
    return;
  const cue = shorten ? words.slice(-6).join(" ") : caller.text;
  if (redact(cue, names) !== cue || redact(reply.text, names) !== reply.text)
    return;
  const question = normal(p.question);
  const tokens = normal(cue).trim().split(" ");
  const echoed = tokens.some(
    (word, i) =>
      i > 0 &&
      (word.length >= 4 || tokens[i - 1].length >= 4) &&
      question.includes(" " + tokens[i - 1] + " " + word + " "),
  );
  if (shorten && !echoed) return;
  return {
    caller: (shorten ? "…" : "") + cue,
    reply: reply.text,
    from: caller.at,
    to: reply.at,
    echoed,
  };
}

// Apply the same checks to saved reviews and new calls, without changing the
// original script scores, the recorded decision, or any customer record.
export function coachingRead(
  r: Readout,
  lines: Line[],
  names: string[] = [],
): Readout {
  const read = withProcess(r, lines);
  const p = read?.practice;
  if (!p || p.wording || !coachable.has(p.bucket) || !lines[p.early - 1])
    return read;
  const practice = { ...p };
  const start = p.early - 1;
  const nearby = lines.slice(Math.max(0, start - 2), start + 5);
  // When someone thinks they must choose first, the decision is about the
  // purpose of the visit. Check the actual exchange for that concern. Simply
  // comparing providers is not enough, and never invite a caller who declined.
  const closing = lines.slice(Math.max(0, read.anchor - 3), read.anchor + 6);
  if (
    p.bucket === "comparing" &&
    read.focus !== "Respect a no" &&
    /(?:choos|decid|pick|select).{0,50}(?:first|before)/i.test(read.decision) &&
    /clinic|provider/i.test(read.decision) &&
    closing.some(
      (l) =>
        l.who === "caller" &&
        /(?:wast(?:e|ing)|save) (?:any of )?your time|false promises/i.test(
          l.text,
        ),
    )
  ) {
    return {
      ...read,
      practice,
      next: "Explain how the consult could help them compare clinics.",
      say: "You’re not wasting our time. The consult can help you compare. What would you ask the surgeon before you choose?",
    };
  }
  // Agreement with a picture the rep supplied does not establish the
  // caller's motivation. Stay with their answer before introducing a consult.
  if (
    p.stage === "Audiobook" &&
    /^you (?:said|mentioned|told me)\b/i.test(p.question) &&
    nearby.some(
      (l) =>
        l.who === "caller" &&
        /^(?:yeah,? )?(?:it|that)(?:['’]d| would) be good[.! ]*$/i.test(l.text),
    ) &&
    nearby.some((l) => l.who === "rep" && /how .*feel/i.test(l.text))
  ) {
    practice.question =
      "What’s the first thing you’d do differently day to day?";
    if (
      nearby.some((l) => l.who === "rep" && /consult|appointment/i.test(l.text))
    ) {
      practice.observation =
        "You got a brief yes and moved to the consult. Ask what would actually change for them while you’re still on that topic.";
    }
  }
  // If the caller is asking how much coverage to expect, answer that
  // uncertainty before introducing a price they have not yet raised.
  if (
    p.stage === "Discovery" &&
    /worth the cost/i.test(p.question) &&
    /thin|coverage|density/i.test(p.observation) &&
    nearby.some(
      (l) => l.who === "caller" && /thinner|coverage|density/i.test(l.text),
    )
  ) {
    practice.question =
      "What sort of coverage would you be happy with, even if it still looked thinner?";
  }
  practice.exchange = exchange(practice, lines, names);
  return { ...read, practice };
}
