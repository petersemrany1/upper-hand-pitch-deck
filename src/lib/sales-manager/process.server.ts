import { sydneyTodayISO } from "../timezone";
import { addDays } from "../reporting-period";
import { sensitiveAudio } from "../sales-director/channel.server";
import type { Line } from "../sales-director/script";
import type { Call, Stage, Team, Lead, Turn } from "./model";
import {
  assetCalculationSchema,
  calculateClientAssets,
} from "../../legal/lib/client-assets";

// A mention is a place to listen, not a mark for quality. Attribution requires
// a verified speaker. All stages are independent of their position in a call.
const patterns: Record<Stage, RegExp> = {
  opening:
    /your (?:online |facebook |instagram )?(?:enquiry|inquiry)|you (?:made|sent|submitted) (?:an? )?(?:enquiry|inquiry)|how can i help/i,
  discovery:
    /why now|what(?:.s| has| is)? (?:made|got|brought|prompted) you|why (?:did you|have you decided to) (?:enquire|reach out|look into)|what (?:changed|happened) (?:recently|for you)/i,
  depth:
    /tell me (?:a bit )?more|what (?:does|would) that mean (?:for|to) you|how (?:does|has|is) (?:that|it|this) (?:affect|impact|mak)|how (?:do you feel|are you managing)|what.s (?:been )?holding you back|what.s (?:been )?keeping you (?:up|awake)/i,
  reflection:
    /if i.ve (?:got|understood)|to make sure i.ve got|(?:let me|just to) (?:recap|summari[sz]e)|what you.re saying|from what you.ve told me|have i got that right/i,
  education:
    /what do you (?:already )?know about|(?:talk|run|walk) you through (?:how|the)|does that make sense|why do you think .*would work/i,
  future:
    /\b(?:imagine (?:you|waking|being|having|going|if|not)|picture yourself|fast forward|what would (?:that|it) (?:mean|look like)|how would (?:that|it) (?:feel|make you feel))\b/i,
  commitment:
    /where are you at (?:with|on)|want to get (?:it|this|that) sorted|ready to (?:get|take|move)|how (?:do|are) you feel(?:ing)? about (?:taking|moving|going ahead)/i,
  consult:
    /(?:consultation|appointment|consult) (?:includes|covers|will|with)|reason i (?:recommend|suggest)|complimentary (?:spot|appointment|consult)|strategy session/i,
  funding:
    /payment (?:plan|options)|litigation funding|fund (?:it|this)|hourly rate|finance (?:options|check)/i,
  booking:
    /holding (?:deposit|fee)|refundable deposit|fully refund|secure (?:the|your) (?:appointment|spot|booking)|when you (?:attend|arrive|show up)/i,
  callback:
    /\b(?:i.ll|i will|let me|i.m going to) (?:call|ring) you (?:back )?(?:tomorrow|on |after |at |this |next )/i,
};
const barriers: [string, RegExp][] = [
  [
    "Cost",
    /too expensive|out of (?:my|our) budget|can.t afford|more than (?:i|we) (?:expected|thought)/i,
  ],
  [
    "Comparing",
    /shopping around|looking at other|still deciding|think (?:it over|about it)/i,
  ],
  [
    "Timing",
    /i.m (?:at work|driving|in a meeting)|can.t talk|have to (?:go|run)/i,
  ],
  [
    "Deposit",
    /why (?:do i|is there|do you).{0,35}(?:fee|deposit)|don.t (?:have my card|want to pay)/i,
  ],
  [
    "Another decision maker",
    /talk to (?:my|the) (?:wife|husband|partner|family)/i,
  ],
];
export const detect = (s: string) =>
  (Object.keys(patterns) as Stage[]).filter((k) => patterns[k].test(s));
