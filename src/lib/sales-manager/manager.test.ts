import { test, expect } from "bun:test";
import { classify, score, unpack } from "./audit.server";
import { buildReport } from "./insights.server";
import { checkEligibility, enrich } from "./process.server";
import { answerLocal, interpret, working } from "./conversation";
import {
  holdRate,
  conversion,
  type Data,
  type Lead,
  type Call,
  type Team,
} from "./model";
const now = Date.parse("2026-12-31T09:00:00Z"),
  day = 86400000;
const lead = (key: number, options: Partial<Lead> = {}): Lead => ({
  key,
  created: now - 45 * day,
  kind: "new",
  test: false,
  paid: null,
  booked: null,
  owner: null,
  status: "",
  due: null,
  name: "Mock",
  id: String(key),
  ...options,
});
const call = (key: number, more: Partial<Call> = {}): Call => ({
  id: "c" + key,
  key,
  lead: key,
  rep: "Nina",
  ts: now - 2 * day,
  seconds: 120,
  out: true,
  status: "completed",
  child: false,
  recorded: true,
  cue: "hello hi yeah good sure",
  intro: true,
  dialogue: true,
  machine: false,
  screen: false,
  stages: [],
  turns: [],
  outcome: "",
  ...more,
});
const board = (
  calls: Call[],
  leads: Lead[] = calls.map((c) => lead(c.lead)),
  biz: Team = "hair",
) => buildReport(score(biz, { leads, calls, warnings: [], queue: true }), now);
const sale = (id: number, ts = now - day) =>
  lead(id, { paid: ts, booked: ts, owner: "Nina" });

