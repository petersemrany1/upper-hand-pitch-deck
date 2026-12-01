import { expect, test } from "bun:test";
import {
  personalTextIds,
  type ConversationText,
} from "./personal-conversation";

test("different lines to a shared contact are independent and ambiguous or automatic replies stay in All", () => {
  const text = (
    id: string,
    sender: string | null,
    line: string | null,
    extra: Partial<ConversationText> = {},
  ): ConversationText => ({
    id,
    group: "shared",
    at: id,
    sender,
    direction: sender ? "outbound" : "inbound",
    line,
    ...extra,
  });
  const rows = [
    text("01", "nina", "111"),
    text("02", "bec", "222"),
    text("03", null, "111"),
    text("04", null, "222"),
    text("05", null, null),
    text("06", "bec", "111", { failed: true }),
    text("07", null, "111"),
    text("08", "nina", "111", { automated: true }),
    text("09", null, "111"),
    text("10", null, "333", { recipient: "bec" }),
  ];
  expect([...personalTextIds(rows, "nina")]).toEqual(["01", "03", "07"]);
  expect([...personalTextIds(rows, "bec")]).toEqual(["02", "04", "06", "10"]);
});
