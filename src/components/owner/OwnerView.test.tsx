import { afterAll, afterEach, beforeEach, expect, test, mock } from "bun:test";
import { Window } from "happy-dom";
import { act, type ComponentProps } from "react";
import type { OwnerReport } from "@/lib/owner-dashboard";
const dom = new Window({ url: "http://localhost" });
const env = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  Node: dom.Node,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  NodeFilter: dom.NodeFilter,
  CustomEvent: dom.CustomEvent,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
};
const previous = new Map(Object.keys(env).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
for (const [k, value] of Object.entries(env))
  Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
const { createRoot } = await import("react-dom/client");
const { OwnerView } = await import("./OwnerView");
const now = new Date("2026-12-21T03:00:00Z");
const projection = (wages: number) => ({
  decision: "regular" as const,
  history: null,
  days: [],
  adDaily: 0,
  ninaDays: 0,
  priorRate: null,
  weighted: { fees: 0, bookings: 0, inMonth: 0, ads: 0, wages, bonuses: 0 },
});
const report: OwnerReport = {
  today: "2026-12-21",
  activity: {
    shows: 8,
    missed: 2,
    bookings: 15,
    awaiting: 3,
    upcoming: 2,
    dailyShows: [8],
    dailyBookings: [15],
  },
  finance: {
    outlook: projection(145238),
    earned: [{ count: 8, cents: 80000 }],
    remaining: [{ count: 2, cents: 80000 }],
    firmRateShows: 0,
    listRateShows: 0,
    standardRateShows: 0,
    unpricedShows: 0,
    freeShows: 0,
    freeUpcoming: 0,
    wages: { wages: 50000, bonuses: 75000, missingHours: 0, missingBonuses: 0, unassignedCalls: 0 },
    ads: 180000,
  },
  sales: { leads: 45, called: 36, converted: 12 },
  marketing: {
    through: "2026-12-21",
    spend: 1800,
    booked: 15,
    resolved: 10,
    attended: 8,
    billable: 8,
    matched: 41,
    unmatched: 1,
    cost: 150,
    share: 150 / 800,
    roas: 6400 / 1800,
  },
  goals: { hair: {}, legal: {} },
  legalShows: [],
};
const legal = {
  ...report,
  finance: {
    ...report.finance,
    outlook: projection(190),
    earned: [{ count: 4, cents: 185000 }],
    remaining: [],
    ads: 0,
    wages: { ...report.finance.wages!, wages: 400, bonuses: 0 },
  },
  marketing: null,
  sales: null,
  activity: {
    ...report.activity,
    shows: 4,
    missed: 0,
    bookings: 0,
    upcoming: 0,
    awaiting: 0,
    dailyBookings: [0],
    dailyShows: [4],
  },
};
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  await dom.happyDOM.waitUntilComplete();
  host.remove();
});
afterAll(() => {
  dom.happyDOM.abort();
  for (const [k, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, k, descriptor);
    else Reflect.deleteProperty(globalThis, k);
  }
});
const props: ComponentProps<typeof OwnerView> = {
  now,
  hair: report,
  legal,
  fetching: false,
  updated: +now,
  errors: { hair: false, legal: false },
  refresh: () => {},
  saveGoal: async () => {},
};
async function render(changes: Partial<typeof props> = {}) {
  await act(async () => root.render(<OwnerView {...props} {...changes} />));
}
async function click(label: string) {
  const el = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  await act(async () => el.click());
}
test("shows both businesses, a weighted rate, explicit estimates and a compact annual goal", async () => {
  await render();
  expect(host.querySelector("h1")?.textContent).toContain("Good afternoon, Peter");
  expect([...host.querySelectorAll(".oh-headline strong")].map((el) => el.textContent)).toEqual([
    "12",
    "15",
    "85.7%",
  ]);
  expect(host.textContent).toContain("1 in 3");
  expect(host.textContent).toContain("Est. cost per show");
  expect(host.textContent).toContain("$10 under");
  expect(host.textContent).toContain("3.56×");
  expect(host.textContent).toContain("1,240");
  expect(host.textContent).not.toMatch(/last month|needs your attention|NaN|Infinity/i);
  expect(host.querySelectorAll(".oh-months button").length).toBe(12);
});
test("shows no blended total if one business fails and can retry", async () => {
  const refresh = mock(() => {});
  await render({ legal: undefined, errors: { hair: false, legal: true }, refresh });
  expect(host.querySelector(".oh-headline strong")?.textContent).toBe("—");
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Legal");
  await click("Refresh dashboard");
  expect(refresh).toHaveBeenCalledTimes(1);
});
test("checks sales inputs without leaving the dashboard", async () => {
  await render();
  await click("Hair Transplants sales breakdown");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("12 ÷ 36 = 33.3%");
  expect(dialog.textContent).toContain("2 upcoming · 3 unmarked");
  expect(dialog.querySelector("a")?.getAttribute("href")).toBe("/leaderboard?biz=hair");
});
test("shows spend allocation and full-spend return as separate calculations", async () => {
  await render();
  await click("Hair Transplants marketing breakdown");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("$1,800.00 ÷ 15 booked × 10 with results ÷ 8 shows = $150.00");
  expect(dialog.textContent).toContain("8 shows × $800 ÷ $1,800.00 = 3.56×");
  expect(dialog.querySelector("a")?.getAttribute("href")).toContain("from=2026-12-01&to=2026-12-21");
});
test("goal edits save the selected year and month only", async () => {
  const saveGoal = mock(async () => {});
  await render({ saveGoal });
  await act(async () => host.querySelector<HTMLButtonElement>(".oh-months button")!.click());
  const field = document.querySelector("input")!;
  expect(field.value).toBe("30");
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, "value")!.set!.call(field, "45");
    field.dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
  });
  await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  expect(saveGoal).toHaveBeenCalledWith("legal", "2027-01", 45);
  expect(document.querySelector("[role=dialog]")).toBeNull();
});

