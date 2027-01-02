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
// The retention series is normalised. It never provides a viewer count.
export function retentionEvidence(data: Point[], dip = biggestDrop(data)) {
  if (!dip) return;
  const start = data.find((p) => p.second === dip.from)!.percent;
  const end = data.find((p) => p.second === dip.to)!.percent;
  return `Retention fell from ${start}% at ${dip.from}s to ${end}% at ${dip.to}s, a drop of ${dip.loss} percentage ${dip.loss === 1 ? "point" : "points"}. Viewer count unknown.`;
}

export function visualTest(scope: "cover" | "preview") {
  return scope === "cover"
    ? "Keep this cover as A. For B, use a tighter crop of the same image. Keep the video, audience and budget identical. Compare three-second plays per impression on placements that show the cover, then check cost per attended appointment."
    : "Keep the original opening as A. For B, add a short headline summarising the offer for the first two seconds. Keep the audio, remaining edit, audience and budget identical. Compare three-second plays per impression, then check cost per attended appointment.";
}

// Very small Meta thumbnails identify an ad, but are poor visual evidence.
export function coverReference(width: number, height: number) {
  if (Number.isFinite(width) && Number.isFinite(height) && Math.min(width, height) >= 180)
    return null;
  const unavailable = { start: 0, end: 0, note: "Unavailable" };
  return {
    hook: {
      ...unavailable,
      note: "This thumbnail is too small for a reliable visual review. It is shown for reference only.",
    },
    body: unavailable,
    cta: unavailable,
    captions: [],
    delivery: "",
    pacing: "",
    test: visualTest("cover"),
  };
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

// Gate speech recognition on sustained signal, not a decoding success or file size.
// A single click or digital silence must not become words in the review.
export function hasAudio(samples: Float32Array, rate: number) {
  if (!Number.isFinite(rate) || rate <= 0) return false;
  const width = Math.max(1, Math.round(rate * 0.02));
  let blocks = 0;
  for (let start = 0; start + width <= samples.length; start += width) {
    let sum = 0;
    for (let i = start; i < start + width; i++) sum += samples[i] * samples[i];
    if (sum / width >= 0.000001 && ++blocks >= 4) return true;
  }
  return false;
}

export function topicMoments(
  transcript: string,
  duration: number,
  topics: (statement: string) => string[],
) {
  const index = new Map<string, number>();
  for (const line of transcript.split(/\r?\n/)) {
    const m = line.match(
      /^\[(\d+(?:\.\d+)?)[–-](\d+(?:\.\d+)?)\]\s*Speaker [\w-]+:\s*(.+)$/i,
    );
    if (!m) continue;
    const from = Number(m[1]),
      end = Number(m[2]);
    if (
      !Number.isFinite(duration) ||
      end <= from ||
      end > duration ||
      end - from > 25
    )
      continue;
    for (const topic of topics(m[3]))
      if (!index.has(topic)) index.set(topic, from);
  }
  return [...index].map(([topic, second]) => ({ topic, second }));
}

// Use the conversation itself when available. Data field names, boolean flags
// and transcript metadata are not things a caller or a rep said.
export function callText(c: {
  transcript?: string | null;
  call_analysis?: unknown;
  summary?: unknown;
}) {
  const analysis =
    typeof c.call_analysis === "object" && c.call_analysis !== null
      ? (c.call_analysis as Record<string, unknown>)
      : undefined;
  const transcript = [c.transcript, analysis?.transcript].find(
    (t): t is string => typeof t === "string" && !!t.trim(),
  );
  if (transcript) return transcript.trim();
  return [
    c.summary,
    typeof c.call_analysis === "string" ? c.call_analysis : undefined,
    analysis?.summary,
    analysis?.patient_summary,
    analysis?.notes,
    analysis?.no_sale_reason,
    analysis?.pain_points,
  ]
    .flatMap((v) => (Array.isArray(v) ? v : [v]))
    .filter((t): t is string => typeof t === "string" && !!t.trim())
    .join(" ")
    .trim();
}

// Compare each pixel against the first, with a small margin for video compression.
// Do not ask a model to read text from a uniformly coloured frame.
export function plainFrame(rgba: Uint8ClampedArray) {
  if (rgba.length < 4 || rgba.length % 4 !== 0) return false;
  for (let i = 4; i < rgba.length; i += 4) {
    if (
      Math.abs(rgba[i] - rgba[0]) > 4 ||
      Math.abs(rgba[i + 1] - rgba[1]) > 4 ||
      Math.abs(rgba[i + 2] - rgba[2]) > 4
    )
      return false;
  }
  return true;
}
