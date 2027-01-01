import {
  conversion,
  holdRate,
  pct,
  stages,
  teamName,
  type Card,
  type Correction,
  type Stage,
  type Message,
  type Totals,
} from "./model";
import { practice } from "./practice";

const signals: Partial<Record<Stage, RegExp>> = {
  depth: /dig|deeper|depth|discovery|impact|pain point|more detail|probe/,
  opening: /opening|intro|first (minute|seconds)|rapport/,
  consult: /consult|appointment value/,
  reflection: /recap|summari[sz]|reflect/,
  funding: /payment plan|financ|funding/,
  education: /educat|explain options/,
  future: /audio ?book|picture|imagine/,
  callback: /call ?back|follow.?up/,
  commitment: /commit|readiness|ready/,
  booking: /deposit|book(ing)? process/,
  discovery: /why now|why today/,
};
export function interpret(card: Card, text: string, at: number): Correction {
  const q = text.toLowerCase().trim();
  const correction =
    /^(no\b|nah\b|wrong\b|actually|disagree|i disagree|you missed|that's wrong|focus on|instead|remember\b|always\b|stop\b|don't\b|dont\b|never\b)|\b(you missed|should (?:have|focus)|the real issue|because she|because he)\b/.test(
      q,
    );
  const negated =
    /(?:stop|don't|dont|never|isn't|isnt|not|no more) (?:\w+ ){0,3}(?:focus|check|priorit|suggest|use|ask|recommend)|\bnot (?:discovery|the opening|a callback)|\b(?:was|did|already) (?:\w+ ){0,2}(?:fine|great|good|well|enough)|\b(?:isn.t|isnt|not) (?:the )?(?:issue|problem)/.test(
      q,
    );
  const single =
    /this (one|lead|call|case)|that (one|lead|call|case)|once|just here/.test(
      q,
    );
  const target = Object.entries(signals).find(([, re]) => re.test(q))?.[0] as
    | Stage
    | undefined;
  const pattern = correction && !single && !negated && !!target;
  return {
    biz: card.biz,
    focus: card.priority.key,
    target: pattern ? target : null,
    scope: pattern ? "pattern" : correction ? "case" : "question",
    at,
  };
}
export function working(t: Totals) {
  const held = String(t.held);
  return {
    held,
    conversion: t.held
      ? t.won + " ÷ " + held + " = " + conversion(t)
      : "No confirmed full conversations",
    hold: t.answers
      ? held + " ÷ " + t.answers + " = " + holdRate(t)
      : "No answers",
  };
}
// The person reading the report is not automatically the rep being reviewed.
export function namedReps(card: Card, question: string) {
  const words = question.toLowerCase().split(/[^a-z]+/);
  return card.reps.filter((r) =>
    words.includes(r.rep.split(" ")[0].toLowerCase()),
  );
}