test("voicemail, uncertain handovers, short and exact two-minute answers", () => {
  const screen = call(1, {
    cue: "stay on the line hello hi",
    screen: true,
    seconds: 125,
  });
  expect(
    classify(
      call(4, {
        seconds: 350,
        cue: "voicemail please leave",
        machine: true,
        dialogue: false,
      }),
    ),
  ).toBe("machine");
  const data = board([
    screen,
    call(2, { seconds: 119 }),
    call(3),
    call(4, { cue: "voicemail", machine: true }),
    call(5, { status: "busy" }),
  ])[7];
  expect([data.answers, data.held, data.uncertain]).toEqual([3, 2, 1]);
  expect(holdRate(data)).toBe("66.7%");
  enrich(screen, "stay on the line", [
    { at: 0, who: "caller", source: "channel", text: "Stay on the line" },
    { at: 8, who: "caller", source: "channel", text: "Hello" },
  ]);
  expect(board([screen])[7].held).toBe(0);
  screen.humanStart = 5;
  expect(board([screen])[7].held).toBe(1);
});
test("multiple reps, short paid win, delayed deposit, post-payment call and duplicate", () => {
  const a = call(1, { rep: "Bec", ts: now - 8 * day });
  const b = call(2, { lead: 1, seconds: 23, ts: now - day - 10000 });
  const reports = board(
    [
      a,
      a,
      b,
      call(3, { lead: 1, ts: now - 10000 }),
      call(4, { ts: now - 8 * day }),
    ],
    [sale(1), sale(4)],
  );
  expect([
    reports[7].paid,
    reports[7].answers,
    reports[7].won,
    reports[7].held,
  ]).toEqual([2, 1, 1, 1]);
  expect([reports[30].answers, reports[30].won]).toEqual([3, 2]);
  expect(reports[30].reps.find((r) => r.rep === "Bec")?.won).toBe(0);
  expect(conversion(reports[30])).toBe("66.7%");
  expect(board([a], [lead(1, { test: true })])[30].answers).toBe(0);
});
test("reject partial packets, pause advice if the duration fallback dominates", () => {
  expect(() =>
    unpack(
      [{ biz: "legal", part: "totals", batch: 0, qty: 1, packet: "[1,0,0]" }],
      "legal",
      0,
      now,
    ),
  ).toThrow();
  const blind = board([
    call(1, { cue: "", intro: false, dialogue: false }),
    call(2, { seconds: 14, cue: "", intro: false, dialogue: false }),
  ])[7];
  expect(blind.answers).toBe(1);
  expect(blind.priority.key).toBe("data");
  expect(blind.priority.action).toBe("");
});
test("missed callbacks under recoverable, opt-outs, attempts, answered follow-ups and deposits", () => {
  const due = now - day;
  const l = lead(1, { due }),
    start = call(1),
    retry = call(2, { ts: due, lead: 1, status: "no-answer", seconds: 0 });
  expect(board([start], [l])[7].recover[0].reason).toBe("Missed callback");
  expect(board([start, retry], [l])[7].recover[0].attempted).toBe(true);
  expect(
    board([start, { ...retry, status: "completed", seconds: 45 }], [l])[7]
      .recover.length,
  ).toBe(0);
  for (const extra of [
    { noContact: true },
    { status: "did_not_qualify" },
    { due: now + day },
    { booked: now, paid: now },
  ])
    expect(board([start], [{ ...l, ...extra }])[7].recover).toHaveLength(0);
});
test("quality alerts need explicit evidence and remain business-specific", () => {
  const calc = (value: string) => ({
    version: 2,
    rows: [
      {
        category: "personal_savings",
        mode: "amount",
        value,
        debt: "0",
        equity: "",
        id: "fc9d626b-290e-44e7-bf7b-70b675868b34",
        label: "Savings",
      },
    ],
  });
  const a = sale(1),
    b = lead(2, { status: "did_not_qualify" }),
    c = lead(3);
  checkEligibility("hair", c, "Parenting only", calc("1000"));
  checkEligibility("legal", c, "Unclear", calc("1000"));
  expect(c.fit).toBeUndefined();
  checkEligibility("legal", a, "Parenting only", calc("49999"));
  checkEligibility("legal", b, "Parenting only", calc("50000"));
  expect(
    board([call(1), call(2)], [a, b], "legal")[30].alerts.map((a) => a.serious),
  ).toEqual([true, false]);
});
test("one paired clip needs three different paid enquiries with the same issue, speaker and stage", () => {
  const calls = [1, 2, 3, 4, 5, 6].map((i) =>
    call(i, {
      obstacle: "Timing",
      safeAudio: true,
      stages: ["commitment"],
      turns: [{ at: 3, end: 7, who: "rep", stage: "commitment" }],
    }),
  );
  const leads = [sale(1), sale(2), sale(3), lead(4), lead(5), lead(6)];
  expect(board(calls, leads)[7].priority.match?.count).toBe(3);
  calls[0].safeAudio = false;
  expect(board(calls, leads)[7].priority.match).toBeUndefined();
});
test("learning needs a second cohort. A correction carries to its own business only", () => {
  const data: Data = { calls: [], leads: [], queue: true, warnings: [] };
  for (let i = 0; i < 30; i++) {
    const ts = now - (40 - i) * day,
      won = i % 2 === 0;
    data.calls.push(call(i, { ts, stages: [won ? "depth" : "consult"] }));
    data.leads.push(won ? sale(i, ts + 1000) : lead(i));
  }
  const h = score("hair", data);
  const c = buildReport(h, now)[90];
  expect(c.priority.key).toBe("depth");
  const m = interpret(c, "no because the real issue is the opening", now);
  expect(buildReport(h, now, [m])[90].priority.key).toBe("opening");
  expect(buildReport({ ...h, biz: "legal" }, now, [m])[90].priority.key).toBe(
    "depth",
  );
  for (const r of h.rows.slice(20)) r.stages = ["consult"];
  expect(buildReport(h, now)[90].priority.key).toBe("conversion");
});
test("ordinary questions, one-off exceptions and objections are not new rules", () => {
  const c = board([call(1)])[7];
  for (const text of [
    "What about the opening?",
    "no because this lead had a callback",
    "don't focus on discovery",
    "no because discovery was fine",
  ])
    expect(interpret(c, text, now).target).toBeNull();
  expect(interpret(c, "no because she didn't dig deeper", now).target).toBe(
    "depth",
  );
  const m = interpret(c, "why", now);
  expect(answerLocal(c, "why", [], m, true)).toContain(c.priority.support);
  expect(working(c).hold).toBe("1 ÷ 1 = 100%");
});

