import { expect, test } from "bun:test";
import {
  changeHairTab,
  defaultTabsForRole,
  resolveAllowedTabs,
  tabForPath,
} from "./tab-access";

test("turning off the last page survives a reload while existing empty overrides keep their defaults", () => {
  expect(resolveAllowedTabs("rep", [])).toEqual(defaultTabsForRole("rep"));
  const none = changeHairTab("rep", ["training"], "training", false);
  expect(resolveAllowedTabs("rep", none)).toEqual([]);
  expect(
    resolveAllowedTabs("rep", changeHairTab("rep", none, "recordings", true)),
  ).toEqual(["recordings"]);
});
test("one toggle preserves unrelated pages and keeps the legacy To Do alias in sync", () => {
  const tabs = changeHairTab(
    "rep",
    ["training", "chase_queue", "sales_portal"],
    "todo",
    false,
  );
  expect(resolveAllowedTabs("rep", tabs)).toEqual(["training", "sales_portal"]);
  expect(() => changeHairTab("admin", null, "training", false)).toThrow();
  expect(() => changeHairTab("rep", null, "numbers", true)).toThrow();
});
test("direct page URLs use the same checkbox as their menu entries", () => {
  expect(tabForPath("/my-recordings")).toBe("recordings");
  expect(tabForPath("/crm")).toBe("clinics");
  expect(tabForPath("/training/practice-call")).toBe("training");
  expect(tabForPath("/sales-test-leads")).toBe("sales_test_leads");
});
