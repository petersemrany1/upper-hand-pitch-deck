import { expect, test } from "bun:test";
import { coachingDays, type Practice, type Bucket } from "./daily";
import { paidQuestions, matchQuestion } from "./example.server";
import { combine } from "./script-coach.server";
import { safeLines } from "./channel.server";
import type { Readout, Line } from "./script";
import { coachingRead } from "./moment.server";
const price =
  "And what's got you sort of looking into it now, like apart from the payment plan thing?";
const read: Readout = {
  decision: "The customer was comparing.",
  focus: "Price",
  anchor: 2,
  why: "They asked about cost.",
  next: "Explore the result.",
  say: "What matters most?",
  draft: "Old message",
};
const example = {
  rep: "Nina" as const,
  lead: "second",
  at: 1,
  words: price,
  skill: "priceWhy",
  id: "win",
  age: null,
  outbound: true,
};
function call(i: number, bucket: Bucket = "timing", full = true) {
  const practice: Practice = {
    stage: "Discovery",
    bucket,
    marks: {
      intro: 1,
      enquiry: 2,
      timing: 3,
      invite: 4,
      why: full ? 5 : -1,
      impact: full ? 6 : -1,
      reflect: full ? 0 : -1,
      future: full ? 0 : -1,
    },
    early: 6,
    observation: "You moved on when they mentioned photos.",
    question: "What would you like to see in your next photo?",
  };
  return {
    id: String(i),
    at: Date.parse("2026-12-20T23:00Z") + 10000 * i,
    lead: "l" + i,
    rep: "Bec",
    script: {
      state: "ready",
      read: { ...read, practice },
      model: matchQuestion(practice, "Bec", "l" + i, [example]),
    },
    won: false,
    paid: false,
  };
}
test("each enquiry has one disposition, repeats keep their original opener and 50% rounds up", () => {
  const calls = (
    [
      "price",
      "price",
      "comparing",
      "comparing",
      "outcome",
      "fit",
      "fit",
      "timing",
      "timing",
      "timing",
      "timing",
      "funding",
    ] as Bucket[]
  ).map((b, i) => call(i, b, i < 5));
  const again = { ...call(14, "price"), lead: "l0" };
  Object.assign(again.script.read.practice.marks, {
    intro: -1,
    enquiry: -1,
    invite: -1,
    timing: -1,
  });
  const [d] = coachingDays([...calls, again]);
  expect(d.message).toContain("13 calls with 12 people. 0/12");
  expect(d.groups.map((g) => g.people.length)).toEqual([2, 2, 1, 4, 1, 2]);
  expect(d.goal).toBe(6);
  expect(d.opportunities.length).toBe(5);
  expect(d.scores[0].done.length).toBe(12);
  expect(d.scores[4].total).toBe(5);
  expect(d.peer?.words).toBe(price);
  expect(d.message).not.toContain(price);
  expect(d.message.split(/\s+/).length).toBeLessThan(70);
  expect(d.message).not.toContain("Old message");
  expect(coachingDays(calls.slice(0, 3))[0].goal).toBe(2);
});
test("paid only days and other rep credit never become missed sales", () => {
  const [d] = coachingDays([
    { ...call(0), paid: true, won: true },
    { ...call(1), paid: true },
  ]);
  expect(d.message).toContain("1/2");
  expect(d.other).toBe(1);
  expect(d.groups).toHaveLength(0);
  expect(d.message).not.toContain("to learn from");
});
test("paid examples only use intact, relevant questions, never contact details, a different lead's name or own call", () => {
  expect(paidQuestions(price, [])[0].words).toBe(price);
  expect(
    paidQuestions("What's got you looking into this now, Alex?", ["Alex"]),
  ).toEqual([]);
  expect(
    paidQuestions(
      "What's got you looking into this now, card number please?",
      [],
    ),
  ).toEqual([]);
  const p = call(1, "price").script.read.practice;
  expect(matchQuestion(p, "Bec", "second", [example])).toBeUndefined();
  expect(matchQuestion(p, "Nina", "new", [example])).toBeUndefined();
  expect(
    matchQuestion({ ...p, bucket: "fit" }, "Bec", "new", [example]),
  ).toBeUndefined();
});
test("review verifies early words separately, discards unsupported marks and keeps the decision", () => {
  const text = [
    "How can I help you today?",
    "This is about photos.",
    "I am still comparing.",
  ];
  const lines = safeLines(text.join(" "));
  lines[1] = { ...lines[1], source: "channel", who: "caller" };
  const raw = {
    ...read,
    ...call(1, "comparing").script.read.practice,
    anchor: 3,
    early: 1,
    earlyEvidence: text[1],
    why: read.why,
    invite: 1,
    impact: 2,
    future: 18,
  };
  const result = combine(lines, raw, text);
  expect(result.read.practice).toMatchObject({
    early: 2,
    marks: { invite: 1, impact: -1, future: -1 },
  });
  expect(result.read.anchor).toBe(2);
  expect(
    combine(lines, { ...raw, earlyEvidence: "a different call" }, text).read
      .practice,
  ).toBeUndefined();
});
import { withProcess } from "./process.server";
test("older reviews keep their decision and show the verified earlier cue without making up a missing step", () => {
  const lines = safeLines(
    "Hi from Hair Transplant Group. I saw your Facebook enquiry. How can I help? What's got you looking into it now? I miss how I used to look. Which areas? That is outside my budget.",
  );
  lines[4] = { ...lines[4], source: "channel", who: "caller" };
  const r = {
    ...read,
    anchor: 6,
    decision: "The caller said it was outside their budget.",
  };
  const result = withProcess(r, lines);
  expect(result.anchor).toBe(6);
  expect(result.practice).toMatchObject({
    early: 5,
    wording: true,
    bucket: "price",
    marks: { why: 4, future: -1 },
  });
  expect(withProcess(result, lines)).toBe(result);
  expect(withProcess(r, [])).toBe(r);
  expect(
    withProcess(
      { ...r, decision: "The caller was driving and had to go." },
      lines,
    ).practice?.bucket,
  ).toBe("timing");
});
test("earlier coach accepts a unique intact clause, rejects made-up script lines", () => {
  const text = [
    "Can I ask what made you look into it today?",
    "I only want to see whether it is worthwhile.",
    "I am still comparing.",
  ];
  const raw = {
    ...read,
    ...call(1, "comparing").script.read.practice,
    anchor: 3,
    early: 1,
    earlyEvidence: "want to see whether it is worthwhile",
    invite: 1,
    impact: 2,
    future: 18,
  };
  expect(
    combine(safeLines(text.join(" ")), raw, text).read.practice?.early,
  ).toBe(2);
  expect(
    combine(
      safeLines(text.join(" ")),
      { ...raw, earlyEvidence: "I was comparing with another company" },
      text,
    ).read.practice,
  ).toBeUndefined();
});

