import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { act, createElement as el, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { changeHairTab, type TabKey } from "@/lib/tab-access";

const browser = new Window({ url: "https://portal.example/settings" });
const env = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element,
  Node: browser.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
};
const previous = new Map(
  Object.keys(env).map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]),
);
for (const [key, value] of Object.entries(env))
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value,
    writable: true,
  });
const { createRoot } = await import("react-dom/client");
let tabs: string[];
let pages: string[];
let reject = false;
let hairReady: Promise<void> | undefined;
const hair = {
  id: "hair-id",
  email: "casey@example.test",
  name: "Casey",
  role: "rep",
  is_active: true,
};
const legal = {
  id: "legal-id",
  email: hair.email,
  name: "Casey",
  user_id: "login-id",
  role: "rep",
  is_active: true,
};
const saveHair = mock(
  async ({ data }: { data: { id: string; tab: TabKey; checked: boolean } }) => {
    if (reject) throw new Error("Offline");
    tabs = changeHairTab("rep", tabs, data.tab, data.checked);
  },
);
const saveLegal = mock(
  async ({ data }: { data: { page: string; checked: boolean } }) => {
    pages = data.checked
      ? [...pages, data.page]
      : pages.filter((p) => p !== data.page);
  },
);
mock.module("@/utils/sales-call.functions", () => ({
  listReps: async () => {
    await hairReady;
    return { success: true, reps: [{ ...hair, allowed_tabs: tabs }] };
  },
  setRepPage: saveHair,
}));
mock.module("@/legal/lib/staff-admin.functions", () => ({
  setStaffPageFn: saveLegal,
}));
const routing: Record<string, string | string[]> = {
  priority_lead_location: "sydney",
  paused_lead_locations: [],
  focus_cities: ["Sydney"],
  paused_cities: [],
};
function settingsTable(table: string) {
  return {
    select: () => ({
      eq: (_: string, key: string) => ({
        maybeSingle: async () => ({
          data: { value: routing[key] },
          error: null,
        }),
      }),
      not: async () => ({
        data:
          table === "client_leads"
            ? [{ city: "Sydney" }, { city: "Perth" }]
            : [],
        error: null,
      }),
    }),
    upsert: async (row: { key: string; value: string | string[] }) => {
      routing[row.key] = row.value;
      return { error: null };
    },
  };
}
mock.module("@/legal/integrations/supabase/client", () => ({
  supabase: { from: settingsTable },
}));
mock.module("@/integrations/supabase/client", () => ({
  supabase: {
    from: settingsTable,
    rpc: async () => ({ data: [{ ...legal, pages }], error: null }),
  },
}));
const { TeamDirectory } = await import("./TeamDirectory");
let host: HTMLDivElement,
  root: ReturnType<typeof createRoot>,
  client: QueryClient;
beforeEach(() => {
  tabs = ["training"];
  pages = ["/training"];
  reject = false;
  hairReady = undefined;
  saveHair.mockClear();
  saveLegal.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
});
afterAll(() => {
  browser.happyDOM.abort();
  for (const [key, value] of previous) {
    if (value) Object.defineProperty(globalThis, key, value);
    else Reflect.deleteProperty(globalThis, key);
  }
});
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
  throw new Error("UI did not settle");
}
async function render(child: ReactNode) {
  await act(async () =>
    root.render(el(QueryClientProvider, { client }, child)),
  );
}
const option = (label: string) =>
  host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!;
