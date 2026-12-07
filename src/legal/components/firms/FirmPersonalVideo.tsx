import { useEffect, useId, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  manualFirmVideo,
  type ManualAction,
} from "@/legal/lib/firm-manual-video.functions";
import {
  manualMasters,
  type ManualTake,
  type Master,
} from "@/legal/lib/firm-manual-video";
import { VIDEO_BUCKET } from "@/legal/lib/firm-videos";

const button =
  "inline-flex min-h-11 items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50";
const primary = button + " bg-primary text-primary-foreground";
const input = "mt-1 block w-full rounded-lg border bg-background p-2 text-base";

export function FirmPersonalVideo({
  app,
  contact,
}: {
  app: string;
  contact: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="m-4 rounded-xl border bg-background p-4">
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 text-left font-semibold text-primary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Video size={18} />
        Create a personalised video
      </button>
      {open && <Editor key={app} app={app} contact={contact} />}
    </section>
  );
}

function Editor({ app, contact }: { app: string; contact: string }) {
  const call = useServerFn(manualFirmVideo);
  const labelId = useId();
  const storageKey = "firm-personal-video:v1:" + app;
  const [master, setMaster] = useState<Master>("walkthrough");
  const [name, setName] = useState(contact.trim().split(/\s+/)[0] || "");
  const [pronunciation, setPronunciation] = useState("");
  const [take, setTake] = useState<ManualTake | null>(null);
  const [heard, setHeard] = useState(false);
  const [error, setError] = useState("");
  const info = useQuery({
    queryKey: ["firm-personal-video", app],
    queryFn: () => call({ data: { action: "info", app } }),
  });
  const source = useQuery({
    queryKey: ["firm-personal-source", app, master],
    enabled: !!info.data?.reviewer,
    queryFn: () => call({ data: { action: "source", app, master } }),
    staleTime: 4 * 60_000,
    refetchInterval: 5 * 60_000,
  });
  function keep(next: ManualTake | null) {
    setTake(next);
    try {
      if (next)
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            stage: next.stage,
            ticket: next.ticket,
            name: next.name,
            master: next.master,
          }),
        );
      else localStorage.removeItem(storageKey);
    } catch {
      /* The draft remains available in this tab. */
    }
  }
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem(storageKey) || "null",
      ) as ManualTake | null;
      if (
        saved &&
        saved.master in manualMasters &&
        typeof saved.ticket === "string"
      ) {
        setTake(saved);
        setName(saved.name);
        setMaster(saved.master);
      }
    } catch {
      /* Ignore old or incomplete drafts. */
    }
  }, [storageKey]);
  const waiting =
    !!take &&
    (!["preview", "finished"].includes(take.stage) ||
      (take.stage === "preview" && !take.audio) ||
      (take.stage === "finished" && !take.url));
  useEffect(() => {
    if (!take || !waiting || error || !info.data?.connected) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      try {
        const r = await call({
          data: { action: "poll", app, ticket: take.ticket },
        });
        if (live && r.take) keep(r.take);
      } catch (e) {
        if (live)
          setError(e instanceof Error ? e.message : "Couldn’t check Sync.");
      }
    }, 3000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [app, take, waiting, error, info.data?.connected, call]);
  const act = useMutation({
    retry: false,
    mutationFn: async (data: ManualAction) => {
      const r = await call({ data });
      if (r.take) keep(r.take);
    },
    onError: (e) => setError(e.message),
  });
  const [local, setLocal] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState("");
  const [verified, setVerified] = useState(false);
  const [clip, setClip] = useState("");
  useEffect(() => {
    if (!local) {
      setLocalUrl("");
      return;
    }
    const u = URL.createObjectURL(local);
    setLocalUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [local]);
  const [savedId, setSavedId] = useState("");
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!verified)
        throw Error("Play the opening and confirm the name first.");
      const file =
        local ||
        (take?.url &&
          (await fetch(take.url).then((r) => {
            if (!r.ok)
              throw Error(
                "Download the finished MP4 from Sync and choose it here.",
              );
            return r.blob();
          })));
      if (!file || !file.size || file.size > 50 * 1024 * 1024)
        throw Error("Choose a finished MP4 up to 50 MB.");
      const id = clip || crypto.randomUUID();
      setClip(id);
      const { slot } = await call({
        data: { action: "upload", app, clip: id },
      });
      if (!slot) throw Error("Couldn’t prepare the upload.");
      const up = await supabase.storage
        .from(VIDEO_BUCKET)
        .uploadToSignedUrl(slot.path, slot.token, file, {
          contentType: "video/mp4",
        });
      if (up.error && !/already exists|duplicate/i.test(up.error.message))
        throw Error(up.error.message);
      await call({ data: { action: "save", app, clip: id } });
      setSavedId(id);
      setLocal(null);
      setVerified(false);
      setClip("");
      keep(null);
      await info.refetch();
    },
    onError: (e) => setError(e.message),
  });
  function reset() {
    keep(null);
    setHeard(false);
    setVerified(false);
    setClip("");
    setError("");
    setSavedId("");
  }
  if (info.isPending) return <p role="status">Loading video options…</p>;
  if (info.isError)
    return (
      <button className={button} onClick={() => void info.refetch()}>
        Couldn’t load video options · Retry
      </button>
    );
  if (!info.data.reviewer)
    return <p>Only Peter can create personalised videos.</p>;
  const recording = manualMasters[master];
  const busy = act.isPending || save.isPending;
  return (
    <div className="mt-3 space-y-3">
      <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy || !!take}>
        <label className="text-sm">
          Original video
          <select
            className={input}
            value={master}
            onChange={(e) => setMaster(e.target.value as Master)}
          >
            {Object.entries(manualMasters).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          First name to say
          <input
            className={input}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {info.data.connected && (
          <label className="text-sm sm:col-span-2">
            Pronunciation (optional)
            <input
              className={input}
              maxLength={100}
              value={pronunciation}
              onChange={(e) => setPronunciation(e.target.value)}
            />
          </label>
        )}
      </fieldset>
      {info.data.connected && !take && (
        <button
          type="button"
          className={primary}
          disabled={busy || !name.trim()}
          onClick={() => {
            setError("");
            setSavedId("");
            setHeard(false);
            act.mutate({
              action: "start",
              app,
              name: name.trim(),
              master,
              pronunciation: pronunciation.trim(),
              attempt: crypto.randomUUID(),
            });
          }}
        >
          {act.isPending ? "Preparing…" : "Preview my voice saying the name"}
        </button>
      )}
      {!info.data.connected && (
        <p className="text-sm">
          {info.data.connectionError ||
            "The portal needs a Sync API key to generate here."}{" "}
          You can make this video in Sync Studio now.
        </p>
      )}
      {take && (
        <div className="space-y-2 rounded-lg border p-3">
          {waiting && !error && (
            <p role="status">
              {take.stage === "rendering"
                ? "Sync is making your video…"
                : "Preparing your preview…"}
            </p>
          )}
          {take.sentence && (
            <p className="text-sm">
              Original greeting in Sync: {take.sentence}
            </p>
          )}
          {take.stage === "preview" && take.audio && (
            <>
              <p className="font-medium">
                Listen for “{take.name}” in your voice
              </p>
              <audio
                controls
                src={take.audio}
                className="w-full"
                onTimeUpdate={(e) => {
                  if (e.currentTarget.currentTime >= 2) setHeard(true);
                }}
              />
              <p className="text-sm">
                Sync estimates US${take.fullPrice?.toFixed(4)} if it bills the
                full {take.seconds?.toFixed(1)} seconds. An edit billed for just
                the greeting can cost less.
              </p>
              <button
                type="button"
                className={primary}
                disabled={busy || !heard || take.fullPrice == null}
                onClick={() => {
                  setError("");
                  act.mutate({
                    action: "generate",
                    app,
                    ticket: take.ticket,
                    price: take.fullPrice!,
                  });
                }}
              >
                Approve price &amp; generate video
              </button>
            </>
          )}
          {take.stage === "finished" && take.url && (
            <a
              className={button}
              href={take.url}
              target="_blank"
              rel="noreferrer"
            >
              Open finished MP4
            </a>
          )}
          {error && waiting && (
            <button
              className={button}
              disabled={busy}
              onClick={() => setError("")}
            >
              Check again
            </button>
          )}
          {take.stage !== "rendering" && (
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={reset}
            >
              Start another preview
            </button>
          )}
        </div>
      )}
      <details
        open={!info.data.connected || undefined}
        className="rounded-lg border p-3"
      >
        <summary className="cursor-pointer font-medium">
          Make it in Sync Studio
        </summary>
        <p className="my-2 text-sm">
          Download the original and open Edit Dialogue in Studio. Upload it,
          replace “{recording.oldName}” with “{name.trim() || "the first name"}
          ”, then preview the audio and check the price before generating.
        </p>
        <div className="flex flex-wrap gap-2">
          {source.data?.source ? (
            <a
              className={button}
              href={source.data.source}
              target="_blank"
              rel="noreferrer"
            >
              Download original MP4
            </a>
          ) : (
            <button
              className={button}
              disabled={source.isFetching}
              onClick={() => void source.refetch()}
            >
              {source.isError
                ? "Retry original download"
                : "Preparing original…"}
            </button>
          )}
          <a
            className={button}
            href="https://sync.so/"
            target="_blank"
            rel="noreferrer"
          >
            Open Sync Studio
          </a>
        </div>
      </details>
      <div className="space-y-2">
        <label htmlFor={labelId} className="block text-sm font-medium">
          Save a finished video on this firm’s card
        </label>
        <input
          id={labelId}
          type="file"
          accept="video/mp4,.mp4"
          disabled={busy}
          className="w-full text-sm"
          onChange={(e) => {
            setLocal(e.target.files?.[0] ?? null);
            setVerified(false);
            setSavedId("");
            setClip("");
            setError("");
          }}
        />
        {(localUrl || take?.url) && (
          <>
            <video
              controls
              playsInline
              src={localUrl || take?.url}
              className="max-h-96 w-full rounded-lg bg-black"
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
              />
              I checked the opening and heard the right name for this firm.
            </label>
            <button
              type="button"
              className={primary}
              disabled={!verified || busy}
              onClick={() => {
                setError("");
                save.mutate();
              }}
            >
              {save.isPending ? "Saving…" : "Save private video"}
            </button>
          </>
        )}
      </div>
      {savedId && (
        <p role="status">Personalised video saved on this firm’s card.</p>
      )}
      {info.data.saved?.map((v) => (
        <details key={v.id} className="rounded-lg border p-2">
          <summary className="cursor-pointer text-sm">
            Saved video{" "}
            {v.date && "· " + new Date(v.date).toLocaleString("en-AU")}
          </summary>
          <video
            controls
            playsInline
            preload="none"
            className="my-2 max-h-96 w-full rounded-lg bg-black"
            src={v.url}
          />
          <a href={v.url} target="_blank" rel="noreferrer" className={button}>
            Open MP4
          </a>
        </details>
      ))}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