test("generic result claims are never recommended as consult or price examples", () => {
  const words =
    "Yeah, so the, I mean, the back and sides are what your results come down to, right?";
  expect(paidQuestions(words, [])).toEqual([]);
  expect(
    matchQuestion(call(1, "value").script.read.practice, "Bec", "a", [
      { ...example, skill: "choice" },
    ]),
  ).toBeUndefined();
});

import { scenario, interruption, messageFlag, followThrough } from "./recovery";
import { pausePlan } from "./daily";
import { story, type Call, type Lead } from "./evidence";
import { disposition } from "./signals";
test("the daily gap cannot be closed with impossible or duplicate sales", () => {
  for (const [wins, need, short] of [
    [5, 1, 0],
    [4, 2, 0],
    [3, 3, 0],
    [2, 4, 0],
    [1, 4, 1],
    [0, 4, 2],
  ])
    expect(scenario(6, 5, 4, wins)).toMatchObject({
      wins,
      fromInterruptions: need,
      short,
    });
  expect(scenario(0, 5, 4, 2)).toMatchObject({ wins: 0, need: 0 });
  const [d] = coachingDays([
    call(1),
    { ...call(2), lead: "l1" },
    call(3, "price"),
    call(4, "fit"),
    call(5, "funding"),
    call(6, "fit"),
  ]);
  expect([d.pauses.length, d.nQuestions, d.remaining]).toEqual([1, 1, 3]);
  expect(d.illustration).toContain("still be 1 short");
  expect(d.message).toContain("• ");
});
test("match the interruption to the step, preserve scheduling cues and keep the action safe", () => {
  const read = call(0).script.read;
  const cue = (decision: string, text = "") =>
    interruption({ ...read, decision }, [
      { who: "caller", source: "channel", at: 2, text },
    ])!;
  expect(cue("Driving and left the deposit link unfinished.").say).toContain(
    "parked",
  );
  expect(
    cue("The caller was on the road and asked for information.").say,
  ).toContain("parked");
  expect(
    cue("Work meeting.", "I prefer Thursday and Friday. Can you text me?").move,
  ).toContain("Thursday or Friday");
  expect(
    cue(
      "A call from home interrupted the appointment search.",
      "First week of March? No, I'm going to be back at the end.",
    ).say,
  ).toContain("late March");
  expect(cue("Call interrupted.").say).not.toContain("deposit");
  expect(interruption(call(3, "price").script.read)).toBeUndefined();
  expect(pausePlan({ ...call(1), label: "Do not call" })?.status).toContain(
    "Review only",
  );
  expect(pausePlan({ ...call(1), label: "Reassigned" })?.next).toContain(
    "Review the original",
  );
});
test("only delivered SMS templates produce restricted flags", () => {
  const sms = {
    body: "No worries Sample, we'll give you a call today around 5pm.",
    status: "delivered",
    auto_text_kind: "reply",
    sent_at: null,
    created_at: "2026-12-21T04:00Z",
  };
  expect(messageFlag(sms)).toEqual({
    kind: "promise",
    time: "5pm",
    at: Date.parse(sms.created_at),
  });
  expect(messageFlag({ ...sms, status: "failed" })).toBeUndefined();
  expect(messageFlag({ ...sms, auto_text_kind: null })).toBeUndefined();
  expect(
    messageFlag({ ...sms, body: "A consultant is free right now. Sample." })
      ?.kind,
  ).toBe("generic");
  expect(
    JSON.stringify(
      messageFlag({
        ...sms,
        body: "Pay a refundable consultation deposit here https://example.org/secret",
      }),
    ),
  ).not.toContain("secret");
});
test("a dial is not a conversation, callbacks show the first dial from the due time and ignore stale dates", () => {
  const start = Date.parse("2026-12-21T01:00Z");
  const due = start + 5 * 3600000;
  const now = due + 86400000;
  const lead: Lead = {
    id: "l1",
    created: 0,
    assigned: "Bec",
    booked: null,
    paid: null,
    due,
    bookedBy: null,
    attendance: null,
    qualified: "unknown",
    source: null,
    status: "had_convo_chase_up",
  };
  const c: Call = {
    id: "0",
    lead: lead.id,
    rep: "Bec",
    at: start,
    secs: 700,
    status: "completed",
    outcome: "",
    outbound: true,
    recorded: true,
  };
  const later = (mins: number, secs: number) => ({
    ...c,
    at: due + mins * 60000,
    id: String(mins),
    secs,
  });
  const row = story(
    lead,
    [c, later(-30, 2), later(1200, 2), later(1205, 4)],
    "Bec",
    now,
    true,
  );
  const facts = followThrough(row, c, now, [
    { at: due - 100000, kind: "promise", time: "5pm" },
  ]);
  expect(facts.after).toContain("22 Dec");
  expect(facts.outcome).toContain("3 return dials");
  expect(facts.talk).toBe(false);
  expect(disposition(row, c, now, true).label).toBe("Attempt only");
  expect(
    followThrough({ ...row, l: { ...row.l, due: start - 1 } }, c, now).evidence,
  ).not.toContain("CRM callback");
  const follow = story(lead, [c, later(1, 31)], "Bec", now, true);
  expect(followThrough(follow, c, now).outcome).toContain("31s");
  expect(followThrough(follow, c, now).talk).toBe(false);
  expect(
    followThrough(story(lead, [c, later(1, 121)], "Bec", now, true), c, now)
      .talk,
  ).toBe(true);
});

