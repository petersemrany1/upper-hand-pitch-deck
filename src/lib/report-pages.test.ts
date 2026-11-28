import { describe, expect, test } from "bun:test";
import { collectReportPages } from "./report-pages";

describe("complete reporting pagination", () => {
  test("does not skip new records after an incomplete parallel batch", async () => {
    const requested: number[] = [];
    const result = await collectReportPages(async page => {
      requested.push(page);
      // Count reports two pages; a third page arrived while those were read.
      return { data: page < 3 ? [page * 2, page * 2 + 1] : [], error: null, count: 4 };
    }, 2);
    expect(result).toEqual([0, 1, 2, 3, 4, 5]);
    expect(requested).toEqual([0, 1, 2, 3]);
  });
  test("does not silently truncate at 100 pages", async () => {
    const result = await collectReportPages(async page => ({ data: page < 105 ? [page] : [], error: null, count: 105 }), 1);
    expect(result).toEqual(Array.from({ length: 105 }, (_, i) => i));
  });
  test("reads all pages when an exact count is unavailable", async () => {
    expect(await collectReportPages(async page => ({ data: page < 3 ? [page] : [], error: null }), 1)).toEqual([0, 1, 2]);
  });
  test("rejects a failed later page instead of returning a misleading total", async () => {
    await expect(collectReportPages(async page => page === 1
      ? { data: null, error: { message: "unavailable" } }
      : { data: [1], error: null, count: 2 }, 1)).rejects.toThrow("unavailable");
  });
  test("missing page data is not a verified zero", async () => {
    await expect(collectReportPages(async () => ({ data: null, error: null }))).rejects.toThrow("no page data");
    expect(await collectReportPages(async () => ({ data: [], error: null }))).toEqual([]);
  });
});
