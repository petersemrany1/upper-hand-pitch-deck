import { expect, test } from "bun:test";
import { sendCurrentReminder } from "./current-delivery.ts";

test("a reminder prepared before rescheduling never reaches the SMS provider", async () => {
  let sent = 0;
  const result = await sendCurrentReminder({ isCurrent: async () => false, send: async () => { sent++; return { ok: true }; } });
  expect(result.ok).toBe(false); expect(result.error).toContain("Outdated text was not sent"); expect(sent).toBe(0);
});
test("failure to verify the current booking fails closed", async () => {
  let sent = 0;
  const result = await sendCurrentReminder({ isCurrent: async () => { throw new Error("offline"); }, send: async () => { sent++; return { ok: true }; } });
  expect(result.ok).toBe(false); expect(sent).toBe(0);
});
test("a current reminder sends exactly once after final verification", async () => {
  const order: string[] = [];
  const result = await sendCurrentReminder({ isCurrent: async () => { order.push("verify"); return true; }, send: async () => { order.push("send"); return { ok: true, sid: "fixture" }; } });
  expect(result.ok).toBe(true); expect(order).toEqual(["verify", "send"]);
});
