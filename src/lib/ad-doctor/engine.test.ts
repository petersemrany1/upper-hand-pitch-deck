import { test, expect } from "bun:test";
import {
  afterAction,
  tally,
  compare,
  diagnose,
  interval,
  investigate,
  pairedName,
  type Feed,
  type Placement,
} from "./engine";
import {
  matcher,
  emptyEvent,
  partnerMoney,
  hairVisit,
  legalVisit,
  payloadId,
  mentions,
  sydneyAccount,
  outsidePartnerAds,
  spendThrough,
} from "./evidence";
import { validate } from "@/components/ad-doctor/render";
const today = "2026-12-17";
const ad = (key: string, name = key): Placement => ({
  key,
  id: key,
  campaign: "C",
  name,
  set: "A",
  city: "Sydney",
  live: true,
});
const lead = (key = "a", day = today) => ({
  ...emptyEvent("1", day + "T12:00:00+11:00", key, "Sydney"),
  labour: 4500,
  calls: [
    {
      id: "c",
      date: day,
      recorded: true,
      seconds: 300,
      reviewed: true,
      topics: ["Timing"],
    },
  ],
});
const spend = (key = "a", day = today, amount = 10000) => ({
  key,
  day,
  spend: amount,
  impressions: 1000,
});
const feed = (): Feed => ({
  business: "hair",
  today,
  ads: [ad("a"), ad("b")],
  start: "2026-03-01",
  end: today,
  gaps: [],
  warnings: [],
  delivery: [spend()],
  events: [lead()],
});
const offer = (
  status: string,
  receivedCents?: number,
  signature = "executed",
) => ({
  id: "1",
  revision: 1,
  proposal: "sent",
  signature,
  payments: [{ id: "x", status, receivedCents, amountCents: 1850000 }],
});
test("Mandate setup and processing do not mean payment", () => {
  for (const s of ["awaiting_payment", "processing", "failed"]) {
    const a = partnerMoney([offer(s)]);
    expect(a.paid).toBe(false);
    expect(a.amount).toBe(0);
  }
});
test("Signature and cleared funds are independent", () => {
  expect(partnerMoney([offer("paid", 1200000, "pending")])).toMatchObject({
    signed: false,
    paid: false,
    amount: 1200000,
  });
  expect(partnerMoney([offer("partially_paid", 55000)])).toMatchObject({
    paid: true,
    amount: 55000,
  });
  expect(partnerMoney([offer("partially_paid")]).amount).toBeNull();
});
test("Duplicate offer snapshots cannot double count cleared funds", () => {
  expect(partnerMoney([offer("paid"), offer("paid")]).amount).toBe(1850000);
  expect(partnerMoney([offer("paid"), offer("disputed")]).amount).toBeNull();
});
const clinic = (outcome: string | null, date = "2026-12-13") => ({
  id: date,
  clinic_id: "x",
  created_at: date,
  appointment_date: date,
  is_free_trial: false,
  outcome,
});

