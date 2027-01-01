import type { Row } from "../ad-doctor/engine";
export type Point = { second: number; end: number | null; percent: number };
const times = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 20, 25, 30, 40, 50, 60,
];
export function points(raw: unknown): Point[] {
  if (!Array.isArray(raw)) return [];
  const entries = raw.filter(
    (v) => v?.action_type === "video_view" || !v?.action_type,
  );
  if (entries.length !== 1 || !Array.isArray(entries[0]?.value)) return [];
  const values = entries[0].value;
  if (values.length > times.length) return [];
  return values.flatMap((x: unknown, i: number) => {
    if (
      typeof x !== "number" &&
      (typeof x !== "string" || !/^\d+(\.\d+)?$/.test(x))
    )
      return [];
    const percent = Number(x);
    return percent >= 0 && percent <= 100
      ? [{ second: times[i], end: times[i + 1] ?? null, percent }]
      : [];
  });
}
export function biggestDrop(data: Point[], duration?: number) {
  const candidates = data.flatMap((a, i) => {
    const b = data[i + 1];
    if (
      !b ||
      a.end !== b.second ||
      b.second > 14 ||
      a.percent <= b.percent ||
      (duration && b.second >= duration)
    )
      return [];
    return [
      {
        from: a.second,
        to: b.second,
        loss: Math.round((a.percent - b.percent) * 100) / 100,
      },
    ];
  });
  return candidates.sort((a, b) => b.loss - a.loss)[0];
}
export type Stats = {
  id: string;
  impressions: number;
  hooks: number | null;
  holds: number | null;
  curve?: Point[];
  milestones?: (number | null)[];
};
export function metrics(
  row: Row,
  stats: Stats | undefined,
  unreliable: boolean,
) {
  const s = row.now,
    use = stats?.id === row.id && !row.changed ? stats : undefined;
  const hook =
    use && use.hooks !== null && use.impressions > 0
      ? use.hooks / use.impressions
      : null;
  const hold =
    use && use.holds !== null && use.hooks !== null && use.hooks > 0
      ? use.holds / use.hooks
      : null;
  const blocked =
    unreliable || row.spendUnavailable || row.unverifiedCost || !s.spend;
  return {
    hook,
    hold,
    cost: blocked ? null : s.cost,
    contribution: blocked ? null : s.contribution,
  };
}
export function callThemes(events: Row["events"]) {
  const themes = new Map<
    string,
    { theme: string; leads: number; shows: number; missed: number }
  >();
  for (const e of events) {
    for (const theme of new Set(e.calls.flatMap((c) => c.topics))) {
      const r = themes.get(theme) || { theme, leads: 0, shows: 0, missed: 0 };
      r.leads++;
      r.shows += +e.showed;
      r.missed += +e.missed;
      themes.set(theme, r);
    }
  }
  return [...themes.values()].sort((a, b) => b.leads - a.leads);
}
