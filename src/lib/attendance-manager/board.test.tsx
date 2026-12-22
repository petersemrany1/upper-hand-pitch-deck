import { afterAll, expect, mock, test } from "bun:test";
import { act } from "react";
import { Window } from "happy-dom";
import { OWNER } from "../sales-director/evidence";
import { inspect, hour, reportRange } from "./model";
import { textCategory, type RubyCategory } from "./categories";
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
function row(
  name: string,
  failed: boolean,
  ruby: RubyCategory = "not_called",
  replied = false,
) {
  const at = now - 5 * hour;
  const time = new Date(at - 10 * hour).toISOString();
  const evidence = inspect(
    {
      sms: smsHistory([
        {
          at: time,
          kind: failed ? "failed" : "reminder",
          status: failed ? "failed" : "delivered",
          body: "Please confirm your visit",
        },
        ...(replied ? [{ at: time, kind: "reply" as const, body: "Yes" }] : []),
      ]),
      start: 0,
      end: now,
      visit: at,
    },
    at,
    now,
    false,
    null,
  );
  return {
    id: name,
    name,
    at,
    day: "2026-12-22",
    zone: "Australia/Sydney",
    lead: "lead-" + name,
    rep: "Rep",
    place: "Example",
    ...evidence,
    textCategory: textCategory(evidence),
    ruby: { category: ruby, events: [] },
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
    data: {
      business: string;
      period: Parameters<typeof reportRange>[1];
      range?: { from: string; through: string };
    };
  }) => {
    loaded.push(data.business + "-" + data.period);
    const dates = reportRange("2026-12-22", data.period, data.range);
    const inRange = (v: ReturnType<typeof row>) =>
      v.day >= dates.from && v.day <= dates.through;
    return {
      ...dates,
      business: data.business,
      today: "2026-12-22",
      asOf: new Date(now).toISOString(),
      attended: 2,
      shown: [
        row("Attended", false, "confirmed", true),
        row("Arrived", false, "unanswered"),
      ].filter(inRange),
      upcoming: [],
      missed: [
        row("Missing", true),
        row("Silent", false, "unanswered"),
        row("Promised", false, "confirmed", true),
      ].filter(inRange),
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
test("private folders cross text and Ruby with attendance counts, people and no advice", async () => {
  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("Private page");
  expect(loaded).toEqual([]);
  id = OWNER;
  await act(async () => root.render(<Page />));
  expect(loaded).toEqual(["hair-month"]);
  expect(host.textContent).toContain("Attendance folders");
  for (const advice of [
    "Next step",
    "Target 85",
    "Ask Astra",
    "Needs attention",
    "Review for rebooking",
  ])
    expect(host.textContent).not.toContain(advice);
  await click("Replied to the text");
  const count = host.querySelector(
    'button[aria-label="Replied to the text / Answered Ruby · said they’d show up: 1 didn’t show up"]',
  ) as HTMLButtonElement;
  expect(count).not.toBeNull();
  await act(async () => count.click());
  expect(
    host.querySelector('[aria-label="People in selected folder"]')?.textContent,
  ).toContain("Promised");
  expect(
    host.querySelector('[aria-label="People in selected folder"]')?.textContent,
  ).not.toContain("Attended");
  expect(
    host.querySelector('a[href*="sales-call"]')?.getAttribute("href"),
  ).toContain("biz=hair&leadId=lead-Promised");
  await click("Ruby calls");
  await click("Didn’t answer Ruby");
  const unanswered = host.querySelector(
    'button[aria-label="Didn’t answer Ruby / No text reply recorded: 1 showed up"]',
  ) as HTMLButtonElement;
  await act(async () => unanswered.click());
  expect(
    host.querySelector('[aria-label="People in selected folder"]')?.textContent,
  ).toContain("Arrived");
  await click("Legal");
  expect(loaded).toEqual(["hair-month", "legal-month"]);
});
test("custom dates reload the report with both boundaries and invalid drafts remain editable", async () => {
  const period = host.querySelector(
    'select[aria-label="Appointment date range"]',
  ) as HTMLSelectElement;
  await act(async () => {
    period.value = "custom";
    period.dispatchEvent(
      new dom.Event("change", { bubbles: true }) as unknown as Event,
    );
  });
  expect(
    host.querySelector('input[aria-label="From appointment date"]'),
  ).not.toBeNull();
  expect(loaded.at(-1)).toBe("legal-custom");
  const form = host.querySelector("form")!;
  await act(async () =>
    form.dispatchEvent(
      new dom.Event("submit", {
        bubbles: true,
        cancelable: true,
      }) as unknown as Event,
    ),
  );
  expect(host.textContent).toContain("Appointment dates");
  await act(async () => {
    period.value = "yesterday";
    period.dispatchEvent(
      new dom.Event("change", { bubbles: true }) as unknown as Event,
    );
  });
  expect(loaded.at(-1)).toBe("legal-yesterday");
  expect(host.querySelector(".am-range")?.textContent).toContain("21 Dec 2026");
});
