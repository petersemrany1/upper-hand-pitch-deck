import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { formatDateTime } from "@/legal/lib/firm-applications";
import {
  attachFirmVideo,
  checkFirmVideoReceipt,
  editFirmVideoReview,
  getFirmVideoReview,
  openFirmVideoUpload,
} from "@/legal/lib/firm-videos.functions";
import {
  receiptLabels,
  reviewSummary,
  templateLabel,
  videoTemplate,
  VIDEO_BUCKET,
  MAX_CLIP_BYTES,
  type Receipt,
  type Clip,
  type ReviewAction,
} from "@/legal/lib/firm-videos";

const button =
  "rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50";
const primary =
  "rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const card = "space-y-3 rounded-lg border border-border bg-card p-4";
function Player({ clip, played, reload }: { clip: Clip; played?: () => void; reload: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-2">
      <video
        controls
        playsInline
        preload="metadata"
        aria-label={`Greeting for ${clip.first_name}`}
        src={clip.url}
        onPlay={played}
        onError={() => setFailed(true)}
        onLoadedMetadata={() => setFailed(false)}
        className="mx-auto max-h-72 w-full rounded-md bg-black"
      />
      {failed && (
        <p className="text-sm" role="alert">
          Preview unavailable.{" "}
          <button className="underline" onClick={reload}>
            Refresh preview
          </button>
        </p>
      )}
      {clip.pronunciation && <p className="text-sm">Pronunciation: {clip.pronunciation}</p>}
    </div>
  );
}
export function FirmVideoReview({ id, admin }: { id: string; admin: boolean }) {
  const get = useServerFn(getFirmVideoReview),
    edit = useServerFn(editFirmVideoReview),
    start = useServerFn(openFirmVideoUpload),
    attach = useServerFn(attachFirmVideo),
    verify = useServerFn(checkFirmVideoReceipt);
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: ["firm-video", id],
    queryFn: () => get({ data: { applicationId: id } }),
    staleTime: 60000,
  });
  const [pronunciation, setPronunciation] = useState(""),
    [feedback, setFeedback] = useState(""),
    [reuse, setReuse] = useState(false),
    [viewed, setViewed] = useState(""),
    [message, setMessage] = useState("");
  const row = q.data?.row,
    clip = q.data?.clip;
  const mutation = useMutation({
    mutationFn: async (work: () => Promise<string>) => work(),
    onMutate: () => setMessage(""),
    onSuccess: (m) => {
      setMessage(m);
      setFeedback("");
      setPronunciation("");
      setReuse(false);
    },
    onSettled: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["firm-video", id] }),
        cache.invalidateQueries({ queryKey: ["firm-video-queue"] }),
        cache.invalidateQueries({ queryKey: ["firm-application-notes", id] }),
        cache.invalidateQueries({ queryKey: ["firm-note-summaries"] }),
      ]);
    },
  });
  const busy = mutation.isPending;
  function change(action: ReviewAction, value?: string, clipId?: string) {
    if (!row || busy) return;
    const labels: Record<ReviewAction, string> = {
      delivery: "Walkthrough receipt updated.",
      handled: "Marked already handled.",
      approve: "Greeting approved. Review the finished video on this deal before delivery.",
      redo: "A new take was requested.",
      reuse: "Saved the approved greeting for this applicant.",
    };
    mutation.mutate(async () => {
      await edit({
        data: {
          applicationId: id,
          revision: row.revision,
          action,
          value,
          clipId,
          reusable: action === "approve" && reuse,
        },
      });
      return labels[action];
    });
  }
  function upload(file: File) {
    if (!row || busy) return;
    mutation.mutate(async () => {
      if (!/\.mp4$/i.test(file.name) || file.size > MAX_CLIP_BYTES || file.size === 0)
        throw new Error("Choose an MP4 up to 50 MB.");
      const base = { applicationId: id, revision: row.revision };
      const slot = await start({ data: base });
      const uploaded = await supabase.storage
        .from(VIDEO_BUCKET)
        .uploadToSignedUrl(slot.path, slot.token, file, { contentType: "video/mp4" });
      if (uploaded.error) throw new Error(uploaded.error.message);
      await attach({
        data: {
          ...base,
          clipId: slot.clipId,
          firstName: slot.firstName,
          template: slot.template,
          value: pronunciation,
        },
      });
      return "Opening uploaded for review.";
    });
  }
  if (q.isLoading)
    return (
      <p className="p-4" role="status">
        Loading applicant videos…
      </p>
    );
  if (!q.data || q.isError)
    return (
      <p className="p-4" role="alert">
        Couldn’t load applicant videos.{" "}
        <button className="underline" onClick={() => void q.refetch()}>
          Try again
        </button>
      </p>
    );
  const template = row && videoTemplate(row.walkthrough_status);
  const summary = row && reviewSummary(row);
  const open = !!row && row.next_step !== "completed";
  const canPrepare =
    !!row && !!template && ["await_calls", "benefits", "walkthrough"].includes(row.next_step);
  const same = !!(
    clip &&
    row &&
    clip.template === template &&
    clip.first_name.trim().toLowerCase() === row.first_name?.trim().toLowerCase()
  );
  const reload = () => void q.refetch();
  return (
    <section className="mx-auto max-w-2xl space-y-4 p-3 sm:p-5" aria-label="Applicant video review">
      <div>
        <h3 className="text-lg font-semibold">
          {row?.first_name ? row.first_name + "’s videos" : "Applicant videos"}
        </h3>
        <p className="text-sm text-muted-foreground">
          {summary?.label ?? "Outside the new-applicant video queue"}
        </p>
      </div>
      {mutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error.message}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm font-medium">
          {message}
        </p>
      )}
      <div className={card}>
        <h4 className="font-semibold">Vetting walkthrough</h4>
        {row && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Receipt
            <select
              className={button}
              value={row.walkthrough_status}
              disabled={busy || !open}
              onChange={(e) => change("delivery", e.target.value)}
            >
              {(Object.keys(receiptLabels) as Receipt[]).map((key) => (
                <option value={key} key={key}>
                  {receiptLabels[key]}
                </option>
              ))}
            </select>
          </label>
        )}
        {q.data.hasWhatsAppReceipt && (
          <button
            type="button"
            disabled={busy}
            className={button}
            onClick={() =>
              mutation.mutate(async () => {
                const status = await verify({
                  data: { applicationId: id, revision: row?.revision ?? 0 },
                });
                return "WhatsApp delivery status: " + status.replaceAll("_", " ") + ".";
              })
            }
          >
            Check WhatsApp delivery
          </button>
        )}
        {row?.next_step === "check_delivery" && (
          <p className="text-sm text-muted-foreground">
            Confirm receipt to choose the right follow-up. An accepted send alone doesn’t confirm
            delivery.
          </p>
        )}
      </div>
      {row && (
        <div className={card}>
          <h4 className="font-semibold">
            {template ? templateLabel(template) : "Personalised follow-up"}
          </h4>
          {row.next_step === "await_calls" && (
            <p className="text-sm text-muted-foreground">
              Due after two unanswered calls and at least one day since the first.
            </p>
          )}
          {clip && (
            <>
              <Player
                key={clip.id + clip.url}
                clip={clip}
                played={() => setViewed(clip.id)}
                reload={reload}
              />
              {!same && (
                <p role="status" className="text-sm">
                  The name or intro has changed. Attach a matching opening.
                </p>
              )}
              {clip.state === "redo" && (
                <p className="text-sm">
                  <strong>Change requested</strong> · {clip.feedback}
                </p>
              )}
              {clip.state === "approved" && same && (
                <p className="text-sm">
                  Approved {clip.reviewed_at && formatDateTime(clip.reviewed_at)} · applicant
                  delivery paused
                </p>
              )}
              {clip.state === "review" &&
                same &&
                canPrepare &&
                (admin ? (
                  <div className="space-y-3">
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={reuse}
                        onChange={(e) => setReuse(e.target.checked)}
                      />
                      Allow reuse for this name, pronunciation and intro. The clip contains no
                      firm-specific details.
                    </label>
                    <button
                      className={primary}
                      disabled={busy || viewed !== clip.id}
                      onClick={() => change("approve", undefined, clip.id)}
                    >
                      Approve greeting
                    </button>
                    {viewed !== clip.id && (
                      <p className="text-xs text-muted-foreground">
                        Play the opening to review the name and the join.
                      </p>
                    )}
                    <details>
                      <summary className="cursor-pointer text-sm font-medium">
                        Request a new take
                      </summary>
                      <label className="mt-2 block text-sm">
                        What needs changing?
                        <input
                          className="my-1 block w-full rounded border bg-background p-2"
                          maxLength={300}
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                        />
                      </label>
                      <button
                        className={button}
                        disabled={busy || !feedback.trim()}
                        onClick={() => change("redo", feedback, clip.id)}
                      >
                        Request new take
                      </button>
                    </details>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Awaiting administrator approval.</p>
                ))}
            </>
          )}
          {canPrepare && (
            <>
              {q.data.matches.length > 0 && (
                <details open={!clip}>
                  <summary className="cursor-pointer text-sm font-semibold">
                    Approved greetings for {row.first_name}
                  </summary>
                  {q.data.matches.map((c) => (
                    <div className="mt-3 space-y-2" key={c.id}>
                      <Player clip={c} played={() => setViewed(c.id)} reload={reload} />
                      <button
                        className={button}
                        disabled={busy || viewed !== c.id}
                        onClick={() => change("reuse", undefined, c.id)}
                      >
                        Use this pronunciation
                      </button>
                    </div>
                  ))}
                </details>
              )}
              <details open={(!clip && !q.data.matches.length) || clip?.state === "redo"}>
                <summary className="cursor-pointer text-sm font-medium">
                  {clip ? "Upload a new opening" : "Upload an opening"}
                </summary>
                <p className="my-2 text-sm text-muted-foreground">
                  Include the greeting and the first sentence it joins. MP4, up to 50 MB.
                </p>
                <label className="block text-sm">
                  Pronunciation note (optional)
                  <input
                    value={pronunciation}
                    onChange={(e) => setPronunciation(e.target.value)}
                    maxLength={120}
                    className="my-2 block w-full rounded border bg-background p-2"
                  />
                </label>
                <input
                  type="file"
                  accept="video/mp4,.mp4"
                  aria-label="Upload greeting MP4"
                  disabled={busy}
                  className="w-full text-sm"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) upload(f);
                  }}
                />
              </details>
            </>
          )}
          {open && (
            <details>
              <summary className="cursor-pointer text-sm text-muted-foreground">
                Already handled outside the portal?
              </summary>
              <button
                disabled={busy}
                className={button + " mt-2"}
                onClick={() => change("handled")}
              >
                Mark already handled
              </button>
            </details>
          )}
        </div>
      )}
      <div className={card}>
        <h4 className="font-semibold">Video history</h4>
        {q.data.history.length ? (
          <ul className="divide-y">
            {q.data.history.map((h) => (
              <li key={h.id} className="py-2 text-sm">
                <div>{h.label}</div>
                <time className="text-xs text-muted-foreground">{formatDateTime(h.at)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            No video sends or review activity recorded.
          </p>
        )}
      </div>
      {busy && (
        <p role="status" className="text-sm">
          Saving…
        </p>
      )}
    </section>
  );
}
