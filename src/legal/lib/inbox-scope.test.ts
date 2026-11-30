import { describe, expect, test } from "bun:test";
import { inboxLeadSet } from "./inbox.functions";

describe("Legal Inbox: who sees what", () => {
  test("admins see everything", () => {
    expect(inboxLeadSet({ all: true, lead_ids: [] })).toBeNull();
  });
  test("reps see only their own clients", () => {
    expect([...inboxLeadSet({ all: false, lead_ids: ["a", "b"] })!]).toEqual(["a", "b"]);
  });
  test("anything unexpected shows nothing, never everything", () => {
    for (const v of [null, undefined, "x", {}, { all: "true" }, { lead_ids: "a" }]) {
      expect(inboxLeadSet(v)!.size).toBe(0);
    }
  });
});