test("an audio timestamp alone cannot establish who said it", () => {
  const c = call(1);
  enrich(
    c,
    "[12.3-15.4] Speaker A: Tell me more about that.\n[200-203] Speaker B: Where are you at with that?",
  );
  expect(c.anchors?.depth).toBe(12.3);
  expect(c.anchors?.commitment).toBeUndefined();
  expect(c.turns).toEqual([]);
});
test("weekly results exclude the current partial week", () => {
  const c = board([
    call(1, { ts: now - day }),
    call(2, { ts: now - 7 * day }),
    call(3, { ts: now - 14 * day }),
  ])[30];
  expect(c.weeks?.map((w) => [w.through, w.answers])).toEqual([
    ["2026-12-27", 1],
    ["2026-12-20", 1],
  ]);
});

for (const biz of ["hair", "legal"] as const) {
  test(
    biz +
      " · one process record per enquiry, conversion per conversation, show outcomes separate",
    () => {
      const one = call(1, { ts: now - 3 * day }),
        two = call(2, { lead: 1 }),
        other = call(3);
      for (const c of [one, two, other])
        enrich(c, "Tell me more. I'm at work.");
      const r = board(
        [one, two, other],
        [{ ...sale(1), show: "attended" }, lead(3)],
        biz,
      )[30];
      expect(r.paid).toBe(1);
      expect(r.held).toBe(3);
      expect(r.won).toBe(1);
      expect(r.process?.find((x) => x.stage === "depth")).toEqual({
        stage: "depth",
        observed: 2,
        reviewed: 2,
      });
      expect(r.show).toEqual({ resolved: 1, attended: 1 });
      expect(r.reasons?.map((x) => [x.label, x.count])).toEqual([
        ["Timing", 1],
      ]);
      expect(r.reps[0].skills).toEqual([]);
    },
  );
  test(
    biz +
      " · follow-up begins only after coaching, counts a corrected review once",
    () => {
      const calls = [1, 2, 3, 4, 5].map((k) =>
        call(k, {
          ts: now - (6 - k) * day,
          repId: "r",
          stages: ["depth"],
          readable: true,
        }),
      );
      const h = score(biz, {
        leads: [lead(1), lead(2), lead(3), lead(4), sale(5, now - 9999)],
        calls,
        queue: true,
        warnings: [],
      });
      expect(buildReport(h, now)[30].reps[0].checkpoint).toBeUndefined();
      const base = { skill: "Discovery", repId: "r", at: now - 10 };
      h.reviews = [
        { ...base, action: "coached", callId: "c1", at: now - 3.5 * day },
        { ...base, action: "missed", callId: "c1" },
        { ...base, action: "applied", callId: "c3", repId: "other" },
        { ...base, action: "no_opportunity", callId: "c3" },
        { ...base, action: "missed", callId: "c4" },
        { ...base, action: "missed", callId: "c5" },
      ];
      const result = buildReport(h, now)[30];
      expect(result.reps[0].checkpoint).toMatchObject({
        verified: 2,
        missed: 2,
        repeated: true,
        observed: 3,
        after: { won: 1, held: 3 },
        before: { held: 2 },
      });
      expect(result.alerts.some((a) => a.title.includes("coaching"))).toBe(
        true,
      );
      h.reviews.push({ ...base, action: "applied", callId: "c5", at: now - 2 });
      expect(buildReport(h, now)[30].reps[0].checkpoint).toMatchObject({
        verified: 2,
        missed: 1,
        applied: 1,
        repeated: false,
      });
    },
  );
  test(
    biz + " · private exception alerts, safe recovery and overdue callbacks",
    () => {
      const a = { ...sale(1), status: "did_not_qualify" },
        b = lead(2, { status: "did_not_qualify" }),
        d = lead(3, { due: now - day }),
        e = lead(4, { due: now - day });
      const x = call(3);
      enrich(x, "Please stop calling me");
      const c = board(
        [call(1), call(2, { stages: ["commitment", "booking"] }), x, call(4)],
        [a, b, d, e],
        biz,
      )[7];
      expect(c.alerts.map((x) => x.serious)).toEqual([true, false]);
      expect(c.recover.map((x) => x.caseId)).toEqual(["4"]);
      expect(c.recover[0].reason).toBe("Missed callback");
      expect(c.paid).toBe(1);
    },
  );
  test(
    biz +
      " · compare paid calls only across distinct leads and stop on insufficient evidence",
    () => {
      const data: Data = { calls: [], leads: [], queue: true, warnings: [] };
      for (let i = 1; i <= 30; i++) {
        const ts = now - (45 - i) * day,
          paid = i % 2 === 0;
        const c = call(i, { ts, rep: paid ? "Nina" : "Bec" });
        enrich(
          c,
          paid
            ? "[30.0–35.0] Speaker Unknown: Tell me more. I'm at work."
            : "[40.0–44.0] Speaker Unknown: How can I help? I'm at work.",
        );
        data.calls.push(c);
        data.leads.push(paid ? sale(i, ts + 5000) : lead(i));
      }
      const h = score(biz, data),
        c = buildReport(h, now)[90];
      expect(c.study?.stage).toBe("depth");
      expect(c.study?.hit).toBe(5);
      const question = "Why is Nina converting better than Bec?";
      const reply = answerLocal(
        c,
        question,
        [],
        interpret(c, question, now),
        false,
      )!;
      expect(reply).toContain("Nina");
      expect(reply).toContain("Bec");
      expect(reply).toContain("Deeper discovery");
      const revision = interpret(
        c,
        "No because I want to check the opening",
        now,
      );
      expect(buildReport(h, now, [revision])[90].priority.key).toBe("opening");
      expect(buildReport(h, now, [revision])[90].won).toBe(c.won);
      expect(buildReport(h, now, [revision])[90].held).toBe(c.held);
      for (const r of h.rows.slice(-10)) r.stages = ["opening"];
      expect(buildReport(h, now)[90].study).toBeUndefined();
    },
  );
}

