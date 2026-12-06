import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MessageCircle,
  Pause,
  Play,
  Video,
  Settings2,
  ChevronDown,
} from "lucide-react";
import {
  changeWhatsAppDesk,
  getWhatsAppDesk,
} from "@/legal/lib/firm-whatsapp.functions";
import { media, mediaPath, type Variant } from "@/legal/lib/firm-whatsapp";
import {
  personName,
  displayName,
  type FirmApplication,
} from "@/legal/lib/firm-applications";
const stamp = (s: string) =>
  new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(s));
const variants = Object.keys(media) as Variant[];
const states: Record<string, string> = {
  queued: "Scheduled",
  held: "Waiting for a check",
  stopped: "Stopped",
  expired: "Expired",
  sending: "Submitting",
  accepted: "Accepted by WhatsApp",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  unknown: "Delivery unconfirmed",
  failed: "Failed",
  call: "Call applicant",
  superseded: "Applicant booked",
};
const btn =
  "inline-flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50";
const group = (s: string) =>
  ["queued", "sending", "accepted", "sent"].includes(s)
    ? "active"
    : ["held", "unknown", "failed", "expired", "call"].includes(s)
      ? "attention"
      : "history";
export function FirmWhatsApp({
  admin = false,
  app,
  apps = [],
  open,
}: {
  admin?: boolean;
  app?: string;
  apps?: FirmApplication[];
  open?: (id: string) => void;
}) {
  const get = useServerFn(getWhatsAppDesk),
    change = useServerFn(changeWhatsAppDesk),
    cache = useQueryClient();
  const q = useQuery({
    queryKey: ["firm-whatsapp", app ?? "all"],
    queryFn: () => get({ data: { app } }),
    refetchInterval: 10000,
  });
  const [filter, setFilter] = useState("active"),
    [preview, setPreview] = useState<Variant | null>(null),
    [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  const mutate = useMutation({
    mutationFn: (data: Parameters<typeof change>[0]["data"]) =>
      change({ data }),
    onSettled: () => cache.invalidateQueries({ queryKey: ["firm-whatsapp"] }),
  });
  const data = q.data,
    rows = data?.rows ?? [],
    byId = new Map(apps.map((a) => [a.id, a]));
  const invalid = mutate.error instanceof Error ? mutate.error.message : "";
  function player() {
    if (!preview) return null;
    return (
      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex items-center justify-between">
          <strong>{media[preview].label}</strong>
          <button
            type="button"
            onClick={() => setPreview(null)}
            className={btn}
          >
            Close preview
          </button>
        </div>
        <video
          key={preview}
          controls
          playsInline
          preload="metadata"
          className="max-h-80 w-full rounded-md bg-black"
          src={mediaPath(preview)}
        />
        <p className="text-sm">{media[preview].caption}</p>
      </div>
    );
  }
  if (q.isError)
    return (
      <div role="alert" className="m-4 rounded-md border p-4">
        WhatsApp status unavailable.{" "}
        <button className="underline" onClick={() => void q.refetch()}>
          Try again
        </button>
      </div>
    );
  if (!data)
    return (
      <p className="p-4 text-sm" role="status">
        Loading WhatsApp…
      </p>
    );
  const ready = data.templates.filter((t) => t.status === "approved").length;
  const preparing = ["preparing", "waiting for the published mp4", "unsubmitted"];
  const reviewing = ["submitted", "received", "pending", "in_review", "pending_review"];
  const statuses = data.templates.map((t) => t.status.toLowerCase());
  let automationStatus = "Preparing WhatsApp videos";
  if (!data.settings.enabled) {
    automationStatus = "Automatic application and booking videos are paused";
  } else if (ready === variants.length) {
    automationStatus = "Automatic application and booking videos are on";
  } else if (statuses.some((s) => ![...preparing, ...reviewing, "approved"].includes(s))) {
    automationStatus = "WhatsApp setup needs attention";
  } else if (ready > 0) {
    automationStatus = ready + " of " + variants.length + " videos approved for sending";
  } else if (statuses.some((s) => reviewing.includes(s))) {
    automationStatus = "WhatsApp is reviewing the videos";
  }
  const list = app ? rows : rows.filter((r) => group(r.status) === filter);
  return (
    <section
      aria-label="WhatsApp messages"
      className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <MessageCircle size={21} />
            WhatsApp
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {automationStatus}
          </p>
        </div>
        {admin && !app && (
          <button
            type="button"
            className={btn}
            disabled={mutate.isPending}
            onClick={() =>
              mutate.mutate({
                action: data.settings.enabled ? "pause" : "resume",
              })
            }
          >
            {data.settings.enabled ? <Pause size={15} /> : <Play size={15} />}{" "}
            {data.settings.enabled ? "Pause automation" : "Resume automation"}
          </button>
        )}
      </div>
      {!app && (
        <details className="rounded-lg border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium">
            <Settings2 size={16} /> Videos and timing{" "}
            <ChevronDown className="ml-auto" size={16} />
          </summary>
          <div className="space-y-4 border-t p-4">
            <div className="divide-y">
              {variants.map((v) => (
                <div
                  key={v}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="text-sm font-medium">
                    {media[v].label}
                    <span className="block text-xs text-muted-foreground">
                      {data.templates.find((t) => t.variant === v)?.status ??
                        "Pending"}
                    </span>
                  </div>
                  <button className={btn} onClick={() => setPreview(v)}>
                    <Video size={15} />
                    Preview
                  </button>
                </div>
              ))}
            </div>
            <p className="text-sm">
              After hours · scheduled two minutes after applying. The send
              window closes ten minutes after applying.
            </p>
            <p className="text-sm">
              Weekday business hours ·{" "}
              {data.settings.opens
                ? data.settings.opens.slice(0, 5) +
                  "–" +
                  data.settings.closes.slice(0, 5) +
                  " in the firm’s local time"
                : "Awaiting opening and closing times"}
            </p>
            {admin && (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutate.mutate({
                    action: "hours",
                    opens: start || data.settings.opens?.slice(0, 5),
                    closes: end || data.settings.closes?.slice(0, 5),
                  });
                }}
              >
                <label className="text-sm">
                  Opens
                  <input
                    type="time"
                    required
                    className="mt-1 block rounded border px-2 py-2"
                    value={start || data.settings.opens?.slice(0, 5) || ""}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Closes
                  <input
                    type="time"
                    required
                    className="mt-1 block rounded border px-2 py-2"
                    value={end || data.settings.closes?.slice(0, 5) || ""}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
                <button className={btn} disabled={mutate.isPending}>
                  Save hours
                </button>
              </form>
            )}
          </div>
        </details>
      )}
      {app && (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            BOLD WhatsApp · +61 495 051 956
          </p>
          {data.contact?.callDue && (
            <p>
              {data.contact.alerted
                ? "Setter alerted " + stamp(data.contact.alerted)
                : "Setter call due " + stamp(data.contact.callDue)}
            </p>
          )}
          {data.contact &&
            (data.contact.stopped ? (
              <p>Future videos stopped for this applicant.</p>
            ) : (
              !rows.some((r) => ["queued", "held"].includes(r.status)) && (
                <button
                  className={btn}
                  disabled={mutate.isPending}
                  onClick={() => mutate.mutate({ action: "stop", app })}
                >
                  Stop future videos
                </button>
              )
            ))}
          {data.replyUnavailable && (
            <p role="status">WhatsApp replies are temporarily unavailable.</p>
          )}
          {data.replies.length > 0 && (
            <div className="rounded-lg border p-3">
              <h3 className="font-semibold">Replies</h3>
              {data.replies.map((r) => (
                <p key={r.id} className="mt-2 whitespace-pre-wrap">
                  {r.body}
                  <small className="block text-muted-foreground">
                    {stamp(r.at)}
                  </small>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
      {player()}
      {!app && (
        <div aria-label="Filter messages" className="flex flex-wrap gap-2">
          {Object.entries({
            active: "In progress",
            attention: "Needs attention",
            history: "History",
          }).map(([k, v]) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
              className={
                btn + (filter === k ? " bg-accent text-foreground" : "")
              }
            >
              {v} · {rows.filter((r) => group(r.status) === k).length}
            </button>
          ))}
        </div>
      )}
      {invalid && (
        <p role="alert" className="text-sm text-destructive">
          {invalid}
        </p>
      )}
      {!list.length ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          {app
            ? "No automatic WhatsApp video is queued. New applications enter here when the connected Facebook form records a WhatsApp video request."
            : "No messages in this view."}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map((r) => {
            const target = byId.get(r.application_id),
              variant = r.variant as Variant | null;
            const label = target
              ? personName(target) || displayName(target)
              : r.applicant_name || "Applicant";
            const actionable = ["queued", "held"].includes(r.status);
            return (
              <li key={r.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {!app && (
                    <button
                      className="text-left font-semibold underline-offset-2 hover:underline"
                      onClick={() => open?.(r.application_id)}
                    >
                      {label}
                    </button>
                  )}
                  <strong className="text-sm">
                    {states[r.status] ?? r.status}
                  </strong>
                </div>
                <p className="text-sm">
                  {variant
                    ? media[variant].label
                    : r.phase === "booking"
                      ? "Booking video"
                      : "Application follow-up"}{" "}
                  ·{" "}
                  {r.submitted_at
                    ? "Submitted " + stamp(r.submitted_at)
                    : "Due " + stamp(r.due_at)}
                </p>
                {r.reason && (
                  <p className="text-sm text-muted-foreground">{r.reason}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {variant && (
                    <button className={btn} onClick={() => setPreview(variant)}>
                      Preview
                    </button>
                  )}
                  {actionable && (
                    <>
                      <button
                        className={btn}
                        disabled={mutate.isPending || !data.settings.enabled}
                        onClick={() =>
                          mutate.mutate({
                            action: "now",
                            id: r.id,
                            app: r.application_id,
                          })
                        }
                      >
                        Send now
                      </button>
                      <button
                        className={btn}
                        disabled={mutate.isPending}
                        onClick={() =>
                          mutate.mutate({
                            action: "stop",
                            app: r.application_id,
                          })
                        }
                      >
                        Stop for applicant
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
