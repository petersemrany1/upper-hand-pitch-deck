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
  marketing: null,
  sales: null,
  activity: { ...report.activity, shows: 4, missed: 0, bookings: 0, dailyBookings: [0], dailyShows: [4] },
};
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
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
