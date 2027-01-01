import { test, expect, mock } from "bun:test";
import { hairZeroDays } from "./hair-spend-coverage";
const first = "2027-01-01",
  next = "2027-01-02";
test("a verified pause covers the missing dates without inventing spend rows", async () => {
  const read = mock(async () => []);
  const days = new Set<string>();
  expect(await hairZeroDays(days, first, next, read)).toEqual([first, next]);
  expect(days.size).toBe(0);
  expect(read).toHaveBeenCalledWith(first, next);
  expect(await hairZeroDays(new Set([first, next]), first, next, read)).toEqual([]);
  expect(read).toHaveBeenCalledTimes(1);
});
test("a paid day, incomplete Meta history, invalid costs and access failures never become zeros", async () => {
  expect(await hairZeroDays(new Set(), first, next, async () => [{ day: next, cents: 1 }])).toEqual([first]);
  expect(await hairZeroDays(new Set(), first, next, async () => [{ day: first, cents: NaN }])).toEqual([]);
  expect(
    await hairZeroDays(new Set(), first, next, async () => {
      throw Error("partial");
    }),
  ).toEqual([]);
});