async function openProfile() {
  await render(el(TeamDirectory, { hair: true, legal: true, children: null }));
  await waitFor(() => !!host.querySelector(".settings-directory button"));
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(".settings-directory button")!
      .click(),
  );
}
test("profile checkboxes save independently, preserve a last-page removal and show a failed write", async () => {
  await openProfile();
  const hairKey = "Hair Transplants Training for Casey",
    legalKey = "Legal Training for Casey";
  expect(option(hairKey).checked).toBe(true);
  expect(option(legalKey).checked).toBe(true);
  await act(async () => option(hairKey).click());
  await waitFor(() => !option(hairKey).checked);
  expect(tabs).toEqual(["no_pages"]);
  expect(saveLegal).not.toHaveBeenCalled();
  expect(option(legalKey).checked).toBe(true);
  await act(async () => option(legalKey).click());
  await waitFor(() => !option(legalKey).checked);
  expect(pages).toEqual([]);
  reject = true;
  await act(async () => option(hairKey).click());
  await waitFor(
    () => host.querySelector("[role=alert]")?.textContent === "Offline",
  );
  expect(option(hairKey).checked).toBe(false);
});

const { LeadRouting } = await import("./LeadRouting");
const chooseBusiness = async (value: string) => {
  await act(async () => {
    const s = host.querySelector("select")!;
    s.value = value;
    s.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
};
test("the matching city controls persist priority and exclusive calling to the correct business", async () => {
  await render(el(LeadRouting, { hair: true, legal: true }));
  const city = (name: string) =>
    [...host.querySelectorAll("section label")]
      .find((l) => l.textContent === name)
      ?.querySelector("input");
  await waitFor(() => !!city("Perth"));
  await act(async () => city("Perth")!.click());
  await waitFor(() => routing.priority_lead_location === "perth");
  await chooseBusiness("legal");
  await waitFor(() => !!city("Perth"));
  await act(async () => city("Perth")!.click());
  await waitFor(() => (routing.focus_cities as string[]).includes("Perth"));
  expect(routing.focus_cities).toEqual(["Sydney", "Perth"]);
  expect(routing.paused_cities).toEqual([]);
});
const buy = mock(async () => ({ ok: true, number: "test" })),
  retire = mock(async () => ({ success: true }));
mock.module("@/utils/phone-pool.functions", () => ({
  listPhoneNumbers: async () => ({
    success: true,
    numbers: [
      {
        id: "one",
        number: "Test Hair number",
        status: "active",
        call_count: 1,
        last_used_at: null,
      },
    ],
  }),
  retireNumber: retire,
  provisionNumber: mock(async () => ({ success: true })),
}));
mock.module("@/legal/lib/phone-numbers.functions", () => ({
  buyPoolNumber: buy,
  diagnosePoolNumbers: mock(),
  releasePoolNumber: mock(),
}));
mock.module("@/legal/lib/phone-numbers", () => ({
  fetchPoolNumbers: async () => [],
  formatLastUsed: () => "Never",
  setPoolNumberStatus: mock(),
}));
mock.module("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? children : null,
  DialogTitle: "h2",
  DialogContent: "section",
  DialogDescription: "p",
}));
const { PhoneDirectory } = await import("./PhoneDirectory");
const button = (text: string) =>
  [...host.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  );
test("number actions require a focused confirmation before calling the correct business", async () => {
  await render(el(PhoneDirectory, { hair: true, legal: true }));
  await waitFor(() => !!host.querySelector(".settings-numbers button"));
  await act(async () =>
    host.querySelector<HTMLButtonElement>(".settings-numbers button")!.click(),
  );
  await act(async () => button("Retire number")!.click());
  expect(retire).not.toHaveBeenCalled();
  await act(async () => button("Retire number")!.click());
  await waitFor(() => !button("Retire number"));
  expect(retire).toHaveBeenCalledWith({ data: { id: "one", release: false } });
  await act(async () => button("Add number")!.click());
  await chooseBusiness("legal");
  expect(buy).not.toHaveBeenCalled();
  await act(async () => button("Buy number")!.click());
  await waitFor(() => !button("Buy number"));
  expect(buy).toHaveBeenCalledTimes(1);
});

test("opening a Legal profile before its matching Hair account loads keeps the same person open", async () => {
  let finish!: () => void;
  hairReady = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await openProfile();
  expect(option("Legal Training for Casey")).not.toBeNull();
  await act(async () => finish());
  await waitFor(() => option("Hair Transplants Training for Casey") !== null);
  expect(option("Legal Training for Casey")).not.toBeNull();
});
