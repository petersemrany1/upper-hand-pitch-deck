import { test, expect } from "bun:test";
import { act } from "react";
import { Window } from "happy-dom";
import { SalesManager } from "../../components/SalesManager";
import { buildReport } from "./insights.server";
import { teams, type Board, type Team } from "./model";

test("one focus per business, inline correction, simple details, 7/30/90 days", async () => {
  const win = new Window({ url: "http://localhost/" });
  const globals = {
    window: win,
    document: win.document,
    navigator: win.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const restore = Object.keys(globals).map(
    (k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const,
  );
  for (const [k, value] of Object.entries(globals))
    Object.defineProperty(globalThis, k, {
      configurable: true,
      writable: true,
      value,
    });
  try {
    const { createRoot } = await import("react-dom/client");
    const asOf = Date.parse("2026-12-31T08:00:00Z");
    const report = (biz: Team) =>
      buildReport(
        { biz, rows: [], leads: [], queue: false, warnings: [] },
        asOf,
      );
    const data: Board = {
      asOf,
      reports: { hair: report("hair"), legal: report("legal") },
    };
    for (const b of teams) {
      data.reports[b][90].priority = {
        headline: "Check " + b,
        action: "Agreed step",
        key: "conversion",
        support: "Evidence",
        detail: "Test focus",
      };
      data.reports[b][90].paid = b === "hair" ? 15 : 3;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      const click = (selector: string) =>
        act(async () => {
          host.querySelector<HTMLButtonElement>(selector)!.click();
        });
      await act(async () => root.render(<SalesManager initial={data} />));
      expect(host.querySelectorAll(".sm-card")).toHaveLength(2);
      expect(host.querySelectorAll(".sm-focus")).toHaveLength(2);
      expect(host.querySelector("dialog")).toBeNull();
      expect(host.querySelector(".sm-hair .sm-metrics b")?.textContent).toBe(
        "15",
      );
      const input = host.querySelector<HTMLInputElement>(".sm-hair input")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          win.HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, "No because she didn't dig deeper");
        input.dispatchEvent(
          new win.Event("input", { bubbles: true }) as unknown as Event,
        );
      });
      expect(
        host.querySelector<HTMLButtonElement>(".sm-hair form button")?.disabled,
      ).toBe(false);
      await click(".sm-hair form button");
      expect(host.querySelector(".sm-hair .sm-focus")?.textContent).toContain(
        "deeper discovery",
      );
      expect(host.querySelector(".sm-legal .sm-focus")?.textContent).toContain(
        "Check legal",
      );
      expect(host.querySelector(".sm-legal .sm-reply")).toBeNull();
      await click(".sm-hair .sm-more");
      expect(host.querySelector("dialog")?.textContent).toContain(
        "How the numbers work",
      );
      await click('dialog button[aria-label="Close"]');
      expect(host.querySelector("dialog")).toBeNull();
      await click(".sm-period button:first-child");
      expect(host.querySelector(".sm-hair .sm-metrics b")?.textContent).toBe(
        "0",
      );
      expect(host.querySelector(".sm-hair .sm-focus")?.textContent).toContain(
        "No conversations",
      );
      await click(".sm-period button:nth-child(2)");
      expect(
        host.querySelector(".sm-period [aria-pressed=true]")?.textContent,
      ).toBe("30 days");
      await click(".sm-period button:last-child");
      expect(host.querySelector(".sm-hair .sm-focus")?.textContent).toContain(
        "deeper discovery",
      );
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    for (const [key, value] of restore)
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    await win.happyDOM.close();
  }
});