import { recoveredPause } from "./recovery";
test("a paid return from a meeting stays visible once and reduces the scenario gap", () => {
  const morning = call(1);
  const first: Call = {
    id: "meeting",
    rep: "Bec",
    lead: morning.lead,
    at: morning.at,
    secs: 1000,
    status: "completed",
    outcome: "",
    outbound: true,
    recorded: true,
  };
  const retry = { ...first, id: "won", at: first.at + 86400000, secs: 300 };
  const paid = retry.at + 225000;
  const lead: Lead = {
    id: first.lead,
    created: 0,
    assigned: "Bec",
    booked: paid,
    paid,
    due: null,
    bookedBy: "Bec",
    attendance: null,
    qualified: "unknown",
    source: null,
    status: "booked",
  };
  const success = story(lead, [first, retry], "Bec", paid + 600000, true);
  const pause = interruption({
    ...morning.script.read,
    decision: "Work meeting.",
  });
  const recovered = recoveredPause(success, first, pause);
  expect(recovered?.returned?.id).toBe("won");
  expect(recoveredPause(success, retry, pause)).toBeUndefined();
  expect(
    recoveredPause({ ...success, paid: false }, first, pause),
  ).toBeUndefined();
  const c = { ...morning, recovered, paid: true, won: true };
  const [d] = coachingDays([
    c,
    { ...c, id: "repeated" },
    call(2),
    call(3),
    call(4),
    ...Array.from({ length: 5 }, (_, i) => ({
      ...call(5 + i, "price"),
      label: i === 4 ? "Callback booked" : "No sale",
    })),
    call(10, "funding"),
    call(11, "fit"),
    call(12, "fit"),
  ]);
  expect(d.recovered.length).toBe(1);
  expect(d.pauses.length).toBe(3);
  expect(d.paid.length).toBe(1);
  expect(d.remaining).toBe(5);
  expect(d.practiceOnly).toBe(4);
  expect(d.scheduled).toBe(1);
  expect(d.stillOpen).toBe(4);
  expect(d.reality).toContain("1 short");
  expect(d.message).toContain("1 of 4 interrupted");
  expect(
    scenario(d.remaining, d.nQuestions, d.pauses.length, 3).fromInterruptions,
  ).toBe(2);
});

