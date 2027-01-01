import { expect, mock, test } from "bun:test";
import type { Board, Correction, Message, Team } from "./model";
const now = Date.now();
const store: { started_at: string; report: Board | null; lease?: string } = {
  started_at: new Date(now - 10000).toISOString(),
  report: null,
};
const log: { business: Team; decision: Correction; message: Message }[] = [];
let rawReads = 0,
  revision = "one";
let ticket = "allowed",
  reads = 0,
  partial = false;
const ok = <T>(data: T) => ({ error: null, data });
const db = {
  from(table: string) {
    const eq: Record<string, string> = {};
    const query = {
      select() {
        return query;
      },
      order() {
        return query;
      },
      gte() {
        return query;
      },
      or() {
        return query;
      },
      delete() {
        return query;
      },
      update(value: Partial<typeof store>) {
        expect(table).toBe("sales_manager_report");
        Object.assign(store, value);
        return query;
      },
      eq(key: string, value: string) {
        eq[key] = value;
        return query;
      },
      upsert() {
        expect(["sales_manager_report", "sales_manager_weeks"]).toContain(
          table,
        );
        return ok(null);
      },
      insert(value: (typeof log)[number]) {
        expect(table).toBe("sales_manager_feedback");
        log.push(value);
        return ok(null);
      },
      limit() {
        if (table === "sales_director_reviews") return ok([]);
        return ok(log.filter((l) => l.business === eq.business).reverse());
      },
      single() {
        return ok(store);
      },
      maybeSingle() {
        if (table === "sales_manager_jobs") {
          if (eq.ticket !== ticket) return ok(null);
          ticket = "";
          return ok({ ticket: eq.ticket });
        }
        return ok(store);
      },
      in() {
        if (table === "sales_director_reviews") return query;
        if (table === "call_records" || table === "legal_call_records")
          rawReads++;
        return ok(
          table === "sales_director_scripts"
            ? []
            : [
                {
                  id: "call",
                  lead_id: "lead",
                  body: "Raw transcript should never be saved.",
                },
              ],
        );
      },
    };
    return query;
  },
  rpc(name: string) {
    expect(name).toBe("sales_manager_snapshot");
    reads++;
    return ok(
      ["hair", "legal"].flatMap((biz) => {
        const packet = (part: string, row: unknown[]) => ({
          biz,
          part,
          qty: 1,
          batch: 0,
          packet: JSON.stringify(row),
        });
        return [
          packet("totals", [partial && biz === "legal" ? 2 : 1, 1, 0]),
          packet("lead", [
            [
              1,
              now - 999999,
              "new",
              false,
              null,
              null,
              [],
              [],
              { id: "lead", name: "Mock" },
            ],
          ]),
          packet("call", [
            [
              1,
              1,
              "Nina",
              now - 888888,
              "outbound",
              "completed",
              null,
              131,
              null,
              false,
              true,
              false,
              false,
              1,
              12,
              "hello hi yep good sure",
              false,
              false,
              true,
              true,
              false,
              "call",
              "rep",
              revision,
            ],
          ]),
        ];
      }),
    );
  },
};
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: db,
}));
test("private refresh persists corrections, isolates teams, rejects a replayed ticket and discards incomplete reports", async () => {
  const { managerBoard, refreshManagerBoard, askManager, runTicket } =
    await import("./manager.server");
  await runTicket("wrong");
  expect(reads).toBe(0);
  const first = await managerBoard();
  expect(first.reports.hair[30].answers).toBe(1);
  expect(JSON.stringify(first)).not.toContain("Raw transcript");
  expect((await managerBoard()).asOf).toBe(first.asOf);
  expect(reads).toBe(1);
  await askManager("hair", 30, "No because she didn't dig deeper", first.asOf);
  expect(log[0].decision.target).toBe("depth");
  await askManager(
    "hair",
    30,
    "No, focus on opening",
    first.asOf,
    undefined,
    "Nina",
  );
  expect(log[1].decision).toMatchObject({
    rep: "Nina",
    scope: "case",
    target: null,
  });
  await expect(
    askManager(
      "hair",
      30,
      "What is working?",
      first.asOf,
      undefined,
      "Someone else",
    ),
  ).rejects.toThrow();
  expect(rawReads).toBe(2);
  const own = await askManager(
    "hair",
    30,
    "What is working?",
    first.asOf,
    undefined,
    "Nina",
  );
  expect(own.answer).toContain("Nina");
  // The chat re-reads just its selected evidence. Neither question nor transcript is saved.
  expect(rawReads).toBe(3);
  expect(own.evidence?.length).toBe(1);
  expect(log.length).toBe(2);
  expect(JSON.stringify(own)).not.toContain("Raw transcript");
  expect(own.answer).toContain(first.reports.hair[30].reps[0].review!.gap);
  await runTicket("allowed");
  expect(store.report?.reports.hair[30].priority.key).toBe("depth");
  expect(store.report?.reports.legal[30].priority.key).toBe("conversion");
  await runTicket("allowed");
  expect(reads).toBe(2);
  expect(rawReads).toBe(3);
  expect(JSON.stringify(store)).not.toContain("Raw transcript");
  revision = "two";
  ticket = "changed";
  await runTicket("changed");
  expect(rawReads).toBe(5);
  const saved = store.report;
  partial = true;
  ticket = "new";
  await expect(runTicket("new")).rejects.toThrow();
  expect(store.report).toBe(saved);
  expect(store.lease).toBeNull();
  store.started_at = new Date(now - 31 * 86400000).toISOString();
  expect((await managerBoard()).asOf).toBe(saved?.asOf);
  const stale = { ...saved!, asOf: now - 3600000 };
  store.report = stale;
  const before = reads;
  expect((await managerBoard()).asOf).toBe(stale.asOf);
  expect(reads).toBe(before);
  partial = false;
  expect((await refreshManagerBoard()).asOf).toBeGreaterThan(stale.asOf);
  expect(reads).toBe(before + 1);
  await refreshManagerBoard();
  expect(reads).toBe(before + 1);
});

