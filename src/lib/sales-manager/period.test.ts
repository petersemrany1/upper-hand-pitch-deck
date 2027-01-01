import { test, expect } from "bun:test";
import { lengthInDays, selectedDates, validSpan, choices } from "./period";
import { sydneyTodayISO } from "../timezone";
import { sessionReader } from "./reader";
import type { Board } from "./model";
test("Sydney presets start weeks on Monday and cross calendar boundaries", () => {
  const today = sydneyTodayISO(new Date("2027-01-01T14:00:00Z"));
  expect(today).toBe("2027-01-02");
  const expected = [
    ["2027-01-02", today],
    ["2027-01-01", "2027-01-01"],
    ["2026-12-28", today],
    ["2026-12-21", "2026-12-27"],
    ["2026-12-27", today],
    ["2027-01-01", today],
    ["2026-12-01", "2026-12-31"],
    ["2026-12-04", today],
    ["2026-10-05", today],
    ["2027-01-01", today],
    ["2026-10-01", "2026-12-31"],
    ["2027-01-01", today],
    ["2026-01-01", "2026-12-31"],
  ];
  choices.slice(0, -1).forEach((choice, i) => {
    const dates = selectedDates(choice, today);
    expect([dates.from, dates.through]).toEqual(expected[i]);
    expect(validSpan(dates, today)).toBe(true);
  });
  expect(lengthInDays(selectedDates("Last year", "2025-04-06"))).toBe(366);
  expect(lengthInDays(selectedDates("This week", "2026-10-04"))).toBe(7);
  expect(validSpan({ from: "2026-02-30", through: today }, today)).toBe(false);
  expect(validSpan({ from: today, through: "2027-01-04" }, today)).toBe(false);
  expect(validSpan({ from: "2024-01-01", through: today }, today)).toBe(false);
});
test("only the same session shares requests, and a rejected read clears recent private results", async () => {
  const fresh = { asOf: Date.now() } as Board,
    stale = { asOf: Date.now() - 3600000 } as Board;
  let denied = false,
    reads = 0,
    updates = 0;
  const forSession = sessionReader(
    async () => {
      reads++;
      if (denied) throw Error("No access");
      return stale;
    },
    async () => {
      updates++;
      return fresh;
    },
  );
  const owner = {};
  const a = forSession(owner),
    b = forSession({});
  await Promise.all([a.load(), forSession(owner).load()]);
  expect(reads).toBe(1);
  expect(a.peek()).toBe(stale);
  expect(b.peek()).toBeUndefined();
  await Promise.all([a.update(stale), a.update(stale)]);
  expect(updates).toBe(1);
  expect(a.peek()).toBe(fresh);
  await a.update(fresh);
  expect(updates).toBe(1);
  expect(await a.load()).toBe(fresh);
  denied = true;
  await expect(a.load()).rejects.toThrow();
  expect(a.peek()).toBeUndefined();
});
