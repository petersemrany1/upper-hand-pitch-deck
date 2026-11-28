type Page<T> = { data: T[] | null; error: { message: string } | null; count?: number | null };

/** Read every page, including records appended after the initial count.
 * A failed/missing page is not a valid zero and must never produce a partial total.
 */
export async function collectReportPages<T>(
  read: (page: number, count: boolean) => PromiseLike<Page<T>>,
  size = 1000,
): Promise<T[]> {
  const checked = async (page: number, count = false) => {
    const result = await read(page, count);
    if (result.error) throw new Error(result.error.message);
    if (!result.data) throw new Error("Reporting query returned no page data");
    return { rows: result.data, count: result.count };
  };
  const first = await checked(0, true);
  const rows = [...first.rows];
  if (first.rows.length < size) return rows;
  const knownPages = Math.ceil((first.count ?? size) / size);
  let nextPage = 1;
  while (nextPage < knownPages) {
    const batchSize = Math.min(6, knownPages - nextPage);
    const batch = await Promise.all(Array.from({ length: batchSize }, (_, i) => checked(nextPage + i)));
    for (const page of batch) rows.push(...page.rows);
    nextPage += batchSize;
  }
  // Advance by the actual last batch size, never by six when fewer were read.
  for (;;) {
    const page = await checked(nextPage++);
    rows.push(...page.rows);
    if (page.rows.length < size) return rows;
  }
}