for (const biz of ["hair", "legal"] as const) {
  test(
    biz + " · flag a sustained drop and keep an isolated quiet week neutral",
    () => {
      const calls: Call[] = [],
        people: Lead[] = [];
      for (let w = 0; w < 3; w++) {
        for (let i = 0; i < 12; i++) {
          const k = w * 12 + i + 1,
            ts = now - (w * 7 + 2) * day + i * 100000;
          calls.push(call(k, { ts, readable: true }));
          people.push(i < 2 + w * 3 ? sale(k, ts + 5000) : lead(k));
        }
      }
      const totals = board(calls, people, biz)[30];
      expect(totals.alerts.some((a) => a.title.includes("two weeks"))).toBe(
        true,
      );
      expect(totals.alerts.some((a) => a.title.includes("Nina"))).toBe(true);
      const quiet = board(calls.slice(12), people.slice(12), biz)[7];
      expect(quiet.alerts.some((a) => a.title.includes("two weeks"))).toBe(
        false,
      );
      expect(quiet.priority.key).toBe("quiet");
    },
  );
  test(
    biz +
      " · no transcript coverage pauses coaching, with the rates still available",
    () => {
      const sample = board(
        [1, 2, 3].map((i) => call(i, { readable: false })),
        [sale(1), lead(2), lead(3)],
        biz,
      )[7];
      expect(sample.priority.key).toBe("data");
      expect(sample.priority.action).toBe("");
      expect(holdRate(sample)).toBe("100%");
      expect(conversion(sample)).toBe("33.3%");
    },
  );
}

import { checkReport } from "./checks.server";
for (const biz of ["hair", "legal"] as const)
  test(biz + " · live diagnostics run without changing the report", () => {
    const sample = board([call(1)], [lead(1)], biz)[90],
      before = JSON.stringify(sample);
    expect(checkReport(sample)).toContain(
      "8/8 passed. Other accounts excluded",
    );
    expect(JSON.stringify(sample)).toBe(before);
  });

for (const biz of ["hair", "legal"] as const)
  test(
    biz +
      " · keep exclusions and connection warnings inside their reporting period",
    () => {
      const reports = board(
        [
          call(1, { ts: now - 45 * day, status: "unknown" }),
          call(2, { ts: now - 95 * day, status: "unknown" }),
        ],
        [
          lead(1, { paid: now - 45 * day, blocked: true }),
          lead(2, { paid: now - 95 * day, blocked: true }),
        ],
        biz,
      );
      expect(reports[30].warnings).toEqual([]);
      expect(reports[90].warnings).toEqual([
        "One deposit is excluded because it has no unique booking match.",
        "One call had no verifiable connection or final status.",
      ]);
      expect(reports[90].paid).toBe(0);
    },
  );

