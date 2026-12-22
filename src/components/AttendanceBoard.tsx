import { useState } from "react";
import { APP_TIMEZONE } from "@/lib/timezone";
import {
  ArrowUpRight,
  ChevronDown,
  CalendarClock,
  MessagesSquare,
  Search,
  Headphones,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import type {
  AttendanceReport,
  Case,
} from "@/lib/attendance-manager/report.server";
import {
  summarise,
  groups,
  textStatus,
  deliveryLabels,
  inbound,
  type Talk,
} from "@/lib/attendance-manager/model";
import type { TextItem } from "@/lib/ad-doctor/visit-history";

type Props = {
  report: AttendanceReport;
  question: (row: Case) => Promise<string | undefined>;
  listen: (lead: string, id: string) => Promise<string | null | undefined>;
};
type Visit = AttendanceReport["unmarked"][number];
const day = (s: string) =>
  new Date(s + "T00:00:00Z").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const stamp = (at: string | number, zone: string) =>
  new Date(at).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
  });
const when = (v: Visit) =>
  v.at == null
    ? day(v.day) + " · Time unknown"
    : stamp(v.at, v.zone) +
      " " +
      v.zone.split("/").at(-1) +
      (v.fallbackZone ? "*" : "");
const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");
const atVisit = (v: Case, at: string) =>
  v.at == null
    ? "Timing unknown"
    : Date.parse(at) >= v.at
      ? "After appointment time"
      : "Before appointment";
