import { describe, expect, test } from "bun:test";
import { mapChunks, readAllPages } from "./parallel-reads";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);
const reader = (rows: number[], seen: [number, number][] = []) => (a: number, b: number) => {
  seen.push([a, b]);
  return Promise.resolve({ data: rows.slice(a, b + 1), error: null });
};

describe("readAllPages gives the same rows, in order, as reading one page at a time", () => {
  for (const n of [0, 1, 499, 500, 501, 1999, 2000, 2001, 4500])
    test(`${n} rows`, async () => {
      expect(await readAllPages(reader(table(n)), 500)).toEqual(table(n));
    });
  test("errors still surface", async () => {
    await expect(readAllPages(() => Promise.resolve({ data: null, error: new Error("nope") }), 10)).rejects.toThrow("nope");
  });
});
test("mapChunks keeps slice order and covers every item", async () => {
  const items = table(1234);
  const out = await mapChunks(items, 100, async s => {
    await new Promise(r => setTimeout(r, Math.random() * 5));
    return s;
  });
  expect(out.flat()).toEqual(items);
  expect(await mapChunks([], 100, async s => s)).toEqual([]);
});

test("a missing page must not become a partial appointment list",async()=>{
 await expect(readAllPages(a=>Promise.resolve({data:a===0?[1,2]:null,error:null}),2,1)).rejects.toThrow("Missing report page");
});
