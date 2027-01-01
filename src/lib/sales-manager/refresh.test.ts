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
  const { managerBoard, askManager, runTicket } =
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
  await runTicket("allowed");
  expect(store.report?.reports.hair[30].priority.key).toBe("depth");
  expect(store.report?.reports.legal[30].priority.key).toBe("conversion");
  await runTicket("allowed");
  expect(reads).toBe(2);
  expect(rawReads).toBe(2);
  expect(JSON.stringify(store)).not.toContain("Raw transcript");
  revision = "two";
  ticket = "changed";
  await runTicket("changed");
  expect(rawReads).toBe(4);
  const saved = store.report;
  partial = true;
  ticket = "new";
  await expect(runTicket("new")).rejects.toThrow();
  expect(store.report).toBe(saved);
  expect(store.lease).toBeNull();
  store.started_at = new Date(now - 31 * 86400000).toISOString();
  expect((await managerBoard()).asOf).toBe(saved?.asOf);
});
