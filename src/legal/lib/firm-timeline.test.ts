import { describe, expect, test } from "bun:test";
import { contractEventItem, offerActivityItem, offerReminderItem, waJobItems, watchItems, type WaJobRow } from "./firm-timeline";

const job = (over: Partial<WaJobRow>): WaJobRow => ({
  id: "j",
  parent_id: null,
  phase: "booked",
  status: "delivered",
  variant: "booked",
  reason: null,
  due_at: null,
  submitted_at: "2026-12-08T22:44:00Z",
  approved_at: "2026-12-08T22:43:00Z",
  updated_at: "2026-12-08T22:45:00Z",
  body: "Hi John",
  ...over,
});

describe("firm timeline", () => {
  test("an approved WhatsApp video shows as sent with its delivery status", () => {
    const [item] = waJobItems([job({})]);
    expect(item).toMatchObject({ kind: "whatsapp", title: "WhatsApp walkthrough video sent", status: "Delivered", body: "Hi John" });
  });
  test("a follow-up text waiting for approval says so; sent ones stay out (they're texts)", () => {
    const items = waJobItems([
      job({ id: "a", parent_id: "j", status: "review", submitted_at: null, due_at: "2026-12-09T02:46:00Z" }),
      job({ id: "b", parent_id: "j", status: "accepted" }),
    ]);
    expect(items.map((i) => i.title)).toEqual(["Follow-up text is waiting for your approval"]);
  });
  test("contract steps, payments and reminders get plain labels", () => {
    expect(offerActivityItem({ at: "x", kind: "Draft saved" }, "1")?.title).toBe("Proposal prepared");
    expect(offerActivityItem({ at: "x", kind: "Annature emailed the agreement" }, "1")).toBeNull();
    expect(offerActivityItem({ at: "x", kind: "Awaiting Peter's countersignature" }, "1")?.title).toContain("countersign");
    expect(offerActivityItem({ at: "x", kind: "Block 1: paid" }, "1")?.title).toBe("Payment received (invoice 1)");
    expect(offerActivityItem({ at: "x", kind: "Something internal" }, "1")).toBeNull();
    expect(offerReminderItem({ id: "o", step: "3", channel: "email", state: "submitted", updated_at: "x" })?.title).toBe("Contract reminder emailed");
    expect(offerReminderItem({ id: "o", step: "3", channel: "email", state: "skipped", updated_at: "x" })).toBeNull();
    expect(contractEventItem({ id: "c", kind: "reminder_sent", detail: { kind: "payment" }, created_at: "x" })?.title).toBe("Payment reminder sent");
  });
  test("walkthrough views", () => {
    expect(watchItems([{ token: "t", label: null, opened_at: "a", played_at: "b", watched_ms: 150_000 }])[0].title).toBe(
      "Watched the walkthrough video · 3 min",
    );
  });
});
