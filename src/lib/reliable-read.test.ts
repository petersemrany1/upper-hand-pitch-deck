import { expect, test } from "bun:test";
import { reliableRead } from "./reliable-read";
test("temporary network error recovers on the next read", async () => {
  let calls = 0;
  expect(
    await reliableRead(async () => {
      if (!calls++) throw new TypeError("Load failed");
      return 0;
    }),
  ).toBe(0);
  expect(calls).toBe(2);
});
test("cancelled reads and access errors cannot trigger retries", async () => {
  let calls = 0;
  for (const error of [
    { status: 403, message: "Failed to fetch" },
    { message: "permission denied" },
    { status: 503 },
  ])
    await expect(
      reliableRead(
        async () => {
          calls++;
          throw error;
        },
        20,
        () => error.status !== 503,
      ),
    ).rejects.toBe(error);
  expect(calls).toBe(3);
});
test("an indefinitely stalled read times out with one retry", async () => {
  let calls = 0;
  await expect(
    reliableRead(() => {
      calls++;
      return new Promise(() => {});
    }, 5),
  ).rejects.toThrow("timed out");
  expect(calls).toBe(2);
});
