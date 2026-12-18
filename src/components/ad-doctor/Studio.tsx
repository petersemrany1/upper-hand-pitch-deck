import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  analyseDoctorVideo,
  voiceTake,
  askDoctor,
  getDoctorVideo,
} from "@/lib/ad-doctor/doctor.functions";
import type { Business, Row, Feed } from "@/lib/ad-doctor/engine";
import { pct } from "@/lib/ad-doctor/engine";
import { metadata, render, validate, type Clip } from "./render";
import { Scissors, Download, Plus, Film } from "lucide-react";
const steps = ["hook", "body", "cta"] as const;
type Analysis = Awaited<ReturnType<typeof analyseDoctorVideo>>;
type Asset = {
  url: string;
  blob: Blob;
  name: string;
  duration: number;
  review?: Analysis;
};
type Step = (typeof steps)[number];
const describe = { hook: "Opening", body: "Middle", cta: "Call to action" };
function quality(r: Row) {
  return r.now.hooks / r.now.impressions;
}
function suggest(rows: Row[], b: Business) {
  const measured = rows.filter(
    (a) =>
      a.now.impressions > 0 &&
      a.now.hooks > 0 &&
      a.now.hooks <= a.now.impressions,
  );
  const opening = measured.slice().sort((x, y) => quality(y) - quality(x))[0];
  const others = rows.filter(
    (a) =>
      a.key !== opening?.key &&
      a.now.spend > 0 &&
      (b === "partners" ? a.now.paid : a.now.shows) > 0,
  );
  const per = (a: Row) =>
    (b === "partners" ? a.now.paid : a.now.shows) / a.now.spend;
  const body = others.sort((x, y) => per(y) - per(x))[0];
  if (!opening || !body)
    return "Pick a strong opening and keep the existing body and CTA unchanged for the first test. There is not enough linked watch and outcome data to choose both here.";
  return (
    "Test the opening of “" +
    opening.name +
    "” (" +
    opening.now.hooks +
    " ÷ " +
    opening.now.impressions +
    " = " +
    pct(opening.now.hooks, opening.now.impressions) +
    " three-second play rate) with the middle and CTA from “" +
    body.name +
    "” (" +
    (b === "partners"
      ? body.now.paid + " signed and paid"
      : body.now.shows + " attended") +
    "). Treat this as a new test. These results apply to whole ads, not individual scenes."
  );
}
export function Studio({
  features,
  business,
  row,
  rows,
  save,
  active,
  mounted,
}: {
  features?: Feed["features"];
  business: Business;
  row?: Row;
  rows: Row[];
  active: boolean;
  mounted: { current: boolean };
  save: (s: string, k: "Brief", a?: Row) => void;
}) {
  const [assets, set] = useState<Asset[]>([]),
    [selected, select] = useState(""),
    [clips, change] = useState<Record<Step, Clip>>({
      hook: { url: "", start: 0, end: 0 },
      body: { url: "", start: 0, end: 0 },
      cta: { url: "", start: 0, end: 0 },
    });
  const [busy, setBusy] = useState(""),
    [note, setNote] = useState(""),
    [result, setResult] = useState(""),
    [ext, setExt] = useState(""),
    [briefs, setBriefs] = useState<Record<string, string>>({}),
    [angles, setAngles] = useState<Record<string, string>>({}),
    [competitor, setCompetitor] = useState("");
  // An answer may arrive after switching the source ad or leaving the studio.
  const sourceKey = row?.key ?? "";
  const brief = briefs[sourceKey] ?? "",
    angle = angles[sourceKey] ?? "";
  const speak = useServerFn(voiceTake),
    [spoken, setSpoken] = useState(""),
    [voice, setVoice] = useState("");
  const urls = useRef<string[]>([]),
    stop = useRef<AbortController | null>(null),
    section = useRef<HTMLDivElement>(null);
  useEffect(() => {
    mounted.current = true;
    const allocated = urls.current;
    return () => {
      stop.current?.abort();
      allocated.forEach((x) => URL.revokeObjectURL(x));
    };
  }, [mounted]);
  useEffect(() => {
    if (!active) {
      stop.current?.abort();
      section.current?.querySelectorAll("video").forEach((v) => v.pause());
    }
  }, [active]);
  const analyse = useServerFn(analyseDoctorVideo),
    ask = useServerFn(askDoctor),
    get = useServerFn(getDoctorVideo);
  function url(file: Blob) {
    const u = URL.createObjectURL(file);
    urls.current.push(u);
    return u;
  }
  async function run(label: string, fn: () => Promise<void>) {
    setNote("");
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not finish this step.");
    } finally {
      setBusy("");
      stop.current = null;
    }
  }
  async function add(blob: Blob, name: string) {
    const u = url(blob),
      duration = await metadata(u);
    const asset = { url: u, blob, name, duration };
    set((old) => [...old, asset]);
    select(u);
  }
  const asset = assets.find((a) => a.url === selected),
    review = asset?.review;
  function choosePart(a: Asset, part: Step) {
    const t = a.review?.[part];
    change((prev) => ({
      ...prev,
      [part]: {
        url: a.url,
        start: t?.start ?? 0,
        end: Math.min(t?.end ?? a.duration, a.duration),
        captions: a.review?.captions,
      },
    }));
    setResult("");
  }
  function update(part: Step, patch: Partial<Clip>) {
    change((prev) => ({ ...prev, [part]: { ...prev[part], ...patch } }));
    setResult("");
  }
  function watch(a: Asset) {
    return run("Watching and listening…", async () => {
      let media = a.blob;
      if (
        media.size > 13000000 ||
        !["video/mp4", "video/quicktime", "video/webm"].includes(media.type)
      ) {
        stop.current = new AbortController();
        media = await render(
          [{ url: a.url, start: 0, end: a.duration }],
          stop.current.signal,
          (f) =>
            setBusy(
              "Preparing smaller review copy · " + Math.round(f * 100) + "%",
            ),
          true,
        );
      }
      if (media.size > 13000000)
        throw Error("Try a shorter clip. This review copy is over 13 MB.");
      const content = await new Promise<string>((ok, fail) => {
        const reader = new FileReader();
        reader.onload = () => ok(String(reader.result).split(",")[1]);
        reader.onerror = () => fail(Error("Read failed."));
        reader.readAsDataURL(media);
      });
      const review = await analyse({
        data: {
          business,
          content,
          duration: a.duration,
          mime: media.type as "video/mp4" | "video/webm" | "video/quicktime",
        },
      });
      set((prev) =>
        prev.map((item) => (item.url === a.url ? { ...item, review } : item)),
      );
      setNote("Review the suggested cuts below before rendering.");
    });
  }
  function make() {
    void run("Preparing edit…", async () => {
      const timeline = steps.map((s) => clips[s]);
      validate(
        timeline,
        timeline.map((c) => assets.find((a) => a.url === c.url)?.duration ?? 0),
      );
      section.current?.querySelectorAll("video").forEach((v) => v.pause());
      stop.current = new AbortController();
      const media = await render(timeline, stop.current.signal, (f) =>
        setBusy("Rendering silently · " + Math.round(f * 100) + "%"),
      );
      setResult(url(media));
      setExt(media.type.includes("mp4") ? "mp4" : "webm");
    });
  }
  return (
    <div ref={section}>
      <section className="dd-panel">
        <h3>What to test next</h3>
        <p>{suggest(rows, business)}</p>
        {row && (
          <>
            <textarea
              maxLength={740}
              value={angle}
              aria-label="Script idea for this ad"
              onChange={(e) => {
                const text = e.target.value;
                setAngles((prev) => ({ ...prev, [sourceKey]: text }));
              }}
              placeholder="What angle should we explore? Leave blank for an original idea from your results."
            />
            <div className="dd-actions">
              <button
                disabled={!!busy}
                onClick={() =>
                  run("Writing from call themes and ad results…", async () => {
                    const script = await ask({
                      data: {
                        business,
                        id: row.key,
                        days: 0,
                        goal: "auto",
                        script: true,
                        question:
                          "New direction for " +
                          row.name.slice(0, 180) +
                          ". " +
                          angle,
                        notes: review
                          ? [
                              review.delivery.slice(0, 650),
                              review.pacing.slice(0, 650),
                              review.test.slice(0, 650),
                            ]
                          : [],
                      },
                    });
                    setBriefs((prev) => ({ ...prev, [sourceKey]: script }));
                  })
                }
              >
                Write original script
              </button>
              {brief && (
                <button
                  onClick={() => {
                    save(brief, "Brief", row);
                    setNote("Saved to History.");
                  }}
                >
                  Save script
                </button>
              )}
            </div>
            <p className="dd-pre">{brief}</p>
          </>
        )}
        {features?.voice && (
          <details>
            <summary>Generate an approved voiceover</summary>
            <p>
              Use only the words you want spoken. This sends the text to
              ElevenLabs and uses credits.
            </p>
            <textarea
              aria-label="Voiceover words"
              maxLength={1200}
              value={spoken}
              onChange={(e) => {
                setSpoken(e.target.value);
                setVoice("");
              }}
            />
            <button
              disabled={!!busy || !spoken.trim()}
              onClick={() =>
                run("Generating voiceover…", async () =>
                  setVoice(await speak({ data: { business, copy: spoken } })),
                )
              }
            >
              Generate voiceover
            </button>
            {voice && (
              <div className="dd-actions">
                <audio controls src={voice} />
                <a href={voice} download="BOLD-voiceover.mp3">
                  Save MP3
                </a>
              </div>
            )}
          </details>
        )}
        <details>
          <summary>Check competitors in Australia</summary>
          <p>
            Look for angles others have missed. Running time alone cannot tell
            you whether an ad made money.
          </p>
          <div className="dd-actions">
            <input
              placeholder="Brand or category"
              value={competitor}
              onChange={(e) => setCompetitor(e.target.value)}
            />
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=AU&q=" +
                encodeURIComponent(
                  competitor ||
                    {
                      hair: "hair transplant",
                      partners: "law firm marketing",
                      legal: "family law",
                    }[business],
                ) +
                "&search_type=keyword_unordered"
              }
            >
              Open Meta Ad Library ↗
            </a>
          </div>
        </details>
      </section>
      <section className="dd-panel">
        <h3>Build from your footage</h3>
        <p>
          Select clips from your Mac or a synced Drive folder.{" "}
          {features?.video
            ? "Files stay on this device unless you choose Analyse video."
            : "Files stay on this device. Automated video analysis is off."}
        </p>
        <div className="dd-actions">
          <label className="dd-file">
            <Plus size={15} />
            Add videos
            <input
              type="file"
              accept="video/*"
              multiple
              disabled={!!busy}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                void run("Reading clips…", async () => {
                  for (const f of files) await add(f, f.name);
                });
              }}
            />
          </label>
          {row?.id && (
            <button
              disabled={!!busy}
              onClick={() =>
                run("Opening Meta video…", async () => {
                  const src = await get({ data: { business, id: row.id } });
                  const res = await fetch(src).catch(() => null);
                  if (
                    !res?.ok ||
                    !res.headers.get("content-type")?.startsWith("video/")
                  )
                    throw Error(
                      "This browser couldn’t download the Meta video. Use Add videos to select the original on your Mac or Drive.",
                    );
                  await add(await res.blob(), row.name);
                })
              }
            >
              <Film size={16} />
              Import {row.name}
            </button>
          )}
        </div>
        {asset && (
          <>
            <select
              aria-label="Active source"
              value={selected}
              onChange={(e) => select(e.target.value)}
            >
              {assets.map((a) => (
                <option key={a.url} value={a.url}>
                  {a.name} · {a.duration.toFixed(1)}s
                </option>
              ))}
            </select>
            <div className="dd-footage">
              <video
                controls
                playsInline
                src={asset.url}
                className="dd-video"
              />
              <div>
                {features?.video && (
                  <button
                    className="dd-main"
                    disabled={!!busy}
                    onClick={() => watch(asset)}
                  >
                    Analyse video
                  </button>
                )}
                {review && (
                  <>
                    <p>{review.delivery}</p>
                    <p>{review.pacing}</p>
                    <p>{review.test}</p>
                  </>
                )}
                {steps.map((k) => (
                  <div key={k}>
                    {review && (
                      <p>
                        {review[k].start}–{review[k].end}s · {review[k].note}
                      </p>
                    )}
                    <button onClick={() => choosePart(asset, k)}>
                      Use for {describe[k].toLowerCase()}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
      {assets.length > 0 && (
        <section className="dd-panel">
          <h3>Build a variation</h3>
          <p>
            Check cut points in seconds. An optional text overlay replaces
            automatic captions for that section.
          </p>
          {steps.map((k) => (
            <div className="dd-clip" key={k}>
              <b>{describe[k]}</b>
              <select
                aria-label={k + " source"}
                value={clips[k].url}
                onChange={(e) => {
                  const a = assets.find((a) => a.url === e.target.value);
                  if (a) choosePart(a, k);
                }}
              >
                <option disabled value="">
                  Select clip
                </option>
                {assets.map((a) => (
                  <option key={a.url} value={a.url}>
                    {a.name}
                  </option>
                ))}
              </select>
              {(["start", "end"] as const).map((point) => (
                <label key={point}>
                  {point}
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={clips[k][point]}
                    onChange={(e) =>
                      update(k, { [point]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
              <input
                aria-label={k + " overlay"}
                value={clips[k].overlay ?? ""}
                maxLength={64}
                onChange={(e) => update(k, { overlay: e.target.value })}
                placeholder="Text overlay"
              />
            </div>
          ))}
          <details>
            <summary>Add B-roll</summary>
            <p>
              Choose a cutaway for each section. Original audio continues
              underneath.
            </p>
            {steps.map((k) => (
              <label key={k}>
                {describe[k]}{" "}
                <select
                  aria-label={k + " B-roll"}
                  value={clips[k].broll ?? ""}
                  onChange={(e) => update(k, { broll: e.target.value })}
                >
                  <option value="">Original footage</option>
                  {assets.map((a) => (
                    <option key={a.url} value={a.url}>
                      {a.name}
                    </option>
                  ))}
                </select>{" "}
              </label>
            ))}
          </details>
          <button className="dd-main" disabled={!!busy} onClick={make}>
            <Scissors size={16} />
            Render variation
          </button>
          {result && (
            <>
              <video className="dd-video" playsInline controls src={result} />
              <a href={result} download={"BOLD-variation." + ext}>
                <Download size={16} />
                Save video
              </a>
            </>
          )}
        </section>
      )}
      {(busy || note) && (
        <div className="dd-warn" role="status">
          {busy || note}
          {busy && stop.current && (
            <button onClick={() => stop.current?.abort()}>Stop</button>
          )}
        </div>
      )}
    </div>
  );
}