import { namedReps } from "./conversation";
for (const biz of ["hair", "legal"] as const)
  test(
    biz +
      " · coaching follows the caller’s answer without assuming the owner is the rep",
    () => {
      const c = board(
        [call(1), call(2, { rep: "Peter" })],
        [sale(1), lead(2)],
        biz,
      )[30];
      const question =
        "Suggest one short question I could ask a caller to dig deeper in discovery.";
      expect(namedReps(c, question)).toEqual([]);
      expect(namedReps(c, "How did Peter do?").map((r) => r.rep)).toEqual([
        "Peter",
      ]);
      for (const q of [
        question,
        "What can Nina ask in discovery?",
        "Give me an example discovery question",
      ]) {
        const reply = answerLocal(c, q, [], interpret(c, q, now), false);
        expect(reply).toContain(biz === "hair" ? "notice" : "hardest");
        expect(reply).not.toMatch(/no paid|Peter|booking rate/i);
      }
      const correction = "No because she should have gone deeper in discovery";
      expect(interpret(c, correction, now).target).toBe("depth");
    },
  );
for (const biz of ["hair", "legal"] as const)
  test(
    biz +
      " calendar view uses exact handover first and displays one rate per metric",
    () => {
      const calls = [
        call(1, {
          screen: true,
          cue: "stay on the line hello hi",
          seconds: 120,
        }),
        call(2, {
          screen: true,
          cue: "stay on the line hello hi",
          seconds: 125,
          humanStart: 8,
        }),
        call(3),
        call(4, { ts: now - 20 * day }),
        call(5, {
          machine: true,
          cue: "voicemail please leave",
          dialogue: false,
          seconds: 180,
        }),
      ];
      const leads = [lead(1), lead(2), sale(3), lead(4), lead(5)];
      const h = score(biz, { leads, calls, warnings: [], queue: true });
      const card = buildReport(h, now, [], 5)[5];
      expect(card.from).toBe("2026-12-27");
      expect([card.answers, card.held, card.uncertain, card.won]).toEqual([
        3, 2, 1, 1,
      ]);
      expect(holdRate(card)).toBe("66.7%");
      expect(conversion(card)).toBe("50%");
    },
  );

test("saved calendar views match the selected calls and exclude payments after the end date", async () => {
  const { prepareCalendar } = await import("./calendar.server");
  const { spanKey, selectedDates } = await import("./period");
  const anchor = Date.parse("2027-01-02T04:00:00Z");
  const a = Date.parse("2026-12-24T00:00:00Z");
  const source = {
    leads: [sale(1, a + day), sale(2, a + 5 * day), sale(3, anchor - day)],
    calls: [
      call(1, { ts: a }),
      call(2, { ts: a, seconds: 30 }),
      call(3, { ts: anchor - day - 2000, seconds: 40 }),
    ],
    queue: true,
    warnings: [],
  };
  const calendar: NonNullable<import("./model").Board["calendar"]> = {
    hair: {},
    legal: {},
  };
  for (const b of ["hair", "legal"] as const) {
    const history = score(b, source);
    prepareCalendar(source, history, anchor, anchor - 120 * day, [], calendar);
    const pick = (choice: import("./period").Choice) =>
      calendar[b][spanKey(selectedDates(choice, "2027-01-02"))];
    expect(pick("Last week")).toMatchObject({
      paid: 1,
      held: 1,
      answers: 2,
      from: "2026-12-21",
      through: "2026-12-27",
    });
    expect(pick("Last month")).toMatchObject({
      paid: 2,
      from: "2026-12-01",
      through: "2026-12-31",
    });
    expect(pick("This week")).toMatchObject({
      paid: 2,
      held: 1,
      from: "2026-12-28",
      through: "2027-01-02",
    });
    expect(pick("This year")).toMatchObject({
      paid: 1,
      won: 1,
      held: 1,
      answers: 1,
    });
    expect(pick("Last year")).toBeUndefined();
  }
});