test("Hair no show and future visit earn zero. A later attendance counts once", () => {
  const missed = clinic("noshow");
  const p = hairVisit(lead(), [missed, clinic(null, today)], new Set());
  expect(p).toMatchObject({
    amount: 0,
    showed: false,
    pending: true,
    missedDates: ["2026-12-13"],
  });
  const a = hairVisit(lead(), [missed, clinic("show", today)], new Set());
  expect(a).toMatchObject({
    amount: 80000,
    showed: true,
    sale: false,
    missed: false,
    missedDates: ["2026-12-13"],
  });
  expect(hairVisit(lead(), [clinic("proceeded")], new Set()).amount).toBe(
    80000,
  );
});
test("Trials and free pack slots are not fee income", () => {
  expect(
    hairVisit(lead(), [{ ...clinic("show"), is_free_trial: true }], new Set())
      .amount,
  ).toBe(0);
  expect(
    hairVisit(lead(), [clinic("show")], new Set(["2026-12-13"])).amount,
  ).toBe(0);
  expect(hairVisit(lead(), [clinic("show")], new Set()).amount).toBe(80000);
  expect(
    hairVisit(lead(), [clinic("show"), clinic("show", today)], new Set())
      .amount,
  ).toBeNull();
});
const visit = {
  created_at: today,
  appointment_date: today,
  disqualified_at: null,
  status: "showed",
  outcome: "show",
  firm_id: "f",
  offer_pack_id: "p",
};
test("A later legal sale is quality evidence only", () => {
  const e = legalVisit(lead(), [visit]),
    s = legalVisit(lead(), [{ ...visit, outcome: "signed" }]);
  expect(s.sale).toBe(true);
  expect(e.sale).toBe(false);
  expect(e.amount).toBe(185000);
  expect(s.amount).toBe(e.amount);
  expect(legalVisit(lead(), [{ ...visit, offer_pack_id: null }]).amount).toBe(
    185000,
  );
  expect(
    legalVisit(lead(), [{ ...visit, status: "no_show", outcome: "noshow" }])
      .amount,
  ).toBe(0);
  expect(legalVisit(lead(), [{ ...visit, status: "cancelled" }]).amount).toBe(
    0,
  );
});
test("Contribution excludes repeat orders and missing costs are unknown", () => {
  expect(
    tally([spend()], [{ ...lead(), amount: 80000, renewal: 1500000 }])
      .contribution,
  ).toBe(80000 - 10000 - 4500);
  expect(
    tally([spend()], [{ ...lead(), labour: null }]).contribution,
  ).toBeNull();
});
test("No guessing from a reused name or a conflicting explicit ID", () => {
  const match = matcher([ad("1", "X"), ad("2", "X")]);
  expect(match({ name: "X", campaign: "C" })).toBe("");
  expect(match({ id: "3", name: "X", campaign: "C" })).toBe("");
  expect(match({ id: "2", name: "older name" })).toBe("2");
  expect(payloadId({ ad_id: Number.MAX_SAFE_INTEGER + 1 })).toBe("unsafe-id");
  expect(pairedName("One – Copy (2)")).toBe("one");
});
test("No show review uses prior calls, never later explanations as predictors", () => {
  const e = lead();
  e.missedDates = [today];
  e.calls.push({
    ...e.calls[0],
    id: "first",
    date: "2026-12-15",
    topics: ["Deposit"],
    seconds: 60,
  });
  expect(investigate(e)).toMatchObject({
    best: "first",
    prior: 1,
    after: 1,
    topics: ["Deposit"],
  });
  expect(mentions("I thought it was free")).toContain("Expectations");
});
test("Sparse records and open appointments cannot trigger a pause", () => {
  const a = tally([spend()], [lead()]);
  const b = tally([spend("b")], [{ ...lead(), showed: true }]);
  expect(interval(0, 1)[1]).toBeGreaterThan(0.7);
  expect(diagnose("hair", a, a, b, a, "", "auto", true).action).toBe("Monitor");
  expect(
    diagnose("hair", { ...a, pending: 2 }, a, b, a, "", "auto", true).action,
  ).toBe("Monitor");
});
test("Historical winner is found even outside selected date range", () => {
  const f = feed();
  f.ads[1].live = false;
  const old = "2026-04-03";
  f.delivery = [spend("a", today, 500000), spend("b", old, 150000)];
  f.events = Array.from({ length: 100 }, (_, n) => [
    { ...lead(), lead: "a" + n },
    {
      ...lead("b", old),
      lead: "b" + n,
      booked: true,
      showed: true,
      amount: 80000,
    },
  ]).flat();
  const report = compare(f, 30, "Sydney", "auto");
  expect(report.rows[0].move.action).toBe("Retest");
  expect(report.rows[1].life.shows).toBe(100);
  expect(report.totals.shows).toBe(0);
  f.gaps = [today];
  expect(compare(f, 30, "", "auto").rows[0].move.action).toBe("Check");
});
test("Creative identity remains distinct from a name match", () => {
  const f = feed();
  f.ads = [
    { ...ad("a"), video: "v" },
    { ...ad("b"), video: "v" },
    ad("c", "a - Copy"),
  ];
  const r = compare(f, 0, "", "auto").rows.find((x) => x.key === "a")!;
  expect(r.matches).toEqual(["b"]);
  expect(r.similar).toEqual(["c"]);
});
test("Compare equal complete days, omitting change day and today", () => {
  const f = feed();
  f.delivery = [
    spend("a", "2026-12-13"),
    spend("a", "2026-12-14", 999),
    spend("a", "2026-12-16", 5000),
    spend(),
  ];
  const r = afterAction(f, "a", "2026-12-14");
  expect(r?.days).toBe(2);
  expect(r?.before.spend).toBe(10000);
  expect(r?.after.spend).toBe(5000);
  expect(afterAction(f, "a", today)).toBeNull();
});
test("Clip boundaries must exist and stay inside the original", () => {
  expect(() => validate([{ url: "url", start: 4, end: 3 }], [5])).toThrow();
  expect(() => validate([{ url: "url", start: 0, end: 4 }], [3])).toThrow();
});

