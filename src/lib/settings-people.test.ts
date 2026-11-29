import { describe, expect, test } from "bun:test";
import { peopleByLogin } from "./settings-people";
const row = (id: string, email: string | null, name = "Nina") => ({
  id,
  email,
  name,
});
describe("team directory identity", () => {
  test("joins the verified Nina logins and matches ordinary emails case insensitively", () => {
    const h = [
      row("h", "sinclair.nina1@gmail.com"),
      row("h2", " BEC@example.org ", "Bec"),
    ];
    const l = [
      row("l", "NINA@bold-marketing.com.au"),
      row("l2", "bec@example.org", "Bec"),
    ];
    expect(peopleByLogin(h, l).map((p) => [p.hair?.id, p.legal?.id])).toEqual([
      ["h2", "l2"],
      ["h", "l"],
    ]);
  });
  test("keeps ambiguous, unlinked and same-name accounts separate", () => {
    const people = peopleByLogin(
      [row("1", "shared@a.org"), row("2", null)],
      [
        row("3", "shared@a.org"),
        row("4", "shared@a.org"),
        row("5", null),
        row("6", "other@a.org"),
      ],
    );
    expect(people).toHaveLength(6);
    expect(people.some((p) => p.hair && p.legal)).toBe(false);
  });
});