test("dated reports share one read across teams and never replace the live report or generate alerts to others", async () => {
  const { managerDates, managerBoard, managerAttention, askManager } =
    await import("./manager.server");
  const { addDays } = await import("../reporting-period");
  const live = await managerBoard();
  const through = live.reports.hair[90].through;
  const { ownerCallRates } = await import("./manager.server");
  const readsBeforeDashboard = reads;
  const dashboard = await ownerCallRates();
  for (const biz of ["hair", "legal"] as const) {
    const { answers, held, won, from, through } = live.reports[biz][90];
    expect(dashboard[biz]).toEqual({ answers, held, won, from, through });
  }
  expect(reads).toBe(readsBeforeDashboard);
  const span = { from: addDays(through, -364), through };
  const initialReads = reads;
  const { selectedDates } = await import("./period");
  const previous = selectedDates("Last week", through);
  const lastWeek = await managerDates(previous);
  const scoped = await ownerCallRates(previous);
  expect(scoped.hair.from).toBe(previous.from);
  expect(scoped.legal.through).toBe(previous.through);
  expect(scoped.hair.held).toBe(lastWeek.hair.held);
  expect(lastWeek.hair.through).toBe(previous.through);
  expect(lastWeek.legal.from).toBe(previous.from);
  expect(reads).toBe(initialReads);

  const dated = await managerDates(span);
  expect(dated.hair.days).toBe(365);
  expect(dated.legal.from).toBe(span.from);
  expect(dated.hair.through).toBe(through);
  expect(dated.hair.answers).toBe(1);
  expect((await managerDates(span)).legal.answers).toBe(1);
  expect(reads).toBe(initialReads + 1);
  const checks = await askManager(
    "legal",
    365,
    "Run private checks",
    live.asOf,
    span,
  );
  expect(checks.answer).toContain("365 days");
  expect(checks.answer).toContain("8/8 passed");
  expect(store.report?.reports).toBe(live.reports);
  const alerts = live.reports.hair[90].alerts,
    old = alerts.splice(0);
  const recover = live.reports.hair[90].recover,
    oldRecovery = recover.splice(0);
  const legal = live.reports.legal[90],
    savedAlerts = legal.alerts.splice(0),
    savedRecovery = legal.recover.splice(0);
  expect((await managerAttention()).keys).toHaveLength(0);
  alerts.push({ title: "Booking", detail: "Review", serious: true });
  const current = await managerAttention();
  expect(current.keys).toHaveLength(1);
  expect(JSON.stringify(current)).not.toContain("Booking");
  const { hasNew } = await import("./attention");
  expect(hasNew(current, { asOf: 0, keys: [] })).toBe(true);
  expect(hasNew(current, current)).toBe(false);
  expect(hasNew({ ...current, keys: [] }, current)).toBe(false);
  expect(
    hasNew({ ...current, keys: [...current.keys, "another"] }, current),
  ).toBe(true);
  alerts.splice(0, 1, ...old);
  recover.push(...oldRecovery);
  legal.alerts.push(...savedAlerts);
  legal.recover.push(...savedRecovery);
  await expect(
    managerDates({ ...span, through: addDays(through, 1) }),
  ).rejects.toThrow();
});
