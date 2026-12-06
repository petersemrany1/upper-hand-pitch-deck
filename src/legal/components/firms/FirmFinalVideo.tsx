import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { observeOpening } from "@/legal/lib/firm-opening-motion";
import { VIDEO_BUCKET } from "@/legal/lib/firm-videos";
import {
  getFinalVideo,
  openFinalUpload,
  attachFinalVideo,
  decideFinalVideo,
  confirmFinalOpening,
  checkPrivateSyncOpening,
} from "@/legal/lib/firm-videos.functions";
const btn =
  "min-h-10 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50";
export function FirmFinalVideo({
  id,
  next,
  expectedName,
  linked,
  onHistory,
}: {
  id: string;
  next: string;
  expectedName: string;
  linked?: string;
  onHistory?: () => void;
}) {
  const load = useServerFn(getFinalVideo),
    start = useServerFn(openFinalUpload),
    attach = useServerFn(attachFinalVideo),
    decide = useServerFn(decideFinalVideo),
    confirmOpening = useServerFn(confirmFinalOpening),
    checkPrivate = useServerFn(checkPrivateSyncOpening),
    qc = useQueryClient();
  const info = useQuery({
    queryKey: ["firm-final", id],
    queryFn: () => load({ data: { applicationId: id } }),
    refetchInterval: 30000,
  });
  const privateOpening = useQuery({
    queryKey: ["private-sync-opening", id],
    queryFn: () => checkPrivate({ data: { applicationId: id } }),
    enabled: false,
    retry: false,
  });
  const f = info.data?.final;
  const [played, play] = useState<{ id: string; url: string } | null>(null),
    [notes, setNotes] = useState(""),
    [wa, setWa] = useState(false),
    [sms, setSms] = useState(false),
    [latest, useLatest] = useState(false);
  const [quality, setQuality] = useState<{
    id: string;
    passed: boolean;
  } | null>(null);
  const [openingName, setOpeningName] = useState("");
  useEffect(() => {
    setOpeningName("");
    setQuality(null);
    setWa(false);
    setSms(false);
  }, [id, f?.id]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [previewPlayed, setPreviewPlayed] = useState(false);
  const [heardName, setHeardName] = useState("");
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const canAttach = Boolean(
    file &&
    previewPlayed &&
    expectedName.trim() &&
    heardName.trim().toLocaleLowerCase() ===
      expectedName.trim().toLocaleLowerCase(),
  );
  const write = useMutation({
    mutationFn: (act: () => Promise<void>) => act(),
    onSettled: async () => {
      await Promise.all(
        [
          ["firm-final", id],
          ["firm-video-queue"],
          ["firm-video", id],
          ["firm-application-notes", id],
        ].map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
    },
  });
  const stale = info.isSuccess && linked && linked !== f?.id && !latest;
  const submit = (approve: boolean) => {
    if (!f) return;
    write.mutate(async () => {
      await decide({
        data: { applicationId: id, video: f.id, approve, notes, wa, sms },
      });
      setNotes("");
    });
  };
  const upload = async (file: File) => {
    if (
      !file.name.toLowerCase().endsWith(".mp4") ||
      !file.size ||
      file.size > 16_000_000
    )
      throw Error("Choose a finished MP4 under 16 MB.");
    const s = await start({ data: { applicationId: id } });
    const up = await supabase.storage
      .from(VIDEO_BUCKET)
      .uploadToSignedUrl(s.path, s.token, file, { contentType: "video/mp4" });
    if (up.error) throw Error(up.error.message);
    await attach({
      data: { applicationId: id, video: s.id, asset: s.asset, heardName },
    });
    setFile(null);
  };
  return (
    <section
      aria-label="Next video action"
      className={linked ? "space-y-3" : "m-3 space-y-3 rounded-lg border p-4"}
    >
      {onHistory && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Video for {expectedName}</h3>
          <button className="text-sm underline" onClick={onHistory}>
            Video history
          </button>
        </div>
      )}
      {next && <p className="text-sm font-medium">{next}</p>}
      {info.isLoading && <p role="status">Loading video…</p>}
      {info.isError && (
        <button className={btn} onClick={() => void info.refetch()}>
          Couldn’t load the video. Try again
        </button>
      )}
      {f?.error && (
        <p role="status" className="text-sm">
          {f.error}
        </p>
      )}
      {info.data?.privateTest && !stale && (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">
            Private test · applicant delivery paused
          </p>
          <button
            className={btn}
            disabled={privateOpening.isFetching}
            onClick={() => void privateOpening.refetch()}
          >
            {privateOpening.isFetching
              ? "Opening…"
              : "Open private Sync sample"}
          </button>
          {privateOpening.isError && (
            <p role="alert" className="text-sm">
              {privateOpening.error.message}
            </p>
          )}
          {privateOpening.data && (
            <video
              key={privateOpening.data.url}
              aria-label="Private Sync opening"
              className="mx-auto block h-[min(60dvh,40rem)] w-full rounded-lg bg-neutral-950 object-contain"
              src={privateOpening.data.url}
              controls
              playsInline
              preload="metadata"
            />
          )}
        </div>
      )}
      {f?.notes && (
        <p className="text-sm">
          <strong>Requested changes</strong> · {f.notes}
        </p>
      )}
      {f?.emailError && (
        <p className="text-sm">Review email needs attention. {f.emailError}</p>
      )}
      {stale && (
        <p role="status" className="text-sm">
          This email refers to an earlier version.{" "}
          <button className="underline" onClick={() => useLatest(true)}>
            Open the current version
          </button>
        </p>
      )}
      {!stale && f?.url && (
        <>
          <p className="text-sm">
            Version {f.version} · Expected greeting: {expectedName}
          </p>
          <video
            key={f.id}
            controls
            playsInline
            preload="metadata"
            aria-label="Finished applicant video"
            // Polling renews the signed URL. Keep the active media source so a
            // background refresh cannot jump a playing or paused clip to zero.
            src={played?.id === f.id ? played.url : f.url}
            onPlay={(event) =>
              play({ id: f.id, url: event.currentTarget.currentSrc })
            }
            onPlayCapture={(e) => {
              if (f.state !== "review" || f.openingApproved) return;
              observeOpening(e.currentTarget, (passed) =>
                setQuality({ id: f.id, passed }),
              );
            }}
            crossOrigin="anonymous"
            onError={() => {
              if (f.url && played?.id === f.id && played.url !== f.url)
                play({ id: f.id, url: f.url });
            }}
            className="mx-auto block h-[min(60dvh,40rem)] w-full rounded-lg bg-neutral-950 object-contain"
          />
        </>
      )}
      {!stale && f?.state === "review" && info.data?.reviewer && (
        <div className="space-y-3">
          {!f.openingApproved ? (
            <div className="space-y-2 rounded-md border p-3">
              <p className="font-semibold">Check the opening</p>
              <p className="text-sm">
                Play the first four seconds with sound. Listen for the name in
                your voice and check that your mouth moves naturally.
              </p>
              {quality?.id === f.id && !quality.passed && (
                <p role="status">
                  The opening could not be verified. Replay from the start or
                  request a new take.
                </p>
              )}
              <label className="block text-sm">
                Name you heard
                <input
                  className="mt-1 block w-full rounded border p-2"
                  value={openingName}
                  onChange={(e) => setOpeningName(e.target.value)}
                />
              </label>
              <button
                className={btn}
                disabled={
                  write.isPending ||
                  quality?.id !== f.id ||
                  !quality.passed ||
                  !openingName.trim() ||
                  openingName.trim().toLowerCase() !==
                    expectedName.trim().toLowerCase()
                }
                onClick={() =>
                  write.mutate(async () => {
                    await confirmOpening({
                      data: {
                        applicationId: id,
                        video: f.id,
                        heardName: openingName,
                      },
                    });
                  })
                }
              >
                Voice and lips match · approve opening
              </button>
            </div>
          ) : (
            <>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={wa}
                  onChange={(e) => setWa(e.target.checked)}
                />
                This applicant agreed to this WhatsApp follow-up.
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={sms}
                  onChange={(e) => setSms(e.target.checked)}
                />
                If their mobile is unavailable on WhatsApp, they agreed to one
                SMS with the video link.
              </label>
              <button
                className={btn + " bg-primary text-primary-foreground"}
                disabled={
                  write.isPending ||
                  info.data?.privateTest ||
                  played?.id !== f.id ||
                  !wa
                }
                onClick={() => submit(true)}
              >
                Approve for delivery
              </button>
            </>
          )}
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              Request changes
            </summary>
            <label className="my-2 block text-sm">
              What should change?
              <textarea
                className="mt-1 block w-full rounded border p-2"
                rows={2}
                value={notes}
                maxLength={600}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <button
              className={btn}
              disabled={write.isPending || !notes.trim()}
              onClick={() => submit(false)}
            >
              Return for changes
            </button>
          </details>
        </div>
      )}
      {info.isSuccess &&
        !stale &&
        (!f ||
          ["preparing", "rendering", "changes", "blocked"].includes(
            f.state,
          )) && (
          <details>
            <summary className="cursor-pointer text-sm">
              Attach a finished video
            </summary>
            <p className="my-2 text-xs">
              Play the opening and enter the name you hear to save a private
              draft.
            </p>
            <input
              type="file"
              className="w-full text-sm"
              accept="video/mp4,.mp4"
              aria-label="Attach finished applicant video"
              disabled={write.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                setPreviewPlayed(false);
                setHeardName("");
                setFile(file ?? null);
              }}
            />
            {file && preview && (
              <div className="mt-3 space-y-3">
                <video
                  key={preview}
                  src={preview}
                  controls
                  playsInline
                  preload="metadata"
                  className="mx-auto block max-h-[52dvh] w-full rounded bg-black"
                  onTimeUpdate={(e) => {
                    if (
                      !e.currentTarget.muted &&
                      e.currentTarget.volume > 0 &&
                      e.currentTarget.currentTime >= 1
                    )
                      setPreviewPlayed(true);
                  }}
                />
                <label className="block text-sm">
                  Name spoken in the greeting
                  <input
                    value={heardName}
                    onChange={(e) => setHeardName(e.target.value)}
                    className="mt-1 block w-full rounded border p-2"
                  />
                </label>
                <button
                  className={btn}
                  disabled={!canAttach || write.isPending}
                  onClick={() => write.mutate(() => upload(file))}
                >
                  Save private draft
                </button>
              </div>
            )}
          </details>
        )}
      {write.isPending && (
        <p role="status" className="text-sm">
          Saving…
        </p>
      )}
      {write.isError && (
        <p className="text-sm text-destructive" role="alert">
          {write.error.message}
        </p>
      )}
    </section>
  );
}
