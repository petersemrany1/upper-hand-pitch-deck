import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  getVoiceChecks,
  startVoiceCheck,
  finishVoiceCheck,
  reviewVoiceCheck,
} from "@/legal/lib/firm-videos.functions";
import { VIDEO_BUCKET, MAX_CLIP_BYTES } from "@/legal/lib/firm-videos";
import { formatDateTime } from "@/legal/lib/firm-applications";
export function FirmVoiceChecks({ admin }: { admin: boolean }) {
  const [open, setOpen] = useState(false),
    [played, setPlayed] = useState(""),
    [title, setTitle] = useState("");
  const get = useServerFn(getVoiceChecks),
    start = useServerFn(startVoiceCheck),
    finish = useServerFn(finishVoiceCheck),
    review = useServerFn(reviewVoiceCheck);
  const q = useQuery({
    queryKey: ["firm-voice-checks"],
    queryFn: () => get(),
    enabled: open,
    staleTime: 60000,
  });
  const action = useMutation({
    mutationFn: (job: () => Promise<void>) => job(),
    onSettled: () => q.refetch(),
  });
  return (
    <details
      className="rounded-lg border bg-card p-4"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">Private voice tests</summary>
      {open && (
        <div className="mt-3 space-y-4">
          <p className="text-sm text-muted-foreground">
            Compare Peter’s real greeting with the clone before using a new name.
          </p>
          {q.isError ? (
            <p role="alert">
              Couldn’t load voice tests.{" "}
              <button className="underline" onClick={() => void q.refetch()}>
                Retry
              </button>
            </p>
          ) : q.isLoading ? (
            <p role="status">Loading voice tests…</p>
          ) : !q.data?.length ? (
            <p className="text-sm">No private tests uploaded yet.</p>
          ) : (
            q.data.map((v) => (
              <article key={v.id} className="space-y-2 border-t pt-3">
                <div className="font-medium">{v.title}</div>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(v.createdAt)} ·{" "}
                  {v.decision === "approved"
                    ? "Voice approved"
                    : v.decision === "keep_testing"
                      ? "Keep testing"
                      : "Awaiting review"}
                </p>
                <video
                  src={v.url}
                  aria-label={v.title}
                  controls
                  playsInline
                  preload="metadata"
                  className="max-h-64 w-full rounded-md bg-black"
                  onPlay={() => setPlayed(v.id)}
                />
                {admin && !v.decision && (
                  <div className="flex flex-wrap gap-2">
                    {(["keep_testing", "approved"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className="rounded-md border px-3 py-2 text-sm disabled:opacity-50"
                        disabled={action.isPending || played !== v.id}
                        onClick={() =>
                          action.mutate(async () => {
                            await review({ data: { id: v.id, decision: d } });
                          })
                        }
                      >
                        {d === "approved" ? "Approve this voice test" : "Keep testing"}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
          {admin && (
            <details>
              <summary className="cursor-pointer text-sm font-medium">Add private test</summary>
              <label className="my-2 block text-sm">
                Test title
                <input
                  className="mt-1 block w-full rounded-md border bg-background p-2"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={100}
                />
              </label>
              <input
                type="file"
                accept="video/mp4,.mp4"
                disabled={!title.trim() || action.isPending}
                aria-label="Upload private voice comparison"
                className="w-full text-sm"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  action.mutate(async () => {
                    if (!/\.mp4$/i.test(file.name) || !file.size || file.size > MAX_CLIP_BYTES)
                      throw Error("Choose an MP4 up to 50 MB.");
                    const s = await start();
                    const uploaded = await supabase.storage
                      .from(VIDEO_BUCKET)
                      .uploadToSignedUrl(s.path, s.token, file, { contentType: "video/mp4" });
                    if (uploaded.error) throw Error(uploaded.error.message);
                    await finish({ data: { id: s.id, title: title.trim() } });
                    setTitle("");
                  });
                }}
              />
            </details>
          )}
          {action.isPending && <p role="status">Saving…</p>}
          {action.isError && (
            <p className="text-destructive" role="alert">
              {action.error.message}
            </p>
          )}
        </div>
      )}
    </details>
  );
}
