import { afterAll, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { act, useState } from "react";
import { OWNER } from "@/lib/sales-director/evidence";
import type { View } from "@/lib/ad-doctor/workspace";
import { emptyEvent } from "@/lib/ad-doctor/evidence";
const browser = new Window({ url: "http://localhost" });
const env = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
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
    await render("other", "hair");
    expect(host.querySelector("nav")?.textContent).not.toContain("No-shows");
    await click("Ads");
    expect(host.textContent).toContain("Sample ad");
    expect(loads).toBe(2);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});
