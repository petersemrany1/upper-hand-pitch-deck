import { afterAll, expect, mock, test } from "bun:test";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import { addDays } from "@/legal/lib/reporting-period";
import { cityPeriods } from "@/lib/city-periods";
import { Window } from "happy-dom";
import { act, useState } from "react";
import { OWNER } from "@/lib/sales-director/evidence";
import type { Feed } from "@/lib/ad-doctor/engine";
import type { View } from "@/lib/ad-doctor/workspace";
import { emptyEvent } from "@/lib/ad-doctor/evidence";
const browser = new Window({ url: "http://localhost" });
const env = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element,
  HTMLInputElement: browser.HTMLInputElement,
  Node: browser.Node,
  NodeFilter: browser.NodeFilter,
  Event: browser.Event,
  CustomEvent: browser.CustomEvent,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
};
const prev = new Map(
  Object.keys(env).map((k) => [
    k,
    Object.getOwnPropertyDescriptor(globalThis, k),
  ]),
);
for (const [k, v] of Object.entries(env))
  Object.defineProperty(globalThis, k, {
    configurable: true,
    writable: true,
    value: v,
  });
const today = "2026-12-20";
let media = 0,
  history = 0,
  watch = 0,
  noShows = 0,
  loads = 0;
const report = async ({ data }: { data: { business: string } }) => {
  loads++;
  return {
    today,
    business: data.business,
    start: today,
    end: today,
    gaps: [],
    warnings: [],
    ads: [
      {
        key: "1",
        id: "1",
        name: "Sample ad",
        city: "Townsville",
        campaign: "Ad",
        set: "S",
      },
    ],
    delivery: [{ day: today, key: "1", spend: 34000, impressions: 200 }],
    events: [emptyEvent("1", today + "T10:00:00+11:00", "1", "Townsville")],
    appointments: [],
  };
};
mock.module("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));
const unused = async () => {
  throw new Error("Unexpected action");
};
mock.module("@/lib/ad-doctor/doctor.functions", () => ({
  getLeaderboard: report,
  getBoardAssets: async () => {
    media++;
    return [];
  },
  getDoctorFeed: async () => {
    history++;
    return unused();
  },
  getWatchStats: async () => {
    watch++;
    return { today, values: [] };
  },
  getMissedVisits: async () => {
    noShows++;
    return [];
  },
  reviewMissedVisits: unused,
  reviewDoctorCall: unused,
  inspectAd: unused,
  approveAd: unused,
  askDoctor: unused,
  getAdPreview: unused,
  getCovers: unused,
}));
const cityRequests: {
  business: string;
  from: string;
  to: string;
  basis: string;
}[] = [];
mock.module("@/lib/city-costs.functions", () => ({
  getCityCosts: async ({
    data,
  }: {
    data: {
      business: string;
      to: string;
      from: string;
      basis: "work" | "leads";
    };
  }) => {
    cityRequests.push(data);
    const { cityReport, reportSummary } = await import("@/lib/city-costs");
    const feed = (await report({ data })) as Feed;
    feed.appointments = [
      { lead: "1", state: "attended", day: today, booked: today },
      { lead: "1", state: "missed", day: today, booked: today },
      { lead: "1", state: "open", day: today, booked: today },
    ];
    const part = { city: "Townsville", cohort: today, calls: 1, seconds: 900 };
    const ranges = cityPeriods(sydneyTodayISO());
    const options = ranges.some(
      (p) => p.start === data.from && p.end === data.to,
    )
      ? ranges
      : [{ start: data.from, end: data.to }];
    return options.map((p) => ({
      from: p.start,
      to: p.end,
      result: reportSummary(
        cityReport({
          feed,
          days: [
            {
              rep: "Nina",
              date: today,
              hours: 1,
              parts: [part],
              bookings: [part],
            },
          ],
          periods: [
            {
              rep: "Nina",
              period_from: today,
              period_to: today,
              sales_hours: 2,
              training_hours: 1,
              hourly_cents: 3000,
              booking_count: 3,
              bonus_cents: 7500,
              special_date: null,
              special_count: 0,
              special_cents: 0,
            },
          ],
          ads: { source: "Meta", rows: [{ city: "Townsville", cents: 7099 }] },
          from: p.start || today,
          to: p.end,
          basis: data.basis,
        }),
      ),
    }));
  },
  recordReportPay: unused,
}));
const { createRoot } = await import("react-dom/client");
const { QueryClient, QueryClientProvider } =
  await import("@tanstack/react-query");
const { AdDoctor } = await import("../ad-doctor/AdDoctor");
afterAll(() => {
  browser.happyDOM.abort();
  for (const [k, d] of prev)
    if (d) Object.defineProperty(globalThis, k, d);
    else Reflect.deleteProperty(globalThis, k);
});
function Panel({
  owner,
  account,
}: {
  owner: string;
  account: "hair" | "legal";
}) {
  const [view, navigate] = useState<View>({ account });
  return <AdDoctor owner={owner} state={view} navigate={navigate} />;
}
test("Numbers shares cached data across tabs, loads expensive reads only on demand and protects call review", async () => {
  const client = new QueryClient();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  const render = async (owner: string, account: "hair" | "legal") => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Panel key={owner + account} {...{ owner, account }} />
        </QueryClientProvider>,
      ),
    );
    await settle();
  };
  const click = async (title: string) => {
    const btn = Array.from(host.querySelectorAll("button")).find(
      (el) => el.textContent?.trim() === title,
    );
    expect(btn).toBeDefined();
    await act(async () => btn!.click());
    await settle();
  };
  try {
    await render(OWNER, "legal");
    expect(host.textContent).toContain("Bookings made");
    expect(host.textContent).not.toContain("Creative Studio");
    expect([loads, media, history, watch, noShows]).toEqual([1, 0, 0, 0, 0]);
    await click("Townsville");
    expect(host.querySelector(".lb-title h2")?.textContent).toBe("Townsville");
    expect(host.querySelector(".lb-toggle")).toBeNull();
    expect(host.textContent).toContain("Sample ad");
    await click("Hook & Hold");
    await click("No-shows");
    await click("Overview");
    expect([loads, media, history, watch, noShows]).toEqual([1, 1, 0, 1, 1]);
    const period = host.querySelector("select")!;
    await act(async () => {
      period.value = "month";
      period.dispatchEvent(
        new browser.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
    expect(host.textContent).toContain("1 Dec 2026");
    await click("Cities & costs");
    for (
      let attempt = 0;
      attempt < 100 && !host.querySelector(".cc-table");
      attempt++
    )
      await settle();
    expect(
      Array.from(host.querySelectorAll(".cc-stats span"), (e) => e.textContent),
    ).toEqual([
      "Marketing per show",
      "Labour per show",
      "Total per show",
      "Show rate",
    ]);
    expect(
      Array.from(
        host.querySelectorAll(".cc-stats strong"),
        (e) => e.textContent,
      ),
    ).toEqual(["$70.99", "$165.00", "$235.99", "50.0%"]);
    expect(
      Array.from(host.querySelectorAll(".cc-table td"), (e) => e.textContent),
    ).toEqual(["$70.99", "$165.00", "$235.99", "50.0%"]);
    expect(host.querySelector(".cc-alert,.cc-reps")).toBeNull();
    expect(host.textContent).not.toContain("bonuses invoiced");
    expect(host.textContent).not.toContain(
      "Check the invoices and calculation",
    );
    await click("All cities");
    expect(host.textContent).toContain("Legal · All cities");
    await click("Townsville");
    expect(host.textContent).toContain("Legal · Townsville");
    await click("All cities");
    await click("Leads received");
    expect(host.textContent).toContain("Includes later visits");
    expect(
      host.querySelector<HTMLSelectElement>('select[aria-label="Select city"]')
        ?.value,
    ).toBe("");
    expect(host.textContent).toContain("1 Dec 2026 – 20 Dec 2026");
    await render("other", "hair");
    expect(host.querySelector("nav")?.textContent).not.toContain(
      "Cities & costs",
    );
    expect(host.querySelector("nav")?.textContent).not.toContain("No-shows");
    await click("Ads");
    expect(host.textContent).toContain("Sample ad");
    expect(loads).toBe(4);
    expect(host.querySelector(".cc-periods")).toBeNull();

    await render(OWNER, "hair");
    await click("Cities & costs");
    const selector = () => host.querySelector<HTMLButtonElement>(".cc-period")!;
    const openMenu = async () => {
      await act(async () => selector().click());
      await settle();
    };
    const pick = async (title: string) => {
      await openMenu();
      const btn = Array.from(
        document.querySelectorAll<HTMLButtonElement>(".cc-options button"),
      ).find((el) => el.textContent === title);
      expect(btn).toBeDefined();
      await act(async () => btn!.click());
      await settle();
      if (title !== "Custom dates")
        expect(selector().textContent).toContain(title);
    };
    expect(selector().textContent).toContain("Last month");
    expect(
      host.querySelector(
        "select[aria-label='Analysis period'],.cc-periods,.cc-date",
      ),
    ).toBeNull();
    await click("Townsville");
    await click("Leads received");
    const now = sydneyTodayISO();
    const choices = cityPeriods(now);
    const requestsBefore = cityRequests.length;
    for (const { label } of choices) {
      await pick(label);
      expect(cityRequests.length).toBe(requestsBefore);
      expect(host.querySelector(".cc-stats")).not.toBeNull();
      expect(
        host.querySelector<HTMLSelectElement>(
          'select[aria-label="Select city"]',
        )?.value,
      ).toBe("Townsville");
    }
    await pick("Past week");
    await pick("Custom dates");
    expect(
      document.querySelector<HTMLInputElement>('.cc-picker input[type="date"]')
        ?.value,
    ).toBe(addDays(now, -6));
    expect(
      document.querySelectorAll<HTMLInputElement>(
        '.cc-picker input[type="date"]',
      )[1]?.value,
    ).toBe(now);
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(".cc-picker button[type=submit]")!
        .click(),
    );
    await settle();
    expect(selector().textContent).toContain("Custom dates");
    await render(OWNER, "legal");
    await click("Cities & costs");
    await pick("Past 3 months");
    expect(cityRequests.at(-1)).toMatchObject({
      business: "legal",
      basis: "work",
    });
    expect(host.querySelector(".cc-stats")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});