import { changes } from "./approval";
const a = {
  id: "1",
  account_id: "2",
  name: "A",
  effective_status: "ACTIVE" as const,
  adset: { id: "3", name: "S", daily_budget: "10000" },
  campaign: { id: "4", name: "C" },
};
const proposed = {
  business: "hair" as const,
  id: "1",
  decision: "pause" as const,
  expected: a,
  approved: true as const,
  inspectedAt: 100,
  cents: 0,
};
test("Live approval is for a single reviewed, fresh, unchanged target", () => {
  expect(changes(proposed, 101, a, 1)).toEqual({
    target: "1",
    field: "status",
    value: "PAUSED",
    check: "configured_status",
  });
  expect(() => changes(proposed, 101, { ...a, id: "5" }, 1)).toThrow();
  expect(() => changes(proposed, 130000, a, 1)).toThrow();
  expect(() =>
    changes({ ...proposed, approved: false } as never, 101, a, 1),
  ).toThrow();
});
test("Shared, campaign and unchanged budgets cannot be increased from a single ad", () => {
  const d = { ...proposed, decision: "increase" as const, cents: 12000 };
  expect(changes(d, 101, a, 1)).toMatchObject({
    target: "3",
    field: "daily_budget",
    value: "12000",
  });
  expect(() => changes({ ...d, cents: 10000 }, 101, a, 1)).toThrow();
  expect(() => changes(d, 101, a, 2)).toThrow();
  const shared = { ...a, campaign: { ...a.campaign, daily_budget: "30000" } };
  expect(() => changes({ ...d, expected: shared }, 101, shared, 1)).toThrow();
});

test("The marketing account uses the NSW alias for Sydney, other clocks stay blocked", () => {
  expect(sydneyAccount("Australia/NSW")).toBe(true);
  expect(sydneyAccount("Australia/Sydney")).toBe(true);
  expect(sydneyAccount("Australia/Brisbane")).toBe(false);
  expect(sydneyAccount(null)).toBe(false);
});
test("Verified zero-spend imports count as coverage, future dates and missing days do not", () => {
  expect(
    spendThrough(
      "2026-11-30",
      ["2026-12-18", "2026-12-17", "2026-12-19"],
      "2026-12-18",
    ),
  ).toBe("2026-12-18");
  expect(spendThrough("2026-11-30", [], "2026-12-18")).toBe("2026-11-30");
  expect(spendThrough(null, [], today)).toBeNull();
  const f = feed();
  f.gaps = ["2026-12-13"];
  expect(compare(f, 30, "", "auto").warnings).toContain(
    "1 unverified date(s), starting 2026-12-13.",
  );
});

