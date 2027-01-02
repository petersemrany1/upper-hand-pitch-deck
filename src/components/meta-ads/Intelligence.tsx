import { useEffect, useRef, useState, useMemo } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  analyseDoctorVideo,
  reviewAdSamples,
  askDoctor,
  creativeData,
  getDoctorVideo,
  getAdPreview,
  reviewDoctorCall,
  listenToAdCall,
} from "@/lib/ad-doctor/doctor.functions";
import { compare, money, type Row } from "@/lib/ad-doctor/engine";
import type { Brand } from "../../../supabase/functions/_shared/meta-ads/plan";
import {
  biggestDrop,
  retentionEvidence,
  visualTest,
  coverReference,
  sampleTimes,
  hasAudio,
  plainFrame,
  callThemes,
  metrics,
  type Stats,
} from "@/lib/meta-ads/insights";
import { metadata, render } from "../ad-doctor/render";
import { Field, Spinner, Notice } from "./fields";
import { CirclePlay, Sparkles, RefreshCw } from "lucide-react";

type Data = Awaited<ReturnType<typeof creativeData>>;
type Review = Awaited<ReturnType<typeof analyseDoctorVideo>>;
type Scene = Review & {
  duration: number;
  manual: boolean;
  limited?: "cover" | "preview";
  previewSrc?: string;
  sound: "present" | "quiet" | "unavailable";
};
type Operation = "ideas" | "script" | "compare" | "question";
type Detail = {
  row: Row;
  stats?: Stats;
  hook: number | null;
  hold: number | null;
  cost: number | null;
  contribution: number | null;
};
const rate = (v: number | null) =>
  v === null ? "—" : (100 * v).toFixed(1) + "%";
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Unable to complete that review.";
async function checkSound(blob: Blob) {
  try {
    const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(
      await blob.arrayBuffer(),
    );
    for (let c = 0; c < audio.numberOfChannels; c++) {
      if (hasAudio(audio.getChannelData(c), audio.sampleRate))
        return "present" as const;
    }
    return "quiet" as const;
  } catch {
    // This includes videos with no audio track or an unsupported codec.
    return "unavailable" as const;
  }
}
async function sampleFrames(
  url: string,
  duration: number,
  signal: AbortSignal,
  dip?: number,
) {
  const v = document.createElement("video"),
    canvas = document.createElement("canvas");
  v.preload = "auto";
  v.muted = true;
  v.playsInline = true;
  function wait(event: string, begin: () => void) {
    signal.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(failed, 12000);
      function clean() {
        clearTimeout(timer);
        v.removeEventListener(event, done);
        v.removeEventListener("error", failed);
        signal.removeEventListener("abort", failed);
      }
      function failed() {
        clean();
        reject(Error("Could not sample frames. Try an H.264 MP4 file."));
      }
      function done() {
        clean();
        resolve();
      }
      v.addEventListener(event, done);
      v.addEventListener("error", failed);
      signal.addEventListener("abort", failed);
      begin();
    });
  }
  try {
    await wait("loadeddata", () => {
      v.src = url;
    });
    const scale = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Cannot read video frames.");
    const frames = [];
    for (const time of sampleTimes(duration, dip)) {
      if (v.currentTime !== time)
        await wait("seeked", () => {
          v.currentTime = time;
        });
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      frames.push({
        time,
        jpeg: canvas.toDataURL("image/jpeg", 0.7),
        plain: plainFrame(
          ctx.getImageData(0, 0, canvas.width, canvas.height).data,
        ),
      });
    }
    return frames;
  } finally {
    v.removeAttribute("src");
    v.load();
  }
}
export function Intelligence({
  business,
  sample,
}: {
  business: Brand;
  sample?: Data;
}) {
  const [days, period] = useState(business === "legal" ? 90 : 30),
    [refresh, reload] = useState(0);
  return (
    <div className="ma-app mb-intel">
      <header className="ma-header">
        <div>
          <span className="ma-eyebrow">CREATIVE PERFORMANCE</span>
          <h1>Ad Intelligence</h1>
        </div>
        <div className="mb-line">
          <select
            aria-label="Report period"
            value={days}
            onChange={(e) => period(+e.target.value)}
          >
            {[7, 14, 30, 60, 90, 180, 365].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <button
            className="ma-icon-btn"
            aria-label="Refresh results"
            onClick={() => reload((n) => n + 1)}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </header>
      <Report
        key={business + ":" + days + ":" + refresh}
        business={business}
        days={days}
        sample={sample}
      />
    </div>
  );
}
function Report({
  business,
  days,
  sample,
}: {
  business: Brand;
  days: number;
  sample?: Data;
}) {
  const request = useServerFn(creativeData);
  const [data, set] = useState<Data | undefined>(sample),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    if (!sample)
      void request({ data: { business, days } }).then(
        (v) => {
          if (active) set(v);
        },
        (e) => {
          if (active) fail(message(e));
        },
      );
    return () => {
      active = false;
    };
  }, [business, days, sample]);
  if (error)
    return (
      <Notice tone="error">
        {error} Check the account connection and refresh.
      </Notice>
    );
  if (!data)
    return (
      <Spinner label="Matching Meta videos, lead sources and appointment outcomes…" />
    );
  return (
    <Findings data={data} days={days} business={business} demo={!!sample} />
  );
}
function Findings({
  data,
  days,
  business,
  demo,
}: {
  data: Data;
  days: number;
  business: Brand;
  demo: boolean;
}) {
  const { feed, video, curves, sampledReview } = data;
  const canReview = feed.features?.video || sampledReview;
  const [city, market] = useState(""),
    [order, sort] = useState("shows"),
    [choice, choose] = useState(""),
    [query, search] = useState("");
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [scenes, save] = useState<Record<string, Scene>>({}),
    [failures, issues] = useState<Record<string, string>>({});
  const [result, answer] = useState(""),
    [question, ask] = useState(""),
    [assess, setAssess] = useState<Record<string, string>>({});
  const [playback, setPlayback] = useState<{
    id: string;
    audio: string;
    moments: { topic: string; second: number }[];
  } | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const stop = useRef(new AbortController());
  const sampleVideo = useServerFn(reviewAdSamples),
    analyse = useServerFn(analyseDoctorVideo),
    source = useServerFn(getDoctorVideo),
    preview = useServerFn(getAdPreview),
    write = useServerFn(askDoctor),
    privateCall = useServerFn(listenToAdCall),
    call = useServerFn(reviewDoctorCall);
  useEffect(() => {
    stop.current = new AbortController();
    return () => stop.current.abort();
  }, []);
  const report = useMemo(
    () => compare(feed, days, city, "volume"),
    [feed, days, city],
  );
  const bad =
    !!feed.unreliableSpend ||
    feed.gaps.some((d) => d >= report.from && d <= feed.today) ||
    !feed.end ||
    feed.end < report.from ||
    !!(feed.start && feed.start > report.from);
  const all = useMemo(() => {
    const ids = new Map<string, number>();
    for (const a of feed.ads) ids.set(a.id, (ids.get(a.id) || 0) + 1);
    const watches = new Map(video?.map((x) => [x.id, x])),
      timeline = new Map(curves?.map((x) => [x.id, x]));
    return report.rows
      .filter(
        (r) =>
          r.now.spend || r.now.leads || r.now.impressions || watches.has(r.id),
      )
      .map((row) => {
        const w = watches.get(row.id),
          curve = timeline.get(row.id);
        const stats =
          ids.get(row.id) === 1 && !row.changed && (w || curve)
            ? {
                id: row.id,
                impressions: 0,
                hooks: null,
                holds: null,
                ...w,
                ...curve,
              }
            : undefined;
        return { row, stats, ...metrics(row, stats, bad) };
      });
  }, [feed, report, video, curves, bad]);
  const score = (x: Detail) =>
    order === "cost"
      ? x.cost === null
        ? -Infinity
        : -x.cost
      : order === "hook"
        ? (x.hook ?? -Infinity)
        : order === "hold"
          ? (x.hold ?? -Infinity)
          : order === "margin"
            ? (x.contribution ?? -Infinity)
            : x.row.now.shows;
  const rows = all
    .filter((x) =>
      (x.row.name + " " + x.row.set + " " + x.row.campaign)
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => score(b) - score(a) || b.row.now.booked - a.row.now.booked);
  const selected = rows.find((x) => x.row.key === choice) || rows[0];
  const reset = () => {
    setPlayback(null);
    setError("");
    answer("");
    ask("");
  };
  async function task(label: string, op: () => Promise<void>) {
    setError("");
    setBusy(label);
    try {
      await op();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  async function watchOne(r: Row, file?: File) {
    const signal = stop.current.signal;
    if (!canReview)
      throw Error("Video review is unavailable. Check the media connection.");
    if (!file && (!r.video || r.changed))
      throw Error(
        "No verified video. Select the original file to review it separately.",
      );
    let blob: Blob;
    let previewSrc: string | undefined;
    answer("");
    issues((m) => ({ ...m, [r.key]: "" }));
    if (file) blob = file;
    else {
      try {
        const url = await source({
          data: { business, id: r.id, expectedVideo: r.video },
        });
        const res = await fetch(url, {
          signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!res.ok) throw Error("Video unavailable");
        blob = await res.blob();
      } catch (err) {
        signal.throwIfAborted();
        if (
          !sampledReview ||
          !/didn.t return the video|Video unavailable|Failed to fetch|Load failed|NetworkError/i.test(
            message(err),
          )
        )
          throw err;
        const match = await preview({
          data: { business, id: r.id, video: r.video, creative: r.creative },
        });
        if (match.src?.startsWith("data:video/mp4;base64,")) {
          previewSrc = match.src;
          const bytes = Uint8Array.from(atob(match.src.split(",")[1]), (c) =>
            c.charCodeAt(0),
          );
          blob = new Blob([bytes], { type: "video/mp4" });
        } else if (match.poster?.startsWith("data:image/jpeg;base64,")) {
          const image = new Image();
          image.src = match.poster;
          await image.decode();
          signal.throwIfAborted();
          const obs =
            coverReference(image.naturalWidth, image.naturalHeight) ??
            (await sampleVideo({
              data: {
                business,
                scope: "cover",
                sound: "unavailable",
                duration: 1,
                mime: "video/mp4",
                content: "",
                frames: [{ time: 0, jpeg: match.poster }],
              },
            }));
          save((m) => ({
            ...m,
            [r.key]: {
              ...obs,
              manual: false,
              limited: "cover",
              previewSrc: match.poster,
              duration: 0,
              sound: "unavailable",
            },
          }));
          return;
        } else
          throw Error(
            "Meta supplied performance data only. Choose the original file above to review the video separately.",
          );
      }
    }
    const local = URL.createObjectURL(blob);
    try {
      const duration = await metadata(local);
      if (
        blob.size > 13000000 ||
        (sampledReview && blob.type === "video/quicktime") ||
        !["video/mp4", "video/webm", "video/quicktime"].includes(blob.type)
      )
        blob = await render(
          [{ url: local, start: 0, end: duration }],
          signal,
          () => {},
          true,
        );
      if (blob.size > 13000000)
        throw Error("Use a smaller review copy under 13 MB.");
      const sound = sampledReview
        ? await checkSound(blob)
        : ("present" as const);
      const content =
        sound !== "present"
          ? ""
          : await new Promise<string>((resolve, reject) => {
              const f = new FileReader();
              f.onload = () => resolve(String(f.result).split(",")[1]);
              f.onerror = () => reject(Error("Cannot read this video."));
              f.readAsDataURL(blob);
            });
      signal.throwIfAborted();
      const dip = file
        ? undefined
        : biggestDrop(
            all.find((x) => x.row.key === r.key)?.stats?.curve || [],
            duration,
          )?.to;
      const frames = sampledReview
        ? await sampleFrames(local, duration, signal, dip)
        : [];
      if (
        frames.length &&
        frames.every((f) => f.plain) &&
        sound !== "present"
      ) {
        save((m) => {
          const next = { ...m };
          delete next[r.key];
          return next;
        });
        issues((m) => ({
          ...m,
          [r.key]:
            "Every sampled frame was a flat colour. " +
            (sound === "quiet"
              ? "No audible signal detected."
              : "Audio unavailable.") +
            " No text or speech could be verified. No creative assessment was generated.",
        }));
        return;
      }
      const obs = sampledReview
        ? await sampleVideo({
            data: {
              business,
              content,
              sound,
              duration,
              mime: blob.type.startsWith("video/webm")
                ? "video/webm"
                : "video/mp4",
              scope: previewSrc ? "preview" : "video",
              frames: frames.map(({ time, jpeg }) => ({ time, jpeg })),
            },
          })
        : await analyse({
            data: {
              business,
              content,
              duration,
              mime: blob.type as "video/mp4" | "video/webm" | "video/quicktime",
            },
          });
      save((m) => ({
        ...m,
        [r.key]: {
          ...obs,
          duration,
          manual: !!file,
          sound,
          limited: previewSrc ? "preview" : undefined,
          previewSrc,
        },
      }));
      issues((m) => ({ ...m, [r.key]: "" }));
    } finally {
      URL.revokeObjectURL(local);
    }
  }
  const controls = (
    <div className="mb-line mb-controls">
      <input
        type="search"
        placeholder="Find an ad or campaign"
        aria-label="Find an ad"
        value={query}
        disabled={!!busy}
        onChange={(e) => {
          search(e.target.value);
          reset();
        }}
      />
      <select
        aria-label="Location"
        disabled={!!busy}
        value={city}
        onChange={(e) => {
          market(e.target.value);
          reset();
        }}
      >
        <option value="">All locations</option>
        {[...new Set(feed.ads.map((x) => x.city || "Other"))]
          .sort()
          .map((c) => (
            <option key={c}>{c}</option>
          ))}
      </select>
      <select
        aria-label="Rank by"
        value={order}
        disabled={!!busy}
        onChange={(e) => {
          sort(e.target.value);
          choose("");
          reset();
        }}
      >
        <option value="shows">Most attended</option>
        <option value="cost">Lowest cost per show</option>
        <option value="hook">Best hook rate</option>
        <option value="hold">Best hold rate</option>
        <option value="margin">Highest contribution</option>
      </select>
    </div>
  );
  if (!selected)
    return (
      <>
        {controls}
        <Notice>
          No matching ads in this period. Try another location or date range.
        </Notice>
      </>
    );
  const { row: r, stats } = selected,
    s = r.now,
    scene = scenes[r.key],
    themes = callThemes(r.events),
    curve = stats?.curve || [],
    drop = biggestDrop(
      curve,
      scene && !scene.manual && !scene.limited ? scene.duration : undefined,
    );
  const calls = r.events
    .flatMap((e) =>
      e.calls
        .filter((c) => c.recorded)
        .map((c) => ({ ...c, lead: e.lead, showed: e.showed })),
    )
    .sort((a, b) => b.seconds - a.seconds);
  const peers = all.filter(
    (x) =>
      x.row.key !== r.key &&
      x.row.city === r.city &&
      x.row.campaign === r.campaign &&
      (!r.video || x.row.video !== r.video),
  );
  const eligible = rows.filter(
    (x) => x.row.video && !x.row.changed && !scenes[x.row.key],
  );
  const brief = (x: Detail, mode: Operation) => {
    const v = scenes[x.row.key],
      d = biggestDrop(
        x.stats?.curve || [],
        v && !v.manual && !v.limited ? v.duration : undefined,
      );
    return JSON.stringify({
      ad: x.row.name,
      market: x.row.city,
      hook: x.hook,
      hold: x.hold,
      impressions: x.stats?.impressions,
      plays3: x.stats?.hooks,
      thru: x.stats?.holds,
      shows: x.row.now.shows,
      largestEarlyDrop:
        mode === "ideas" || !d
          ? undefined
          : retentionEvidence(x.stats?.curve || [], d),
      topics: callThemes(x.row.events).slice(0, 5),
      observed: v?.limited
        ? {
            source:
              v.limited === "cover"
                ? "Verified cover only, not footage"
                : "Short opening preview only",
            note: v.hook.note,
            missing:
              "No full video, speech, middle or CTA evidence. Never infer what caused a drop.",
          }
        : v
          ? {
              manualUnverified: v.manual,
              sound: v.sound,
              opening: v.hook,
              middle: v.body,
              end: v.cta,
              source: sampledReview
                ? "Sampled stills and automatic transcript only"
                : "Video review",
              delivery: v.delivery,
              words: v.captions.slice(0, 6),
              atDrop:
                !v.manual && d
                  ? v.captions.filter((t) => t.start < d.to && t.end > d.from)
                  : undefined,
            }
          : "No footage reviewed",
    }).slice(0, 2150);
  };
  function generate(mode: Operation, focus?: string) {
    const request = {
      ideas:
        (focus ? "Focus on the selected call topic " + focus + ". " : "") +
        "Give three original opening lines to film and one shared middle that answers a concern. Start with the lines, then cite the linked enquiry count for the theme. Keep each line under 15 words. Do not recap performance. Label these as tests. Topics can include the rep. Never attribute a topic to a caller without speaker evidence. No personal details, promises or claims about the viewer.",
      script:
        "Draft a filmable new hook, body and call to action using linked call themes and observed video evidence. Include delivery and one variable to test.",
      compare:
        "Compare the reviewed ads. Name the words, pacing or visual at the biggest verified dip when available. Give Keep, Change and Test next, plus a replacement opening and middle. Distinguish observation from hypothesis.",
      question: question,
    }[mode];
    const evidence = [
      brief(selected, mode),
      ...peers
        .filter((x) => scenes[x.row.key])
        .slice(0, 5)
        .map((x) => brief(x, mode)),
      ...calls.flatMap((c) => (assess[c.id] ? [assess[c.id]] : [])).slice(0, 4),
    ];
    void task("Checking evidence…", async () => {
      answer("");
      answer(
        await write({
          data: {
            business,
            id: r.key,
            days,
            through: feed.today,
            script: mode === "script",
            creativeTask:
              mode === "script" || mode === "ideas" ? mode : undefined,
            question:
              request.slice(0, 1670) +
              " Use short paragraphs. No invented quotes or testimonials. Topics do not prove objections. Hold is ThruPlays divided by 3-second plays. Only use a measured retention drop with its exact times and units (percentage points). Never infer viewer counts, causation or significance from a drop.",
            notes: evidence,
            watch: true,
            goal: "volume",
            market: city,
            scope: "ad",
          },
        }),
      );
    });
  }
  const disabled = !!busy || demo;
  return (
    <>
      {demo && (
        <Notice>
          Example results. Media, call reviews and AI requests are disabled in
          preview.
        </Notice>
      )}
      {controls}
      {(!video || !curves || bad || report.warnings.length > 0) && (
        <details className="mb-warning">
          <summary>
            {bad
              ? "Spend coverage incomplete · costs withheld"
              : !video
                ? "Watch metrics unavailable"
                : !curves
                  ? "Detailed retention unavailable"
                  : "Data notes"}{" "}
            · {report.unmatched.leads} unmatched enquiries
          </summary>
          {[...new Set(report.warnings)].map((w) => (
            <p key={w}>{w}</p>
          ))}
          <p>
            Missing values appear as dashes. Ambiguous matches stay separate.
          </p>
        </details>
      )}
      <div className="ma-panel mb-scroll mb-board">
        <table>
          <thead>
            <tr>
              {[
                "Ad",
                "Hook",
                "Hold",
                "Leads",
                "Booked",
                "Showed",
                "Pending",
                "Cost / show",
                "Contribution",
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.row.key} data-active={x.row.key === r.key}>
                <td>
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      choose(x.row.key);
                      reset();
                    }}
                  >
                    <b>{x.row.name}</b>
                    <small>
                      {x.row.city} · {x.row.set}
                    </small>
                  </button>
                </td>
                <td>{rate(x.hook)}</td>
                <td>{rate(x.hold)}</td>
                <td>{x.row.now.leads}</td>
                <td>{x.row.now.booked}</td>
                <td>{x.row.now.shows}</td>
                <td>{x.row.now.pending}</td>
                <td>
                  {x.cost === null
                    ? "—"
                    : (x.row.now.resolved < x.row.now.booked ? "Est. " : "") +
                      money(x.cost)}
                </td>
                <td>{x.contribution === null ? "—" : money(x.contribution)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="mb-math">
        <summary>
          How these figures are calculated · {report.from} to {feed.today}
        </summary>
        <p>
          Hook = three-second plays ÷ impressions. Hold = ThruPlays ÷
          three-second plays. For this ad, {stats?.hooks ?? "—"} ÷{" "}
          {stats?.impressions || "—"} = {rate(selected.hook)} and{" "}
          {stats?.holds ?? "—"} ÷ {stats?.hooks ?? "—"} = {rate(selected.hold)}.
        </p>
        <p>
          Numbers cost per show = spend ÷ bookings × resolved bookings ÷
          attended.{" "}
          {selected.cost === null
            ? "Insufficient verified data."
            : money(s.spend) +
              " ÷ " +
              s.booked +
              " × " +
              s.resolved +
              " ÷ " +
              s.attended +
              " = " +
              money(selected.cost)}
          . Outcomes still due or unmarked make this an estimate. Contribution
          uses recorded fees less ad spend and estimated rep costs, before
          overheads.
        </p>
      </details>
      <div className="mb-detail">
        <section className="ma-panel">
          <span className="ma-eyebrow">VIEWER RETENTION</span>
          <h2>{r.name}</h2>
          <small>
            {r.campaign} · {r.city}
          </small>
          {curve.length ? (
            <>
              <div className="mb-curve">
                {curve.map((p) => (
                  <div key={p.second} title={p.percent + "%"}>
                    <small>{Math.round(p.percent)}%</small>
                    <i
                      style={{
                        height: p.percent + "%",
                        background:
                          drop?.to === p.second ? "#d8542b" : undefined,
                      }}
                    />
                    <span>
                      {p.second < 15
                        ? p.second
                        : p.end
                          ? p.second + "–" + p.end
                          : "60+"}
                      s
                    </span>
                  </div>
                ))}
              </div>
              {drop && (
                <p>
                  <b>
                    Largest early drop · {drop.from}–{drop.to}s
                  </b>{" "}
                  · {drop.loss} percentage {drop.loss === 1 ? "point" : "points"}.{" "}
                  {scene && !scene.manual
                    ? scene.captions
                        .filter((c) => c.start < drop.to && c.end > drop.from)
                        .map((c) => c.text)
                        .join(" ")
                    : ""}
                </p>
              )}
              <small>
                Later bars cover wider intervals. A drop shows when viewers
                left. The cause needs a test.
              </small>
            </>
          ) : (
            <p>No verified retention curve for this upload.</p>
          )}
          {stats?.milestones?.some((v) => v !== null) && (
            <div className="mb-line mb-stages">
              {stats.milestones.map((v, i) => (
                <span key={i}>
                  {["Starts", "25%", "50%", "75%", "95%", "End"][i]}{" "}
                  <b>{v ?? "—"}</b>
                </span>
              ))}
            </div>
          )}
          <div className="mb-line">
            <button
              className="ma-btn"
              disabled={disabled || !canReview || !r.video || r.changed}
              onClick={() => void task("Watching this ad…", () => watchOne(r))}
            >
              <CirclePlay size={16} />
              Analyse video
            </button>
            <button
              className="ma-btn"
              disabled={disabled || !canReview || !eligible.length}
              onClick={() =>
                void task("Reviewing footage…", async () => {
                  for (const [i, x] of eligible.entries()) {
                    if (stop.current.signal.aborted) return;
                    setBusy("Watching " + (i + 1) + " of " + eligible.length);
                    try {
                      await watchOne(x.row);
                    } catch (e) {
                      issues((m) => ({ ...m, [x.row.key]: message(e) }));
                    }
                  }
                })
              }
            >
              Review all {eligible.length} eligible ads
            </button>
          </div>
          {sampledReview && !demo && (
            <small>
              If the full video is unavailable, we check for an exact match in
              saved previews and covers. On request, OpenAI reviews the ad’s
              spoken words and sampled frames. Transcripts and timings can
              contain errors. Reviewing multiple ads uses the AI account for
              each video.
            </small>
          )}
          {!canReview && !demo && (
            <p>Video AI isn’t configured for this account.</p>
          )}
          {canReview && !demo && (
            <Field label="Or review an original file separately">
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                disabled={disabled}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file)
                    void task("Reviewing file…", () => watchOne(r, file));
                }}
              />
            </Field>
          )}
          {failures[r.key] && <Notice tone="warning">{failures[r.key]}</Notice>}
          {scene?.limited && (
            <div className="mb-review">
              <strong>
                {scene.limited === "cover"
                  ? "Matched cover only"
                  : "Matched opening preview · " +
                    scene.duration.toFixed(1) +
                    "s"}
              </strong>
              <p>
                The full video was unavailable. Upload the original above to
                assess the spoken hook, middle and close.
              </p>
              {scene.limited === "cover" ? (
                <img
                  alt="Matched ad cover"
                  src={scene.previewSrc}
                  style={{ maxWidth: "100%", maxHeight: 220 }}
                />
              ) : (
                <video
                  controls
                  playsInline
                  muted
                  src={scene.previewSrc}
                  style={{ maxWidth: "100%", maxHeight: 220 }}
                />
              )}
              <p>{scene.hook.note}</p>
              <b>Test next</b>
              <p>{visualTest(scene.limited)}</p>
            </div>
          )}
          {scene && !scene.limited && (
            <>
              <p>
                {scene.manual
                  ? "Local file · match to ad unverified"
                  : "Matched Meta video"}{" "}
                · {scene.duration.toFixed(1)}s
              </p>
              {scene.sound !== "present" && (
                <p>
                  {scene.sound === "quiet"
                    ? "No audible signal detected."
                    : "Audio could not be decoded."}{" "}
                  Visual review only. No speech was transcribed.
                </p>
              )}
              {(["hook", "body", "cta"] as const).map((k, i) => (
                <details open key={k}>
                  <summary>
                    {["Opening", "Middle", "Call to action"][i]} ·{" "}
                    {scene[k].start}–{scene[k].end}s
                  </summary>
                  <p>{scene[k].note}</p>
                  <small>
                    {scene.captions
                      .filter(
                        (t) =>
                          t.start >= scene[k].start && t.start < scene[k].end,
                      )
                      .map((t) => t.text)
                      .join(" ")}
                  </small>
                </details>
              ))}
              <p>
                {scene.delivery} {scene.pacing}
              </p>
              <b>Test next</b>
              <p>{scene.test}</p>
            </>
          )}
        </section>
        <section className="ma-panel">
          <span className="ma-eyebrow">SALES CALLS</span>
          <h2>What came up on calls</h2>
          <p>
            {s.reviewed} calls with notes or transcripts · {s.leads} linked
            enquiries
          </p>
          {themes.length ? (
            themes.map((t) => (
              <div className="mb-topic" key={t.theme}>
                <b>{t.theme}</b>
                <span>
                  {t.leads} leads · {t.shows} showed · {t.missed} missed
                </span>
              </div>
            ))
          ) : (
            <p>No linked call themes for this ad.</p>
          )}
          <small>
            Each lead counts once per topic. Mentions can come from either
            speaker.
          </small>
          {calls.length > 0 && (
            <details
              onToggle={(e) => {
                if (!e.currentTarget.open) setPlayback(null);
              }}
            >
              <summary>{calls.length} linked recordings</summary>
              {calls.map((c) => (
                <div key={c.id} className="mb-review">
                  <b>
                    {c.date} · {c.seconds}s ·{" "}
                    {c.showed ? "Attended" : "No confirmed show"}
                  </b>
                  <p>
                    {assess[c.id] ||
                      c.analysis?.evidence ||
                      c.topics.join(", ")}
                  </p>
                  {playback?.id === c.id ? (
                    <>
                      <audio
                        ref={player}
                        controls
                        preload="metadata"
                        src={playback.audio}
                        aria-label="Private call recording"
                        style={{ maxWidth: "100%" }}
                      />
                      <button
                        className="ma-text-btn"
                        onClick={() => setPlayback(null)}
                      >
                        Close audio
                      </button>
                      {playback.moments.map((m) => (
                        <div key={m.topic} className="mb-line">
                          <button
                            className="ma-text-btn"
                            onClick={() => {
                              const el = player.current;
                              if (!el) return;
                              el.currentTime = Math.max(0, m.second - 1);
                              void el
                                .play()
                                .catch(() =>
                                  setError("Press play to hear the recording."),
                                );
                            }}
                          >
                            {m.topic} · {Math.floor(m.second / 60)}:
                            {String(Math.floor(m.second % 60)).padStart(2, "0")}
                          </button>
                          <button
                            className="ma-text-btn"
                            disabled={disabled}
                            onClick={() => generate("ideas", m.topic)}
                          >
                            Write a hook for this topic
                          </button>
                        </div>
                      ))}
                    </>
                  ) : (
                    <button
                      className="ma-text-btn"
                      disabled={disabled}
                      onClick={() =>
                        void task("Checking recording…", async () => {
                          setPlayback(null);
                          const clip = await privateCall({
                            data: { business, lead: c.lead, id: c.id },
                          });
                          setPlayback({ id: c.id, ...clip });
                        })
                      }
                    >
                      Listen to call
                    </button>
                  )}
                  {feed.features?.calls && (
                    <button
                      className="ma-text-btn"
                      disabled={disabled}
                      onClick={() =>
                        void task("Listening to the recording…", async () => {
                          const result = await call({
                            data: {
                              business,
                              lead: c.lead,
                              id: c.id,
                              analyse: true,
                            },
                          });
                          if (result.assessment) {
                            const a = result.assessment;
                            setAssess((p) => ({
                              ...p,
                              [c.id]: [a.evidence, a.hypothesis, a.test]
                                .join(" ")
                                .slice(0, 2000),
                            }));
                          }
                        })
                      }
                    >
                      Listen and extract an ad idea
                    </button>
                  )}
                </div>
              ))}
              {!feed.features?.calls && (
                <p>
                  Hook suggestions use available transcripts and call notes.
                  Listen privately to confirm who spoke. Recordings with missing
                  transcripts or possible payment details are restricted.
                </p>
              )}
            </details>
          )}
          <button
            className="ma-btn"
            disabled={
              disabled ||
              (!themes.length && !calls.some((c) => assess[c.id] || c.analysis))
            }
            onClick={() => generate("ideas")}
          >
            Write hooks from calls
          </button>
        </section>
      </div>
      <section className="ma-panel mb-brief">
        <h3>What should we film next?</h3>
        <p>
          {peers.length} other ads in this campaign and location. Compare
          delivery, viewer retention and attendance before deciding what to
          change.
        </p>
        <div className="mb-line">
          <button
            className="ma-btn ma-primary"
            disabled={disabled}
            onClick={() => generate("script")}
          >
            <Sparkles size={16} />
            Draft a script
          </button>
          <button
            className="ma-btn"
            disabled={disabled}
            onClick={() => generate("compare")}
          >
            Keep, change and test
          </button>
        </div>
        <form
          className="mb-line"
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim() && !disabled) generate("question");
          }}
        >
          <input
            aria-label="Ask about this ad"
            placeholder="What held attention but failed to bring in bookings?"
            value={question}
            maxLength={1900}
            onChange={(e) => ask(e.target.value)}
          />
          <button className="ma-btn" disabled={disabled || !question.trim()}>
            Ask
          </button>
        </form>
        {result && (
          <div className="mb-answer">
            {result
              .replace(/^\s*---+\s*$/gm, "\n")
              .split(/(\*\*[^*]+\*\*)/g)
              .map((part, i) =>
                i % 2 ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
              )}
          </div>
        )}
      </section>
      {busy && (
        <div className="mb-status">
          <Spinner label={busy} />
        </div>
      )}
      {error && (
        <div className="mb-status">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </>
  );
}
