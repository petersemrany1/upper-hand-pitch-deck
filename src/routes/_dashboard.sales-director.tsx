import { OwnerSalesManager } from "@/components/OwnerSalesManager";
import { CallScript, DailyCoach } from "@/components/DirectorScript";
import { CoachingCard } from "@/components/DirectorPractice";
import { coachingFocus } from "@/lib/sales-director/diagnosis";
import { useState, useEffect, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import {
  canReview,
  topics,
  type Topic,
  type Rep,
  type Business,
} from "@/lib/sales-director/evidence";
import {
  directorReport,
  directorExample,
  directorLocate,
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
import {
  LockKeyhole,
  Headphones,
  AlarmClock,
  ChevronRight,
  ChevronLeft,
  X,
  FileText,
  RefreshCw,
} from "lucide-react";
import { APP_TIMEZONE, sydneyTodayISO } from "@/lib/timezone";
import { addDays } from "@/lib/reporting-period";
import {
  summarise,
  reasonFor,
  type Entry,
  type View,
  type Scope,
} from "@/lib/sales-director/summary";
import {
  Sheet,
  SheetTitle,
  SheetContent,
  SheetDescription,
} from "@/components/ui/sheet";
import "@/components/sales-director.css";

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
  timeZone: APP_TIMEZONE,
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
const periods = [
  "Today",
  "Yesterday",
  "7 days",
  "28 days",
  "60 days",
  "Pick a date",
];
const clock = new Intl.DateTimeFormat("en-AU", {
  timeZone: APP_TIMEZONE,
  hour: "numeric",
  minute: "2-digit",
});
const dayLabel = new Intl.DateTimeFormat("en-AU", {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
  weekday: "short",
});
type TeamFilter = Omit<Filter, "rep">;
function Director() {
  const [biz, business] = useState<Business>("hair");
  const [period, range] = useState(1);
  const today = sydneyTodayISO();
  const [day, setDay] = useState(addDays(today, -1));
  const [scope, setScope] = useState<Scope>("Team");
  const [refresh, reload] = useState(0);
  const filter: TeamFilter = {
    biz,
    days: [1, 1, 7, 28, 60, 1][period],
    target: "paid",
    yesterday: period === 1,
    day: period === 5 ? day : undefined,
  };
  return (
    <div className="director">
      <div className={"sd-shell" + (biz === "hair" ? " sd-hair" : "")}>
        <OwnerSalesManager />
        <header className="sd-heading">
          <div>
            <h1>AI Sales Director</h1>
            <div className="sd-private">
              <LockKeyhole size={13} /> Peter only · No messages sent
            </div>
          </div>
          <div className="sd-controls">
            <div className="sd-toggle" role="group" aria-label="Business">
              {(["hair", "legal"] as const).map((b) => (
                <button
                  key={b}
                  aria-pressed={biz === b}
                  onClick={() => business(b)}
                >
                  {b === "hair" ? "Hair" : "Family Law"}
                </button>
              ))}
            </div>
            {biz === "hair" && (
              <select
                className="sd-owner-rep"
                aria-label="Sales rep"
                value={scope}
                onChange={(e) => setScope(e.target.value as Scope)}
              >
                {(["Team", "Bec", "Nina", "Peter"] as const).map((rep) => (
                  <option key={rep} value={rep}>
                    {rep === "Team" ? "All reps" : rep}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Sydney date range"
              value={period}
              onChange={(e) => range(Number(e.target.value))}
            >
              {periods.map((p, i) => (
                <option key={p} value={i}>
                  {p}
                </option>
              ))}
            </select>
            {period === 5 && (
              <input
                type="date"
                value={day}
                min={addDays(today, -59)}
                max={today}
                aria-label="Sydney day"
                onChange={(e) => {
                  if (e.target.validity.valid && e.target.value)
                    setDay(e.target.value);
                }}
              />
            )}
            <button
              aria-label="Refresh"
              title="Refresh"
              className="sd-refresh"
              onClick={() => reload((r) => r + 1)}
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </header>
        <Brief
          key={JSON.stringify(filter) + refresh}
          filter={filter}
          scope={scope}
          setScope={setScope}
        />
      </div>
    </div>
  );
}
function Brief({
  filter,
  scope,
  setScope,
}: {
  filter: TeamFilter;
  scope: Scope;
  setScope: (v: Scope) => void;
}) {
  const [reports, show] = useState<Report[]>(),
    [error, fail] = useState(false),
    [revision, saved] = useState(0);
  const { biz, days, day, yesterday, target } = filter;
  useEffect(() => {
    let live = true;
    directorReport({ data: { biz, days, day, yesterday, target } })
      .then((data) => {
        if (live) {
          show(data);
          fail(false);
        }
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [biz, days, day, yesterday, target, revision]);
  useEffect(() => {
    if (
      biz !== "hair" ||
      !reports?.some((r) =>
        r.queue.some(
          (c) =>
            !c.paid &&
            (c.recorded || c.evidence === "Transcript") &&
            (!c.script || ["queued", "running"].includes(c.script.state)),
        ),
      )
    )
      return;
    const timer = setTimeout(() => {
      if (document.visibilityState !== "hidden") saved((n) => n + 1);
    }, 30000);
    return () => clearTimeout(timer);
  }, [reports, biz]);
  if (error && !reports)
    return (
      <div role="alert" className="sd-empty">
        Couldn’t verify the team figures.{" "}
        <button
          onClick={() => {
            fail(false);
            saved((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  if (!reports)
    return (
      <div className="sd-empty" role="status">
        <RefreshCw size={16} className="animate-spin" /> Matching conversations
        to bookings and deposits…
      </div>
    );
  const first = reports[0];
  const start = dayLabel.format(new Date(first.from)),
    end = dayLabel.format(first.end - 1);
  return (
    <>
      {error && (
        <div role="alert">
          Couldn’t refresh after your review. Figures are from the last
          successful update.
        </div>
      )}
      <div className="sd-subhead">
        <span>
          {start}
          {start !== end ? " – " + end : ""} <span>· Sydney</span>
        </span>
        <div>Updated {clock.format(first.asOf)}</div>
      </div>
      <Board
        key={scope}
        {...{ reports, scope, setScope, filter }}
        onSave={() => saved((n) => n + 1)}
      />
    </>
  );
}

const callbackFilters = ["Callback overdue", "No time set", "Callback booked"];
function Board({
  reports,
  scope,
  setScope,
  filter,
  onSave,
}: {
  reports: Report[];
  scope: Scope;
  setScope: (v: Scope) => void;
  filter: TeamFilter;
  onSave: () => void;
}) {
  const s = summarise(reports, scope);
  const hair = filter.biz === "hair";
  const [page, showPage] = useState<"Overview" | "Calls" | "Details">(
    "Overview",
  );
  const overview = hair && page === "Overview";
  const details = !hair || page === "Details";
  const callList = !hair || page === "Calls";
  const goal = Math.ceil(s.conversations / 2);
  const [view, select] = useState<View>("No sale"),
    [category, choose] = useState(""),
    [active, open] = useState<string>(),
    [listen, play] = useState(false);
  const [order, sort] = useState("Priority");
  const selected = reports.filter((r) => scope === "Team" || r.rep === scope);
  const [limit, more] = useState(30);
  const list = s.views[view].filter(
    (c) =>
      !category ||
      (callbackFilters.includes(category)
        ? c.label === category
        : reasonFor(c) === category),
  );
  if (order === "Newest") list.sort((a, b) => b.at - a.at);
  if (order === "Longest") list.sort((a, b) => b.secs - a.secs);
  const item = s.calls.find((c) => c.id === active);
  const index = list.findIndex((c) => c.id === active);
  const panel = useRef<HTMLDivElement>(null);
  function change(tab: View, reason = "") {
    select(tab);
    choose(reason);
    more(30);
  }
  function showList(tab: View, reason = "") {
    change(tab, reason);
    showPage("Calls");
  }
  function review(id: string, listenNow = false) {
    play(listenNow);
    if (!list.some((c) => c.id === id)) change("All calls");
    open(id);
    if (panel.current) panel.current.scrollTop = 0;
  }
  const low = s.rate.value !== null && s.rate.value < 0.5;
  return (
    <>
      {hair && (
        <nav className="sd-nav" aria-label="Sales director view">
          {(["Overview", "Calls", "Details"] as const).map((tab) => (
            <button
              key={tab}
              aria-pressed={page === tab}
              onClick={() => {
                if (tab === "Calls") showList("All calls");
                else showPage(tab);
              }}
            >
              {tab}
              {tab === "Calls" && <span>{s.calls.length}</span>}
            </button>
          ))}
          {!!s.overdue.length && !callList && (
            <button
              className="sd-urgent"
              onClick={() => showList("No sale", "Callback overdue")}
            >
              <AlarmClock size={14} />
              {s.overdue.length} overdue
            </button>
          )}
        </nav>
      )}
      {overview && (
        <section className="sd-panel sd-results" aria-label="Sales performance">
          <button onClick={() => showList("All calls")}>
            <span>Conversations</span>
            <strong>{s.conversations}</strong>
            <small>
              {s.calls.length} {s.calls.length === 1 ? "call" : "calls"} over 2
              min
            </small>
          </button>
          <button onClick={() => showList("Paid")}>
            <span>Paid bookings</span>
            <strong>
              {s.paid}
              {goal > 0 && <i> / {goal} goal</i>}
            </strong>
            <small>
              {goal
                ? s.paid >= goal
                  ? "Target reached"
                  : goal - s.paid + " short"
                : "No conversations"}
              {s.later
                ? " · " + s.later + " paid later"
                : s.other
                  ? " · " + s.other + " paid elsewhere"
                  : ""}
            </small>
          </button>
          <button onClick={() => showPage("Details")}>
            <span>Conversion</span>
            <strong
              className={
                low ? "sd-low" : s.rate.value !== null ? "sd-good" : ""
              }
            >
              {pct(s.rate.value)}
            </strong>
            <small>50% target</small>
          </button>
        </section>
      )}
      {overview && !s.calls.length && (
        <div className="sd-empty">No sales conversations over two minutes.</div>
      )}
      {details && (
        <section className="sd-panel" aria-label="Sales performance">
          <div className="sd-stats">
            <button onClick={() => showList("All calls")}>
              <span>Conversations</span>
              <strong>{s.conversations}</strong>
              <small>
                {s.calls.length} {s.calls.length === 1 ? "call" : "calls"}{" "}
                {filter.biz === "hair" ? "over 2 min" : "of 2 min or more"}
              </small>
            </button>
            <button onClick={() => showList("Paid")}>
              <span>Paid bookings</span>
              <strong>{s.paid}</strong>
              <small>
                {s.booked} booked · {s.attended} attended
              </small>
            </button>
            <button onClick={() => showList("No sale")}>
              <span>Without a sale</span>
              <strong>{s.without}</strong>
              <small>
                {s.views["No sale"].length}{" "}
                {s.views["No sale"].length === 1 ? "call" : "calls"} to review
              </small>
            </button>
            <div>
              <span>Conversion</span>
              <strong
                className={
                  low ? "sd-low" : s.rate.value !== null ? "sd-good" : ""
                }
              >
                {pct(s.rate.value)}
              </strong>
              <small>
                {s.rate.n} / {s.rate.d} · 50% target
              </small>
            </div>
            <div>
              <span>Est. pickup</span>
              <strong>{pct(s.pickup.value)}</strong>
              <small>
                {s.pickup.n} / {s.pickup.d} outbound dials
              </small>
            </div>
          </div>
          <div
            className="sd-reps"
            role="group"
            aria-label="Paid bookings by rep"
          >
            {(["Team", ...reports.map((r) => r.rep)] as const).map((rep) => {
              const rate =
                rep === "Team"
                  ? summarise(reports, "Team").rate
                  : reports.find((r) => r.rep === rep)!.stats.all;
              return (
                <button
                  key={rep}
                  aria-pressed={scope === rep}
                  onClick={() => setScope(rep)}
                >
                  {rep}{" "}
                  <span>
                    {rate.n}/{rate.d}
                  </span>
                </button>
              );
            })}
            <div className="sd-qual">
              {s.qualified.d ? (
                <>
                  Qualified conversion <b>{fractions(s.qualified)}</b>
                </>
              ) : null}
            </div>
          </div>
          {(s.later > 0 || s.other > 0) && (
            <p className="sd-adjustment">
              {s.paid - s.later} paid by the end of the period + {s.later} paid
              afterwards = {s.paid} paid to date.
              {s.other > 0
                ? " " +
                  s.other +
                  " more paid with another or unidentified booker."
                : ""}
            </p>
          )}
        </section>
      )}

      {callList && s.without > 0 && (
        <div className="sd-priorities">
          {s.overdue.length > 0 && (
            <button
              className="sd-urgent"
              onClick={() => change("No sale", "Callback overdue")}
            >
              <AlarmClock size={16} />
              {s.overdue.length} overdue{" "}
              {s.overdue.length === 1 ? "callback" : "callbacks"}
              <ChevronRight size={14} />
            </button>
          )}
          {s.missing.length > 0 && (
            <button onClick={() => change("No sale", "No time set")}>
              {s.missing.length} without a callback time
              <ChevronRight size={14} />
            </button>
          )}
          {s.scheduled > 0 && (
            <button onClick={() => change("No sale", "Callback booked")}>
              {s.scheduled} {s.scheduled === 1 ? "callback" : "callbacks"}{" "}
              pending
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
      {hair && !callList && (
        <DailyCoach
          details={page === "Details"}
          showCalls={() => showList("No sale")}
          calls={s.calls}
          open={review}
          player={(x) => (
            <Recording
              key={x.id}
              simple
              sel={{ biz: "hair", rep: x.rep, callId: x.id }}
              d={{
                call: { recorded: true },
                hasText: true,
                passages: [],
                canTime: false,
              }}
              enabled={false}
            />
          )}
        />
      )}
      {details &&
        selected.map(
          (r) =>
            r.focus &&
            r.progress && (
              <div key={r.rep} className="sd-coaching">
                <b>
                  {r.rep} · {r.focus.skill}
                </b>{" "}
                {r.focus.note}
                <button onClick={() => showList("After coaching")}>
                  {r.progress.repeated ? "Missed twice · " : ""}Applied on{" "}
                  {fractions(r.progress)} assessed calls · {r.progress.excluded}{" "}
                  excluded <ChevronRight size={14} />
                </button>
              </div>
            ),
        )}

      {callList && (
        <section className="sd-panel sd-queue" aria-label="Call review">
          <div className="sd-queue-top">
            <h2>Call review</h2>
            <div className="sd-tabs">
              {(Object.keys(s.views) as View[]).map((v) =>
                v === "After coaching" && !s.views[v].length ? null : (
                  <button
                    key={v}
                    aria-pressed={view === v}
                    onClick={() => change(v)}
                  >
                    {v} <span>{s.views[v].length}</span>
                  </button>
                ),
              )}
            </div>
            <div className="sd-filter">
              {view === "No sale" && (
                <select
                  value={category}
                  aria-label="Filter by reason or outcome"
                  onChange={(e) => change("No sale", e.target.value)}
                >
                  <option value="">All reasons</option>
                  {callbackFilters
                    .filter((x) =>
                      s.views["No sale"].some((c) => c.label === x),
                    )
                    .map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  {s.topics.map((t) => (
                    <option key={t.label} value={t.label}>
                      {t.label} ({t.count})
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Sort calls"
                value={order}
                onChange={(e) => sort(e.target.value)}
              >
                <option>Priority</option>
                <option>Newest</option>
                <option>Longest</option>
              </select>
            </div>
          </div>
          {category && (
            <div className="sd-active">
              {category} · {list.length} {list.length === 1 ? "call" : "calls"}{" "}
              <button onClick={() => change("No sale")}>
                Clear filter <X size={12} />
              </button>
            </div>
          )}
          {list.length > 0 ? (
            <>
              <div className="sd-row sd-legend" aria-hidden="true">
                <span>Enquiry / Rep</span>
                <span>Call</span>
                <span>
                  {filter.biz === "hair" && view === "No sale"
                    ? "Why it stopped"
                    : "What came up"}
                </span>
                <span>Current outcome</span>
                <span>Recording</span>
              </div>
              {list.slice(0, limit).map((c) => (
                <CallRow
                  key={c.id}
                  c={c}
                  repeat={s.repeats.get(c.lead)!}
                  review={review}
                  hair={filter.biz === "hair"}
                  multi={filter.days > 1}
                />
              ))}
              {list.length > limit && (
                <button className="sd-more" onClick={() => more((n) => n + 30)}>
                  Show more calls · {limit} of {list.length}
                </button>
              )}
            </>
          ) : (
            <div className="sd-empty">
              {!s.calls.length
                ? "No sales conversations of two minutes or more in this period."
                : view === "No sale" && !category
                  ? "Every enquiry has a paid booking."
                  : "No calls match this filter."}
              {s.calls.length > 0 && (
                <button onClick={() => change("All calls")}>
                  View all calls
                </button>
              )}
            </div>
          )}
        </section>
      )}
      {details && (
        <details className="sd-panel sd-method">
          <summary>How the numbers work · Calling times and ad sources</summary>
          <p>
            Each enquiry counts once per business in the team total. The list
            shows connected sales calls{" "}
            {filter.biz === "hair"
              ? "over two minutes up to a paid booking"
              : "of at least two minutes up to the first booking or deposit"}
            , including repeats. Known voicemail and failed calls are excluded.
          </p>
          <p>
            Conversion = enquiries with both a booking and a deposit to date ÷
            enquiries with a conversation. Team results include shared enquiries
            once. Each rep gets credit only for first bookings in their name.
            Qualification requires owner confirmation. A dash means no
            denominator.
          </p>
          <p>
            Pickup is an estimate based on outbound calls marked connected or
            lasting at least 15 seconds, excluding known failures and voicemail.
            A machine can still answer. AI reviews use redacted Hair transcripts
            over two minutes. Speaker labels marked * are inferred. A coach’s
            read is an interpretation. Check the recording for exact words. Each
            daily draft counts each enquiry once per skill. The 50% goal rounds
            up. Scenarios describe what it would have taken that day. They
            include closed enquiries for coaching only. Current contact
            preferences and agreed times take priority. Follow-up counts include
            short calls by any rep. Only recognised delivered text templates
            linked to the enquiry are flagged.
          </p>
          {selected.map((r) => (
            <details key={r.rep}>
              <summary>
                {r.rep} · {r.stats.unreached} enquiries without a pickup ·{" "}
                {r.stats.failed} failed dials
              </summary>
              <p>
                {r.stats.booked} booked · {r.stats.paid} paid ·{" "}
                {r.stats.attended} attended · {r.stats.unattributed}{" "}
                unidentified bookers · Qualification unknown for{" "}
                {r.stats.unknown}
              </p>
              <ProcessCheck filter={{ ...filter, rep: r.rep }} />
              <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-3">
                {r.stats.hours.map((h) => (
                  <div key={h.from}>
                    {h.from}–{h.to} h · {fractions(h.rate)}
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
          ))}
        </details>
      )}

      <Sheet
        open={!!item}
        onOpenChange={(value) => {
          if (!value) open(undefined);
        }}
      >
        {item && (
          <SheetContent
            ref={panel}
            className="sd-sheet w-full overflow-y-auto p-0 sm:max-w-[600px]"
          >
            <div className="sd-sheet-heading">
              <SheetTitle>
                {item.name} · {item.rep}
              </SheetTitle>
              <SheetDescription>
                {date.format(item.at)} · {time(item.secs)} ·{" "}
                {item.outbound ? "Outbound" : "Inbound"}
              </SheetDescription>
              <div>
                {index + 1} of {list.length}
                <button
                  aria-label="Previous call"
                  disabled={index <= 0}
                  onClick={() => review(list[index - 1].id)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  aria-label="Next call"
                  disabled={index < 0 || index + 1 >= list.length}
                  onClick={() => review(list[index + 1].id)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <Review
              key={item.id}
              sel={{ biz: filter.biz, rep: item.rep, callId: item.id }}
              report={reports.find((r) => r.rep === item.rep)!}
              onSave={onSave}
              listen={listen}
            />
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
function CallRow({
  c,
  repeat,
  review,
  multi,
  hair,
}: {
  c: Entry;
  repeat: number;
  review: (id: string, listenNow?: boolean) => void;
  multi: boolean;
  hair: boolean;
}) {
  const signal = c.signals[0];
  return (
    <div className="sd-row sd-call">
      <button
        className="sd-open"
        aria-label={
          "Review " + c.name + " with " + c.rep + " at " + date.format(c.at)
        }
        onClick={() => review(c.id)}
      />
      <div className="sd-name">
        <strong>{c.name}</strong>
        <small>
          {c.rep}
          {repeat > 1 ? " · " + repeat + " calls" : ""}
          {c.saved ? " · Reviewed" : ""}
        </small>
      </div>
      <div className="sd-when">
        {multi ? date.format(c.at) : clock.format(c.at)}
        <small>
          {time(c.secs)} · {c.outbound ? "Out" : "In"}
        </small>
      </div>
      <div className="sd-why">
        {hair && !c.paid ? (
          <>
            <strong>
              {c.script?.read?.decision ??
                (c.script?.state === "error" ||
                (!c.recorded && c.evidence === "No transcript")
                  ? "Reason unconfirmed"
                  : (c.assessment?.result?.observed ?? "Review in progress"))}
            </strong>
          </>
        ) : c.assessment?.result ? (
          <>
            <strong>{c.assessment.result.issue}</strong>
            <small>
              {c.assessment.result.change || c.assessment.result.observed}
            </small>
          </>
        ) : signal ? (
          <>
            <strong>
              {signal.label}
              {c.signals.length > 1 ? " +" + (c.signals.length - 1) : ""}
            </strong>
            <small>
              {signal.quote
                ? "“" + signal.quote + "”"
                : "AI flag · " + signal.suggested}
            </small>
          </>
        ) : (
          <>
            <strong>{c.paid ? "Paid booking" : "Reason unclear"}</strong>
            <small>
              {c.evidence === "Unavailable"
                ? "Analysis unavailable"
                : c.evidence === "No transcript"
                  ? "No transcript"
                  : c.paid
                    ? "Review the close"
                    : "Check the conversation"}
            </small>
          </>
        )}
      </div>
      <div className="sd-result">
        <span
          data-tone={
            c.priority === 0
              ? "urgent"
              : c.priority === 1
                ? "check"
                : c.paid
                  ? "good"
                  : "normal"
          }
        >
          {c.label}
        </span>
        <small>
          {c.due && c.label.startsWith("Callback")
            ? date.format(c.due)
            : c.action}
        </small>
      </div>
      <div className="sd-listen">
        <button
          onClick={() => review(c.id, c.recorded)}
          aria-label={
            (c.recorded ? "Listen to " : "Open review for ") +
            c.name +
            " at " +
            clock.format(c.at)
          }
        >
          {c.recorded ? <Headphones size={15} /> : <FileText size={15} />}
          {c.recorded ? "Listen" : "Review"}
        </button>
        <ChevronRight size={16} />
      </div>
    </div>
  );
}
function Review({
  sel,
  report,
  onSave,
  listen,
}: {
  listen: boolean;
  sel: Selection;
  report: Report;
  onSave: () => void;
}) {
  const [seek, jump] = useState<{ at: number }>();
  const [d, show] = useState<Detail>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [skill, focus] = useState<Topic>("Callback"),
    [note, write] = useState(""),
    [question, ask] = useState("");
  const [turns, chat] = useState<
    { q: string; a: string; comparison: Rep | null }[]
  >([]);
  const [revision, reload] = useState(0);
  const [topic, choose] = useState<Topic>();
  const [comparing, compareNow] = useState(false);
  const { biz, rep, callId } = sel;
  const entry = report.queue.find((c) => c.id === callId);
  const recommended = entry?.assessment?.result
    ? coachingFocus(entry.assessment.result)
    : undefined;
  useEffect(() => {
    let live = true;
    directorCall({ data: { biz, rep, callId } })
      .then((v) => {
        if (live) {
          show(v);
          if (revision === 0)
            focus(
              v.focus ??
                recommended ??
                v.signals[0]?.skill ??
                (v.state === "Disqualified" ? "Qualification" : "Callback"),
            );
        }
      })
      .catch(() => {
        if (live) fail("Unable to verify this call.");
      });
    return () => {
      live = false;
    };
  }, [biz, rep, callId, revision, recommended, entry?.script?.state]);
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
      "What evidence explains this outcome, what is still unclear, and what one change should we check on the next call?";
    try {
      const { answer, roles } = await directorCoach({
        data: {
          ...sel,
          topic,
          previousReplies: turns.slice(-4).map((t) => t.a),
          questions: [...turns.slice(-4).map((t) => t.q), q],
        },
      });
      chat([
        ...turns,
        { q, a: answer, comparison: roles.repInSeparateExample },
      ]);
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
    <section className="space-y-4 p-5 text-sm">
      {d.script ? (
        <CallScript
          key={callId}
          script={d.script}
          entry={entry ? { ...entry, label: d.disposition.label } : undefined}
          rep={rep}
          recorded={d.call.recorded}
          seek={(at) => jump({ at })}
        />
      ) : (
        <>
          <div>
            <h2 className="text-lg font-semibold">{d.disposition.label}</h2>
            <p className={small}>
              {d.booked
                ? "First booking " + date.format(d.booked)
                : "No linked booking"}{" "}
              ·{" "}
              {d.paid
                ? "Deposit " + date.format(d.paid)
                : "No deposit recorded"}
              {d.due && d.due > d.call.at
                ? " · Callback " + date.format(d.due)
                : ""}
            </p>
          </div>
          {entry?.assessment?.result ? (
            <CoachingCard call={entry} />
          ) : (
            <div className="space-y-2 rounded-xl bg-slate-50 p-4">
              <h3 className={caption}>What happened</h3>
              {d.signals.map((signal) => (
                <div key={signal.label}>
                  <b>{signal.label}</b>
                  {signal.quote ? (
                    <blockquote className="mt-1 border-l-2 border-teal-600 pl-3">
                      “{signal.quote}”
                    </blockquote>
                  ) : (
                    <span className={small}>
                      {" "}
                      · AI flag from enquiry history · {signal.suggested}
                    </span>
                  )}
                </div>
              ))}
              {d.signals.length > 0 ? (
                <p className={small}>
                  Check the speaker and context. A concern may have been
                  resolved during the call.
                </p>
              ) : (
                !d.paid && <p>No clear reason in the available evidence.</p>
              )}
              <p className="border-t pt-2 font-medium">
                {d.disposition.action}
              </p>
              <p>
                {d.assignedElsewhere
                  ? "Confirm who owns the next step before assessing this rep."
                  : d.overdue
                    ? "No return call was found after the scheduled time. Check messages and any changes to the agreement before acting."
                    : d.state === "Closed" || d.state === "Disqualified"
                      ? "Check the reason for closing the enquiry against the call. Respect any request for no further contact."
                      : d.state === "No-show" || d.state === "Cancelled"
                        ? "Review the confirmation and reminder history before assessing the original sale."
                        : (d.signals[0]?.prompt ??
                          (d.paid && d.booked
                            ? "Listen for how the rep agreed on a time and explained the deposit."
                            : "Listen to the close. What did the person agree to, and who was responsible for the next step?"))}
              </p>
            </div>
          )}
        </>
      )}
      <Recording
        sel={sel}
        d={d}
        enabled={report.enabled}
        listen={listen}
        simple={!!d.script}
        seek={seek}
      />
      {entry?.recovered?.returned?.recorded && (
        <div className="sd-return">
          <h3>Return call · {date.format(entry.recovered.returned.at)}</h3>
          <Recording
            sel={{ biz, rep, callId: entry.recovered.returned.id }}
            d={{
              call: { recorded: true },
              hasText: false,
              canTime: false,
              passages: [],
            }}
            enabled={false}
            simple
          />
        </div>
      )}
      {d.script && (
        <p className={small}>
          {d.disposition.label} ·{" "}
          {d.booked ? "Booked " + date.format(d.booked) : "No booking"} ·{" "}
          {d.paid ? "Deposit recorded" : "No deposit"}
          {d.due && d.due > d.call.at
            ? " · Callback " + date.format(d.due)
            : ""}
        </p>
      )}
      <details className="sd-tools space-y-3" open={!d.script}>
        <summary>Compare a sale, view history or add a note</summary>
        {!report.notesReady && (
          <p className={small}>
            Read only. The private review journal is unavailable.
          </p>
        )}
        <details
          className="rounded-xl border border-teal-100 bg-teal-50/50 p-3 space-y-3"
          onToggle={(e) => compareNow(e.currentTarget.open)}
        >
          <summary className="cursor-pointer font-semibold text-teal-900">
            Compare a paid booking
          </summary>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={caption}>Match by topic</h3>
            <select
              className={control}
              aria-label="Compare topic"
              value={topic ?? ""}
              onChange={(e) => {
                choose(e.target.value ? (e.target.value as Topic) : undefined);
                if (e.target.value) focus(e.target.value as Topic);
              }}
            >
              <option value="">Best match</option>
              {topics.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          {comparing && (
            <MatchedCall
              key={topic ?? "auto"}
              sel={sel}
              topic={topic}
              enabled={report.enabled}
            />
          )}
        </details>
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
          {turns.map(({ q, a, comparison }, i) => (
            <div key={i}>
              <p className="font-semibold text-teal-900">{q}</p>
              <p className={small}>
                Reviewing {rep}
                {comparison ? " · Separate example from " + comparison : ""}
              </p>
              <p className="whitespace-pre-line">
                {a
                  .split(/(\*\*[^*]+\*\*)/g)
                  .map((part, i) =>
                    part.startsWith("**") ? (
                      <strong key={i}>{part.slice(2, -2)}</strong>
                    ) : (
                      part
                    ),
                  )}
              </p>
            </div>
          ))}
          <p className={small}>
            {report.enabled
              ? "Astra uses rep first names, signals, saved analysis, comparisons and recent chat turns. Leave out client details. API usage may incur charges."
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
                placeholder="Why didn’t this convert? What would you change?"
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
                      [
                        "Agree",
                        "Disagree",
                        "Save correction",
                        "I coached this",
                      ][i]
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
      </details>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
    </section>
  );
}
const listening: Record<Topic, string> = {
  Callback:
    "Who agreed to make the next call, and when? Check for an actual time, permission and a safe moment.",
  Discovery:
    "Listen for the question that gets the prospect talking about why they enquired now.",
  "Decision maker":
    "How did the rep check who else needs to be involved without making assumptions?",
  Commitment:
    "Compare how each conversation moved from interest to a decision. Was there room to say no?",
  Timing: "Did the rep offer a real choice of times and wait for the answer?",
  Deposit:
    "Listen for the sequence. Was a time agreed before the $75 hold and refund on arrival were explained?",
  Attendance:
    "Check what the prospect understood about attending, confirmation and rescheduling.",
  Qualification:
    "Check the facts that established suitability before the rep offered an appointment.",
  Funding:
    "How did the rep check affordability and explain available options without applying pressure?",
};
function MatchedCall({
  sel,
  topic,
  enabled,
}: {
  sel: Selection;
  topic?: Topic;
  enabled: boolean;
}) {
  const [pair, found] = useState<Awaited<ReturnType<typeof directorExample>>>();
  const [error, fail] = useState(false);
  const { biz, rep, callId } = sel;
  useEffect(() => {
    let live = true;
    directorExample({ data: { biz, rep, callId, topic } })
      .then((x) => {
        if (live) found(x);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [biz, rep, callId, topic]);
  if (error)
    return (
      <p role="alert">
        Couldn’t verify a matching booking. Select another topic or reopen the
        call.
      </p>
    );
  if (pair === undefined)
    return (
      <p role="status" className={small}>
        Looking for a similar paid booking…
      </p>
    );
  if (!pair)
    return (
      <p className={small}>
        No close match in the other rep’s recent paid bookings. Try a different
        topic. Calls need the same enquiry age band, business and dial
        direction. Callback examples also need a proposed time and a return dial
        before payment.
      </p>
    );
  return (
    <div className="space-y-3">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <strong>
            {pair.rep} · {pair.topic}
          </strong>
          <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-900">
            {pair.later ? "Paid later" : "Booked and paid"}
            {pair.attended ? " · Attended" : ""}
          </span>
        </div>
        <p className={small}>
          {date.format(pair.at)} · {time(pair.secs)} · {pair.age} from enquiry
        </p>
      </div>
      <blockquote className="border-l-2 border-teal-600 pl-3 text-base font-medium">
        “{pair.excerpt}”
      </blockquote>
      <p className={small}>
        Transcript excerpt · Either speaker may be quoted. Verify against the
        recording. Both the booking and payment were logged within seven days.
      </p>
      {pair.retry && pair.paidAt && (
        <div className="rounded-lg border border-teal-100 bg-white p-3">
          <p className="font-semibold">What happened next</p>
          <p className="mt-1">
            {date.format(pair.retry)} · {pair.rep} dialled again
          </p>
          <p>{date.format(pair.paidAt)} · Payment recorded</p>
          <p className={small}>
            Check whether the proposed time was agreed and met. A dial alone
            cannot confirm that.
          </p>
        </div>
      )}
      <p>{listening[pair.topic]}</p>
      <Recording
        key={pair.callId}
        sel={{ biz, rep: pair.rep, callId: pair.callId }}
        d={{
          call: { recorded: true },
          hasText: true,
          passages: [pair.passage],
          canTime: pair.canTime,
        }}
        enabled={enabled}
        only={pair.topic}
      />
    </div>
  );
}
type PlayerInfo = Pick<Detail, "passages" | "hasText" | "canTime"> & {
  call: { recorded: boolean };
};
function Recording({
  d,
  sel,
  enabled,
  only,
  listen = false,
  simple = false,
  seek,
}: {
  simple?: boolean;
  seek?: { at: number };
  listen?: boolean;
  d: PlayerInfo & Partial<Pick<Detail, "signals">>;
  sel: Selection;
  enabled: boolean;
  only?: Topic;
}) {
  const player = useRef<HTMLAudioElement>(null),
    stop = useRef<number | null>(null);
  const [src, set] = useState(""),
    [loading, wait] = useState(false),
    [error, fail] = useState(""),
    [timing, locating] = useState(false);
  const [marks, update] = useState<Detail["passages"]>();
  const [requested, request] = useState(listen && d.call.recorded);
  useEffect(() => {
    if (seek && d.call.recorded) request(true);
  }, [seek, d.call.recorded]);
  const { biz, rep, callId } = sel;
  useEffect(() => {
    if (!requested) return;
    let live = true;
    let url: string | undefined;
    async function load() {
      wait(true);
      fail("");
      try {
        const res = await directorAudio({ data: { biz, rep, callId } });
        if (!res.ok) throw Error();
        const blob = await res.blob();
        if (!blob.type.startsWith("audio/")) throw Error();
        if (!live) return;
        url = URL.createObjectURL(blob);
        set(url);
      } catch {
        if (live) {
          fail("Recording unavailable.");
          request(false);
        }
      } finally {
        if (live) wait(false);
      }
    }
    void load();
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [requested, biz, rep, callId]);
  useEffect(() => {
    const audio = player.current;
    if (!src || !audio) return;
    if (seek) audio.currentTime = seek.at;
    if (listen || seek)
      void audio.play().catch(() => {
        if (audio.isConnected) fail("Press play to start the recording.");
      });
    return () => {
      audio.pause();
    };
  }, [src, listen, seek]);
  async function locate() {
    locating(true);
    fail("");
    try {
      const found = (await directorLocate({ data: sel })).filter(
        (x) => !only || x.topic === only,
      );
      if (!found.length)
        fail(
          "No matching timed passage was found. You can still listen to the recording.",
        );
      else update(found);
    } catch {
      fail("Could not verify timing. Only the full recording is available.");
    } finally {
      locating(false);
    }
  }
  function play(from: number, to: number) {
    const audio = player.current;
    if (!audio || !Number.isFinite(audio.duration) || from >= audio.duration) {
      fail("Wait for the recording to load or check the time range.");
      return;
    }
    audio.currentTime = Math.max(0, from - 3);
    stop.current = Math.min(audio.duration, to + 5);
    void audio.play().catch(() => fail("Press play on the recording."));
  }
  return (
    <div className="space-y-2">
      {src ? (
        <audio
          ref={player}
          controls
          preload="metadata"
          className="w-full"
          src={src}
          onPlay={(e) => {
            fail("");
            for (const other of e.currentTarget
              .closest(".sd-sheet")
              ?.querySelectorAll("audio") ?? [])
              if (other !== e.currentTarget) other.pause();
          }}
          onTimeUpdate={(e) => {
            if (
              stop.current !== null &&
              e.currentTarget.currentTime >= stop.current
            ) {
              stop.current = null;
              e.currentTarget.pause();
            }
          }}
          onPause={() => {
            stop.current = null;
          }}
          onError={() => fail("Recording unavailable.")}
        />
      ) : d.call.recorded ? (
        <button
          className={primary}
          disabled={loading || requested}
          onClick={() => request(true)}
        >
          {loading || requested
            ? "Opening…"
            : "Open " + sel.rep + "’s recording"}
        </button>
      ) : (
        <div>No linked recording</div>
      )}
      {error && <p role="alert">{error}</p>}
      {!simple && (
        <>
          {!only && (
            <p className={small}>
              {!d.hasText
                ? "No transcript available."
                : d.passages.length
                  ? "Transcript cues · Check the speaker and context."
                  : "No recognised cues in this transcript."}
            </p>
          )}
          {src && !marks && d.canTime && enabled && (
            <details>
              <summary className="cursor-pointer font-semibold text-teal-900">
                Find audio moments
              </summary>
              <p className={small}>
                The existing transcript has no timecodes. Timing sends this
                recording to OpenAI for transcription and may incur a charge.
                Only continue if the call is safe to process.
              </p>
              <button disabled={timing} className={control} onClick={locate}>
                {timing ? "Finding clips…" : "Transcribe for timing"}
              </button>
            </details>
          )}
          {d.signals?.map(
            (signal) =>
              signal.start !== null &&
              signal.end !== null && (
                <button
                  className={control}
                  key={signal.label}
                  disabled={!src}
                  onClick={() => play(signal.start!, signal.end!)}
                >
                  Play {signal.label.toLowerCase()} · {time(signal.start)}
                </button>
              ),
          )}
          {src &&
            !marks &&
            !d.signals?.some((x) => x.start !== null) &&
            !d.canTime &&
            !d.passages.some((x) => x.start !== null) && (
              <p className={small}>
                No verified timestamps. Use the full recording.
              </p>
            )}
          {(marks ?? d.passages).map((p) => (
            <div key={p.topic} className="flex flex-wrap items-center gap-2">
              {p.start !== null && p.end !== null && (
                <button
                  className={control}
                  disabled={!src}
                  onClick={() => play(p.start!, p.end!)}
                >
                  Play clip · {time(p.start)}–{time(p.end)}
                </button>
              )}
              {(!only || marks) && (
                <span>
                  <strong>{p.topic}</strong> · “{p.quote}”
                </span>
              )}
            </div>
          ))}
        </>
      )}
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
