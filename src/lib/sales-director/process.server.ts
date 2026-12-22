import {
  keys,
  type Bucket,
  type Practice,
  type Step,
  coachable,
} from "./daily";
import type { Line, Readout } from "./script";

// Older reviews contain a verified decision and a labelled transcript. Look for
// earlier supporting questions without resending these calls to any provider.
// Only report observable wording. Keep ambiguous or inapplicable steps unscored.
function outcome(r: Readout): Bucket {
  const s = r.decision;
  if (
    /\b(?:driving|interrupted|busy|work meeting|at work|cut out|on the road|another call|had to (?:go|leave|hang up)|couldn.t talk)\b/i.test(
      s,
    )
  )
    return "timing";
  if (
    /residency|visa status|(?:finance|financing|loan|payment plan).{0,35}(?:approval|eligib|declined|rejected|on hold)|waiting (?:on|for).{0,25}(?:finance|funding)/i.test(
      s,
    )
  )
    return "funding";
  if (
    /not (?:a |the right )?fit|not (?:offered|available at the clinic)|doesn.t (?:provide|offer)|beard transplant|service mismatch|only wanted (?:full|a full)/i.test(
      s,
    )
  )
    return "fit";
  if (
    r.focus === "Respect a no" ||
    /declined further|chose another|no longer interested|asked (?:for no|not to)|didn.t want (?:a|to) (?:transplant|proceed|continue)/i.test(
      s,
    )
  )
    return "declined";
  if (
    /agreed (?:on |to )?(?:a |an )?(?:callback|call back|later call|time)|will (?:call|pay)|promised to|offered to (?:call|ring)|link (?:sent|pending)/i.test(
      s,
    )
  )
    return "pending";
  if (
    r.focus === "Price" ||
    /expensive|out(?:side)? (?:of )?(?:their |the )?budget|over budget|couldn.t afford|price was too high/i.test(
      s,
    )
  )
    return "price";
  if (
    /compar|research|thinking it over|think (?:it over|about)|still deciding|wanted time to|weighing up|decide later/i.test(
      s,
    )
  )
    return "comparing";
  if (/coverage|density|unsure.{0,20}result|expected result/i.test(s))
    return "outcome";
  if (["Consult value", "Deposit"].includes(r.focus)) return "value";
  return "unknown";
}
export function withProcess(r: Readout, lines: Line[]): Readout {
  if (
    !r ||
    r.practice ||
    !lines?.[r.anchor] ||
    typeof r.decision !== "string" ||
    !r.say ||
    !r.why
  )
    return r;
  const bucket = outcome(r);
  const speak = (l: Line) => l.source !== "channel" || l.who === "rep";
  const find = (re: RegExp, limit = lines.length, from = 0) =>
    lines.findIndex(
      (l, i) => i >= from && i < limit && speak(l) && re.test(l.text),
    );
  const intro = find(/hair transplant group|hair transplantation group/i, 10);
  const enquiry = find(
    /(?:facebook|instagram|online|social media).{0,26}(?:enquir|inquir|ad\b)|(?:enquir|inquir).{0,30}(?:facebook|instagram|online)/i,
    18,
  );
  const fresh =
    intro >= 0 &&
    enquiry >= 0 &&
    !lines
      .slice(0, 18)
      .some((l) =>
        /follow[ -]?up|following up|cut out|dropped out|as promised|we (?:last )?spoke|call you back as|spoke to you|returning your|few months ago/i.test(
          l.text,
        ),
      );
  const marks = Object.fromEntries(
    keys.map((k) => [k, -1]),
  ) as Practice["marks"];
  function note(k: Step, index: number, scorable: boolean) {
    marks[k] = index >= 0 ? index + 1 : scorable ? 0 : -1;
  }
  if (fresh) {
    note("intro", intro, true);
    note("enquiry", enquiry, true);
    note(
      "timing",
      find(
        /as soon as|straight away|call(?:ing)? you now|(?:busy|able to (?:call|speak)).{0,45}(?:day|later)|while I.ve got some time|quickly as/i,
        18,
      ),
      true,
    );
    note(
      "invite",
      find(
        /how (?:can|could|may) (?:i|we) help|what.s (?:been )?(?:going on|happening)|tell me.{0,24}(?:hair|situation)|how (?:are|.s) things/i,
        22,
      ),
      true,
    );
  }
  const why = find(
    /what(?:.s| has| was| is| made| prompted| got| brought| changed).{0,70}(?:now\b|today|this stage|this point|look into|look at it|reach out)|why (?:now|are you looking)/i,
  );
  const impact = find(
    /how.{0,48}(?:make you feel|managing (?:it|your hair|things)|styling|social settings|affect(?:ing)? you)|when do you.{0,25}notice|(?:wear|wearing).{0,15}(?:hat|caps?)\b.*\?|do you.{0,35}(?:self.conscious|conscious of|photos)|what.{0,45}(?:personal level|mean to you)/i,
  );
  const process = find(
    /(?:the way|how) (?:it|the (?:procedure|process)) works|numb your scalp|run (?:you )?through (?:the|how)|book (?:you )?in|consultation (?:is|involves)/i,
  );
  const full = fresh && process > 12 && coachable.has(bucket);
  note("why", why, full);
  note("impact", impact, full);
  // A repeated detail must also occur earlier, and the nearby follow-up must
  // check understanding or invite the caller to describe how that would feel.
  const topics = [
    /\b(?:photos?|pictures?)\b/i,
    /\b(?:hats?|caps?)\b/i,
    /\b(?:kids|children)\b/i,
    /\b(?:confiden\w+|self.conscious)\b/i,
    /\b(?:shav\w+)\b/i,
    /\b(?:style|styling|gel|sweep|comb\w*)\b/i,
    /\bcomments?\b/i,
    /\byounger\b/i,
    /\b(?:sun|wind|windy|swimming)\b/i,
  ];
  let reflect = -1,
    future = -1;
  const seen = new Set<RegExp>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (speak(l) && seen.size && [...seen].some((rx) => rx.test(l.text))) {
      const after = lines
        .slice(i, i + 7)
        .filter(speak)
        .map((x) => x.text)
        .join(" ");
      if (
        reflect < 0 &&
        /is that (?:about )?(?:right|correct)|sound (?:about )?right|anything (?:else|i.ve missed)|did i miss|covered everything/i.test(
          after,
        )
      )
        reflect = i;
      const context = lines
        .slice(Math.max(i - 3, 0), i + 1)
        .filter(speak)
        .map((x) => x.text)
        .join(" ");
      if (
        future < 0 &&
        /imagine|wak(?:e|ing) up|months (?:from|down)|when you (?:get|have)|not (?:having|needing) to|picture yourself|this time next year/i.test(
          context,
        ) &&
        /how.{0,36}(?:would|will).{0,25}feel|would that make a difference/i.test(
          after,
        )
      )
        future = i;
    }
    if (l.who === "caller")
      for (const topic of topics) if (topic.test(l.text)) seen.add(topic);
  }
  note("reflect", reflect, full && impact >= 0);
  note("future", future, full && impact >= 0 && process < r.anchor - 2);
  let stage: Practice["stage"] =
    bucket === "timing" || bucket === "pending" || bucket === "funding"
      ? "Timing"
      : bucket === "fit" || bucket === "declined"
        ? "Fit"
        : bucket === "price"
          ? "Price"
          : bucket === "unknown"
            ? "Unclear"
            : "Consult";
  let early = r.anchor + 1,
    observation = r.why,
    question = r.say;
  const cue = lines.findIndex(
    (l, i) =>
      i < r.anchor &&
      l.who === "caller" &&
      /\b(?:i (?:just )?(?:miss|want|wish|hate|avoid)|i.d (?:like|love)|i.m (?:worried|conscious)|my confidence|i (?:always|have to) wear|i don.t like|i.m sick of)\b/i.test(
        l.text,
      ) &&
      !/(?:book|call|payment|price|appointment|link|details|card|cancel|reschedule|contact|cost)/i.test(
        l.text,
      ),
  );
  if (coachable.has(bucket) && cue >= 0 && lines[cue].text.length > 16) {
    early = cue + 1;
    stage = "Discovery";
    observation =
      "The caller described what mattered to them here. Check the next question. Did it uncover why that mattered before you moved on?";
    question =
      bucket === "price"
        ? "What change would make that cost worthwhile to you?"
        : bucket === "comparing"
          ? "What would you need to see before you could choose a clinic?"
          : "What would that change for you day to day?";
  } else if (coachable.has(bucket) && future >= 0) {
    early = future + 1;
    stage = "Audiobook";
    observation =
      "You brought an earlier detail into the future picture. Listen to their answer and check what they still need to decide.";
    question = "What would you want the specialist to clarify about that?";
  } else if (coachable.has(bucket) && why >= 0 && why < r.anchor) {
    stage = "Discovery";
    early = why + 1;
    observation =
      "You asked what prompted the enquiry. Check whether the next question picked up their answer or changed the subject.";
    question = "What made that important enough to look into now?";
  }
  return {
    ...r,
    practice: {
      bucket,
      stage,
      early,
      marks,
      observation,
      question,
      wording: true,
    },
  };
}
