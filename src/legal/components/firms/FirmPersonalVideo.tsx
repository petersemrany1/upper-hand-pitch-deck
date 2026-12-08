import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  Film,
  LoaderCircle,
  MessageCircle,
  Pause,
  Play,
  Settings2,
  RotateCcw,
  Video,
} from "lucide-react";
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
import {
  WhatsAppVideoSender,
  type PersonalMessageVideo,
} from "./FirmVideoPicker";
import { VIDEO_BUCKET } from "@/legal/lib/firm-videos";

const button =
  "inline-flex min-h-11 items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50";
const primary = button + " bg-primary text-primary-foreground";
const input = "mt-1 block w-full rounded-lg border bg-background p-2 text-base";

type Mode = "personal" | "library";
export function FirmPersonalVideo({
  app,
  contact,
  phone,
  mode,
  onMode,
}: {
  app: string;
  contact: string;
  phone: string | null | undefined;
  mode: Mode;
  onMode: (mode: Mode) => void;
}) {
  const [message, setMessage] = useState<PersonalMessageVideo | null>(null);
  const editorId = useId();
  return (
    <section
      className="m-3 space-y-4 rounded-xl border bg-background p-4 sm:m-4 sm:p-5"
      aria-label="Firm video"
    >
      <div
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
        aria-label="Video type"
      >
        {(["personal", "library"] as const).map((v) => (
          <button
            type="button"
            key={v}
            aria-pressed={mode === v}
            aria-controls={editorId}
            onClick={() => onMode(v)}
            className={
              "flex min-h-11 items-center justify-center gap-2 rounded-md px-2 text-sm font-semibold " +
              (mode === v
                ? "bg-background text-primary shadow-sm"
                : "text-muted-foreground")
            }
          >
            {v === "personal" ? <Video size={16} /> : <Film size={16} />}
            {v === "personal" ? "Personalised video" : "Video library"}
          </button>
        ))}
      </div>
      <div id={editorId}>
        <div hidden={mode !== "personal" || !!message}>
          <Editor
            app={app}
            contact={contact}
            visible={mode === "personal" && !message}
            onMessage={setMessage}
          />
        </div>
        {mode === "personal" && message && (
          <WhatsAppVideoSender
            applicationId={app}
            firstName={contact}
            phone={phone}
            personalVideo={message}
            onClosePersonal={() => setMessage(null)}
          />
        )}
        {mode === "library" && (
          <WhatsAppVideoSender
            applicationId={app}
            firstName={contact}
            phone={phone}
          />
        )}
      </div>
    </section>
  );
}

function GreetingPlayer({
  src,
  name,
  end,
  heardAt,
  onHeard,
}: {
  src: string;
  name: string;
  end?: number;
  heardAt: number;
  onHeard: () => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = audio.current;
    return () => el?.pause();
  }, [src]);

  function toggle() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    el.currentTime = 0;
    setFailed(false);
    void el.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (audio.current === el) setFailed(true);
    });
  }
  return (
    <div>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.currentTime >= heardAt) onHeard();
          if (el.currentTime >= (end || 8) && !el.paused) el.pause();
        }}
      />
      <button
        type="button"
        onClick={toggle}
        className="flex w-full items-center gap-3 rounded-xl border bg-muted/40 p-3 text-left hover:border-primary"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">
            {playing ? "Pause greeting" : "Play greeting"}
          </span>
          <span className="block break-words text-sm text-muted-foreground">
            Hear “{name}” in your voice
          </span>
        </span>
      </button>
      {failed && (
        <p role="alert" className="mt-2 text-sm">
          Couldn’t play the greeting.{" "}
          <a href={src} target="_blank" rel="noreferrer" className="underline">
            Open audio
          </a>{" "}
          or reload the preview.
        </p>
      )}
    </div>
  );
}

