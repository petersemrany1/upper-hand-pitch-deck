import { addDays } from "./reporting-period";

type Live = (from: string, through: string) => Promise<{ day: string; cents: number }[]>;

// Only a completed, reconciled Meta account report can close a gap in the
// ad-level import. A day with spend but no imported ads stays unresolved.
// Coverage is separate from delivery so no fake ad or spend is ever added.
export async function hairZeroDays(recorded: Set<string>, from: string, through: string, read: Live) {
  const missing: string[] = [];
  for (let d = from; d <= through; d = addDays(d, 1)) {
    if (!recorded.has(d)) missing.push(d);
  }
  if (!missing.length) return [];
  const first = missing[0],
    last = missing[missing.length - 1];
  try {
    const rows = await read(first, last);
    const paid = new Set<string>();
    for (const { day, cents } of rows) {
      if (!Number.isSafeInteger(cents) || cents < 0 || !day || day < first || day > last) return [];
      if (cents > 0) paid.add(day);
    }
    return missing.filter((d) => !paid.has(d));
  } catch {
    return [];
  }
}