export function promised(text: string, ts: number) {
  const matches = Array.from(
    text.matchAll(
      /\b(?:i.ll|i will|let me|i.m going to) (?:call|ring) you (?:back )?(?:(?:on|this|next) )?(tomorrow|today|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
    ),
  );
  const day = matches.at(-1)?.[1]?.toLowerCase();
  if (!day) return;
  const from = sydneyTodayISO(new Date(ts)),
    n = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ].indexOf(day);
  return addDays(
    from,
    day === "tomorrow"
      ? 1
      : n < 0
        ? 0
        : (7 + n - new Date(from + "T12:00Z").getUTCDay()) % 7 || 7,
  );
}
export function enrich(c: Call, raw: string, lines: Line[] = []) {
  c.readable = raw.trim().length > 0;
  c.requestStop =
    /\b(?:stop (?:calling|texting|contacting)|(?:don.t|do not) (?:call|contact|text) me|remove (?:me|my number) from|never (?:call|contact) me)\b/i.test(
      raw,
    );
  c.price =
    /hourly (?:rate|fee)|per hour|an hour|doctor.s fee|consultation (?:fee|cost)/i.test(
      raw,
    );
  c.conflict =
    /conflict (?:of interest|check)|other (?:side|party).{0,20}(?:full )?name|ex.partner.s (?:full )?name/i.test(
      raw,
    );
  c.stages = detect(raw);
  c.obstacle = barriers.find(([, re]) => re.test(raw))?.[0];
  c.safeAudio = !!raw.trim() && !sensitiveAudio(raw);
  // Verified timestamp in the saved text can locate a topic for replay.
  // An unknown speaker can never establish a rep action or promise.
  const anchors: Partial<Record<Stage, number>> = {};
  if (c.safeAudio)
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(
        /^\[(\d+(?:\.\d+)?)[–-](\d+(?:\.\d+)?)\]\s*Speaker [\w-]+:\s*(.+)$/i,
      );
      if (!match) continue;
      const start = Number(match[1]),
        end = Number(match[2]);
      if (end <= start || end > c.seconds || end - start > 15) continue;
      for (const stage of detect(match[3])) anchors[stage] ??= start;
    }
  c.anchors = anchors;
  const turns: Turn[] = [];
  const handover = lines.findIndex(
    (l) => l.source === "channel" && /stay on the line/i.test(l.text),
  );
  if (handover >= 0) {
    const greeting = lines
      .slice(handover + 1)
      .find(
        (l) => l.who === "caller" && l.source === "channel" && l.at != null,
      );
    if (
      greeting?.at &&
      /^(?:hello|hi|yes|yeah|speaking|hey)\b/i.test(greeting.text.trim())
    )
      c.humanStart = greeting.at;
  }
  const verified = lines.filter(
    (l) =>
      l.source === "channel" &&
      l.who !== "unknown" &&
      l.at !== null &&
      l.at >= 0 &&
      l.at < c.seconds,
  );
  for (let i = 0; i < verified.length; i++) {
    const line = verified[i],
      at = line.at!,
      end = Math.min(verified[i + 1]?.at ?? at + 3, at + 12, c.seconds);
    if (end <= at || line.text.includes("[private]")) continue;
    const stage = detect(line.text)[0];
    turns.push({ who: line.who as "caller" | "rep", at, end, stage });
    if (line.who === "rep") {
      const day = promised(line.text, c.ts);
      if (day) c.promisedDay = day;
    }
  }
  c.turns = turns;
  c.stages = [
    ...new Set([
      ...c.stages,
      ...turns.flatMap((t) => (t.stage ? [t.stage] : [])),
    ]),
  ];
  // Do not infer who made a promise from an unlabelled transcript.
  if (!c.promisedDay && c.outcome === "callback_scheduled")
    c.promisedDay = promised(raw, c.ts);
}
export function checkEligibility(
  biz: Team,
  l: Lead,
  notes: string,
  calculation: unknown,
) {
  // No inference from finance refusal, ad bands or an empty calculator.
  if (biz !== "legal" || l.fit === "failed" || l.fit === "passed") return;
  const parsed = assetCalculationSchema.safeParse(calculation);
  if (!parsed.success) return;
  const calc = calculateClientAssets(parsed.data);
  if (!calc.hasAmounts || calc.incomplete || calc.invalid || calc.missing)
    return;
  const parenting =
    /^\s*(?:matter(?: type)?\s*[:–-]\s*)?parenting[ -]only[. ]*$/im.test(notes);
  const property =
    /^\s*(?:matter(?: type)?\s*[:–-]\s*)?property(?: settlement| (?:\+|and) parenting)?[. ]*$/im.test(
      notes,
    );
  if (parenting === property) return;
  if (parenting && calc.personalSavings == null) return;
  const ok = parenting ? calc.personalSavings! >= 5000000 : calc.targetReached;
  l.fit = ok ? "passed" : "failed";
  l.fitReason =
    (parenting ? "Parenting-only savings" : "Net asset pool") +
    (ok ? " meets the recorded threshold" : " is below the recorded threshold");
}

// A failed screen cannot establish affordability on its own. No combination
// of blank fields, funding preference or a price objection proves no savings.
// Only raise a private review if a clear, uncontested note confirms both facts.
export function hairAffordabilityFlag(failed: boolean | null, notes: string) {
  if (failed !== true) return false;
  const lines = notes
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => /\bsavings?\b/i.test(s));
  return (
    lines.length > 0 &&
    lines.every((s) =>
      /^(?:(?:client |patient )?(?:has |have )?(?:no|insufficient|not enough) savings(?: to pay(?: for (?:it|the procedure|treatment))?)?|(?:available )?savings?\s*[:–-]\s*(?:none|insufficient|no|not enough|\$?0(?:\.00)?))\.?$/i.test(
        s,
      ),
    )
  );
}
