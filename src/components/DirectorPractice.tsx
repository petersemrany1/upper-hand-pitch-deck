import { useEffect, useRef, useState } from "react";
import { ChevronRight, BookOpen } from "lucide-react";
import {
  behaviours,
  isPractice,
  moments,
  stages,
  type ReviewState,
} from "@/lib/sales-director/diagnosis";
import type { Entry } from "@/lib/sales-director/summary";
import { directorDiagnose } from "@/lib/sales-director/director.functions";
import { APP_TIMEZONE } from "@/lib/timezone";

const eligible = (c: Entry) => c.secs > 120 && c.evidence === "Transcript";
const days = new Intl.DateTimeFormat("en-AU", {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
export function PracticeBrief({
  calls,
  open,
  save,
  refresh,
}: {
  calls: Entry[];
  open: (id: string) => void;
  save: (id: string, value: ReviewState) => void;
  refresh: () => void;
}) {
  const potential = calls.filter((c) => c.secs > 120);
  const ready = potential.filter((c) => c.assessment?.result);
  const remaining = potential.filter(
    (c) => eligible(c) && (!c.assessment || c.assessment.state === "error"),
  );
  const pending = potential.some(
    (c) =>
      c.assessment?.state === "running" || c.assessment?.state === "queued",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (busy || !pending) return;
    const timer = setInterval(() => refreshRef.current(), 15000);
    return () => clearInterval(timer);
  }, [pending, busy]);
  if (!potential.length) return null;
  async function run() {
    setBusy(true);
    setError(false);
    const queue = remaining.slice(0, 20);
    async function worker() {
      while (alive.current && queue.length) {
        const c = queue.shift();
        if (!c) return;
        try {
          const value = await directorDiagnose({
            data: { biz: "hair", rep: c.rep, callId: c.id },
          });
          if (alive.current) save(c.id, value);
          if (value.state === "error") throw Error();
        } catch {
          queue.length = 0;
          if (alive.current) setError(true);
          return;
        }
      }
    }
    await Promise.all([worker(), worker()]);
    if (alive.current) {
      setBusy(false);
      refresh();
    }
  }
  const patterns = new Map<string, Entry[]>();
  for (const c of ready) {
    const d = c.assessment!.result!;
    if (c.paid || !isPractice(d)) continue;
    const group = patterns.get(d.action) ?? [];
    if (!group.some((x) => x.lead === c.lead)) group.push(c);
    patterns.set(d.action, group);
  }
  const top = [...patterns].sort((a, b) => b[1].length - a[1].length)[0];
  const sample = top?.[1].find((c) => c.example) ?? top?.[1][0];
  const paid = ready.filter((c) => c.won);
  const unpaid = ready.filter((c) => !c.paid);
  const unclear = ready.filter(
    (c) => c.assessment?.result?.action === "Check the recording",
  );
  const missing = potential.filter(
    (c) => !eligible(c) || c.assessment?.state === "skipped",
  ).length;
  return (
    <section className="sd-panel sd-practice" aria-label="Private coaching">
      <div className="sd-practice-head">
        <h2>{top ? "Next call · " + top[0] : "Transcript review"}</h2>
        <span role="status">
          {pending || busy ? "Reviewing · " : ""}
          {ready.length} / {potential.length} calls reviewed
          {missing ? " · " + missing + " unavailable" : ""}
        </span>
        {!!remaining.length && (
          <button disabled={busy} onClick={run}>
            {busy
              ? "Reviewing…"
              : "Review " +
                Math.min(20, remaining.length) +
                (remaining.length > 20 ? " more" : " now")}
          </button>
        )}
      </div>
      {sample && (
        <button className="sd-practice-focus" onClick={() => open(sample.id)}>
          <span>
            <b>
              {top[1].length} {top[1].length === 1 ? "enquiry" : "enquiries"}{" "}
              without a sale
            </b>{" "}
            · {sample.rep} · {sample.assessment?.result?.change}
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      {!ready.length && (
        <p>
          Recent Hair calls over two minutes are checked automatically. Older
          calls can be reviewed here. AI usage is billed per new review.
        </p>
      )}
      {error && (
        <p role="alert">
          Review paused. Saved results are safe. Retry the remaining calls.
        </p>
      )}
      {ready.length > 0 && (
        <details>
          <summary>
            Compare behaviours · {paid.length} paid calls · {unpaid.length}{" "}
            without a sale
            {unclear.length ? " · " + unclear.length + " to verify" : ""}
          </summary>
          <div className="sd-practice-grid">
            <b>Phrase found</b>
            <b>Paid</b>
            <b>No sale yet</b>
            {Object.entries(behaviours).map(([k, label]) => {
              const cell = (rows: Entry[]) => {
                const hits = rows.filter(
                  (c) => c.assessment?.result?.evidence[k],
                );
                if (!rows.length) return <span>—</span>;
                return hits.length ? (
                  <button
                    title="Open an example"
                    onClick={() => open(hits[0].id)}
                  >
                    {hits.length} / {rows.length} ›
                  </button>
                ) : (
                  <span>0 / {rows.length}</span>
                );
              };
              return (
                <div className="contents" key={k}>
                  <span>{label}</span>
                  {cell(paid)}
                  {cell(unpaid)}
                </div>
              );
            })}
          </div>
          <p>
            Counts use reviewed calls, including repeats. Paid calls require the
            rep’s own booking and a deposit. A missing phrase may be redacted or
            worded differently. This comparison does not establish cause.
          </p>
          {unclear.length > 0 && (
            <div className="flex flex-wrap gap-3">
              <b>Check audio</b>
              {unclear.map((c) => (
                <button key={c.id} onClick={() => open(c.id)}>
                  {c.name} ›
                </button>
              ))}
            </div>
          )}
        </details>
      )}
    </section>
  );
}

export function CoachingCard({ call }: { call: Entry }) {
  const d = call.assessment?.result;
  if (!d) return null;
  const win = call.example;
  const funding =
    d.issue === "Cost concern" || d.stage === 8 || d.plan || d.superInfo;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
        <span>Astra · {stages[d.stage]}</span>
        <a
          className="inline-flex items-center gap-1 text-teal-800"
          target="_blank"
          rel="noreferrer"
          href={
            "https://www.youtube.com/watch?v=rOGHA_SCXKw&t=" +
            moments[d.stage] +
            "s"
          }
        >
          <BookOpen size={14} /> Coaching video ↗
        </a>
      </div>
      <div>
        <h3 className="text-base font-semibold">{d.issue}</h3>
        <p className="mt-1">
          <span className="text-slate-500">Astra’s read · </span>
          {d.observed}
        </p>
      </div>
      {d.quote && (
        <blockquote className="space-y-1 border-l-2 border-teal-600 pl-3">
          <p>“{d.quote.replaceAll("[private]", "…")}”</p>
          {d.reply && <p>“{d.reply.replaceAll("[private]", "…")}”</p>}
          <footer className="text-xs text-slate-500">
            Redacted excerpts · Speaker identity unverified
          </footer>
        </blockquote>
      )}
      {d.keep && (
        <p>
          <b>Keep</b> · {d.keep}
        </p>
      )}
      {d.change && (
        <p>
          <b>Next time</b> · {d.change.replaceAll("*", "")}
        </p>
      )}
      {d.line && (
        <div className="rounded-lg bg-teal-50 p-3 text-teal-950">
          <b>Try saying</b>
          <p>“{d.line}”</p>
        </div>
      )}
      {d.check && (
        <p>
          <b>Check for</b> · {d.check}
        </p>
      )}
      {funding && (
        <details className="rounded-lg bg-slate-50 p-3">
          <summary className="cursor-pointer font-semibold">
            {d.barrier
              ? "Affordability evidence · Verify speaker"
              : "Affordability unconfirmed"}
          </summary>
          <p className="mt-2">
            Payment plan · {d.plan ? "“" + d.plan + "”" : "Offer unverified"}
          </p>
          <p>
            Super information ·{" "}
            {d.superInfo ? "“" + d.superInfo + "”" : "Offer unverified"}
          </p>
          {d.barrier && <p>After both offers · “{d.barrier}”</p>}
          <p className="mt-2 text-xs text-slate-600">
            If the plan falls through and the customer has confirmed Australian
            citizenship, first check whether they want information. Refer
            questions to the ATO. Citizenship alone doesn’t establish
            eligibility. Respect a refusal. Only count a genuine barrier if the
            caller still cannot afford it after both options.
          </p>
        </details>
      )}
      {win && (
        <div className="space-y-1 border-t pt-3">
          <b>{win.rep} · Paid example</b>
          <p>“{win.words.replaceAll("[private]", "…")}”</p>
          <p className="text-xs text-slate-500">
            {days.format(win.at)} · Same direction and enquiry age band · Paid
            within seven days · Speaker unverified
          </p>
        </div>
      )}
      <details>
        <summary className="cursor-pointer font-medium text-slate-600">
          Evidence by step
        </summary>
        <div className="mt-2 space-y-2">
          {Object.entries(behaviours).map(([key, label]) => (
            <p key={key}>
              <b>{label}</b> ·{" "}
              {d.evidence[key] ? "“" + d.evidence[key] + "”" : "Unverified"}
            </p>
          ))}
          <a
            className="text-teal-800"
            target="_blank"
            rel="noreferrer"
            href="/training/sales-framework"
          >
            Open sales framework ↗
          </a>
        </div>
      </details>
    </section>
  );
}
