import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageCircle, Pause, Play, Video } from "lucide-react";
import {
  changeWhatsAppDesk,
  estimateNameEdit,
  getWhatsAppDesk,
} from "@/legal/lib/firm-whatsapp.functions";
import {
  videos,
  portal,
  isPersonal,
  type OutreachVariant,
} from "@/legal/lib/firm-outreach";
import type { FirmApplication } from "@/legal/lib/firm-applications";

const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50";
const primary = button + " bg-primary text-primary-foreground";
const stamp = (v: string) =>
  new Date(v).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const variants = Object.keys(videos) as OutreachVariant[];
const group = (status: string) =>
  status === "review"
    ? "Ready"
    : ["queued", "held", "call"].includes(status)
      ? "Waiting"
      : "History";
const statuses: Record<string, string> = {
  review: "Ready for your approval",
  queued: "Scheduled",
  held: "Waiting for a check",
  call: "Call applicant",
  sending: "Submitting",
  accepted: "Accepted by provider",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  unknown: "Delivery unconfirmed",
  failed: "Delivery failed",
  stopped: "Stopped",
  expired: "Expired",
  superseded: "Replaced",
};
type Desk = Awaited<ReturnType<typeof getWhatsAppDesk>>;
type Row = Desk["rows"][number];
export function FirmWhatsApp({
  admin = false,
  app,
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
  const [tab, setTab] = useState("Ready"),
    [demo, setDemo] = useState<OutreachVariant | null>(null),
    [flash, setFlash] = useState("");
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const mutation = useMutation({
    mutationFn: (data: Parameters<typeof change>[0]["data"]) =>
      change({ data }),
    onSuccess: (_, d) =>
      setFlash(
        d.action === "refresh-templates" ? "WhatsApp template status checked." : d.action === "private-test" ? (d.stop ? "Private test stopped." : "Private WhatsApp submitted. The delivery status updates here.") : d.action === "approve"
          ? "Submitted to the provider. Delivery updates appear in History."
          : d.action === "stop"
            ? "Follow-up stopped."
            : "Settings saved.",
      ),
    onSettled: () => cache.invalidateQueries({ queryKey: ["firm-whatsapp"] }),
  });
  const quote = useServerFn(estimateNameEdit);
  const [seconds, setSeconds] = useState("1");
  const price = useMutation({ mutationFn: (duration: number) => quote({ data: { seconds: duration } }) });
  const d = q.data;
  const take = (data: Parameters<typeof change>[0]["data"]) => {
    setFlash("");
    mutation.mutate(data);
  };
  const hash =
    typeof window !== "undefined" ? window.location.hash.slice(1) : "";
  useEffect(() => {
    if (!d || !hash.startsWith("approval-")) return;
    const r = d.rows.find((r) => "approval-" + r.id === hash);
    if (r) setTab(group(r.status));
  }, [hash, !!d]);
  useEffect(() => {
    if (hash)
      document.getElementById(hash)?.scrollIntoView({ block: "nearest" });
  }, [hash, tab, !!d]);
  if (!d)
    return (
      <div className="p-5" role="status">
        {q.isError ? (
          <button className={button} onClick={() => void q.refetch()}>
            Couldn’t load approvals · Retry
          </button>
        ) : (
          "Loading approvals…"
        )}
      </div>
    );
  const rows = d.rows.filter((r) => app || group(r.status) === tab);
  const stop = (appId: string) => take({ action: "stop", app: appId });
  function card(r: Row) {
    const sms = !!r.parent_id,
      key = r.variant as OutreachVariant,
      ready = r.status === "review";
    const consent =
      r.form_id === "1878354043168698" && !sms && r.phase === "application"
        ? "Applicant requested the video on the Facebook form"
        : evidence[r.id]?.trim() || "Peter confirmed the applicant’s written permission for this " + (sms ? "SMS" : "WhatsApp") + " follow-up at approval.";
    return (
      <article
        key={r.id}
        id={"approval-" + r.id}
        className="space-y-3 rounded-xl border bg-background p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold">{r.applicant_name || "Applicant"}</h3>
            <p className="break-words text-sm">
              {sms ? "SMS" : "WhatsApp"} · {r.phone || "Mobile unavailable"}
            </p>
          </div>
          <span className="text-sm font-medium">
            {statuses[r.status] ?? r.status}
          </span>
        </div>
        <p className="text-sm">
          {videos[key]?.label ??
            (r.phase === "missed"
              ? "Three unanswered calls"
              : r.phase === "booking"
                ? "Booked walkthrough"
                : "New application")}{" "}
          · {stamp(r.due_at)}
        </p>
        {r.reason && <p className="text-sm">{r.reason}</p>}
        {r.reason?.includes("firm’s state") && (
          <label className="block text-sm">
            Firm’s state{" "}
            <select
              className={button}
              defaultValue=""
              onChange={(e) => {
                if (e.target.value)
                  take({
                    action: "state",
                    app: r.application_id,
                    state: e.target.value as "NSW",
                  });
              }}
            >
              <option value="">Choose state</option>
              {["ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"].map(
                (s) => (
                  <option key={s}>{s}</option>
                ),
              )}
            </select>
          </label>
        )}
        {r.body && (
          <p className="whitespace-pre-line break-words rounded-lg bg-muted p-3 text-sm">
            {r.body}
          </p>
        )}
        {r.preview && (
          <details>
            <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
              <Video size={16} /> Preview video
            </summary>
            <video
              controls
              playsInline
              preload="none"
              src={r.preview}
              className="max-h-96 w-full rounded-lg bg-black"
            />
          </details>
        )}
        {ready && d?.reviewer && d.settings.enabled && (
          <>
            {!(
              r.form_id === "1878354043168698" &&
              !sms &&
              r.phase === "application"
            ) && (
              <div className="space-y-1 text-sm">
                <p>By approving, you confirm this applicant gave written permission for this {sms ? "SMS" : "WhatsApp"} follow-up.</p>
                <details>
                  <summary className="cursor-pointer py-2">Add a permission reference</summary>
                  <input aria-label="Permission reference" className="min-h-11 w-full rounded-lg border px-3" maxLength={400}
                    value={evidence[r.id] ?? ""} onChange={(e) => setEvidence({ ...evidence, [r.id]: e.target.value })}
                    placeholder="e.g. the applicant’s dated written request" />
                </details>
              </div>
            )}
            <button
              className={primary}
              disabled={mutation.isPending || !consent}
              onClick={() =>
                take({
                  action: "approve",
                  app: r.application_id,
                  id: r.id,
                  key: r.draft_key,
                  permission: consent!,
                })
              }
            >
              Approve &amp; send {sms ? "SMS" : "WhatsApp"} now
            </button>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {open && (
            <button className={button} onClick={() => open(r.application_id)}>
              Open applicant
            </button>
          )}
          {["Ready", "Waiting"].includes(group(r.status)) && (
            <button
              className={button}
              disabled={mutation.isPending}
              onClick={() => stop(r.application_id)}
            >
              Stop follow-up
            </button>
          )}
        </div>
      </article>
    );
  }
  return (
    <section
      aria-label="WhatsApp messages"
      className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <MessageCircle size={22} /> Video approvals
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {d.settings.enabled
              ? "Peter’s approval is required for each WhatsApp and each SMS."
              : "Sending is paused."}
          </p>
        </div>
        {admin && !app && (
          <button
            className={button}
            disabled={mutation.isPending}
            onClick={() =>
              take({ action: d.settings.enabled ? "pause" : "resume" })
            }
          >
            {d.settings.enabled ? <Pause size={15} /> : <Play size={15} />}{" "}
            {d.settings.enabled ? "Pause sending" : "Resume approvals"}
          </button>
        )}
      </div>
      {d.privateTest && (
        <article className="space-y-2 rounded-xl border p-4">
          <h3 className="font-semibold">Private WhatsApp test · {d.privateTest.name}</h3>
          <p className="text-sm">{d.privateTest.phone} · {statuses[d.privateTest.status] ?? (d.privateTest.status === "ready" ? "Ready for your approval" : d.privateTest.status)}</p>
          {d.privateTest.status === "ready" && <>
            <p className="rounded-lg bg-muted p-3 text-sm">{d.privateTest.body}</p>
            <details><summary className="cursor-pointer py-2">Preview main walkthrough</summary><video controls playsInline preload="none" src={d.privateTest.media} className="max-h-80 w-full rounded-lg bg-black" /></details>
            <div className="flex flex-wrap gap-2">
              <button className={primary} disabled={mutation.isPending || !d.settings.enabled} onClick={()=>take({action:"private-test",id:d.privateTest!.id,key:d.privateTest!.key,stop:false})}>Approve &amp; send my test WhatsApp</button>
              <button className={button} disabled={mutation.isPending} onClick={()=>take({action:"private-test",id:d.privateTest!.id,key:d.privateTest!.key,stop:true})}>Stop test</button>
            </div>
          </>}
        </article>
      )}
      {!app && (
        <details className="rounded-xl border px-4">
          <summary className="cursor-pointer py-3 font-medium">
            Videos and timing
          </summary>
          <div className="space-y-3 border-t py-3 text-sm">
            {admin && <button className={button} disabled={mutation.isPending} onClick={()=>take({action:"refresh-templates"})}>Check WhatsApp template status</button>}
            <p>
              Monday–Friday · {d.settings.opens?.slice(0, 5)}–
              {d.settings.closes?.slice(0, 5)} in the firm’s local time.
              Weekends and local public holidays use the after-hours intro.
            </p>
            <p>
              Call immediately during office hours. If no call is logged after
              15 minutes, review the main walkthrough. After three unanswered
              calls, review the name-personalised follow-up. An unanswered
              WhatsApp makes a separate SMS available four hours later.
            </p>
            {variants.map((v) => (
              <div
                key={v}
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
              >
                <div>
                  {videos[v].label}
                  <small className="block text-muted-foreground">
                    WhatsApp ·{" "}
                    {d.templates.find(
                      (t) =>
                        t.variant === (isPersonal(v) ? "personal_full" : v),
                    )?.status ?? "Preparing"}
                  </small>
                </div>
                {!isPersonal(v) && (
                  <button
                    className={button}
                    onClick={() => setDemo(demo === v ? null : v)}
                  >
                    Preview
                  </button>
                )}
              </div>
            ))}
            {demo && (
              <video
                controls
                playsInline
                src={portal + videos[demo].path}
                className="max-h-80 w-full rounded-lg bg-black"
              />
            )}
            {d.reviewer && (
              <div className="space-y-2 border-t pt-3">
                <h4 className="font-medium">Name edit pricing</h4>
                <p>Sync prices the part of the greeting it lip-syncs. Use the edited duration to check the estimated price. Voice editing and transcription are outside this estimate.</p>
                <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  price.mutate(Number(seconds));
                }}>
                  <label className="text-sm">Seconds of edited video
                    <input className={button + " ml-2 w-20"} type="number" min="0.04" max="600" step="any"
                      required value={seconds} onChange={e => {setSeconds(e.target.value); price.reset();}} />
                  </label>
                  <button className={button} disabled={!d.quotesConnected || price.isPending}>
                    {price.isPending ? "Getting price…" : "Check price"}
                  </button>
                </form>
                <div role="status">{price.error?.message || (price.data &&
                  `Sync estimate for ${price.data.frames} frames at ${price.data.fps} fps · US$${price.data.usd.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 6})}${price.data.allowed === false ? " · exceeds the plan limit" : ""}`)}</div>
                <p>Paid edits are on hold until you approve the cost for that person. You can attach a finished video in their record.</p>
              </div>
            )}
            {admin && (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  take({
                    action: "hours",
                    opens: String(f.get("opens")),
                    closes: String(f.get("closes")),
                  });
                }}
              >
                <label>
                  Opens{" "}
                  <input
                    className={button}
                    type="time"
                    name="opens"
                    defaultValue={d.settings.opens?.slice(0, 5)}
                    required
                  />
                </label>
                <label>
                  Closes{" "}
                  <input
                    className={button}
                    type="time"
                    name="closes"
                    defaultValue={d.settings.closes?.slice(0, 5)}
                    required
                  />
                </label>
                <button className={button} disabled={mutation.isPending}>
                  Save hours
                </button>
              </form>
            )}
          </div>
        </details>
      )}
      {!app && (
        <div className="flex flex-wrap gap-2" aria-label="Filter messages">
          {["Ready", "Waiting", "History"].map((t) => (
            <button
              className={tab === t ? primary : button}
              aria-pressed={tab === t}
              key={t}
              onClick={() => setTab(t)}
            >
              {t} · {d.rows.filter((r) => group(r.status) === t).length}
            </button>
          ))}
        </div>
      )}
      {mutation.error && (
        <p role="alert" className="rounded-lg border p-3 text-sm">
          {mutation.error.message}
        </p>
      )}
      {flash && (
        <p role="status" className="text-sm">
          {flash}
        </p>
      )}
      {rows.length ? (
        rows.map(card)
      ) : (
        <p className="rounded-xl border p-4 text-sm">
          {app
            ? "No video follow-up for this applicant."
            : tab === "Ready"
              ? "You’re up to date. New approvals will appear here."
              : "No messages in this view."}
        </p>
      )}
      {app && d.contact && (
        <>
          <p className="text-sm">
            {d.contact.stopped
              ? "Follow-up stopped"
              : d.contact.callDue
                ? "Call due " + stamp(d.contact.callDue)
                : "Application received"}
          </p>
          {!d.contact.stopped && (
            <button
              className={button}
              disabled={mutation.isPending}
              onClick={() => stop(app)}
            >
              Stop all follow-up for this applicant
            </button>
          )}
          <h3 className="font-semibold">WhatsApp replies</h3>
          {d.replyUnavailable ? (
            <p>Reply history unavailable.</p>
          ) : d.replies.length ? (
            d.replies.map((r) => (
              <p key={r.id} className="rounded border p-2 text-sm">
                {stamp(r.at)} · {r.body}
              </p>
            ))
          ) : (
            <p className="text-sm">No replies recorded.</p>
          )}
        </>
      )}
    </section>
  );
}
