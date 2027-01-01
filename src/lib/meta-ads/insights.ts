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

// Include the opening, the largest measured drop, and checkpoints across the body.
// Do not interpolate the retention series or treat sampled frames as continuous footage.
export function sampleTimes(duration: number, dip?: number) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  return [
    ...new Set(
      [
        0.03,
        1,
        2,
        3,
        5,
        8,
        ...(dip === undefined ? [] : [dip - 0.3, dip + 0.3]),
        ...[0.25, 0.45, 0.6, 0.75, 0.9, 0.98].map((f) => duration * f),
      ]
        .map((n) => Math.max(0, Math.floor(n * 100) / 100))
        .filter((n) => n < duration),
    ),
  ].sort((a, b) => a - b);
}
type Word = { word: string; start: number; end: number };
export function spokenLines(words: Word[], duration: number) {
  const lines: { start: number; end: number; text: string }[] = [];
  for (const { word, start, end } of words) {
    if (
      !word.trim() ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start ||
      start >= duration ||
      end > duration + 0.25 ||
      word.length > 140
    )
      continue;
    const last = lines.at(-1);
    if (
      last &&
      start >= last.start &&
      start - last.end < 0.5 &&
      end - last.start <= 1.25 &&
      Math.floor(start) === Math.floor(last.start) &&
      last.text.length + word.length < 155
    ) {
      last.text += " " + word.trim();
      last.end = Math.min(duration, Math.max(last.end, end));
    } else
      lines.push({ text: word.trim(), start, end: Math.min(end, duration) });
  }
  return lines;
}
