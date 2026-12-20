// Speed-only helpers for reading many rows. They return exactly what the
// one-page-at-a-time loops returned (same rows, same order); they just ask
// for several pages / chunks at once instead of waiting for each in turn.

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Reads every row of a paged query. `read(from, to)` must return the rows in
 * that inclusive range of a stably ordered query. Fetches `wave` pages at a
 * time and stops at the first short page, keeping rows in page order.
 */
export async function readAllPages<T>(
  read: (from: number, to: number) => Page<T>,
  pageSize: number,
  wave = 6,
): Promise<T[]> {
  const rows: T[] = [];
  for (let first = 0; ; first += wave) {
    const pages = await Promise.all(
      Array.from({ length: wave }, (_, i) => {
        const start = (first + i) * pageSize;
        return Promise.resolve(read(start, start + pageSize - 1));
      }),
    );
    for (const page of pages) {
      if (page.error) throw page.error;
      if (!page.data) throw new Error("Missing report page");
      const data = page.data;
      rows.push(...data);
      if (data.length < pageSize) return rows;
    }
  }
}

/** Runs `fn` over fixed-size slices of `items`, a few at a time, results in slice order. */
export async function mapChunks<I, R>(
  items: readonly I[],
  size: number,
  fn: (slice: I[]) => Promise<R>,
  concurrency = 6,
): Promise<R[]> {
  const slices: I[][] = [];
  for (let i = 0; i < items.length; i += size) slices.push(items.slice(i, i + size));
  const out = new Array<R>(slices.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, slices.length) }, async () => {
      while (next < slices.length) {
        const i = next++;
        out[i] = await fn(slices[i]);
      }
    }),
  );
  return out;
}