import { authorisedVideo } from "./footage";
test("A denied video lookup can use the same verified video from the account", async () => {
  const paths: string[] = [];
  const result = await authorisedVideo("act_87", "11", async (path, q) => {
    paths.push(path);
    if (path === "11") throw Error("Direct lookup unavailable");
    if (!q.after)
      return {
        data: [{ id: "77", source: "https://x.fbcdn.net/other" }],
        paging: { next: "next", cursors: { after: "next" } },
      };
    return { data: [{ id: "11", source: "https://x.fbcdn.net/right" }] };
  });
  expect(paths).toEqual(["11", "act_87/advideos", "act_87/advideos"]);
  expect(result).toBe("https://x.fbcdn.net/right");
});
test("Ignore other videos, stop cyclic paging and reject unverified source URLs", async () => {
  let n = 0;
  await expect(
    authorisedVideo("act_87", "11", async () => {
      n++;
      return {
        id: "10",
        source: "https://x.fbcdn.net/different",
        data: [],
        paging: { next: "next", cursors: { after: "loop" } },
      };
    }),
  ).rejects.toThrow("Add videos");
  expect(n).toBe(3);
  for (const source of [
    "https://fbcdn.net.example.org/no",
    "https://x.fbcdn.net/x?access_token=blocked",
    "http://x.fbcdn.net/x",
  ]) {
    await expect(
      authorisedVideo("act_87", "11", async () => ({ id: "11", source })),
    ).rejects.toThrow("verified");
  }
});
test("Only explicit internal checks and non-ad referrals are removed from firm ad coverage", () => {
  expect(outsidePartnerAds("Referral (not Meta)")).toBe(true);
  expect(outsidePartnerAds("Bold internal WhatsApp test")).toBe(true);
  expect(outsidePartnerAds("Controlled booking follow-up test")).toBe(true);
  expect(outsidePartnerAds("Legal Test B")).toBe(false);
  expect(outsidePartnerAds("Paid")).toBe(false);
  const f = feed();
  f.events = [{ ...lead(""), signed: true, paid: true, amount: 1500000 }];
  const report = compare(f, 30, "", "auto");
  expect(report.unmatched.paid).toBe(1);
  expect(report.totals.paid).toBe(0);
  expect(report.totals.amount).toBe(0);
});

import {
  belongs,
  cashView,
  nextStep,
  readView,
  safeThumbnail,
} from "./workspace";

test("The URL preserves an ad, market and review group, including a long numeric Meta ID", () => {
  const location = {
    account: "hair",
    view: "review",
    market: "Sydney",
    range: 0,
    ad: "ad-120231041845480001",
    group: "uncalled",
    panel: "calls",
    origin: "overview",
  };
  expect(readView(location)).toMatchObject(location);
  const invalid = readView({
    account: "partners",
    view: "missed",
    market: "Sydney",
    range: -1,
    ad: 12,
    panel: "publish",
    group: "delete",
  });
  expect(invalid.view).toBe("overview");
  for (const field of [
    invalid.market,
    invalid.range,
    invalid.ad,
    invalid.panel,
    invalid.group,
  ])
    expect(field).toBeUndefined();
});

test("The action opens only the enquiries without linked calls", () => {
  const f = feed();
  f.events.push(
    ...["2", "3", "4"].map((id) => ({ ...lead(), lead: id, calls: [] })),
  );
  const [r] = compare(f, 30, "Sydney", "auto").rows,
    step = nextStep(r, false, today);
  expect(step).toMatchObject({
    panel: "calls",
    group: "uncalled",
    button: "Review enquiries",
  });
  expect(
    r.events.filter((e) => belongs(e, step.group!)).map((e) => e.lead),
  ).toEqual(["2", "3", "4"]);
});

test("Pending appointments use Sydney calendar dates to distinguish a missing result from a future booking", () => {
  for (const due of ["2026-12-16", "2026-12-17", "2026-12-19"]) {
    const f = feed();
    f.events = [{ ...lead(), booked: true, pending: true, due }];
    const [r] = compare(f, 7, "", "auto").rows,
      step = nextStep(r, false, today);
    expect(step).toMatchObject({
      panel: "calls",
      group: "pending",
      button: "Review bookings",
    });
    expect(step.title.includes("overdue")).toBe(due < today);
    if (due >= today) expect(step.why).toContain(due.slice(-2) + " Dec");
    expect(nextStep(r, true, today).button).toBe("Review applications");
  }
});

test("A later attendance preserves the earlier missed visit for review", () => {
  const recovered = {
    ...lead(),
    showed: true,
    missed: false,
    missedDates: ["2026-12-12"],
  };
  expect(belongs(recovered, "missed")).toBeTrue();
  expect(belongs(recovered, "attended")).toBeTrue();
  expect(tally([], [recovered]).misses).toBe(0);
});
test("After ad spend excludes staff costs and is withheld when a price or attribution is missing", () => {
  const s = tally([spend()], [{ ...lead(), amount: 80000, renewal: 1900000 }]);
  expect(cashView(s, false, false).value).toBe(80000 - 10000);
  expect(s.contribution).toBe(80000 - 10000 - 4500);
  expect(cashView(s, false, true).value).toBeNull();
  expect(cashView({ ...s, amount: null }, false, false).value).toBeNull();
  expect(cashView(s, true, false).value).toBe(1900000);
});