test("financial summary totals and target comparison stay separate", async () => {
  await render();
  expect([...host.querySelectorAll(".oh-sum > span:first-child")].map((el) => el.textContent)).toEqual([
    "Revenue",
    "Gross profit",
    "Forecasted revenue for December",
    "Forecasted gross profit",
  ]);
  expect(host.querySelector(".oh-summary")?.textContent).toContain("8 Hair · 4 Legal");
  expect([...host.querySelectorAll(".oh-sum strong")].map((el) => el.textContent)).toEqual([
    "$13,800",
    "$10,746",
    "$15,080",
    "$10,572",
  ]);
  await click("Revenue and gross profit breakdown");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("2 × $800 × 80% ≈ $1,280.00");
  expect(dialog.textContent).toContain("Forecast to 31 December");
  expect(dialog.textContent).toContain("3 unmarked");
  expect(dialog.textContent).toContain("$4,508.28");
  expect(dialog.textContent).toContain("$10,571.72");
  const target = dialog.querySelectorAll<HTMLButtonElement>('[role="group"] button')[1];
  expect(dialog.textContent).not.toContain("Est.");
  const currentFigures = () =>
    [...dialog.querySelectorAll("tbody tr")].slice(0, 6).map((row) => row.textContent);
  const before = currentFigures();
  await act(async () => target.click());
  expect(currentFigures()).toEqual(before);
  expect(dialog.textContent).toContain("2 × $800 × 75% ≈ $1,200.00");
  expect(dialog.textContent).toContain("$10,491.72");
  expect(host.querySelectorAll(".oh-sum strong")[2]?.textContent).toBe("$15,080");
});

test("no fabricated combined earnings if a source fails, missing payroll is visible", async () => {
  await render({ legal: undefined });
  expect(host.querySelector(".oh-sum strong")?.textContent).toBe("—");
  await render({
    hair: {
      ...report,
      finance: { ...report.finance, wages: { ...report.finance.wages!, missingHours: 0.4 } },
    },
  });
  expect(host.textContent).toContain("Partial costs");
  expect([...host.querySelectorAll(".oh-sum strong")].map((el) => el.textContent)).toEqual([
    "$13,800",
    "—",
    "$15,080",
    "—",
  ]);
  await click("Revenue and gross profit breakdown");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("0.4 h without a rate");
});

test("limits dashboard costs to ads and sales and has no cost editor", async () => {
  await render();
  await click("Revenue and gross profit breakdown");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Scott Logan is excluded");
  expect(dialog.textContent).not.toMatch(/Other direct costs|Edit other costs/);
  expect(dialog.querySelector("form")).toBeNull();
});

test("Bec's pause scenario keeps the confirmed and already scheduled figures intact", async () => {
  const base = projection(0);
  const outlook = {
    ...base,
    decision: "pending" as const,
    history: { days: 13, booked: 13, wins: 9 },
    weighted: { ...base.weighted, ads: 50000, fees: 80000, inMonth: 1, bookings: 3 },
    continue: { ...base.weighted, ads: 100000, fees: 160000, inMonth: 2, bookings: 6 },
    pause: { ...base.weighted, ads: 10000 },
  };
  await render({ hair: { ...report, finance: { ...report.finance, outlook } } });
  await click("Revenue and gross profit breakdown");
  const dialog = document.querySelector('[role="dialog"]')!;
  const choices = dialog.querySelectorAll<HTMLButtonElement>('[aria-label="Bec booking scenarios"] button');
  const actual = () => [...dialog.querySelectorAll("tbody tr")].slice(0, 7).map((t) => t.textContent);
  const start = actual();
  expect(dialog.textContent).toContain("$15,720.00");
  await act(async () => choices[1].click());
  expect(actual()).toEqual(start);
  expect(dialog.textContent).toContain("$16,360.00");
  await act(async () => choices[2].click());
  expect(actual()).toEqual(start);
  expect(dialog.textContent).toContain("$15,080.00");
  expect(dialog.textContent).toContain("$11,924.10");
  expect(host.querySelectorAll(".oh-sum strong")[2]?.textContent).toBe("$15,720");
});