for (const biz of ["hair", "legal"] as const)
  test(
    biz +
      " compares each rep’s own distinct, mature enquiries, even with multiple calls",
    () => {
      const calls: Call[] = [],
        leads: Lead[] = [];
      for (const rep of ["Nina", "Bec"]) {
        for (let i = 0; i < 30; i++) {
          const n = (rep === "Nina" ? 1 : 101) + i,
            ts = now - (50 - i) * day,
            win = i % 2 === 0;
          const a = call(n, { rep, ts });
          const signal = rep === "Nina" ? "Tell me more." : "Picture yourself.";
          const issue = rep === "Nina" ? "Too expensive." : "I’m in a meeting.";
          enrich(
            a,
            "[3.0–7.0] Speaker Unknown: " +
              (win ? signal : "How can I help?") +
              " " +
              issue,
          );
          calls.push(a);
          leads.push(win ? { ...sale(n, ts + 10000), owner: rep } : lead(n));
          if (!win) calls.push({ ...a, id: "retry-" + n, ts: ts + 200000 });
        }
      }
      const example = call(700, { ts: now - 8 * day });
      enrich(
        example,
        "[3.0–7.0] Speaker Unknown: Too expensive. Tell me more.",
      );
      // A handover, a recent lead, an appointment awaiting payment, a pending
      // callback and a partial transcript must not count as five more losses.
      calls.push(example, {
        ...example,
        id: "handover",
        rep: "Bec",
        ts: example.ts + 240000,
      });
      leads.push(lead(700));
      for (let n = 701; n <= 704; n++) {
        calls.push({
          ...example,
          id: "case" + n,
          lead: n,
          key: n,
          ts: n === 701 ? now - day : example.ts,
          readable: n !== 704,
        });
        leads.push(
          lead(n, {
            booked: n === 702 ? now - day : null,
            due: n === 703 ? now + day : null,
          }),
        );
      }
      const c = board(calls, leads, biz)[90];
      const nina = c.reps.find((x) => x.rep === "Nina")!,
        bec = c.reps.find((x) => x.rep === "Bec")!;
      expect(nina.review).toMatchObject({
        stage: "depth",
        booked: 15,
        unbooked: 15,
      });
      expect(bec.review).toMatchObject({
        stage: "future",
        booked: 15,
        unbooked: 15,
      });
      expect(nina.review?.working).toContain("15 of 15 booked");
      expect(nina.review?.gap).toContain("Cost");
      expect(nina.review?.next).toContain("cost");
      expect(bec.review?.gap).toContain("busy");
      expect(bec.review?.gap).not.toContain("Cost");
      expect(nina.held).toBe(50);
      expect(conversion(nina)).toBe("30%");
      const q = "What's working and what's not?";
      const answer = answerLocal(c, q, [], interpret(c, q, now), false, "Bec");
      expect(answer).toContain(bec.review!.working);
      expect(answer).not.toContain(nina.review!.working);
      expect(board(calls, leads, biz)[7].reps[0].review?.stage).toBeUndefined();
    },
  );

test("a numbered first name matches only the rep verified by the call review account ID", async () => {
  const { linkReviewNames } = await import("./audit.server");
  const ts = now - day;
  const make = () => ({
    leads: [{ ...sale(1, ts), owner: "Peter #1" }, lead(2)],
    calls: [
      call(1, { rep: "Peter #1", repId: "real", ts: ts - 8000 }),
      call(2, { rep: "Peter #2", repId: "other" }),
    ],
    queue: true,
    warnings: [],
  });
  const source = make();
  const before = buildReport(score("legal", source), now)[90];
  await linkReviewNames(source, "legal", async (b, name) => {
    expect([b, name]).toEqual(["legal", "Peter"]);
    return "real";
  });
  const after = buildReport(score("legal", source), now)[90];
  expect([after.held, after.paid, after.won]).toEqual([
    before.held,
    before.paid,
    before.won,
  ]);
  expect(after.reps.map((r) => [r.rep, r.paid])).toEqual([
    ["Peter", 1],
    ["Peter #2", 0],
  ]);
  const unknown = make();
  await linkReviewNames(unknown, "legal", async () => "different");
  expect(unknown).toEqual(make());
  const collision = make();
  collision.calls[1].rep = "Peter #1";
  await linkReviewNames(collision, "legal", async () => "real");
  expect(collision.leads[0].owner).toBe("Peter #1");
});