test("An invalid preview or a URL with credentials is never used as a thumbnail", () => {
  const src = "https://scontent.example.fbcdn.net/ad.jpg?xyz=1";
  expect(safeThumbnail(src)).toBe(src);
  for (const bad of [
    "http://fbcdn.net/x",
    "https://notfbcdn.net/x",
    src + "&ACCESS_TOKEN=a",
    "https://x@facebook.com/x",
    "javascript:alert(1)",
    undefined,
  ])
    expect(safeThumbnail(bad)).toBeUndefined();
});

test("A dormant ad with one no-show opens the call first and compares earlier enquiries separately", () => {
  const f = feed(),
    old = "2026-09-03";
  f.ads[0].live = false;
  f.delivery.push(spend("a", old));
  const missed = {
    ...lead("a", "2026-12-10"),
    booked: true,
    missed: true,
    missedDates: ["2026-12-11"],
  };
  f.events = [
    missed,
    ...Array.from({ length: 20 }, (_, n) => ({
      ...lead("a", old),
      lead: String(n + 2),
      booked: n < 4,
      showed: n < 4,
    })),
  ];
  const [r] = compare(f, 30, "", "auto").rows;
  expect(r.move.why).toContain("4 of 20");
  expect(nextStep(r, false, today)).toMatchObject({
    group: "missed",
    button: "Review calls",
    panel: "calls",
  });
  missed.calls[0].recorded = false;
  expect(nextStep(r, false, today).button).toBe("Review enquiry");
  missed.missed = false;
  expect(compare(f, 30, "", "auto").rows[0].move.title).toContain(
    "before restarting",
  );
});

test("Cost per show counts only confirmed appointments dated within the period, leaving all other columns intact", () => {
  const f = feed();
  f.delivery = [spend("a", today, 489556)];
  f.events = Array.from({ length: 24 }, (_, i) =>
    hairVisit(
      lead(),
      [
        clinic(
          i < 10 ? "show" : i < 15 ? "noshow" : null,
          i < 15 ? today : "2026-12-19",
        ),
      ],
      new Set(),
    ),
  );
  const x = compare(f, 30, "", "auto").rows.find((a) => a.id === "a")!.now;
  expect(x).toMatchObject({
    booked: 24,
    shows: 10,
    misses: 5,
    pending: 9,
    attended: 10,
    resolved: 15,
    future: 9,
    spend: 489556,
    cost: (489556 * 15) / (24 * 10),
    amount: 800000,
  });
  expect(tally(f.delivery, f.events.slice(0, 15), today, today).cost).toBe(
    489556 / 10,
  );
  expect(tally(f.delivery, f.events.slice(10), today, today).cost).toBeNull();
});
test("No event date, unmarked visits, future outcomes and rebooks are excluded from eligible attendance", () => {
  const no = clinic("noshow", "2026-12-16");
  const events = [
    hairVisit(lead(), [no, clinic(null, "2026-12-19")], new Set()),
    hairVisit(lead(), [clinic(null, today)], new Set()),
    hairVisit(lead(), [clinic("show", "2026-12-19")], new Set()),
    hairVisit(lead(), [no, clinic("show", today)], new Set()),
    hairVisit(lead(), [no], new Set()),
    legalVisit(lead(), [{ ...visit, appointment_date: null }]),
  ];
  expect(tally([spend()], events, today, today)).toMatchObject({
    future: 2,
    attended: 1,
    resolved: 1,
    cost: 10000 / 6,
  });
});
test("Legal costs exclude unmarked and future visits, including rebooked no-shows", () => {
  const missed = { ...visit, status: "no_show", outcome: "noshow" };
  const pending = { ...visit, status: "scheduled", outcome: null };
  const events = [
    legalVisit(lead(), [visit]),
    legalVisit(lead(), [missed]),
    legalVisit(lead(), [pending]),
    legalVisit(lead(), [
      missed,
      { ...pending, appointment_date: "2026-12-22", created_at: "2026-12-18" },
    ]),
  ];
  expect(tally([spend()], events, today, today)).toMatchObject({
    booked: 4,
    attended: 1,
    resolved: 2,
    future: 1,
    cost: 5000,
    amount: 185000,
  });
});