const label: Record<string, string> = {
  request: "Confirmation request",
  followup: "Second request",
  "3day": "3-day reminder",
  "3d": "3-day reminder",
  "24h": "Day-before reminder",
  "1d": "Day-before reminder",
  manual: "Team SMS",
  ack: "Acknowledgement",
};
const callLabel: Record<string, string> = {
  ai_unreached: "Ruby couldn’t reach them",
  ai_wants_person: "Asked Ruby for a team member",
  ai_wrong_number: "Ruby flagged a wrong number",
  ai_cancel_request: "Asked Ruby to cancel",
  ai_follow_up: "Ruby flagged a follow-up",
  ai_confirmed: "Confirmed with Ruby",
  ai_rescheduled: "Moved and confirmed with Ruby",
  no_answer: "No answer",
  confirmed: "Confirmed",
  voicemail: "Voicemail",
  needs_help: "Needs help",
};
function messageTitle(m: TextItem) {
  if (inbound(m))
    return m.kind === "reply" ? "Reply to reminder" : "Incoming SMS";
  return (
    (label[m.purpose ?? ""] ?? "Reminder") +
    " · " +
    deliveryLabels[textStatus(m)] +
    (/^(?:queued|sent|accepted|sending|uncertain)$/i.test(m.status ?? "")
      ? " (" + m.status + ")"
      : "")
  );
}
function Recording({
  talk,
  lead,
  listen,
}: {
  talk: Talk;
  lead: string;
  listen: Props["listen"];
}) {
  const [src, set] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(false);
  async function get() {
    wait(true);
    fail(false);
    try {
      const url = await listen(lead, talk.id);
      if (!url) throw Error();
      set(url);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return src ? (
    <audio controls preload="none" src={src} />
  ) : (
    <button className="am-link" disabled={busy} onClick={get}>
      <Headphones size={14} />
      {busy
        ? "Loading…"
        : error
          ? "Recording unavailable · Retry"
          : "Listen to call"}
    </button>
  );
}
function Coach({ row, question }: { row: Case; question: Props["question"] }) {
  const [answer, set] = useState(""),
    [busy, wait] = useState(false);
  async function ask() {
    wait(true);
    try {
      set(
        (await question(row)) ||
          "No supported question was available for this call.",
      );
    } catch {
      set(
        "The coaching review is unavailable. Check the saved evidence above.",
      );
    } finally {
      wait(false);
    }
  }
  return answer ? (
    <p role="status">
      <strong>Astra’s review</strong> · {answer}
    </p>
  ) : (
    <button className="am-link" onClick={ask} disabled={busy}>
      <Sparkles size={15} />
      {busy ? "Reviewing…" : "Ask Astra for a coaching question"}
    </button>
  );
}
function Links({ v, biz }: { v: Visit; biz: AttendanceReport["business"] }) {
  const appointment =
    "/booked-appointments?biz=" +
    biz +
    "&appointment=" +
    encodeURIComponent(v.id);
  const lead =
    (biz === "hair"
      ? "/sales-call?biz=hair&leadId="
      : "/sales-call?biz=legal&lead=") + encodeURIComponent(v.lead ?? "");
  return (
    <div className="am-links">
      <a href={appointment} target="_blank" rel="noreferrer">
        Open appointment <ArrowUpRight size={14} />
      </a>
      {v.lead && (
        <a href={lead} target="_blank" rel="noreferrer">
          Open enquiry <ArrowUpRight size={14} />
        </a>
      )}
    </div>
  );
}
function Evidence({
  v,
  up,
  report,
  question,
  listen,
}: Props & { v: Case; up: boolean }) {
  const events = v.items.map((m) => ({
    at: m.at,
    title: messageTitle(m),
    body: m.body,
  }));
  if (v.confirmedAt)
    events.push({
      at: v.confirmedAt,
      title: "Attendance confirmed · " + v.confirmation,
      body: "",
    });
  if (v.call)
    events.push({
      at: v.call.at,
      title:
        "Call outcome · " +
        (callLabel[v.call.result] ?? v.call.result.replaceAll("_", " ")),
      body: "",
    });
  if (!up && v.at != null)
    events.push({
      at: new Date(v.at).toISOString(),
      title: "Appointment time · Marked no-show",
      body: "",
    });
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return (
    <div className="am-evidence">
      <div className="am-next">
        <div>
          <strong>Next step</strong>
          <p>{v.action}</p>
        </div>
        <Links v={v} biz={report.business} />
      </div>
      <div className="am-columns">
        <section>
          <h4>Reminders and replies</h4>
          {v.delivery === "unknown" ? (
            <p>
              Reminder history or appointment time unavailable. Delivery and
              reply counts are unknown.
            </p>
          ) : (
            <p>
              Before the appointment · {v.delivered} delivered · {v.failed}{" "}
              failed · {v.sent - v.delivered - v.failed} unverified ·{" "}
              {v.replies} {v.replies === 1 ? "reply" : "replies"}
            </p>
          )}
          {v.flag && (
            <p>{callLabel[v.flag] ?? "Ruby flagged this appointment"}</p>
          )}
          <ol>
            {events.map((e, i) => (
              <li key={i}>
                <strong>{e.title}</strong>
                <small>{stamp(e.at, v.zone)}</small>
                {e.body && <p>{e.body}</p>}
              </li>
            ))}
          </ol>
          <small>
            A delivery receipt can’t tell us whether someone read the message.
            Times use {v.zone.split("/").at(-1)} time
            {v.fallbackZone ? " as the portal default" : ""}.
          </small>
        </section>
        <section>
          <h4>{up ? "Before you follow up" : "Two-way calls"}</h4>
          {up ? (
            <p>
              Check the latest thread and any callback already arranged. This
              page does not send reminders or place calls.
            </p>
          ) : v.calls === null ? (
            <p>Call evidence unavailable.</p>
          ) : !v.calls.length ? (
            <p>
              No verified two-way conversation found in this booking window.
            </p>
          ) : (
            <>
              {v.calls.map((t) => (
                <div className="am-call" key={t.id}>
                  <strong>{t.phase}</strong>
                  <small>
                    {t.at ? stamp(t.at, v.zone) : t.date} ·{" "}
                    {Math.floor(t.seconds / 60)}m {t.seconds % 60}s
                  </small>
                  {t.excerpts?.length ? (
                    t.excerpts.map((q) => (
                      <blockquote key={q.quote}>“{q.quote}”</blockquote>
                    ))
                  ) : (
                    <p>No specific obstacle found in the saved transcript.</p>
                  )}
                  {t.recorded && v.lead && (
                    <Recording talk={t} lead={v.lead} listen={listen} />
                  )}
                </div>
              ))}
              <small>
                Transcript excerpts can contain errors. They may include the
                rep’s words. Missed dials and voicemail are excluded.
              </small>
              <Coach row={v} question={question} />
            </>
          )}
          {!up && (
            <small>
              Follow-up texts cover up to three calendar days after the
              appointment. Calls cover up to 72 hours afterwards. Both stop at
              the next booking.
            </small>
          )}
        </section>
      </div>
    </div>
  );
}
function ReviewRow({ v, up, ...props }: Props & { v: Case; up: boolean }) {
  const [open, toggle] = useState(false);
  const excerpt = v.calls
    ?.flatMap((c) =>
      (c.excerpts ?? []).map((q) => ({ phase: c.phase, quote: q.quote })),
    )
    .at(-1);
  const text = v.highlight;
  const summary =
    text &&
    !(
      excerpt && /^(yes|y|confirmed|ok|okay)[ .!]*$/i.test(text.body.trim())
    ) ? (
      <>
        <q>{text.body || "Text unavailable"}</q>{" "}
        <small>SMS · {atVisit(v, text.at)}</small>
      </>
    ) : excerpt ? (
      <>
        <q>{excerpt.quote}</q>
        <small>Transcript · {excerpt.phase}</small>
      </>
    ) : null;
  return (
    <article className="am-row">
      <button
        className="am-row-toggle"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <span className="am-who">
          <strong>{v.name}</strong>
          <small>{when(v)}</small>
          <small>
            {v.place} · {v.rep}
          </small>
        </span>
        <span>
          <b
            className={
              "am-status " +
              ((up && v.queue === "confirmed") || v.later === "Attended later"
                ? "am-ok"
                : v.group === "restricted" ||
                    v.group === "failed" ||
                    v.group === "location" ||
                    v.group === "change"
                  ? "am-warn"
                  : "")
            }
          >
            {up ? v.risk : groups[v.group]}
          </b>
          <small>
            {v.delivery === "unknown"
              ? "SMS history or timing unknown"
              : (v.sent ? "SMS · " : "") +
                deliveryLabels[v.delivery] +
                (v.failed && v.delivery !== "failed"
                  ? " · " + v.failed + " failed"
                  : "")}
          </small>
          <small>
            {v.confirmation
              ? "Confirmed · " + v.confirmation
              : v.delivery === "unknown"
                ? "Confirmation unverified"
                : v.replies
                  ? "Replied · confirmation unverified"
                  : v.sent
                    ? "No SMS reply or confirmation logged"
                    : "No confirmation logged"}
          </small>
        </span>
        <span className="am-preview">
          {v.later && <strong>{v.later}</strong>}
          {!up && v.flag && callLabel[v.flag] && (
            <strong>{callLabel[v.flag]}</strong>
          )}
          {summary ||
            (up
              ? v.action
              : v.flag && callLabel[v.flag]
                ? v.action
                : "Reason unknown. No explanation found in the available messages or calls.")}
        </span>
        <ChevronDown size={17} aria-hidden />
      </button>
      {open && <Evidence v={v} up={up} {...props} />}
    </article>
  );
}
function Score({ report: r }: { report: AttendanceReport }) {
  const s = summarise(r.attended, r.missed.length);
  return (
    <div className="am-score">
      <div className="am-value">
        <span>
          Show rate · {day(r.from)} – {day(r.today)}
        </span>
        <strong>
          {s.rate == null ? "—" : (s.rate * 100).toFixed(1) + "%"}
        </strong>
        <p>
          {s.total
            ? s.attended + " attended ÷ " + s.total + " recorded outcomes"
            : "No recorded outcomes yet"}
        </p>
      </div>
      <div className="am-goal">
        <div className="am-between">
          <strong>Target 85–90%</strong>
          <span>{plural(s.missed, "no-show")}</span>
        </div>
        <div className="am-track" aria-hidden>
          <div style={{ width: (s.rate ?? 0) * 100 + "%" }} />
          <i />
        </div>
        <div className="am-between">
          {s.targets.map((t) => (
            <span key={t.percent}>
              <strong>{t.percent}%</strong>{" "}
              {s.total ? (t.gap ? t.gap + " more needed" : "Reached") : "—"}
            </span>
          ))}
        </div>
        <details>
          <summary>How the numbers work</summary>
          <p>
            {s.attended} attended + {s.missed} no-shows = {s.total} recorded
            outcomes. {r.unmarked.length} unmarked visits, future appointments,
            cancellations and disqualifications are excluded.
          </p>
          {r.business === "legal" && (
            <p>
              Repeat no-shows for the same lead and firm count once in this
              period. The latest miss is shown.
            </p>
          )}
          {s.total > 0 && (
            <>
              <p>
                Using those same {s.total} outcomes, round each target up to a
                whole visit.
              </p>
              {s.targets.map((t) => (
                <p key={t.percent}>
                  {s.total} × {t.percent}% ={" "}
                  {Number(((s.total * t.percent) / 100).toFixed(2))} →{" "}
                  {t.required} required.{" "}
                  {t.gap
                    ? t.required +
                      " − " +
                      s.attended +
                      " = " +
                      t.gap +
                      " more would have needed to attend."
                    : "Target reached."}
                </p>
              ))}
            </>
          )}
        </details>
      </div>
    </div>
  );
}
export function AttendanceBoard(props: Props) {
  const r = props.report;
  const urgent = r.upcoming.filter((v) => v.queue === "action"),
    watch = r.upcoming.filter((v) => v.queue === "watch"),
    ok = r.upcoming.filter((v) => v.queue === "confirmed");
  const [view, show] = useState<"upcoming" | "missed" | "outcomes">(
    urgent.length || !r.missed.length ? "upcoming" : "missed",
  );
  const [filter, select] = useState("all"),
    [term, search] = useState("");
  const up = view === "upcoming",
    missing = view === "outcomes";
  const rows = up ? [...urgent, ...watch, ...ok] : r.missed;
  const options = up
    ? ([
        ["action", "Needs attention", urgent.length],
        ["watch", "Monitor", watch.length],
        ["confirmed", "Confirmed", ok.length],
      ] as const)
    : Object.entries(groups)
        .map(
          ([key, title]) =>
            [key, title, rows.filter((v) => v.group === key).length] as const,
        )
        .filter((o) => o[2])
        .sort((a, b) => b[2] - a[2]);
  const outcomes = [...r.unmarked, ...r.uncertain];
  const match = (v: Visit) =>
    [v.name, v.rep, v.place]
      .join(" ")
      .toLowerCase()
      .includes(term.trim().toLowerCase());
  const followup = (v: Case) =>
    !!v.lead &&
    !v.later &&
    v.group !== "restricted" &&
    v.delivery !== "unknown";
  const list = rows.filter(
    (v) =>
      (filter === "all" ||
        (up ? v.queue : v.group) === filter ||
        (filter === "failure" && v.failed > 0) ||
        (filter === "no-log" && v.delivery === "missing") ||
        (filter === "receipt" && v.delivery === "delivered") ||
        (filter === "confirmed-before" && !!v.confirmation) ||
        (filter === "followup" && followup(v))) &&
      match(v),
  );
  const tabs = [
    ["upcoming", "Next 48 hours", r.upcoming.length],
    ["missed", "No-shows", r.missed.length],
    ["outcomes", "Check outcomes", outcomes.length],
  ] as const;
  const delivered = r.missed.filter((v) => v.delivery === "delivered").length;
  const missingSMS = r.missed.filter((v) => v.delivery === "missing").length;
  const unverified = r.missed.filter((v) => v.delivery === "unverified").length;
  const failures = r.missed.filter((v) => v.failed > 0).length;
  const later = r.missed.filter((v) => v.later === "Attended later").length;
  const confirmation = r.missed.filter((v) => v.confirmation).length;
  const unavailable = r.missed.filter((v) => v.delivery === "unknown").length;
  const unknownCalls = r.missed.filter((v) => v.calls == null).length;
  const deliverySummary = [
    delivered + " with delivery confirmed",
    missingSMS + " with no SMS logged",
    failures + " with a failed SMS",
    unverified && unverified + " with delivery unknown",
    unavailable && unavailable + " with incomplete records",
    later && later + " attended later",
  ]
    .filter(Boolean)
    .join(" · ");
  const methods = ["Ruby", "SMS", "Phone", "Recorded"].flatMap((method) => {
    const n = r.missed.filter((v) => v.confirmation === method).length;
    return n ? [n + " " + (method === "Recorded" ? "other" : method)] : [];
  });
  return (
    <>
      <Score report={r} />
      <div className="am-summary">
        <button
          onClick={() => {
            show("upcoming");
            select(urgent.length ? "action" : "all");
            search("");
          }}
        >
          <CalendarClock size={20} />
          <span>
            <strong>
              {r.upcoming.length
                ? urgent.length +
                  " of " +
                  r.upcoming.length +
                  (urgent.length === 1 ? " needs attention" : " need attention")
                : "No appointments in the next 48 hours"}
            </strong>
            <small>
              {urgent.length
                ? "Start with " + urgent[0].name + " · " + urgent[0].risk
                : watch.length
                  ? plural(watch.length, "appointment") + " to monitor"
                  : "No urgent checks in the next 48 hours"}
            </small>
          </span>
          <ArrowUpRight size={16} />
        </button>
        <button
          onClick={() => {
            show("missed");
            select("all");
            search("");
          }}
        >
          <MessagesSquare size={20} />
          <span>
            <strong>
              {r.missed.length
                ? confirmation +
                  " of " +
                  r.missed.length +
                  " no-shows had confirmed"
                : "No recorded no-shows"}
            </strong>
            <small>
              {r.missed.length
                ? deliverySummary
                : "Only recorded attendance outcomes count"}
            </small>
          </span>
          <ArrowUpRight size={16} />
        </button>
      </div>
      <div className="am-panel">
        <nav aria-label="Attendance views">
          {tabs.map(([id, title, n]) => (
            <button
              key={id}
              aria-pressed={view === id}
              onClick={() => {
                show(id);
                select("all");
                search("");
              }}
            >
              {title} <span>{n}</span>
            </button>
          ))}
        </nav>
        <div className="am-controls">
          <div>
            <h2>
              {up
                ? "Who needs a check before their visit?"
                : missing
                  ? "Which visits need an outcome?"
                  : "What happened before they missed?"}
            </h2>
            <p>
              {up
                ? "Soonest first in each group. Monitor means over 24 hours left or a recent reminder with time to reply."
                : missing
                  ? "These visits stay out of the show rate until their timing and outcome are clear."
                  : "Open a visit for the messages, calls and next step. A delivery status alone can’t explain an absence."}
            </p>
          </div>
          <label>
            <Search size={15} />
            <input
              type="search"
              aria-label="Search name, rep or location"
              placeholder="Name, rep or location"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
        {!missing && rows.length > 0 && (
          <div className="am-filters">
            <button
              aria-pressed={filter === "all"}
              onClick={() => select("all")}
            >
              All · {rows.length}
            </button>
            {options.map(([key, title, n]) => (
              <button
                key={key}
                aria-pressed={filter === key}
                onClick={() => select(key)}
              >
                {title} · {n}
              </button>
            ))}
          </div>
        )}
        {view === "missed" && r.missed.length > 0 && (
          <div className="am-extra">
            {delivered > 0 && (
              <button
                aria-pressed={filter === "receipt"}
                onClick={() => select(filter === "receipt" ? "all" : "receipt")}
              >
                SMS delivered ({delivered})
              </button>
            )}
            {missingSMS > 0 && (
              <button
                aria-pressed={filter === "no-log"}
                onClick={() => select(filter === "no-log" ? "all" : "no-log")}
              >
                No SMS logged ({missingSMS})
              </button>
            )}
            <button
              aria-pressed={filter === "failure"}
              onClick={() => select(filter === "failure" ? "all" : "failure")}
            >
              Any failed SMS ({failures})
            </button>
            <button
              aria-pressed={filter === "followup"}
              onClick={() => select(filter === "followup" ? "all" : "followup")}
            >
              Review for rebooking ({r.missed.filter(followup).length})
            </button>
            {confirmation > 0 && (
              <button
                aria-pressed={filter === "confirmed-before"}
                onClick={() =>
                  select(
                    filter === "confirmed-before" ? "all" : "confirmed-before",
                  )
                }
              >
                Confirmed before visit · {methods.join(" + ")} = {confirmation}
              </button>
            )}
            {(unavailable > 0 || unknownCalls > 0) && (
              <small>
                Incomplete evidence · {unavailable} SMS histories or times and{" "}
                {unknownCalls} call histories unavailable.
              </small>
            )}
          </div>
        )}
        {missing
          ? outcomes.filter(match).map((v) => (
              <div className="am-outcome" key={v.id}>
                <span>
                  <strong>{v.name}</strong>
                  <small>
                    {when(v)} · {v.place} · {v.rep}
                  </small>
                </span>
                <b>{r.uncertain.includes(v) ? "Check time" : "Unmarked"}</b>
                <Links v={v} biz={r.business} />
              </div>
            ))
          : list.map((v) => <ReviewRow key={v.id} v={v} up={up} {...props} />)}
        {!(missing ? outcomes.filter(match).length : list.length) && (
          <div className="am-empty">
            <CheckCircle2 size={20} />
            {term || filter !== "all"
              ? "No matches for these filters."
              : up
                ? "No upcoming visits in the next 48 hours."
                : missing
                  ? "No outcomes to check."
                  : "No recorded no-shows for this period."}
          </div>
        )}
      </div>
      <footer>
        Updated {stamp(r.asOf, APP_TIMEZONE)} Sydney · Appointment times are
        local. * Sydney is the portal default where no time zone is set. The
        period selector applies to past visits.
      </footer>
    </>
  );
}
