import { useState, useEffect, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import {
  canReview,
  topics,
  type Topic,
  type Rep,
  type Target,
  type Business,
} from "@/lib/sales-director/evidence";
import {
  directorReport,
  directorCompare,
  directorCall,
  directorNote,
  directorCoach,
  directorAudio,
} from "@/lib/sales-director/director.functions";
import type {
  Report,
  Detail,
  Note,
  Selection,
  Filter,
} from "@/lib/sales-director/review.server";
import { LockKeyhole, Headphones, ArrowRight, RefreshCw } from "lucide-react";

export const Route = createFileRoute("/_dashboard/sales-director")({
  component: PrivatePage,
});
function PrivatePage() {
  const { user, role, ready } = useAuth();
  if (!ready) return null;
  if (!canReview(user?.id, role))
    return <div className="p-6">Private page</div>;
  return <Director />;
}
const card = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";
const control =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 hover:border-teal-600 disabled:opacity-50";
const primary =
  "rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50";
const small = "text-xs leading-5 text-slate-500";
const caption = "text-xs font-semibold uppercase tracking-wider text-teal-800";
const date = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
function time(s: number) {
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
}
const pct = (v: number | null) =>
  v === null ? "—" : (100 * v).toFixed(1) + "%";
const fractions = (r: Report["stats"]["all"]) =>
  r.n + " / " + r.d + " · " + pct(r.value);
const labels = {
  paid: "Booked + paid",
  booked: "Appointment booked",
  attended: "Attended",
};
const windows = ["Today", "Yesterday", "7 days", "28 days", "60 days"];
function Director() {
  const [biz, business] = useState<Business>("hair"),
    [rep, person] = useState<Rep>("Bec"),
    [period, range] = useState(2),
    [target, goal] = useState<Target>("paid");
  const [tick, refresh] = useState(0);
  const filter = {
    biz,
    rep,
    days: [1, 1, 7, 28, 60][period],
    target,
    yesterday: period === 1,
  };
  return (
    <main className="min-h-0 flex-1 overflow-auto bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className={caption}>Sales Team</div>
            <h1 className="text-2xl font-bold tracking-tight">
              AI Sales Director
            </h1>
          </div>
          <div className="flex items-center gap-2 rounded-full bg-teal-100 px-3 py-1.5 text-xs font-semibold text-teal-900">
            <LockKeyhole size={14} />
            Peter only · Nothing sends
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Business"
            value={biz}
            onChange={(e) => business(e.target.value as Business)}
            className={control}
          >
            <option value="hair">Hair</option>
            <option value="legal">Family Law</option>
          </select>
          <select
            aria-label="Team member"
            className={control}
            value={rep}
            onChange={(e) => person(e.target.value as Rep)}
          >
            <option>Bec</option>
            <option>Nina</option>
            <option>Peter</option>
          </select>
          <select
            aria-label="Sydney date range"
            className={control}
            value={period}
            onChange={(e) => range(+e.target.value)}
          >
            {windows.map((k, i) => (
              <option value={i} key={k}>
                {k}
              </option>
            ))}
          </select>
          <select
            aria-label="Conversion definition"
            className={control}
            value={target}
            onChange={(e) => goal(e.target.value as Target)}
          >
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            className={control}
            onClick={() => refresh((t) => t + 1)}
            aria-label="Refresh"
          >
            <RefreshCw size={16} />
          </button>
        </div>
        <Brief key={JSON.stringify(filter) + tick} filter={filter} />
      </div>
    </main>
  );
}
function Brief({ filter }: { filter: Filter }) {
  const [r, show] = useState<Report>(),
    [error, fail] = useState(false),
    [revision, saved] = useState(0);
  const [active, open] = useState<string>(),
    [view, select] = useState("Review");
  useEffect(() => {
    let live = true;
    directorReport({ data: filter })
      .then((v) => {
        if (live) show(v);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [filter, revision]);
  if (error)
    return (
      <p role="alert">
        The portal could not verify these figures. Refresh to try again.
      </p>
    );
  if (!r)
    return <p role="status">Matching calls, payments and appointments…</p>;
  const { stats: s, queue } = r;
  const risks = [s.all, s.qualified].some(
    (v) => v.value !== null && v.value < 0.5,
  );
  const list = queue.filter(
    (q) =>
      view === "All calls" ||
      (view === "Review" && !["Context", "Converted"].includes(q.clue)) ||
      (view === "Paid bookings" && q.won) ||
      (view === "After coaching" && q.follow),
  );
  const metrics = [
    ["All conversations", s.all],
    ["Confirmed qualified", s.qualified],
    ["Outbound pickup estimate", s.reached],
  ] as const;
  return (
    <>
      <section className="rounded-2xl bg-slate-900 p-5 text-white">
        <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
          {filter.rep} · Sydney · Updated {date.format(r.asOf)}
        </div>
        <h2 className="mt-1 text-xl font-semibold">
          {r.progress?.repeated
            ? "Revisit " + r.focus?.skill.toLowerCase() + " on the next call"
            : s.due
              ? "Check outstanding callbacks first"
              : s.loose
                ? "Find the missing next step"
                : s.reached.d > 0 && !s.reached.n
                  ? "Check dial failures and calling windows"
                  : risks
                    ? "Below 50% · Review the calls before drawing conclusions"
                    : s.all.d
                      ? "Compare the wins with the open calls"
                      : "No eligible conversations in this period"}
        </h2>
        <p className="mt-1 text-sm text-slate-300">
          {s.due} potentially overdue · {s.loose} missing a callback time ·{" "}
          {s.unreached} enquiries with no apparent pickup · {s.failed} failed
          dials
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {metrics.map(([title, v]) => (
            <div key={title} className="border-l-2 border-teal-500 pl-3">
              <p className="text-sm text-slate-200">{title}</p>
              <strong className="text-3xl tabular-nums">
                {pct(v.value)}
              </strong>{" "}
              <span className="text-sm text-slate-300">
                {v.n} / {v.d}
              </span>
            </div>
          ))}
        </div>
      </section>
      <div className={card}>
        <p className="font-medium">
          {s.booked} booked · {s.paid} booked and paid · {s.attended} attended
        </p>
        <p className={small}>
          One enquiry per rep with a connected sales call of at least two
          minutes. First appointment credited to its recorded booker. Outcomes
          updated through today. {s.unattributed} bookings without an identified
          booker. Qualification is confirmed manually. {s.unknown} unknown. A
          dash means no denominator.
        </p>
        <ProcessCheck filter={filter} />
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-teal-800">
            Why might people be hard to reach?
          </summary>
          <p className={small}>
            Sydney time. Pickup uses connection status or at least 15 seconds,
            excluding known failures and voicemail. An answering machine can
            still count. Compare similar leads before changing dial times.
          </p>
          <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-3">
            {s.hours.map((h) => (
              <div key={h.from} className="rounded-lg bg-slate-50 p-2">
                <div className={small}>
                  {h.from}–{h.to} h · outbound dials
                </div>
                {fractions(h.rate)}
              </div>
            ))}
          </div>
          {r.ads.map((a) => (
            <div
              className="flex flex-wrap justify-between gap-2 border-t py-1"
              key={a.source}
            >
              <span className="break-all">{a.source}</span>
              <span>
                {a.unreached} / {a.leads} enquiries unreached
              </span>
            </div>
          ))}
        </details>
      </div>
      {r.focus && r.progress && (
        <div className={card}>
          <p className={caption}>
            Coached {date.format(r.focus.at)} · {r.focus.skill}
          </p>
          <p>{r.focus.note}</p>
          <p className={small}>
            Applied on later calls you assessed this period ·{" "}
            {fractions(r.progress)} · {r.progress.excluded} unclear or no
            opportunity
          </p>
        </div>
      )}
      {!r.notesReady && (
        <p className={small}>
          Read only. The private review journal is not connected.
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.4fr)]">
        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Calls · {list.length}</h2>
            <select
              className={control}
              value={view}
              onChange={(e) => {
                select(e.target.value);
                open(undefined);
              }}
              aria-label="Call type"
            >
              {["Review", "Paid bookings", "After coaching", "All calls"].map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          </div>
          <div className="max-h-72 overflow-auto lg:max-h-[65vh]">
            {list.map((q) => (
              <button
                type="button"
                key={q.id}
                aria-pressed={active === q.id}
                className="flex w-full items-center justify-between gap-2 rounded-lg p-3 text-left text-sm hover:bg-slate-50 aria-pressed:bg-teal-50"
                onClick={() => open(q.id)}
              >
                <div>
                  <strong>{q.clue}</strong>
                  <div>{q.outcome}</div>
                  <div className={small}>
                    {date.format(q.at)} · {time(q.secs)}{" "}
                    {q.saved ? " · " + q.saved.replaceAll("_", " ") : ""}
                  </div>
                </div>
                <ArrowRight size={16} />
              </button>
            ))}
            {!list.length && (
              <p className={small}>
                No matching calls. Select All calls for the full conversation
                list.
              </p>
            )}
          </div>
        </section>
        {active ? (
          <Review
            key={active}
            sel={{ biz: filter.biz, rep: filter.rep, callId: active }}
            report={r}
            onSave={() => saved((x) => x + 1)}
          />
        ) : (
          <section className={card}>
            <Headphones className="mb-3 text-teal-700" />
            <h2 className="font-semibold">Choose a call to review</h2>
            <p className={small}>
              Check what happened next before giving feedback. Listen to a paid
              booking for comparison.
            </p>
          </section>
        )}
      </div>
    </>
  );
}
function Review({
  sel,
  report,
  onSave,
}: {
  sel: Selection;
  report: Report;
  onSave: () => void;
}) {
  const [d, show] = useState<Detail>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [skill, focus] = useState<Topic>("Callback"),
    [note, write] = useState(""),
    [question, ask] = useState("");
  const [turns, chat] = useState<{ q: string; a: string }[]>([]);
  const [revision, reload] = useState(0);
  const { biz, rep, callId } = sel;
  useEffect(() => {
    let live = true;
    directorCall({ data: { biz, rep, callId } })
      .then((v) => {
        if (live) {
          show(v);
          if (v.focus) focus(v.focus);
        }
      })
      .catch(() => {
        if (live) fail("Unable to verify this call.");
      });
    return () => {
      live = false;
    };
  }, [biz, rep, callId, revision]);
  async function save(action: Note["action"]) {
    wait(true);
    fail("");
    try {
      await directorNote({ data: { ...sel, action, skill, note } });
      write("");
      reload((x) => x + 1);
      onSave();
    } catch {
      fail("Unable to save. Check the call and the private journal.");
    } finally {
      wait(false);
    }
  }
  async function review() {
    wait(true);
    fail("");
    const q =
      question.trim() ||
      "What would you coach here? Challenge our process if appropriate.";
    try {
      const { answer } = await directorCoach({
        data: { ...sel, questions: [...turns.slice(-4).map((t) => t.q), q] },
      });
      chat([...turns, { q, a: answer }]);
      ask("");
    } catch {
      fail(
        "Astra could not finish this review. Check model access and try again.",
      );
    } finally {
      wait(false);
    }
  }
  if (!d)
    return (
      <div className={card}>
        {error || "Checking the full enquiry history…"}
      </div>
    );
  return (
    <section className={card + " space-y-4 text-sm"}>
      <div>
        <p className={caption}>
          {rep} · {date.format(d.call.at)} · {time(d.call.secs)}
        </p>
        <h2 className="text-xl font-semibold">{d.outcome}</h2>
        <p className={small}>
          {d.booked
            ? "First booking " + date.format(d.booked)
            : "No linked booking"}{" "}
          · {d.paid ? "Payment " + date.format(d.paid) : "No payment timestamp"}
          {d.due ? " · Callback " + date.format(d.due) : ""}
        </p>
      </div>
      <div className="rounded-xl bg-teal-50 p-3 text-teal-950">
        <h3 className="mb-1 font-semibold">What to check</h3>
        {d.assignedElsewhere
          ? "The enquiry changed hands. Verify ownership before judging the follow-up."
          : d.missingTime
            ? "Check the last minute. Did the prospect agree who would call, and when? If appropriate, try “When you’re safely parked, would you prefer I ring at 4:30 or 5?” Test whether agreeing a time improves paid bookings within seven days."
            : d.overdue
              ? "The callback time has passed. Check other contact channels before considering a follow-up."
              : d.outcome === "Callback pending"
                ? "Give the callback time to happen. Keep this open."
                : d.outcome === "Converted later"
                  ? "This enquiry converted later. Listen for the handover between calls. Which next step was agreed?"
                  : d.state === "No-show"
                    ? "Check the booking confirmation and reminder history. A no-show alone cannot establish a coaching mistake."
                    : d.state === "Disqualified"
                      ? "Check whether the fit criteria were known at the time of booking."
                      : d.state === "Booked and paid"
                        ? "Listen for how the rep established value, agreed the time and explained the hold. Was there a phrase worth teaching?"
                        : "Check fit and readiness, the value of the consult, time selection and the $75 hold. Absence of a transcript cue proves nothing."}
      </div>
      <Recording sel={sel} d={d} />
      <details>
        <summary className="cursor-pointer font-semibold">
          Enquiry history · {d.trail.length} calls across the team
        </summary>
        {d.trail.map((c) => (
          <div
            key={c.id}
            className={
              "border-b py-2 " +
              (c.id === callId ? "font-semibold text-teal-800" : "")
            }
          >
            {date.format(c.at)} · {c.sameRep ? rep : "Other / unknown"} ·{" "}
            {c.outbound ? "Out" : "In"} · {time(c.secs)} ·{" "}
            {c.answered ? "Likely connected" : "Unconfirmed"}
          </div>
        ))}
      </details>
      <div className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">Ask the director</h3>
        {turns.map(({ q, a }, i) => (
          <div key={i}>
            <p className="font-semibold text-teal-900">{q}</p>
            <p className="whitespace-pre-line">{a}</p>
          </div>
        ))}
        <p className={small}>
          {report.enabled
            ? "On request, Astra receives call signals, topic labels and your recent questions. Leave out client details. API usage may incur charges."
            : "Astra is not connected for this business. The evidence review still works."}
        </p>
        {report.enabled && (
          <>
            <textarea
              aria-label="Ask Astra"
              className={control + " w-full"}
              value={question}
              onChange={(e) => ask(e.target.value)}
              maxLength={550}
              placeholder="What would you change in our process?"
            />
            <button disabled={busy} className={primary} onClick={review}>
              {busy ? "Working…" : "Ask Astra privately"}
            </button>
          </>
        )}
      </div>
      {report.notesReady && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="font-semibold">
            Peter’s review · Qualification {d.qualified}
          </h3>
          <div className="flex flex-wrap gap-2">
            {(["qualify", "exclude", "reset"] as const).map((action, i) => (
              <button
                key={action}
                disabled={busy}
                className={control}
                onClick={() => save(action)}
              >
                {["Qualified", "Unqualified", "Unknown"][i]}
              </button>
            ))}
          </div>
          <select
            aria-label="Skill"
            value={skill}
            onChange={(e) => focus(e.target.value as Topic)}
            className={control}
          >
            {topics.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <textarea
            aria-label="Private feedback"
            className={control + " w-full"}
            value={note}
            maxLength={1600}
            onChange={(e) => write(e.target.value)}
            placeholder="What should the rep do differently? Leave out client details."
          />
          <div className="flex flex-wrap gap-2">
            {(["approve", "reject", "correct", "coached"] as const).map(
              (action, i) => (
                <button
                  className={action === "coached" ? primary : control}
                  key={action}
                  disabled={busy || (i >= 2 && !note.trim())}
                  onClick={() => save(action)}
                >
                  {
                    ["Agree", "Disagree", "Save correction", "I coached this"][
                      i
                    ]
                  }
                </button>
              ),
            )}
          </div>
          <p className={small}>
            “I coached this” starts tracking from now. Use it only after
            speaking to the rep yourself.
          </p>
          {d.focus && (
            <>
              <p>Previously coached on {d.focus}. Did they apply it?</p>
              <div className="flex flex-wrap gap-2">
                {(
                  ["applied", "missed", "no_opportunity", "unclear"] as const
                ).map((action) => (
                  <button
                    key={action}
                    disabled={busy || skill !== d.focus}
                    className={control}
                    onClick={() => save(action)}
                  >
                    {action.replaceAll("_", " ")}
                  </button>
                ))}
              </div>
            </>
          )}
          {d.feedback.map((n, i) => (
            <div className="border-t py-1" key={i}>
              <p className={small}>
                {date.format(new Date(n.at))} · {n.skill} ·{" "}
                {n.action.replaceAll("_", " ")}
              </p>
              {n.note}
            </div>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
    </section>
  );
}
function Recording({ d, sel }: { d: Detail; sel: Selection }) {
  const player = useRef<HTMLAudioElement>(null);
  const [src, set] = useState(""),
    [loading, wait] = useState(false),
    [error, fail] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );
  async function load() {
    wait(true);
    fail(false);
    try {
      const res = await directorAudio({ data: sel });
      if (!res.ok) throw Error();
      const blob = await res.blob();
      if (!blob.type.startsWith("audio/")) throw Error();
      if (live.current) set(URL.createObjectURL(blob));
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-2">
      {src ? (
        <audio
          ref={player}
          controls
          className="w-full"
          src={src}
          onError={() => fail(true)}
        />
      ) : d.call.recorded ? (
        <button className={control} disabled={loading} onClick={load}>
          {loading ? "Opening…" : "Open private recording"}
        </button>
      ) : (
        <div>No linked recording</div>
      )}
      {error && <p role="alert">Recording unavailable</p>}
      <p className={small}>
        {d.hasText
          ? "Transcript cues · Speaker and context require review. Only verified time ranges can be selected."
          : "No transcript available. Review the recording if present."}
      </p>
      {d.passages.map((p) => (
        <div key={p.topic} className="flex items-center gap-2">
          {p.start !== null && (
            <button
              className={control}
              disabled={!src}
              onClick={() => {
                if (player.current) {
                  player.current.currentTime = p.start!;
                  void player.current.play().catch(() => fail(true));
                }
              }}
            >
              {time(p.start)}
            </button>
          )}
          <span>
            <strong>{p.topic}</strong> · “{p.quote}”
          </span>
        </div>
      ))}
    </div>
  );
}
function ProcessCheck({ filter }: { filter: Filter }) {
  const [result, show] =
    useState<Awaited<ReturnType<typeof directorCompare>>>();
  const [busy, setBusy] = useState(false),
    [failed, fail] = useState(false);
  async function run() {
    setBusy(true);
    fail(false);
    try {
      show(await directorCompare({ data: filter }));
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer font-semibold text-teal-800">
        Does “morning or afternoon” actually help?
      </summary>
      <p className={small}>
        Compare paid bookings within seven days of the first conversation in
        this period. Groups use the age of the enquiry at that point. Only
        conversations with a full week of follow-up count.
      </p>
      {filter.days <= 7 ? (
        <p className="py-2">Choose 28 or 60 days for this comparison.</p>
      ) : !result ? (
        <button disabled={busy} className={control} onClick={run}>
          {busy ? "Checking transcripts…" : "Compare the wording"}
        </button>
      ) : (
        <>
          {result.map((item) => (
            <div key={item.age} className="my-2 rounded-lg bg-slate-50 p-3">
              <p className="font-semibold">
                {item.age} · {fractions(item.all)}
              </p>
              <div className="flex flex-wrap gap-3">
                <span>Phrase found · {fractions(item.withPhrase)}</span>
                <span>Other wording · {fractions(item.withoutPhrase)}</span>
              </div>
              <p className={small}>
                Missing or short transcripts · {item.missing}
              </p>
            </div>
          ))}
          <p className={small}>
            Looks for “morning or afternoon” or the reverse, with optional
            “the”, in transcripts over 180 characters. Either speaker can say
            it. Differences in lead quality or readiness could explain a gap.
            Compare the recordings before changing the script.
          </p>
        </>
      )}
      {failed && <p role="alert">Unable to verify transcript coverage</p>}
    </details>
  );
}
