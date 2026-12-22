import { expect, test } from "bun:test";
import { story, overview, type Call, type Lead, type Rep } from "./evidence";
import { disposition, callSignals } from "./signals";
import { summarise, type Entry } from "./summary";
import { reportingWindow, type Report } from "./review.server";

const call: Call = {
  id: "first",
  lead: "enquiry",
  rep: "Bec",
  at: 1000,
  secs: 158,
  recorded: true,
  outbound: true,
  outcome: "connected",
  status: "completed",
};
const lead: Lead = {
  id: "enquiry",
  created: 0,
  status: "had_convo_chase_up",
  paid: null,
  due: null,
  assigned: "Bec",
  booked: null,
  bookedBy: null,
  attendance: null,
  qualified: "unknown",
  source: null,
};
const now = 2000000;
const state = (changes: Partial<Lead>, calls = [call]) =>
  disposition(story({ ...lead, ...changes }, calls, "Bec", now), call, now);
const entry = (props: Partial<Entry> = {}): Entry => ({
  script: undefined,
  ...state({}),
  ...call,
  name: "Customer",
  rep: "Bec",
  qualified: "unknown",
  due: null,
  follow: false,
  saved: null,
  paid: false,
  booked: false,
  won: false,
  attended: false,
  later: false,
  attributed: false,
  evidence: "Transcript",
  assessment: undefined,
  example: undefined,
  age: null,
  signals: [],
  ...props,
});
const report = (rep: Rep, queue: Entry[]): Report => ({
  rep,
  queue,
  stats: overview([], "paid"),
  ads: [],
  enabled: false,
  end: now,
  asOf: now,
  from: "",
  notesReady: false,
  focus: null,
  progress: null,
});
test("a 13-call day across 12 enquiries retains every review, even closed and pending", () => {
  const calls = Array.from({ length: 13 }, (_, i) =>
    entry({
      id: String(i),
      lead: String(i % 12),
      label: i === 2 ? "Not interested" : i === 1 ? "Callback booked" : "Open",
    }),
  );
  const s = summarise([report("Bec", calls)], "Team");
  expect(s.views["No sale"]).toHaveLength(13);
  expect(s.rate).toEqual({ n: 0, d: 12, value: 0 });
  expect(s.without).toBe(12);
  expect(s.scheduled).toBe(1);
  expect(s.repeats.get("0")).toBe(2);
});
test("only a deposit plus a booking is a sale, credit stays with the booker", () => {
  const a = entry({ booked: true, paid: true, later: true, won: false });
  const b = entry({
    id: "second",
    rep: "Nina",
    booked: true,
    paid: true,
    later: true,
    won: true,
    attributed: true,
  });
  const reports = [
    report("Bec", [a, entry({ id: "unpaid", lead: "b", booked: true })]),
    report("Nina", [b]),
  ];
  const team = summarise(reports, "Team");
  expect(team.rate).toEqual({ n: 1, d: 2, value: 0.5 });
  expect(team.later).toBe(1);
  expect(team.booked).toBe(2);
  expect(team.views["No sale"].map((c) => c.id)).toEqual(["unpaid"]);
  expect(summarise(reports, "Bec").other).toBe(1);
  expect(summarise(reports, "Bec").paid).toBe(0);
  expect(summarise(reports, "Nina").paid).toBe(1);
  expect(summarise(reports, "Peter").rate.value).toBeNull();
});
test("a closed lead or a teammate's later dial cannot become an overdue callback", () => {
  expect(state({ due: now - 1 }).label).toBe("Callback overdue");
  expect(state({ due: now + 1 }).label).toBe("Callback booked");
  expect(state({ due: now - 1, status: "do_not_call" }).label).toBe(
    "Do not call",
  );
  expect(state({ due: now - 1, status: "had_convo_no_sale" }).label).toBe(
    "No sale",
  );
  expect(
    state({ due: now - 200 }, [
      call,
      {
        ...call,
        rep: "Nina",
        id: "later",
        at: now - 100,
        status: "no-answer",
        secs: 0,
      },
    ]).label,
  ).toBe("Follow-up logged");
  expect(state({ booked: now - 15 }).label).toBe("Booked · unpaid");
  expect(state({ paid: now - 15 }).label).toBe("Deposit only");
});
test("only literal, short phrases are quoted, using valid timestamps only", () => {
  const text =
    "[102.2–105.0] Speaker 2: Sorry, I can’t afford that at the moment.";
  const [result] = callSignals(
    text,
    { no_sale_reasons: ["needs more research"] },
    120,
  );
  expect(result).toMatchObject({
    label: "Price",
    quote: "I can’t afford that",
    start: 102.2,
    end: 105,
  });
  expect(callSignals(text, null, 100)[0].start).toBeNull();
  expect(
    callSignals("The price was fair and yes, I can afford it.", null, 120),
  ).toHaveLength(0);
  expect(
    callSignals("Card number. I can't afford that.", null, 180),
  ).toHaveLength(0);
  expect(callSignals("I thought it was free.", null, 120)[0].label).toBe(
    "Deposit",
  );
  expect(
    callSignals("I need to check with my partner.", null, 120)[0].label,
  ).toBe("Another decision maker");
});
test("Hair and Legal AI tags never turn into quotes or leak arbitrary text", () => {
  const hair = callSignals(
    "",
    { no_sale_reasons: ["price too high", "555 555 private"] },
    300,
  );
  const legal = callSignals(
    "",
    { structured: { no_sale_reasons: ["worried about cost"] } },
    300,
  );
  expect(legal[0]).toMatchObject({
    label: "Price",
    suggested: "worried about cost",
    quote: null,
  });
  expect(hair[0]).toMatchObject({ label: "Price", quote: null, start: null });
  expect(JSON.stringify(hair)).not.toContain("555");
  expect(callSignals("", {}, 300)).toEqual([]);
});
test("Sydney days have an exclusive end even at the daylight saving change", () => {
  expect(
    reportingWindow(
      { days: 1, yesterday: true },
      new Date("2026-12-21T23:15:00Z"),
    ),
  ).toEqual({
    from: "2026-12-20T13:00:00.000Z",
    end: Date.parse("2026-12-21T13:00:00Z"),
  });
  const when = new Date("2026-10-06T00:00:00Z");
  const { from, end } = reportingWindow({ day: "2026-10-04", days: 1 }, when);
  expect(end - Date.parse(from)).toBe(23 * 3600000);
  expect(() => reportingWindow({ day: "2026-10-07", days: 1 }, when)).toThrow();
  expect(() => reportingWindow({ day: "2026-07-01", days: 1 }, when)).toThrow();
});
