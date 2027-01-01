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
      expect(
        host.querySelector(".sm-summary .sm-hair td:nth-child(3)")?.textContent,
      ).toBe("15");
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
        "Dig deeper",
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
      const period = host.querySelector<HTMLSelectElement>(
        'select[aria-label="Sydney date range"]',
      )!;
      const select = (n: number) =>
        act(async () => {
          period.value = "Last " + n + " days";
          period.dispatchEvent(
            new win.Event("change", { bubbles: true }) as unknown as Event,
          );
        });
      await select(7);
      expect(
        host.querySelector(".sm-summary .sm-hair td:nth-child(3)")?.textContent,
      ).toBe("0");
      expect(host.querySelector(".sm-hair .sm-focus")?.textContent).toContain(
        "No conversations",
      );
      await select(30);
      expect(period.value).toBe("Last 30 days");
      await select(90);
      expect(host.querySelector(".sm-hair .sm-focus")?.textContent).toContain(
        "Dig deeper",
      );
      expect(
        Array.from(
          host.querySelectorAll(".sm-summary thead th"),
          (el) => el.textContent,
        ),
      ).toEqual([
        "Team",
        "Conversations",
        "Paid bookings",
        "Hold rate",
        "Conversion",
      ]);
      const repFixture = {
        ...data.reports.hair[90],
        rep: "Nina",
        recoveries: 0,
        recovered: 0,
        trend: [],
        skills: [],
        answers: 10,
        held: 8,
        won: 2,
        paid: 2,
        review: {
          working: "A follow-up question",
          gap: "Price came up",
          next: "Ask about cost",
          booked: 3,
          unbooked: 4,
        },
      };
      data.reports.hair[90].reps = [repFixture];
      await act(async () => root.render(<SalesManager initial={data} />));
      const repSelect = host.querySelector<HTMLSelectElement>(
        'select[aria-label="Sales Manager rep"]',
      )!;
      const chooseRep = (value: string) =>
        act(async () => {
          repSelect.value = value;
          repSelect.dispatchEvent(
            new win.Event("change", { bubbles: true }) as unknown as Event,
          );
        });
      await chooseRep("Nina");
      expect(
        Array.from(
          host.querySelectorAll(".sm-summary .sm-hair td"),
          (el) => el.textContent,
        ),
      ).toEqual(["8", "2", "80%", "25%"]);
      expect(host.querySelector(".sm-hair .sm-notes")?.textContent).toContain(
        "A follow-up question",
      );
      expect(host.querySelector(".sm-hair .sm-next")?.textContent).toContain(
        "Ask about cost",
      );
      expect(host.querySelector(".sm-legal.sm-card")?.textContent).toContain(
        "No activity recorded for Nina",
      );
      expect(host.querySelector(".sm-legal .sm-focus")).toBeNull();
      await chooseRep("");
      expect(host.querySelectorAll(".sm-focus")).toHaveLength(2);
      // The initial report has no server dependency. A real owner can select
      // calendar dates, with no chance of a slow earlier response overwriting them.
      const calls: string[] = [];
      const mockPeriod = (from: string, through: string) => ({
        asOf,
        hair: { ...data.reports.hair[30], from, through, paid: 8 },
        legal: { ...data.reports.legal[30], from, through, paid: 4 },
      });
      let release: () => void = () => {};
      await act(async () =>
        root.render(
          <SalesManager
            initial={data}
            pageTitle
            dates={async ({ from, through }) => {
              calls.push(from + "/" + through);
              if (through === "2025-12-31")
                await new Promise<void>((resolve) => {
                  release = resolve;
                });
              return mockPeriod(from, through);
            }}
          />,
        ),
      );
      const change = (label: string) =>
        act(async () => {
          period.value = label;
          period.dispatchEvent(
            new win.Event("change", { bubbles: true }) as unknown as Event,
          );
        });
      await change("Last year");
      expect(host.querySelector(".sm-summary")).toBeNull();
      await change("Last month");
      await act(async () => release());
      expect(calls).toEqual(["2025-01-01/2025-12-31", "2026-11-01/2026-11-30"]);
      expect(host.querySelector(".sm-date")?.textContent).toContain("Nov 2026");
      expect(
        host.querySelectorAll('table[aria-label="Sales performance"]'),
      ).toHaveLength(1);
      expect(
        host.querySelector(".sm-summary .sm-legal td:nth-child(3)")
          ?.textContent,
      ).toBe("4");
      await change("Custom dates");
      expect(host.querySelectorAll(".sm-custom input")).toHaveLength(2);
      await click('.sm-custom button[type="button"]');
      expect(period.value).toBe("Last month");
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