export function answerLocal(
  c: Card,
  text: string,
  memory: Message[],
  m: Correction,
  preview: boolean,
  selectedRep?: string,
) {
  const q = text.toLowerCase(),
    name = selectedRep
      ? selectedRep + " in " + teamName(c.biz)
      : teamName(c.biz);
  const named = namedReps(c, q);
  const rep = selectedRep
    ? c.reps.find((r) => r.rep === selectedRep)
    : named[0];
  if (
    selectedRep &&
    (!rep ||
      named.some((r) => r.rep !== selectedRep) ||
      /compare reps|winning rep|best rep|leaderboard/.test(q))
  )
    return "Switch to All reps to compare people.";
  if (selectedRep && /qualification|disqualif|qualif(y|ied)/.test(q))
    return "Qualification alerts are listed under All reps. I can’t attribute them to this rep alone.";
  const t = rep ?? c,
    math = working(t);
  if (m.target && !selectedRep)
    return (
      "I’ll focus on " +
      stages[m.target].toLowerCase() +
      " for " +
      name +
      ". " +
      practice[m.target] +
      (preview
        ? " This lasts until you close the preview."
        : " The process stays the same.")
    );
  if (m.scope === "case" || (selectedRep && m.scope === "pattern"))
    return (
      (preview
        ? "I’ll keep that in this preview."
        : "I’ve saved your reason for " + name + ".") +
      " I won’t turn it into a rule for everyone."
    );
  if (/remember|my feedback|my correction|what did i/.test(q)) {
    const last = memory
      .slice()
      .reverse()
      .find((x) => interpret(c, x.text, x.at).scope !== "question");
    return last
      ? "Your last correction here was “" + last.text + "”"
      : "You haven’t corrected me here yet.";
  }
  // Model the second question, after the caller has explained why they enquired.
  // Keep questions about historical evidence and individual results separate.
  if (
    /\b(discovery|dig(?:ging)? deeper|probe|probing)\b/.test(q) &&
    /\b(ask|say|question|line|wording|example|phrase|practise|practice)\b/.test(
      q,
    ) &&
    !/\b(what did|who asked|how many|which calls|compare|evidence|recording|verbatim|quote|transcript|last call)\b/.test(
      q,
    ) &&
    !/\b(?:if|when|after) (?:a |the )?(?:caller|client|they|she|he|someone)\b/.test(
      q,
    )
  ) {
    return c.biz === "hair"
      ? "Once they’ve told you what bothers them, ask, “When do you notice that most in your day-to-day life?”"
      : "Pick up on the concern they just raised and ask, “What has that made hardest for you day to day?”";
  }
  if (/callback|recover|ring back|call back/.test(q)) {
    if (!c.verifiedQueue)
      return "This snapshot doesn’t include a callback queue.";
    const items = c.recover.filter((r) => !rep || r.rep === rep.rep);
    const missed = items.filter((r) => r.reason === "Missed callback").length;
    return items.length
      ? missed +
          " missed callbacks out of " +
          items.length +
          " potential follow-ups. Open the follow-up list to see them."
      : "No supported follow-ups here.";
  }
  if (
    /coached|improv(?:ed|ement|ing)|accountab|follow.through/.test(q) &&
    !/\bhow (can|could|do|should)\b/.test(q)
  ) {
    const tracked = (rep ? [rep] : c.reps).filter((r) => r.checkpoint);
    if (!tracked.length)
      return "There’s no recorded coaching for this selection. Use “I coached this” in the call review after giving feedback.";
    return tracked
      .map((r) => {
        const a = r.checkpoint!;
        return (
          r.rep +
          " · " +
          a.skill +
          ". " +
          (a.verified
            ? a.applied + " of " + a.verified + " checked calls applied it. "
            : "No checked calls yet. ") +
          "Conversion before " +
          working(a.before).conversion +
          " and after " +
          working(a.after).conversion +
          "."
        );
      })
      .join("\n");
  }
  if (/qualification|disqualif|qualif(y|ied)/.test(q)) {
    const flagged = c.alerts.filter((a) =>
      /booking|disqualification|rejected lead/i.test(a.title),
    );
    return flagged.length
      ? flagged.length +
          " possible exceptions. Open Details to see the evidence."
      : "No supported exceptions. Missing qualification evidence stays unverified.";
  }
  if (
    named.length > 1 ||
    /compare reps|winning rep|best rep|leaderboard/.test(q)
  ) {
    const people = named.length > 1 ? named : c.reps;
    if (people.length < 2)
      return "There aren’t two reps with activity in this period.";
    const maths = people
      .map(
        (r) =>
          r.rep +
          " · " +
          r.paid +
          " paid · " +
          holdRate(r) +
          " hold · " +
          working(r).conversion +
          " conversion.",
      )
      .join("\n");
    const [a, b] = people;
    const matched = (a.process ?? [])
      .flatMap((x) => {
        const y = b.process?.find((v) => v.stage === x.stage);
        if (
          !y ||
          x.reviewed < 5 ||
          y.reviewed < 5 ||
          Math.max(x.observed, y.observed) < 3
        )
          return [];
        return [
          {
            x,
            y,
            gap: Math.abs(x.observed / x.reviewed - y.observed / y.reviewed),
          },
        ];
      })
      .sort(
        (a, b) =>
          b.gap - a.gap ||
          Number(b.x.stage === c.study?.stage) -
            Number(a.x.stage === c.study?.stage),
      )[0];
    const detail =
      matched && matched.gap >= 0.1
        ? stages[matched.x.stage] +
          " came up in " +
          matched.x.observed +
          "/" +
          matched.x.reviewed +
          " of " +
          a.rep +
          "’s enquiries and " +
          matched.y.observed +
          "/" +
          matched.y.reviewed +
          " of " +
          b.rep +
          "’s. Check this in context before assuming a cause."
        : "I can’t verify a reason for the difference from these calls.";
    return maths + "\n" + detail;
  }
  if (
    rep?.review &&
    /working|strength|weak|doing (well|right|wrong|bad)|struggl|improv|winning calls|unbooked|going wrong|not work|isn.t work|what.*(better|focus|fix|change|going on)|went (right|wrong)|how (?:is|did|has)|evidence|proof/.test(
      q,
    )
  ) {
    const r = rep.review;
    return (
      rep.rep + " · " + [r.working, r.gap, r.next].filter(Boolean).join(" ")
    );
  }
  if (
    /why|objection|reason|losing|missed sale/.test(q) &&
    ((rep ? rep.reasons : c.reasons)?.length ?? 0) > 0
  ) {
    const reason = (rep ? rep.reasons : c.reasons)![0];
    return (
      reason.label +
      " came up in " +
      reason.count +
      " unbooked enquiries. That’s a clue to check. " +
      reason.next
    );
  }
  if (
    !rep &&
    /evidence|winning calls|won calls|proof|example/.test(q) &&
    c.study
  ) {
    const s = c.study;
    return (
      stages[s.stage] +
      " came up in " +
      s.hit +
      "/" +
      s.paid +
      " paid and " +
      s.miss +
      "/" +
      s.lost +
      " unbooked enquiries in the later sample. This pattern also appeared in the earlier sample."
    );
  }
  if (/incoming|one in|1 in|new lead/.test(q) && !rep)
    return c.incoming
      ? c.fromIncoming +
          " paid bookings ÷ " +
          c.incoming +
          " incoming leads = " +
          pct(c.fromIncoming, c.incoming) +
          ". The goal is one in three."
      : "No incoming leads in these dates.";
  if (
    /(?:what.*(?:say|coach|teach)|give me|draft|example line|role.play|script|how (?:can|do|should) (?:i|we|she|he))/.test(
      q,
    ) &&
    !preview
  )
    return null;
  if (rep || /conversion|hold|math|numbers|range|percentage/.test(q))
    return (
      (rep ? rep.rep : name) +
      " had " +
      t.paid +
      " paid bookings. Hold was " +
      math.hold +
      ". Conversion was " +
      math.conversion +
      "." +
      (t.uncertain
        ? " Recorded duration was used for " +
          t.uncertain +
          " screened calls without a pickup time."
        : "")
    );
  if (/why|evidence|what.*(fix|do|say|change)|how|recommend|focus/.test(q))
    return [c.priority.support || c.priority.detail, c.priority.action]
      .filter(Boolean)
      .join(" ");
  return null;
}