const rates = {
  hair: { from: "2026-09-23", through: report.today, answers: 80, held: 68, won: 40 },
  legal: { from: "2026-09-23", through: report.today, answers: 35, held: 15, won: 6 },
};
test("the monthly overview comes first and the call rates sit in each business's sales section", async () => {
  await render({ rates });
  expect(host.querySelector(".oh-welcome + .oh-totals")).not.toBeNull();
  expect(host.querySelector("[aria-label='Private Sales Manager']")).toBeNull();
  expect(host.querySelectorAll(".oh-headline strong").length).toBe(3);
  const values = (biz: string) =>
    [...host.querySelectorAll(`[aria-label="${biz} sales breakdown"] .oh-call-rates .oh-metric`)].map(
      (el) => el.textContent,
    );
  expect(values("Hair Transplants")).toEqual([
    "Hold rate85%68 of 80 · Aim 85%",
    "Conversion58.8%40 of 68 · Aim 56%",
  ]);
  expect(values("Legal")).toEqual(["Hold rate42.9%15 of 35 · Aim 85%", "Conversion40%6 of 15 · Aim 56%"]);
  expect(host.querySelector(".oh-hair")?.textContent).toContain("1 in 3");
  await click("Legal sales breakdown");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("15 ÷ 35 = 42.9%");
  expect(dialog.textContent).toContain("6 ÷ 15 = 40%");
  expect(dialog.textContent).toMatch(/23 Sept? – 21 Dec 2026/);
});

test("missing, empty or stale call reports never replace monthly results or show made-up zeroes", async () => {
  await render({ ratesLoading: true });
  expect(host.querySelector(".oh-call-rates")?.textContent).toContain("Loading");
  await render({ rateError: true });
  expect(host.querySelector(".oh-call-rates")?.textContent).toContain("Rates unavailable");
  expect(host.querySelector(".oh-headline strong")?.textContent).toBe("12");
  await render({
    rates: {
      hair: { ...rates.hair, through: "2026-12-20" },
      legal: { ...rates.legal, answers: 0, held: 0, won: 0 },
    },
  });
  expect(host.querySelector(".oh-hair .oh-call-rates")?.textContent).toContain("68 of 80");
  expect([...host.querySelectorAll(".oh-legal .oh-call-rates strong")].map((el) => el.textContent)).toEqual([
    "—",
    "—",
  ]);
  await render({ rates, rateError: true });
  expect(host.querySelector(".oh-call-rates")?.textContent).toContain("Last saved");
  await render();
  expect(host.querySelector(".oh-call-rates")).toBeNull();
});

test("one date picker scopes both cards, keeps monthly results and links to the matching dates", async () => {
  const change = mock(() => {});
  const span = { from: "2026-11-01", through: "2026-11-30" };
  const row = {
    ...report,
    activity: { ...report.activity, shows: 1, missed: 3 },
    marketing: { ...report.marketing!, spend: 0, through: span.through, roas: null, cost: null, share: null },
  };
  await render({
    period: { choice: { label: "Last month" }, change, span, rows: { hair: row, legal: row } },
  });
  expect(host.querySelector(".oh-headline strong")?.textContent).toBe("12");
  expect(host.querySelectorAll(".oh-dates select")).toHaveLength(1);
  for (const c of host.querySelectorAll(".oh-business")) {
    expect(c.textContent).toContain("Show rate25%");
    expect(c.textContent).toContain("$0.00 spent");
  }
  const select = host.querySelector<HTMLSelectElement>(".oh-dates select")!;
  await act(async () => {
    select.value = "Custom dates";
    select.dispatchEvent(new dom.Event("change", { bubbles: true }) as unknown as Event);
  });
  expect(host.querySelectorAll('.oh-dates input[type="date"]')).toHaveLength(2);
  expect(change).not.toHaveBeenCalled();
  await act(async () => {
    host.querySelector<HTMLButtonElement>('.oh-dates button[type="submit"]')!.click();
  });
  expect(change).toHaveBeenCalledWith({ label: "Custom dates", dates: span });
  await click("Hair Transplants marketing breakdown");
  expect(document.querySelector('[role="dialog"] a')?.getAttribute("href")).toContain(
    "from=2026-11-01&to=2026-11-30",
  );
});
