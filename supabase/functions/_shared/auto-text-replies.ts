// Opt-out detection for replies to the automatic lead texts. Shared by the
// sms-inbound edge function (Deno) and the portal's unit tests (Bun), so it
// must stay dependency-free.
//
// A reply is an opt-out when Twilio flags it (OptOutType=STOP) or when the
// whole message is a short "no / stop / unsubscribe" style answer. Anything
// with real content ("no worries, call me at 3", "yes please") is a reply
// and puts the lead at the top of the calling queue instead.

const CORE = new Set([
  "no", "nope", "nah", "naa", "stop", "stopall", "unsubscribe", "unsub", "optout",
  "cancel", "end", "quit", "revoke", "remove",
]);

// Words that may surround a core word without changing its meaning.
const FILLER = new Set([
  "thanks", "thank", "you", "thx", "ty", "ta", "cheers", "please", "pls", "plz",
  "im", "i", "am", "not", "interested", "mate", "sorry", "ok", "okay", "me", "my",
  "number", "from", "this", "list", "texts", "text", "texting", "messages",
  "message", "msgs", "sms", "more", "dont", "do", "the", "all", "now", "it",
  "longer", "anymore", "any", "out", "opt", "us", "them", "contact", "call",
  "calling", "and", "but", "a", "nothanks",
]);

const PHRASES = [
  /\bnot interested\b/,
  /\bunsubscribe\b/,
  /\bopt(?:\s|-)?out\b/,
  /\bremove me\b/,
  /\b(?:do not|dont|don't) (?:text|message|contact|call)\b/,
  /\bstop (?:texting|messaging|sending|contacting|calling)\b/,
  /\bleave me alone\b/,
];

export function normaliseReply(body: string | null | undefined): string {
  return (body ?? "")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isAutoTextOptOut(body: string | null | undefined, twilioOptOutType?: string | null): boolean {
  if ((twilioOptOutType ?? "").trim().toUpperCase() === "STOP") return true;
  const text = normaliseReply(body);
  if (!text) return false;
  if (PHRASES.some((re) => re.test(text))) return true;
  const words = text.replace(/'/g, "").split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 8) return false;
  let core = false;
  for (const w of words) {
    if (CORE.has(w)) { core = true; continue; }
    if (!FILLER.has(w)) return false;
  }
  return core;
}
