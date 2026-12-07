import { useState } from "react";
import { watchBase } from "@/legal/lib/firm-watch";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Play } from "lucide-react";
import { toast } from "sonner";
import { firmWatchInfo } from "@/legal/lib/firm-watch.functions";
import { mainPath } from "@/legal/lib/firm-outreach";

function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
export function FirmWalkthroughActivity({ app }: { app: string }) {
  const load = useServerFn(firmWatchInfo);
  const [manualLink, setManualLink] = useState("");
  const activity = useQuery({
    queryKey: ["firm-watch", app],
    queryFn: () => load({ data: { app } }),
    refetchInterval: 15000,
  });
  const copy = useMutation({
    mutationFn: async () => {
      const stored = activity.data?.rows.find(
        (row) => row.media_path === mainPath,
      );
      const url = stored
        ? watchBase + stored.token
        : (await load({ data: { app, path: mainPath } })).url;
      if (!url) throw new Error("Could not prepare the link.");
      try {
        await navigator.clipboard.writeText(url);
        setManualLink("");
        toast.success("Personal walkthrough link copied");
      } catch {
        setManualLink(url);
      }
    },
    onSuccess: () => {
      void activity.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <section
      className="mx-4 mt-4 space-y-3 rounded-xl border bg-background p-4"
      aria-label="Walkthrough activity"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Play size={16} />
          Walkthrough activity
        </h3>
        <button
          type="button"
          onClick={() => copy.mutate()}
          disabled={copy.isPending}
          className="inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm"
        >
          <Copy size={14} />
          Copy walkthrough link
        </button>
      </div>
      {manualLink && (
        <label className="block text-sm">
          Select and copy the personal link
          <input
            className="mt-1 w-full rounded-md border px-2 py-2"
            readOnly
            value={manualLink}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
      {activity.isPending ? (
        <p className="text-sm">Loading activity…</p>
      ) : activity.isError ? (
        <button type="button" onClick={() => activity.refetch()}>
          Activity unavailable · Retry
        </button>
      ) : !activity.data?.rows.length ? (
        <p className="text-sm text-muted-foreground">
          No personal walkthrough link yet.
        </p>
      ) : (
        activity.data.rows.map((row) => {
          const percent = row.duration_ms
            ? Math.min(
                100,
                Math.floor((100 * row.watched_ms) / row.duration_ms),
              )
            : 0;
          return (
            <div key={row.token} className="space-y-2 border-t pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm">{row.label}</strong>
                <span className="text-sm">
                  {row.played_at
                    ? percent + "% played"
                    : row.opened_at
                      ? "Opened · no play recorded"
                      : "No open recorded"}
                </span>
              </div>
              {row.played_at && (
                <>
                  <progress
                    className="block h-2 w-full accent-primary"
                    max={100}
                    value={percent}
                    aria-label="Percentage played"
                  />
                  <p className="text-sm">
                    {time(row.watched_ms)} of {time(row.duration_ms ?? 0)}{" "}
                    played
                  </p>
                </>
              )}
              {row.opened_at && (
                <p className="text-xs text-muted-foreground">
                  First opened {stamp(row.opened_at)}
                  {row.played_at && " · First played " + stamp(row.played_at)}
                </p>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