function Editor({
  app,
  contact,
  visible,
  onMessage,
}: {
  app: string;
  contact: string;
  visible: boolean;
  onMessage: (video: PersonalMessageVideo) => void;
}) {
  const call = useServerFn(manualFirmVideo);
  const labelId = useId();
  const editor = useRef<HTMLDivElement>(null);
  function pausePlayback() {
    editor.current
      ?.querySelectorAll<HTMLMediaElement>("audio, video")
      .forEach((player) => player.pause());
  }
  useEffect(() => {
    if (!visible) pausePlayback();
  }, [visible]);
  useEffect(() => {
    const container = editor.current;
    const hide = () => {
      if (document.hidden) pausePlayback();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      container
        ?.querySelectorAll<HTMLMediaElement>("audio, video")
        .forEach((player) => player.pause());
    };
  }, [visible]);
  const [options, setOptions] = useState(false);
  const [tools, setTools] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const storageKey = "firm-personal-video:v1:" + app;
  const [master, setMaster] = useState<Master>("walkthrough");
  const [name, setName] = useState(contact.trim().split(/\s+/)[0] || "");
  const [pronunciation, setPronunciation] = useState("");
  const [take, setTake] = useState<ManualTake | null>(null);
  const [heard, setHeard] = useState(false);
  const [nameConfirmed, setNameConfirmed] = useState(false);
  const [error, setError] = useState("");
  const info = useQuery({
    queryKey: ["firm-personal-video", app],
    queryFn: () => call({ data: { action: "info", app } }),
  });
  const source = useQuery({
    queryKey: ["firm-personal-source", app, master],
    enabled: !!info.data?.reviewer && sourceOpen,
    queryFn: () => call({ data: { action: "source", app, master } }),
    staleTime: 4 * 60_000,
    refetchInterval: 5 * 60_000,
  });
  function keep(next: ManualTake | null) {
    setTake(next);
    if (next?.pronunciation) setPronunciation(next.pronunciation);
    try {
      if (next)
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            stage: next.stage,
            takeNumber: next.takeNumber,
            retryReason: next.retryReason,
            notice: next.notice,
            heardWords: next.heardWords,
            ticket: next.ticket,
            name: next.name,
            pronunciation: next.pronunciation,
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
        setPronunciation(saved.pronunciation || "");
        setMaster(saved.master);
      }
    } catch {
      /* Ignore old or incomplete drafts. */
    }
  }, [storageKey]);
  const waiting =
    !!take &&
    (!["preview", "finished", "blocked"].includes(take.stage) ||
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
  async function enterMessage(id: string, preview: string) {
    const { watchUrl } = await call({
      data: { action: "message", app, clip: id.replace(/\.mp4$/, "") },
    });
    if (!watchUrl)
      throw Error("Could not prepare the message. Your video is saved.");
    onMessage({ id, preview, watchUrl });
  }
  const useSaved = useMutation({
    mutationFn: ({ id, url }: { id: string; url: string }) =>
      enterMessage(id, url),
    onError: (e) => setError(e.message),
  });
  const save = useMutation({
    retry: false,
    mutationFn: async (forMessage: boolean) => {
      if (!verified)
        throw Error("Play the opening and confirm the name first.");
      let id: string;
      if (!local && take?.stage === "finished") {
        const result = await call({
          data: { action: "save-render", app, ticket: take.ticket },
        });
        if (!result.savedClip)
          throw Error("Could not save the finished video.");
        id = result.savedClip;
        if (result.approvedVoice) {
          try {
            localStorage.setItem(
              "firm-approved-voice:v1:" + take.master,
              result.approvedVoice,
            );
          } catch {
            /* The finished MP4 is already saved. */
          }
        }
      } else {
        if (!local?.size || local.size > 50 * 1024 * 1024)
          throw Error("Choose a finished MP4 up to 50 MB.");
        id = clip || crypto.randomUUID();
        setClip(id);
        const { slot } = await call({
          data: { action: "upload", app, clip: id },
        });
        if (!slot) throw Error("Could not prepare the upload.");
        const up = await supabase.storage
          .from(VIDEO_BUCKET)
          .uploadToSignedUrl(slot.path, slot.token, local, {
            contentType: "video/mp4",
          });
        if (up.error && !/already exists|duplicate/i.test(up.error.message))
          throw Error(up.error.message);
        await call({ data: { action: "save", app, clip: id } });
      }
      setSavedId(id);
      setLocal(null);
      setVerified(false);
      setClip("");
      keep(null);
      const refreshed = await info.refetch();
      if (forMessage) {
        const saved = refreshed.data?.saved?.find((v) => v.id === id + ".mp4");
        if (!saved)
          throw Error("Video saved. Refresh this card to prepare the message.");
        await enterMessage(id, saved.url);
      }
    },
    onError: (e) => setError(e.message),
  });
  function reset() {
    keep(null);
    setHeard(false);
    setNameConfirmed(false);
    setVerified(false);
    setClip("");
    setError("");
    setSavedId("");
    setLocal(null);
  }
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!take?.quoteExpires) return;
    const until = take.quoteExpires - Date.now();
    if (until <= 0) return;
    const timer = window.setTimeout(() => setClock(Date.now()), until + 20);
    return () => window.clearTimeout(timer);
  }, [take?.quoteExpires]);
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
  const busy = act.isPending || save.isPending || useSaved.isPending;
  const startingRender = act.isPending && act.variables?.action === "generate";
  const startingTake = act.isPending && act.variables?.action === "redo";
  const hasMedia = !!(localUrl || (take?.stage === "finished" && take.url));
  const showSetup = !take && !hasMedia;
  const saved = info.data.saved || [];
  const firstName = name.trim() || "this contact";
  const expired =
    !!take?.quoteExpires && take.quoteExpires <= Math.max(clock, Date.now());
  function redo() {
    if (!take || busy) return;
    pausePlayback();
    setHeard(false);
    setNameConfirmed(false);
    setVerified(false);
    setError("");
    act.mutate({
      action: "redo",
      app,
      ticket: take.ticket,
      attempt: crypto.randomUUID(),
    });
  }
  function start() {
    let approvedVoice: string | undefined;
    try {
      approvedVoice =
        localStorage.getItem("firm-approved-voice:v1:" + master) || undefined;
    } catch {
      /* Original recording is available. */
    }
    setError("");
    setHeard(false);
    setNameConfirmed(false);
    setSavedId("");
    setOptions(false);
    act.mutate({
      action: "start",
      approvedVoice,
      app,
      name: name.trim(),
      master,
      pronunciation: pronunciation.trim(),
      attempt: crypto.randomUUID(),
    });
  }
  function changeGreeting() {
    reset();
    setOptions(true);
  }
  return (
    <div ref={editor} className="space-y-4">
      <div>
        <h3 className="break-words text-lg font-semibold">
          {hasMedia
            ? "Review your finished video"
            : startingRender || take?.stage === "rendering"
              ? "Making your video"
              : take?.stage === "blocked"
                ? "This greeting needs another take"
                : take?.stage === "checking-video"
                  ? "Checking your finished video"
                  : take?.stage === "preview"
                    ? "Listen to take " +
                      (take.takeNumber ?? 1) +
                      " for " +
                      take.name
                    : "Make a video for " + firstName}
        </h3>
        {showSetup && (
          <p className="text-sm text-muted-foreground">
            Use your recording and say their first name.
          </p>
        )}
      </div>

      {showSetup && (
        <>
          <label className="block text-sm font-medium">
            First name
            <input
              className={input}
              maxLength={80}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button
            type="button"
            aria-expanded={options}
            onClick={() => setOptions(!options)}
            className="flex min-h-10 w-full items-center gap-2 text-left text-sm text-muted-foreground"
          >
            <Settings2 size={16} />
            <span className="flex-1">
              {recording.label} · Recording &amp; pronunciation
            </span>
            <ChevronDown size={15} />
          </button>
          {options && (
            <fieldset
              className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2"
              disabled={busy}
            >
              <label className="text-sm">
                Recording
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
                Pronunciation (optional)
                <input
                  className={input}
                  value={pronunciation}
                  maxLength={100}
                  placeholder="e.g. shivawn"
                  onChange={(e) => setPronunciation(e.target.value)}
                />
              </label>
            </fieldset>
          )}
          {info.data.connected && (
            <button
              type="button"
              className={primary + " w-full gap-2"}
              disabled={busy || !name.trim()}
              onClick={start}
            >
              {act.isPending ? (
                <>
                  <LoaderCircle className="animate-spin" size={16} /> Preparing
                  greeting…
                </>
              ) : (
                <>
                  <Play size={16} /> Preview greeting
                </>
              )}
            </button>
          )}
        </>
      )}
      {!info.data.connected && (
        <p role="status" className="text-sm">
          {info.data.connectionError || "The video service is disconnected."}{" "}
          Open video tools below to use Studio.
        </p>
      )}
      {(waiting || startingRender || startingTake) && !error && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl bg-muted/50 p-4 text-sm"
        >
          <LoaderCircle
            className="shrink-0 animate-spin text-primary"
            size={20}
          />
          {startingTake
            ? "Making another greeting from your recording…"
            : take?.retryReason &&
                ["transcribing", "previewing", "checking-preview"].includes(
                  take.stage,
                )
              ? take.retryReason + " Trying another greeting automatically…"
              : startingRender
                ? "Starting your video…"
                : take?.stage === "rendering"
                  ? "Your video is rendering. You can return to this card."
                  : take?.stage === "checking-video"
                    ? "Listening for " + take.name + " in the finished video…"
                    : take?.stage === "checking-preview"
                      ? "Checking the name in the audio preview…"
                      : take?.stage === "transcribing"
                        ? "Finding the name in your original recording…"
                        : "Preparing the greeting in your voice…"}
        </div>
      )}

      {!startingTake && take?.stage === "blocked" && (
        <div className="space-y-3 rounded-lg border p-3">
          <p role="alert">{take.notice}</p>
          {take.heardWords && (
            <p className="text-sm text-muted-foreground">
              Opening heard: “{take.heardWords}”
            </p>
          )}
          <button
            type="button"
            className={primary}
            disabled={busy}
            onClick={redo}
          >
            Try another take
          </button>
        </div>
      )}
      {!startingRender &&
        !startingTake &&
        take?.stage === "preview" &&
        take.audio && (
          <>
            <GreetingPlayer
              key={take.audio}
              src={take.audio}
              name={take.name}
              end={take.openingEnd}
              heardAt={Math.min(
                take.openingEnd || 8,
                Math.max(2, take.seconds || 0),
              )}
              onHeard={() => setHeard(true)}
            />
            {take.heardWords && (
              <p className="text-sm text-muted-foreground">
                Opening heard: “{take.heardWords}”
              </p>
            )}
            {take.notice && <p className="text-sm">{take.notice}</p>}
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                disabled={!heard || busy}
                checked={nameConfirmed}
                onChange={(e) => setNameConfirmed(e.target.checked)}
              />
              I hear “{take.name}” and it sounds like me.
            </label>
            <button
              type="button"
              className={button + " gap-2"}
              disabled={busy}
              onClick={redo}
            >
              <RotateCcw size={16} />
              Try another take
            </button>
            <button
              type="button"
              className="min-h-10 text-sm font-medium text-primary"
              disabled={busy}
              onClick={changeGreeting}
            >
              Change name or pronunciation
            </button>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div>
                <div className="text-sm text-muted-foreground">
                  Greeting edit estimate
                </div>
                <strong className="text-lg tabular-nums">
                  {take.greetingPrice == null
                    ? "Unavailable"
                    : "US$" + take.greetingPrice.toFixed(2)}
                </strong>
              </div>
              {expired &&
              take.previewExpires &&
              take.previewExpires <= Date.now() ? (
                <button
                  type="button"
                  className={button}
                  onClick={changeGreeting}
                >
                  Make a fresh preview
                </button>
              ) : expired ? (
                <button
                  type="button"
                  className={button}
                  onClick={() => {
                    setError("");
                    act.mutate({ action: "poll", app, ticket: take.ticket });
                  }}
                >
                  Refresh estimate
                </button>
              ) : (
                <button
                  type="button"
                  className={primary + " gap-2"}
                  disabled={
                    !info.data.connected ||
                    busy ||
                    !heard ||
                    !nameConfirmed ||
                    take.greetingPrice == null
                  }
                  onClick={() => {
                    pausePlayback();
                    setError("");
                    act.mutate({
                      action: "generate",
                      app,
                      ticket: take.ticket,
                      price: take.greetingPrice!,
                      confirmedName: take.name,
                      soundsLikeMe: true,
                    });
                  }}
                >
                  <Video size={16} />
                  {act.isPending ? "Starting…" : "Approve & make video"}
                </button>
              )}
            </div>
            {!heard && !expired && (
              <p className="text-xs text-muted-foreground">
                Listen to the name before choosing this take.
              </p>
            )}
          </>
        )}

      {error && (
        <p role="alert" className="rounded-lg border p-3 text-sm">
          {error}
        </p>
      )}
      {waiting && error && (
        <div className="flex gap-2">
          <button
            className={button}
            disabled={busy}
            onClick={() => setError("")}
          >
            Check again
          </button>
          {take?.stage !== "rendering" && (
            <button className={button} onClick={changeGreeting}>
              Edit greeting
            </button>
          )}
        </div>
      )}
      {hasMedia && !startingTake && (
        <>
          <video
            controls
            playsInline
            src={localUrl || take?.url}
            className="max-h-80 w-full rounded-lg bg-black"
          />
          {take?.heardWords && (
            <p className="text-sm text-muted-foreground">
              Finished opening: “{take.heardWords}”
            </p>
          )}
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />{" "}
            I’ve checked the name and lip movement.
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!verified || busy}
              className={primary + " gap-2"}
              onClick={() => {
                setError("");
                save.mutate(true);
              }}
            >
              <MessageCircle size={16} />
              {save.isPending ? "Saving…" : "Prepare WhatsApp message"}
            </button>
            <button
              type="button"
              disabled={!verified || busy}
              className={button}
              onClick={() => {
                setError("");
                save.mutate(false);
              }}
            >
              Save for later
            </button>
            {take?.url && (
              <a
                className={button}
                href={take.url}
                target="_blank"
                rel="noreferrer"
              >
                Open MP4
              </a>
            )}
            {take && (
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={redo}
              >
                Try another take
              </button>
            )}
          </div>
        </>
      )}

      {savedId && (
        <p role="status" className="text-sm">
          Video saved to this firm.
        </p>
      )}
      {saved.length > 0 && (
        <details
          className="rounded-lg border p-3"
          open={savedId ? true : undefined}
        >
          <summary className="cursor-pointer font-medium">
            Saved videos ({saved.length})
          </summary>
          {saved.map((v) => (
            <div key={v.id} className="mt-3 space-y-2 border-t pt-3">
              {v.date && (
                <p className="text-sm">
                  {new Date(v.date).toLocaleString("en-AU")}
                </p>
              )}
              <video
                src={v.url}
                controls
                playsInline
                preload="none"
                className="max-h-72 w-full rounded-lg bg-black"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  className={primary}
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    useSaved.mutate(v);
                  }}
                >
                  Prepare WhatsApp message
                </button>
                <a
                  className={button}
                  href={v.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open MP4
                </a>
              </div>
            </div>
          ))}
        </details>
      )}
      <details
        open={tools || !info.data.connected}
        onToggle={(e) => setTools(e.currentTarget.open)}
        className="border-t pt-2 text-sm text-muted-foreground"
      >
        <summary className="cursor-pointer py-2">Video tools</summary>
        <div className="space-y-3 pb-2 text-foreground">
          {take?.sentence && <p>Original transcript · {take.sentence}</p>}
          {take && take.stage !== "rendering" && (
            <button
              type="button"
              disabled={busy}
              className={button}
              onClick={changeGreeting}
            >
              Start a new greeting
            </button>
          )}
          {!take && (
            <label htmlFor={labelId} className="block">
              Use a finished MP4
              <input
                id={labelId}
                type="file"
                accept="video/mp4,.mp4"
                disabled={busy}
                className="mt-1 block w-full"
                onChange={(e) => {
                  setLocal(e.target.files?.[0] ?? null);
                  setVerified(false);
                  setSavedId("");
                  setClip("");
                  setError("");
                }}
              />
            </label>
          )}
          <details onToggle={(e) => setSourceOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer py-2">
              Original recording and Sync Studio
            </summary>
            <div className="mt-2 flex flex-wrap gap-2">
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
                  {source.isError ? "Retry download" : "Loading original…"}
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
        </div>
      </details>
    </div>
  );
}
