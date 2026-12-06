import { FirmVoiceChecks } from "./FirmVoiceChecks";
import { useState } from "react";
import { ChevronRight, Video } from "lucide-react";
import { displayName, personName, type FirmApplication } from "@/legal/lib/firm-applications";
import {
  reviewSummary,
  templateLabel,
  videoTemplate,
  type QueueRow,
} from "@/legal/lib/firm-videos";
export function FirmVideoQueue({
  apps,
  rows,
  loading,
  error,
  retry,
  open,
  admin,
}: {
  admin: boolean;
  apps: FirmApplication[];
  rows: QueueRow[];
  loading: boolean;
  error: boolean;
  retry: () => void;
  open: (id: string) => void;
}) {
  const [filter, setFilter] = useState<"attention" | "waiting" | "finished">("attention");
  const byId = new Map(apps.map((a) => [a.id, a]));
  const all = rows.flatMap((r) => {
    const a = byId.get(r.application_id);
    return a ? [{ r, a, ...reviewSummary(r) }] : [];
  });
  const groups = {
    attention: "Needs attention",
    waiting: "Waiting",
    finished: "On hold / handled",
  } as const;
  const list = all
    .filter((it) => it.group === filter)
    .sort(
      (a, b) =>
        Number(b.r.clip_state === "review") - Number(a.r.clip_state === "review") ||
        a.r.enrolled_at.localeCompare(b.r.enrolled_at),
    );
  return (
    <section className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6" aria-label="Applicant videos">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Video size={21} /> Applicant videos
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Open the applicant’s deal to watch the finished video, request changes or approve delivery.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(groups) as (keyof typeof groups)[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
            className={
              "rounded-full border px-3 py-2 text-sm " +
              (filter === k ? "border-primary bg-accent font-semibold" : "border-border")
            }
          >
            {groups[k]} · {all.filter((x) => x.group === k).length}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert">
          Couldn’t load the video queue.{" "}
          <button onClick={retry} className="underline">
            Try again
          </button>
        </p>
      ) : loading ? (
        <p role="status">Loading videos…</p>
      ) : list.length === 0 ? (
        <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
          No matching applicants in this view.
        </p>
      ) : (
        <div className="divide-y rounded-lg border">
          {list.map(({ r, a, label }) => {
            const template = videoTemplate(r.walkthrough_status);
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => open(a.id)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/40"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{displayName(a)}</span>
                  <span className="block text-sm text-muted-foreground">
                    {personName(a)}
                    {template ? " · " + templateLabel(template) : ""}
                  </span>
                  <span className="mt-1 block text-sm font-medium text-primary">{label}</span>
                </span>
                <ChevronRight size={18} />
              </button>
            );
          })}
        </div>
      )}
      <FirmVoiceChecks admin={admin} />
    </section>
  );
}
