import type { Correction, Message, Team, ChatTurn } from "./model";
export type Note = { decision: Correction; message: Message };
// Preserve dates, rate calculations and business rules. Do not store contact
// details, links, account numbers or card data as owner feedback.
export function ownerText(raw: string) {
  return raw
    .normalize("NFKC")
    .replace(/\b(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, "[private]")
    .replace(
      /\b(?:(?:oh|zero|one|two|three|four|five|six|seven|eight|nine|double|triple)[ .,-]*){5,}\b/gi,
      "[private] ",
    )
    .replace(/(?:\+?\d[ ().-]*){8,}/g, "[private] ")
    .replace(
      /\b(?:card number|cvv|cvc|bsb|account number|password|passcode)\b[^\n]*/gi,
      "[private]",
    )
    .trim()
    .slice(0, 1800);
}
export const recallRequest = (s: string) =>
  /^(?:what (?:do you remember|have (?:i|you) (?:told|saved|learnt|learned)|did i (?:tell|teach))|show (?:me )?(?:my |your )?(?:memory|saved (?:feedback|notes|corrections)|corrections))\b/i.test(
    s,
  ) &&
  !/\b(?:conversion|performance|rate|compar|worked|calls|bookings)\b/i.test(s);
export function correcting(text: string) {
  return (
    !text.includes("?") &&
    !/^(?:remember (?:when|how|who|what)|no (?:calls?|dials?|sales|conversions|bookings|answers|leads|one)\b|actually (?:how|why|what|when|show|compare)|no[, ]+(?:how|why|show|compare)\b)/i.test(
      text,
    ) &&
    /^(?:no\b|nah\b|wrong\b|actually\b|(?:i )?disagree|you missed|that['’]s wrong|focus on|instead\b|remember\b|always\b|stop\b|don't\b|dont\b|never\b|correction\b|save this\b)/i.test(
      text,
    )
  );
}
export const bothTeams = (q: string) =>
  /\b(?:both (?:teams|businesses|hair and legal)|for hair and legal|for legal and hair|across both)\b/i.test(
    q,
  );
export function noteContext(text: string, thread: ChatTurn[]) {
  // The owner's words are the evidence. Only retain the question behind
  // a correction, never a model answer, raw transcript, lead or call ID.
  if (/^(remember|save this)\b/i.test(text)) return;
  return ownerText(thread.at(-1)?.text ?? "").slice(0, 270) || undefined;
}
export function relevantNotes(
  rows: Note[],
  biz: Team,
  reps: string[],
  q: string,
  limit = 18,
) {
  const words = new Set(q.toLowerCase().match(/[a-z]{4,}/g));
  const contexts = rows
    .filter(
      ({ decision: d }) =>
        d.biz === biz &&
        d.scope !== "question" &&
        (!d.rep || !reps.length || reps.includes(d.rep)),
    )
    .map(({ decision: d, message: m }) => {
      const feedback = ownerText(m.text);
      const tokens = new Set(feedback.toLowerCase().match(/[a-z]{4,}/g));
      const relevance = Array.from(tokens).filter((x) => words.has(x)).length;
      return {
        rep: d.rep,
        recorded: new Date(d.at).toISOString(),
        scope: d.scope,
        question: d.context,
        feedback,
        relevance,
        roster:
          /\b(leave|off work|break|roster|part.time|holiday|back on|shift|returning|returns|days off|work schedule|working days)\b/i.test(
            feedback,
          ),
      };
    })
    .reverse();
  const selected = new Set([
    ...contexts.slice(0, 5),
    ...contexts.filter((c) => c.roster).slice(0, 5),
    ...[...contexts].sort((a, b) => b.relevance - a.relevance),
  ]);
  return Array.from(selected)
    .slice(0, limit)
    .sort((a, b) => a.recorded.localeCompare(b.recorded))
    .map(({ recorded, rep, scope, question, feedback }) => ({
      recorded,
      rep,
      scope,
      question,
      feedback,
    }));
}
