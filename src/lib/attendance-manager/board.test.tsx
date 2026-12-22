import { afterAll, expect, mock, test } from "bun:test";
import { act } from "react";
import { Window } from "happy-dom";
import { OWNER } from "../sales-director/evidence";
import { inspect, hour } from "./model";
import { smsHistory } from "../ad-doctor/visit-history";

const dom = new Window({ url: "http://localhost/" });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
};
const original = Object.keys(globals).map(
  (k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const,
);
for (const [k, value] of Object.entries(globals))
  Object.defineProperty(globalThis, k, {
    configurable: true,
    writable: true,
    value,
  });
let id = "other";
const loaded: string[] = [];
const now = Date.parse("2026-12-22T00:00:00Z");
function row(name: string, failed: boolean, up = false) {
  const at = up ? now + hour : now - 5 * hour;
  const time = new Date(at - 10 * hour).toISOString();
  return {
    id: name,
    name,
    at,
    day: "2026-12-22",
    zone: "Australia/Sydney",
    lead: "lead-" + name,
    rep: "Rep",
    place: "Example",
    ...inspect(
      {
        sms: smsHistory([
          {
            at: time,
            kind: failed ? "failed" : "reminder",
            status: failed ? "failed" : "delivered",
            body: "Please confirm your visit",
          },
        ]),
        start: 0,
        end: now,
        visit: at,
      },
      at,
      now,
      up,
      null,
    ),
    calls: [],
  };
}
mock.module("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id }, role: "admin", ready: true }),
}));
mock.module("@tanstack/react-router", () => ({
  createFileRoute:
    () =>
    ({ component }: { component: unknown }) => ({ component }),
}));
mock.module("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));
const fail = () => {
  throw Error("Unexpected action");
};
mock.module("@/lib/ad-doctor/doctor.functions", () => ({
  getAttendance: async ({
    data,
  }: {
    data: { business: string; period: string };
  }) => {
    loaded.push(data.business + "-" + data.period);
    return {
      business: data.business,
      from: "2026-12-01",
      today: "2026-12-22",
      asOf: new Date(now).toISOString(),
      attended: 8,
      upcoming: [row("Check", true, true)],
      missed: [row("Missing", true), row("Silent", false)],
      unmarked: [row("Unmarked", false)],
      uncertain: [],
    };
  },
  reviewDoctorCall: fail,
  reviewMissedVisits: fail,
}));
const { createRoot } = await import("react-dom/client");
const { Route } = await import("../../routes/_dashboard.attendance-manager");
const Page = (Route as unknown as { component: () => React.ReactElement })
  .component;
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterAll(async () => {
  await act(() => root.unmount());
  mock.restore();
  for (const [k, d] of original)
    if (d) Object.defineProperty(globalThis, k, d);
    else Reflect.deleteProperty(globalThis, k);
});
async function click(name: string) {
  const el = Array.from(host.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(name),
  );
  if (!el) throw Error("Button not found " + name);
  await act(async () => el.click());
}
test("only the owner loads the report and switching tabs never contacts a customer", async () => {
  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("Private page");
  expect(loaded).toEqual([]);
  id = OWNER;
  await act(async () => root.render(<Page />));
  expect(loaded).toEqual(["hair-month"]);
  expect(host.textContent).toContain("80.0%");
  expect(host.textContent).toContain("Start with Check");
  await click("No-shows");
  expect(host.querySelectorAll("article").length).toBe(2);
  expect(host.textContent).toContain("1 with delivery confirmed");
  await click("SMS delivered (1)");
  expect(host.querySelectorAll("article").length).toBe(1);
  expect(host.querySelector("article")?.textContent).toContain("Silent");
  await click("Any failed SMS");
  expect(host.querySelectorAll("article").length).toBe(1);
  await click("Missing");
  expect(host.textContent).toContain("Please confirm your visit");
  expect(
    host.querySelector('a[href*="sales-call"]')?.getAttribute("href"),
  ).toContain("biz=hair&leadId=lead-Missing");
  await click("Check outcomes");
  expect(host.textContent).toContain("Unmarked");
  await click("Legal");
  await click("No-shows");
  await click("Silent");
  expect(
    host.querySelector('a[href*="sales-call"]')?.getAttribute("href"),
  ).toContain("biz=legal&lead=lead-Silent");
  expect(loaded).toEqual(["hair-month", "legal-month"]);
});
