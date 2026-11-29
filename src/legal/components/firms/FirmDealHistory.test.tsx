import { afterAll, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FirmApplication, FirmNote } from "@/legal/lib/firm-applications";

const browser = new Window({ url: "http://localhost" });
const env = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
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
    writable: true,
    value,
  });
const { createRoot } = await import("react-dom/client");
const requests: { id: string; body: string }[] = [];
const store = await import("@/legal/lib/firm-deal-store");
const persist = mock(
  async (_app: FirmApplication, id: string, body: string) => {
    requests.push({ id, body });
    if (requests.length === 1) throw new Error("Connection interrupted");
  },
);
const original = { ...store };
mock.module("@/legal/lib/firm-deal-store", () => ({
  ...original,
  saveDealNote: persist,
}));
const { FirmDealHistory } = await import("./FirmDealHistory");
afterAll(() => {
  mock.module("@/legal/lib/firm-deal-store", () => original);
  browser.happyDOM.abort();
  for (const [key, desc] of previous) {
    if (desc) Object.defineProperty(globalThis, key, desc);
    else Reflect.deleteProperty(globalThis, key);
  }
});
test("the inline note box saves from history, retains failed drafts and displays the saved writer and time", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient();
  const app = { id: "firm", crm_ready: true } as FirmApplication;
  const render = (notes: FirmNote[], editable: boolean) =>
    root.render(
      <QueryClientProvider client={client}>
        <FirmDealHistory app={app} notes={notes} editable={editable} />
      </QueryClientProvider>,
    );
  try {
    await act(async () => render([], true));
    const textbox = host.querySelector("textarea")!;
    const add = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(add.disabled).toBe(true);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        browser.HTMLTextAreaElement.prototype,
        "value",
      )!.set!;
      setter.call(textbox, "  Agreed to a follow-up  ");
      textbox.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    expect(add.disabled).toBe(false);
    await act(async () => add.click());
    expect(textbox.value.trim()).toBe("Agreed to a follow-up");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Connection interrupted",
    );
    await act(async () => add.click());
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(textbox.value).toBe("");
    const note: FirmNote = {
      id: requests[0].id,
      application_id: app.id,
      body: requests[0].body,
      kind: "user",
      author_name: "Sam",
      created_at: "2026-11-29T01:35:00Z",
    };
    await act(async () => render([note], false));
    const entry = host.querySelector("article")!;
    expect(entry.textContent).toContain("Sam");
    expect(entry.textContent).toContain(note.body);
    expect(entry.querySelector("time")?.dateTime).toBe(note.created_at);
    expect(host.querySelector("textarea")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});