test("the coach replays an evidenced exchange even when the most common script miss was on another call", () => {
  const a = call(1, "price"),
    b = call(2, "comparing"),
    c = call(3, "price");
  a.script.read.practice.marks.reflect = 2;
  b.script.read.practice.stage = "Audiobook";
  c.script.read.practice.wording = true;
  const p = a.script.read.practice;
  p.question = "When you say your old look, what do you want back?";
  p.early = 1;
  p.observation =
    "He mentioned his old look. You moved to timing before asking what had changed.";
  const lines: Line[] = [
    {
      who: "caller",
      source: "channel",
      at: 50,
      text: "I was thinking about what it would be like to get back to my old look.",
    },
    { who: "rep", source: "channel", at: 54, text: "Yeah, okay, fair enough." },
    { who: "rep", source: "channel", at: 55, text: "Are you available today?" },
  ];
  const review = coachingRead(a.script.read, lines);
  a.script.read.practice = review.practice!;
  const [day] = coachingDays([a, b, c]);
  expect(day.example?.id).toBe("1");
  expect(day.insight).toBe(
    "You moved to timing before asking what had changed.",
  );
  expect(day.exchange).toEqual({
    caller: "…get back to my old look.",
    reply: lines[2].text,
    from: 50,
    to: 55,
    echoed: true,
  });
  expect(day.question).toBe(p.question);
  expect(day.decision).toBe(read.decision);
  expect(day.message).toContain(
    "you moved to timing before asking what had changed.",
  );
  expect(day.message).toContain(p.question);
  expect(day.message).not.toContain(lines[2].text);
  expect(day.message.split("• ").length).toBeLessThanOrEqual(4);
  expect(day.message).not.toContain("confirmed the caller’s goal");
  const [older] = coachingDays([c]);
  expect(older.insight).toContain("wording match");
  expect(older.question).toBeUndefined();
  expect(older.insight).not.toContain("0 of");
});
test("never quote a mixed speaker, an unsafe line, or a question from a later exchange", () => {
  const item = call(1, "price").script.read;
  item.practice.early = 1;
  const first: Line = {
    who: "caller",
    source: "channel",
    at: 1,
    text: "I want my old look.",
  };
  const next: Line = {
    who: "rep",
    source: "channel",
    at: 5,
    text: "Are you available today?",
  };
  const get = (lines: Line[], names: string[] = []) =>
    coachingRead(item, lines, names).practice?.exchange;
  expect(get([first, next])?.caller).toBe(first.text);
  expect(get([first, { ...next, source: "inferred" }])).toBeUndefined();
  expect(get([{ ...first, source: "inferred" }, next])).toBeUndefined();
  expect(get([first, next], ["Look"])).toBeUndefined();
  expect(
    get([first, { ...next, text: "Can I take your card details?" }]),
  ).toBeUndefined();
  expect(get([first, { ...next, text: "[private]" }, next])).toBeUndefined();
  expect(
    get([first, { ...next, text: "That is not quite right." }, next]),
  ).toBeUndefined();
  expect(get([first, { ...next, at: 72 }])).toBeUndefined();
  expect(get([first, { ...next, at: null }])).toBeUndefined();
  expect(get([{ ...first, text: "My name is Alice." }, next])).toBeUndefined();
});
test("a polite yes to the rep's suggestion does not become a caller motive or a clinic choice", () => {
  const item = call(1, "comparing").script.read;
  Object.assign(item.practice, {
    early: 2,
    stage: "Audiobook",
    question: "You mentioned photos. Which clinic feels right?",
  });
  const lines: Line[] = [
    { who: "rep", source: "inferred", at: null, text: "How would that feel?" },
    {
      who: "caller",
      source: "inferred",
      at: null,
      text: "Yeah, it'd be good.",
    },
    {
      who: "rep",
      source: "inferred",
      at: null,
      text: "Do you want to book a consult?",
    },
  ];
  const reviewed = coachingRead(item, lines);
  expect(reviewed.practice?.question).toContain("do differently");
  expect(reviewed.practice?.exchange).toBeUndefined();
  expect(reviewed.decision).toBe(item.decision);
  expect(item.practice.question).toContain("clinic");
});
test("a question about visible coverage is addressed at discovery before a later cost objection", () => {
  const item = call(1, "price").script.read;
  Object.assign(item.practice, {
    early: 1,
    observation: "They asked about thinning.",
    question: "What would make it worth the cost?",
  });
  const line: Line = {
    who: "caller",
    source: "channel",
    at: 45,
    text: "How much thinner?",
  };
  const reviewed = coachingRead(item, [line]);
  expect(reviewed.practice?.question).toContain("coverage");
  expect(reviewed.practice?.question).not.toContain("cost");
  expect(reviewed.say).toBe(item.say);
});

test("explain the consult when the caller wants to choose first and fears wasting time", () => {
  const item = call(3, "comparing").script.read;
  item.decision =
    "The caller wanted to choose a clinic before committing to a consult.";
  item.practice.early = 1;
  const lines: Line[] = [
    {
      who: "rep",
      source: "inferred",
      at: null,
      text: "Would you like to come in?",
    },
    {
      who: "caller",
      source: "inferred",
      at: null,
      text: "I don't want to waste your time.",
    },
    {
      who: "caller",
      source: "inferred",
      at: null,
      text: "I'll call when I've decided.",
    },
  ];
  const reviewed = coachingRead(item, lines);
  expect(reviewed.next).toContain("compare clinics");
  expect(reviewed.say).toContain("before you choose");
  expect(reviewed.decision).toBe(item.decision);
  expect(reviewed.practice?.early).toBe(1);
  expect(coachingRead({ ...item, focus: "Respect a no" }, lines).say).toBe(
    item.say,
  );
  expect(coachingRead(item, lines.slice(2)).say).toBe(item.say);
});
