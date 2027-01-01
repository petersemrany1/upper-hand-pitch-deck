import { afterAll, expect, mock, test } from "bun:test";
import { act } from "react";
import { Window } from "happy-dom";
import { OWNER, overview } from "./evidence";
import { callSignals } from "./signals";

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
let user = { id: "other" };
const requests: string[] = [];
let plays = 0;
const at = Date.parse("2026-12-21T02:00:00Z");
const entries = ["Sam B", "Taylor C", "Lee A"].map((name, i) => ({
  script:
    i === 0
      ? {
          state: "ready",
          read: {
            decision: "The caller wanted to think about it.",
            why: "The caller left the question open.",
            next: "Check the concern.",
            say: "What is still unclear?",
            anchor: 1,
            draft: "Tomorrow, ask what needs clarifying.",
            focus: "Readiness",
          },
        }
      : undefined,
  name,
  id: String(i),
  lead: String(i),
  rep: "Bec",
  at: at + i * 1000000,
  secs: 300,
  paid: i === 2,
  booked: i === 2,
  won: i === 2,
  label: ["Callback overdue", "Closed", "Booked & paid"][i],
  priority: i,
  recorded: i !== 1,
  signals: callSignals(i === 0 ? "I need to think about it." : "", null, 300),
}));
mock.module("@/hooks/useAuth", () => ({
  useAuth: () => ({ user, role: "admin", ready: true }),
}));
mock.module("@tanstack/react-router", () => ({
  createFileRoute:
    () =>
    ({ component }: { component: unknown }) => ({ component }),
}));
mock.module("@/components/ui/sheet", () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => (
    <section>{children}</section>
  ),
  SheetContent: "div",
  SheetTitle: "h3",
  SheetDescription: "p",
}));
mock.module("@/lib/sales-director/director.functions", () => ({
  managerDates: async () => {
    throw Error("Unexpected date");
  },
  refreshManagerBoard: async () => {
    throw Error("Unexpected refresh");
  },
  managerBoard: async () => {
    requests.push("private-manager");
    throw Error("No private snapshot in this test");
  },
  managerAsk: async () => {
    throw Error("Unexpected question");
  },
  directorReport: async ({
    data,
  }: {
    data: { biz: string; days: number; target: string };
  }) => {
    requests.push([data.biz, data.days, data.target].join("/"));
    return ["Bec", "Nina", "Peter"].map((rep) => ({
      rep,
      queue: rep === "Bec" && data.biz === "hair" ? entries : [],
      ads: [],
      stats: overview([], "paid"),
      from: new Date(at - 3e7).toISOString(),
      end: at + 3e7,
      asOf: at + 6e7,
    }));
  },
  directorCall: async ({ data }: { data: { callId: string } }) => {
    const call = entries[Number(data.callId)];
    return {
      call,
      script: call.script
        ? {
            ...call.script,
            dual: true,
            lines: [
              {
                who: "rep",
                source: "channel",
                at: 40,
                text: "How do you feel about it?",
              },
              {
                who: "caller",
                source: "inferred",
                at: null,
                text: "I need to think about it.",
              },
              { who: "rep", source: "channel", at: 50, text: "Of course." },
            ],
          }
        : null,
      disposition: call,
      signals: call.signals,
      trail: [],
      passages: [],
      feedback: [],
    };
  },
  directorAudio: async () => {
    plays++;
    throw Error("fixture");
  },
  directorDiagnose: async () => ({ state: "error", result: null }),
  directorNote: async () => {},
  directorCoach: async () => {},
  directorCompare: async () => [],
  directorExample: async () => null,
  directorLocate: async () => [],
}));
const { createRoot } = await import("react-dom/client");
const { Route } = await import("../../routes/_dashboard.sales-director");
afterAll(() => {
  mock.restore();
  dom.happyDOM.abort();
  for (const [k, d] of original) {
    if (d) Object.defineProperty(globalThis, k, d);
    else Reflect.deleteProperty(globalThis, k);
  }
});
test("owner sees one report, loads individual calls only on demand for the same dates and can play audio", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const Page = (Route as unknown as { component: () => React.ReactNode })
    .component;
  const render = () =>
    act(async () => {
      root.render(<Page />);
    });
  const rows = () =>
    Array.from(host.querySelectorAll(".sd-call")).map((r) => r.textContent);
  const click = (selector: string) =>
    act(async () => {
      host.querySelector<HTMLButtonElement>(selector)!.click();
    });
  try {
    await render();
    expect(requests).toHaveLength(0);
    user = { id: OWNER };
    await render();
    expect(host.querySelector("h1")?.textContent).toBe("Sales Manager");
    expect(requests).toEqual(["private-manager"]);
    expect(
      host.querySelectorAll("select[aria-label='Sydney date range']"),
    ).toHaveLength(1);
    await click(".sd-reviews-toggle");
    expect(host.textContent).toContain("Sales Manager");
    expect(host.querySelector(".sm-history")).toBeNull();
    expect(requests).toEqual(["private-manager", "hair/90/paid"]);
    expect(rows()).toHaveLength(0);
    expect(host.querySelectorAll(".sd-results, .sd-stats")).toHaveLength(0);
    expect(host.querySelector(".sd-equation")).toBeNull();
    expect(host.querySelector(".sd-message")).toBeNull();
    await click(".sd-note-action");
    expect(host.textContent).toContain(
      "Bec, 3 calls with 3 people. 1/3 booked and paid.",
    );
    await click(".sd-nav button:nth-child(3)");
    expect(host.querySelector(".sd-method")).not.toBeNull();
    await click(".sd-nav button:first-child");
    await click(".sd-block-title button");
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain("The caller wanted to think about it");
    expect(host.textContent).not.toContain("I need to think about it.");
    expect(rows()[1]).toContain("Closed");
    await click(".sd-urgent");
    expect(rows()).toHaveLength(1);
    await click(".sd-active button");
    await click(".sd-tabs button:nth-child(2)");
    expect(rows()[0]).toContain("Lee A");
    await click(".sd-tabs button:first-child");
    await click(".sd-open");
    expect(host.querySelector(".sd-sheet")?.textContent).toContain("Sam B");
    expect(plays).toBe(0);
    expect(host.querySelector(".sd-dialogue")?.textContent).toContain(
      "Caller*I need to think about it.",
    );
    expect(host.querySelector(".sd-practise")?.textContent).toContain(
      "What is still unclear?",
    );
    expect(host.querySelector(".sd-tools")?.hasAttribute("open")).toBe(false);
    await click('[aria-label="Next call"]');
    expect(host.querySelector(".sd-sheet")?.textContent).toContain("Taylor C");
    await click(".sd-listen button");
    expect(plays).toBe(1);
    expect(host.textContent).toContain("Recording unavailable");
    await click(".sd-toggle button:nth-child(2)");
    expect(rows()).toHaveLength(0);
    expect(host.textContent).not.toContain("Sam B");
    expect(requests).toEqual([
      "private-manager",
      "hair/90/paid",
      "legal/90/paid",
    ]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test("the brief prioritises practice over playback and counts each enquiry once", async () => {
  const { PracticeBrief, CoachingCard } =
    await import("../../components/DirectorPractice");
  const { validate } = await import("./assess.server");
  const result = validate(
    {
      issue: "Readiness",
      action: "Check readiness",
      observed: "The caller had a question.",
      stage: 6,
      quote: "I wanted to ask a question.",
      change: "Ask about the remaining question.",
      line: "What would help you decide?",
      check: "Check for the answer before moving on.",
    },
    "I wanted to ask a question.",
  );
  const c = {
    ...entries[0],
    assessment: { state: "ready", result },
    evidence: "Transcript",
  } as unknown as import("./summary").Entry;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let selected = "";
  try {
    await act(async () =>
      root.render(
        <>
          <PracticeBrief
            calls={[c, { ...c, id: "repeat" }]}
            open={(id) => {
              selected = id;
            }}
            save={() => {}}
            refresh={() => {}}
          />
          <CoachingCard call={c} />
        </>,
      ),
    );
    expect(host.textContent).toContain("1 enquiry without a sale");
    expect(host.textContent).toContain("2 / 2 calls reviewed");
    expect(host.textContent).toContain("What would help you decide?");
    expect(host.querySelector("audio")).toBeNull();
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".sd-practice-focus")!.click(),
    );
    expect(selected).toBe(c.id);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test("script drill-down separates the earlier exchange from the final decision", async () => {
  const { CallScript } = await import("../../components/DirectorScript");
  const { safeLines } = await import("./channel.server");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const lines = safeLines(
    "What matters most? I miss my old look. Fair enough. Has it been long? A long time. Okay. Do you want details? Yes. Here is the range. It costs too much. I understand.",
  );
  const read = {
    ...entries[0].script!.read,
    focus: "Price" as const,
    anchor: 9,
    practice: {
      bucket: "price" as const,
      stage: "Discovery" as const,
      marks: {
        intro: -1,
        enquiry: -1,
        timing: -1,
        invite: 1,
        why: 0,
        impact: 0,
        reflect: 0,
        future: 0,
      },
      early: 2,
      observation: "You changed the subject.",
      question: "What would you most like back?",
    },
  };
  try {
    await act(async () =>
      root.render(
        <CallScript
          script={{ lines, read, state: "ready", dual: false }}
          rep="Bec"
          recorded={false}
          seek={() => {}}
        />,
      ),
    );
    const dialogue = () => host.querySelector(".sd-dialogue")?.textContent;
    expect(dialogue()).toContain("I miss my old look.");
    expect(dialogue()).not.toContain("It costs too much.");
    expect(host.textContent).toContain("What would you most like back?");
    await act(async () =>
      host.querySelectorAll<HTMLButtonElement>(".sd-pivot button")[1].click(),
    );
    expect(dialogue()).toContain("It costs too much.");
    expect(dialogue()).not.toContain("I miss my old look.");
    await act(async () =>
      host.querySelectorAll<HTMLButtonElement>(".sd-pivot button")[2].click(),
    );
    expect(dialogue()).toContain("I miss my old look.");
    expect(dialogue()).toContain("It costs too much.");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test("the owner can change the seven-sale scenario, open a specific pause and see a bulleted draft", async () => {
  const { DailyCoach } = await import("../../components/DirectorScript");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let selected = "";
  const calls = [
    "price",
    "price",
    "outcome",
    "comparing",
    "comparing",
    "timing",
    "timing",
    "timing",
    "timing",
    "fit",
    "fit",
    "funding",
  ].map((bucket, i) => ({
    ...entries[0],
    id: String(i),
    lead: "person" + i,
    at: at + i * 1000,
    label: "Attempt only",
    script: {
      ...entries[0].script,
      read: {
        ...entries[0].script!.read,
        decision: i === 7 ? "Driving with a deposit link." : "Work meeting.",
        practice: {
          marks: {},
          bucket,
          question: "What came up?",
          observation: "You paused.",
        },
      },
    },
  })) as unknown as import("./summary").Entry[];
  try {
    const show = (details: boolean) =>
      act(async () =>
        root.render(
          <DailyCoach
            calls={calls}
            open={(id) => {
              selected = id;
            }}
            player={() => null}
            details={details}
          />,
        ),
      );
    await show(false);
    expect(host.querySelector(".sd-target")).toBeNull();
    expect(host.querySelector(".sd-pause")).toBeNull();
    expect(host.querySelector(".sd-drill")).toBeNull();
    expect(host.querySelector(".sd-message")).toBeNull();
    expect(host.querySelector(".sd-focus h2")).not.toBeNull();
    expect(host.querySelector(".sd-plan")?.textContent).toContain(
      "12 without a sale",
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="4 Interrupted or busy"]',
        )!
        .click(),
    );
    expect(host.querySelectorAll(".sd-pause")).toHaveLength(4);
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".sd-pause")!.click(),
    );
    expect(selected).toBe("7");
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="2 Price"]')!.click(),
    );
    expect(host.querySelectorAll(".sd-drill .sd-person")).toHaveLength(2);
    expect(host.querySelectorAll(".sd-pause")).toHaveLength(0);
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".sd-note-action")!.click(),
    );
    expect(host.querySelectorAll(".sd-message li")).toHaveLength(2);
    await show(true);
    expect(host.textContent).toContain("7 more paid bookings");
    expect(host.querySelector(".sd-plan .sd-reason")).toBeNull();
    expect(host.querySelector(".sd-equation strong")?.textContent).toBe(
      "3 of 4",
    );
    const selector = host.querySelector("select")!;
    await act(async () => {
      selector.value = "4";
      selector.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(host.querySelector(".sd-equation strong")?.textContent).toBe(
      "3 of 4",
    );
    await act(async () => {
      selector.value = "0";
      selector.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(host.querySelector(".sd-equation")?.textContent).toContain(
      "3 still short",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test("overview puts the actual exchange next to the alternative and labels the outcome separately", async () => {
  const { DailyCoach } = await import("../../components/DirectorScript");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const practice = {
    early: 1,
    marks: {},
    bucket: "price",
    stage: "Discovery",
    observation: "You moved to timing before asking what had changed.",
    question: "What do you miss about your old look?",
    exchange: {
      caller: "I want my old look.",
      reply: "Are you available today?",
      from: 97,
      to: 106,
      echoed: true,
    },
  };
  const c = {
    ...entries[0],
    script: {
      ...entries[0].script,
      read: {
        ...entries[0].script!.read,
        decision: "The caller said it was too expensive.",
        practice,
      },
    },
  } as unknown as import("./summary").Entry;
  let opened = "";
  try {
    await act(async () =>
      root.render(
        <DailyCoach
          calls={[c]}
          open={(id) => {
            opened = id;
          }}
          player={() => null}
        />,
      ),
    );
    const card = host.querySelector(".sd-focus")!;
    expect(card.querySelector("h2")?.textContent).toBe(practice.observation);
    expect(card.querySelector(".sd-turns")?.textContent).toContain("1:37");
    expect(card.querySelector(".sd-turns")?.textContent).toContain(
      practice.exchange.reply,
    );
    expect(card.querySelector(".sd-focus blockquote")?.textContent).toContain(
      practice.question,
    );
    expect(card.querySelector(".sd-stated")?.textContent).toContain(
      "too expensive",
    );
    expect(card.querySelector(".sd-message")).toBeNull();
    await act(async () =>
      card.querySelector<HTMLButtonElement>(".sd-main-action")!.click(),
    );
    expect(opened).toBe(c.id);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
