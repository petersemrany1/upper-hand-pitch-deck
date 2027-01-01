import { ManagerChat, type Ask } from "./ManagerChat";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowUp,
  ChevronRight,
  Headphones,
  Landmark,
  LockKeyhole,
  Waves,
  X,
} from "lucide-react";
import {
  conversion,
  goal,
  refreshAge,
  holdRate,
  pct,
  shortDate,
  stages,
  teams,
  teamName,
  windows,
  type Board,
  type Card,
  type RepStats,
  type Message,
  type Sound,
  type Team,
} from "../lib/sales-manager/model";
import {
  answerLocal,
  interpret,
  working,
} from "../lib/sales-manager/conversation";
import {
  selectedDates,
  spanKey,
  validSpan,
  choices,
  type Span,
  dateLabel,
  type Choice,
  lengthInDays,
} from "../lib/sales-manager/period";
import { markSeen } from "../lib/sales-manager/attention";
import { sydneyTodayISO } from "../lib/timezone";
import { practice, focusTitle } from "../lib/sales-manager/practice";
import "./sales-manager.css";

type Props = {
  embedded?: boolean;
  pageTitle?: boolean;
  initial?: Board;
  dates?: (span: Span) => Promise<{ hair: Card; legal: Card; asOf: number }>;
  reviews?: (span: Span, rep: string) => ReactNode;
  recent?: Board;
  update?: (board: Board) => Promise<Board>;
  load?: () => Promise<Board>;
  history?: () => void;
  ask?: Ask;
  audio?: (biz: Team, s: Sound) => Promise<Blob>;
};
function Listen({ c, audio }: { c: Card; audio: Props["audio"] }) {
  const pair = c.priority.match;
  const [playing, setPlaying] = useState(""),
    [failed, setFailed] = useState(false);
  const ref = useRef<HTMLAudioElement | null>(null),
    sequence = useRef(0);
  function stop() {
    sequence.current++;
    const a = ref.current;
    if (a) {
      a.pause();
      URL.revokeObjectURL(a.src);
      ref.current = null;
    }
  }
  useEffect(() => () => stop(), []);
  if (!pair || !audio) return null;
  async function play(s: Sound) {
    stop();
    setFailed(false);
    if (s.callId === playing) {
      setPlaying("");
      return;
    }
    if (!audio || s.start == null || s.end == null) return;
    setPlaying(s.callId);
    const seq = sequence.current,
      start = s.start,
      end = s.end;
    function finish(error = false) {
      if (seq === sequence.current) {
        stop();
        setPlaying("");
        setFailed(error);
      }
    }
    try {
      const data = await audio(c.biz, s);
      if (seq !== sequence.current) return;
      const player = new Audio();
      ref.current = player;
      player.onloadedmetadata = () => {
        if (seq !== sequence.current) return;
        if (start >= player.duration) {
          finish(true);
          return;
        }
        player.currentTime = start;
        player.play().catch(() => finish(true));
      };
      player.ontimeupdate = () => {
        if (player.currentTime >= end) finish();
      };
      player.onended = () => finish();
      player.onerror = () => finish(true);
      player.src = URL.createObjectURL(data);
    } catch {
      finish(true);
    }
  }
  return (
    <div className="sm-listen">
      <span>Compared with {pair.count} paid enquiries</span>
      {[pair.loss, pair.win].map((s, i) => (
        <button key={s.callId} onClick={() => void play(s)}>
          <Headphones size={15} />
          {playing === s.callId ? "Stop" : i ? "Paid" : "Unbooked"}
        </button>
      ))}
      {failed && <p role="alert">Couldn’t play that example.</p>}
    </div>
  );
}
function Details({
  c,
  close,
  children,
}: {
  c: Card;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const w = working(c);
  return (
    <dialog
      className="sm-detail"
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      aria-label={teamName(c.biz) + " details"}
    >
      <div>
        <div className="sm-row">
          <h2>
            {teamName(c.biz)} · {dateLabel(c)}
          </h2>
          <button aria-label="Close" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {c.priority.support && <p>{c.priority.support}</p>}
        {c.alerts.map((a, i) => (
          <p key={i}>
            <strong>{a.title}</strong> · {a.detail}
          </p>
        ))}
        {c.verifiedQueue && (
          <details>
            <summary>What came up on calls</summary>
            {c.coverage && (
              <p>
                Usable transcripts on {c.coverage.readable} of{" "}
                {c.coverage.total} full conversations.
              </p>
            )}
            {c.reasons?.length ? (
              c.reasons.map((r) => (
                <p key={r.label}>
                  <b>
                    {r.label} · {r.count} unbooked
                  </b>
                  <br />
                  {r.next}
                </p>
              ))
            ) : (
              <p>No clear objection pattern to report.</p>
            )}
            {!!c.process?.length && (
              <p>
                Process signals across distinct enquiries
                <br />
                {c.process
                  .map(
                    (s) =>
                      stages[s.stage] + " " + s.observed + "/" + s.reviewed,
                  )
                  .join(" · ")}
              </p>
            )}
            <p>
              A topic can come from either speaker. A missing phrase doesn’t
              prove the rep skipped a step.
            </p>
            {c.study ? (
              <p>
                <b>Paid vs unbooked</b>
                <br />
                {stages[c.study.stage]} appeared in {c.study.hit}/{c.study.paid}{" "}
                paid and {c.study.miss}/{c.study.lost} unbooked enquiries in a
                separate sample. The same pattern appeared earlier.
              </p>
            ) : (
              <p>No repeatable difference in two separate samples yet.</p>
            )}
            {c.quality && c.paid > 0 && (
              <p>
                Qualification evidence · {c.quality.checked} checked,{" "}
                {c.quality.unverified} unverified.
              </p>
            )}
          </details>
        )}
        {c.reps.length > 0 && (
          <>
            <h3>By rep</h3>
            <div className="sm-table">
              <div className="sm-grid">
                <span>Rep</span>
                <span>Paid</span>
                <span>Hold</span>
                <span>Conversion</span>
              </div>
              {c.reps.map((r) => (
                <details key={r.rep}>
                  <summary className="sm-grid">
                    <b>{r.rep}</b>
                    <span>{r.paid}</span>
                    <span>{holdRate(r)}</span>
                    <span>{conversion(r)}</span>
                  </summary>
                  <p>
                    Hold · {working(r).hold}
                    <br />
                    Conversion · {working(r).conversion}
                    <br />
                    Outbound answers · {r.reached} of {r.dials} dials
                  </p>
                  {c.verifiedQueue &&
                    (r.checkpoint ? (
                      <div className="sm-progress">
                        <p>
                          <b>
                            {r.checkpoint.skill} coached{" "}
                            {shortDate(r.checkpoint.since)}
                          </b>
                        </p>
                        <p>
                          Conversion before ·{" "}
                          {working(r.checkpoint.before).conversion}
                          <br />
                          Conversion after ·{" "}
                          {working(r.checkpoint.after).conversion}
                        </p>
                        {r.checkpoint.verified > 0 ? (
                          <p>
                            Applied on {r.checkpoint.applied} of{" "}
                            {r.checkpoint.verified} checked calls.
                          </p>
                        ) : (
                          <p>No confirmed follow-up checks yet.</p>
                        )}
                        {!!r.checkpoint.readable && (
                          <p>
                            Topic heard on {r.checkpoint.observed}/
                            {r.checkpoint.readable} later calls. This alone
                            can’t confirm the advice was followed.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p>No coaching recorded yet.</p>
                    ))}
                  {!!r.reasons?.length && (
                    <p>
                      {r.reasons[0].label} came up in {r.reasons[0].count}{" "}
                      unbooked enquiries.
                    </p>
                  )}
                  {r.trend.map((t) => (
                    <p key={t.days}>
                      {t.days} days · {t.paid} paid · {conversion(t)} conversion
                    </p>
                  ))}
                  {r.skills.length > 0 && (
                    <p>
                      Heard on speaker-verified calls
                      <br />
                      {r.skills
                        .map(
                          (s) =>
                            stages[s.stage] +
                            " " +
                            s.observed +
                            "/" +
                            s.reviewed,
                        )
                        .join(" · ")}
                    </p>
                  )}
                  {!!r.recoveries && (
                    <p>
                      Recovered · {r.recovered} of {r.recoveries}
                    </p>
                  )}
                </details>
              ))}
            </div>
          </>
        )}
        <h3>Incoming leads</h3>
        <p>
          {c.fromIncoming} booked out of {c.incoming} leads ·{" "}
          {pct(c.fromIncoming, c.incoming)}
          <br />
          Goal of 1 in 3 · Includes returning leads
        </p>
        {c.weeks?.some((w) => w.answers > 0 || w.paid > 0) && (
          <details>
            <summary>Last two full weeks</summary>
            {c.weeks.map((w) => (
              <p key={w.through}>
                Week ending {shortDate(w.through)} · {w.paid} paid ·{" "}
                {holdRate(w)} hold · {conversion(w)} conversion
              </p>
            ))}
          </details>
        )}
        <details>
          <summary>How the numbers work</summary>
          {!!c.show?.resolved && (
            <p>
              <b>Attendance</b> · {c.show.attended} of {c.show.resolved} with a
              confirmed outcome ({pct(c.show.attended, c.show.resolved)}). This
              is shared with the attendance team.
            </p>
          )}
          <p>
            Paid bookings count once by payment date. A conversion goes to one
            matched call on the call date. Repeat conversations count
            separately.
          </p>
          <p>
            <b>Hold</b> · {w.hold}
            <br />
            Full conversations ÷ human answers. Two minutes from pickup, or a
            verified win on a shorter call. Voicemails and calls after booking
            and payment are excluded.
          </p>
          <p>
            <b>Conversion</b> · {w.conversion}
            <br />
            Matched wins ÷ full conversations
          </p>
          <p>
            <b>New leads</b> · {c.fromFresh} of {c.fresh} booked (
            {pct(c.fromFresh, c.fresh)})<br />
            <b>Outbound answers</b> · {c.reached} of {c.dials} dials (
            {pct(c.reached, c.dials)})
          </p>
          {c.estimated > 0 && (
            <p>{c.estimated} answers used the fallback rule.</p>
          )}
          {c.warnings.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {!c.verifiedQueue && (
            <p>
              The saved audit has no call audio, qualification files or callback
              queue.
            </p>
          )}
        </details>
        {children}
      </div>
    </dialog>
  );
}
function RepNotes({
  r,
  c,
  audio,
}: {
  r: RepStats;
  c: Card;
  audio: Props["audio"];
}) {
  const note = r.review;
  if (!note)
    return <p role="status">Preparing the individual call comparison…</p>;
  return (
    <div className="sm-notes">
      <div>
        <strong>What’s working</strong>
        <p>{note.working}</p>
      </div>
      <div>
        <strong>What’s getting in the way</strong>
        <p>{note.gap}</p>
      </div>
      {note.next && (
        <div className="sm-next">
          <strong>Next call</strong>
          <p>{note.next}</p>
        </div>
      )}
      {note.match && (
        <Listen
          key={note.match.loss.callId}
          c={{ ...c, priority: { ...c.priority, match: note.match } }}
          audio={audio}
        />
      )}
      <details className="sm-evidence">
        <summary>See the evidence</summary>
        <p>
          Hold · {working(r).hold}
          <br />
          Conversion · {working(r).conversion}
        </p>
        <p>
          Bookings use the payment date. Conversion uses the matched call date.
        </p>
        <p>
          The transcript comparison covers {note.booked} booked and{" "}
          {note.unbooked} unbooked enquiries. Each lead counts once. It excludes
          shared leads and allows a week for late payments.
        </p>
        <p>
          {note.stage
            ? "The pattern appeared in both the earlier and later calls. A topic coming up doesn’t prove it caused the booking."
            : "No consistent difference in call topics has been confirmed yet."}
        </p>
        {r.checkpoint && (
          <p>
            {r.checkpoint.skill} · {r.checkpoint.applied} of{" "}
            {r.checkpoint.verified} checked calls applied the coaching.
          </p>
        )}
        {r.uncertain > 0 && (
          <p>
            {r.uncertain} screened calls used recorded duration because pickup
            time was missing.
          </p>
        )}
      </details>
    </div>
  );
}
function Business({
  c,
  repName,
  asOf,
  ask,
  audio,
  initial,
}: { c: Card; repName: string; asOf: number } & Pick<
  Props,
  "ask" | "audio" | "initial"
>) {
  const [open, show] = useState(false),
    [draft, edit] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [log, remember] = useState<Message[]>([]);
  const [hidden, hide] = useState(false);
  const r = repName ? c.reps.find((x) => x.rep === repName) : undefined;
  const name = teamName(c.biz),
    Icon = c.biz === "hair" ? Waves : Landmark;
  const last = log.at(-1),
    preview = !!initial;
  const feedback = log
    .slice()
    .reverse()
    .map((x) => interpret(c, x.text, x.at))
    .find((x) => x.scope === "pattern" && x.target);
  const topic = feedback?.target;
  const p = c.priority;
  const focus =
    topic && p.action && topic !== p.key && (preview || (last?.at ?? 0) > asOf)
      ? {
          ...p,
          headline: focusTitle[topic],
          action: practice[topic],
          match: undefined,
          support: "Based on your feedback.",
        }
      : p;
  const alerts = repName
    ? []
    : [...c.alerts].sort((a, b) => Number(b.serious) - Number(a.serious));
  const followups = c.recover.filter((row) => !repName || row.rep === repName);
  const missed = followups.filter(
    (row) => row.reason === "Missed callback",
  ).length;
  if (repName && !r)
    return (
      <article className={"sm-card sm-" + c.biz} aria-label={name}>
        <div className="sm-row">
          <h2>
            <span className="sm-icon">
              <Icon size={21} />
            </span>
            {name}
          </h2>
        </div>
        <p className="sm-muted">
          No activity recorded for {repName} in these dates.
        </p>
      </article>
    );
  const historical = c.through < sydneyTodayISO();
  async function send() {
    const text = draft.trim();
    if (busy || !text) return;
    wait(true);
    fail("");
    try {
      const at = Date.now(),
        m = interpret(c, text, at);
      const result = ask
        ? await ask(c, text, asOf, repName || undefined)
        : {
            text,
            at,
            focus: p.key,
            answer:
              answerLocal(
                { ...c, priority: focus },
                text,
                log,
                m,
                true,
                repName || undefined,
              ) ??
              "In this preview, ask about a rep, a rate or the focus. You can also tell me what I missed.",
          };
      remember((prev) => [...prev, result]);
      hide(false);
      edit("");
    } catch {
      fail("Couldn’t save your reply. Your text is still here.");
    } finally {
      wait(false);
    }
  }
  return (
    <article className={"sm-card sm-" + c.biz} aria-label={name}>
      <div className="sm-row">
        <h2>
          <span className="sm-icon">
            <Icon size={21} />
          </span>
          {name}
        </h2>
        {!repName && (
          <button
            className="sm-more"
            onClick={() => show(true)}
            aria-label={name + " details"}
          >
            Details <ChevronRight size={16} />
          </button>
        )}
      </div>
      {alerts.length > 0 && (
        <details className="sm-issue">
          <summary>
            {alerts[0].title}
            {alerts.length > 1 ? " + " + (alerts.length - 1) + " more" : ""}
          </summary>
          {alerts.map((a, i) => (
            <div key={i}>
              {i > 0 && <strong>{a.title}</strong>}
              <p>{a.detail}</p>
            </div>
          ))}
        </details>
      )}
      {r ? (
        <RepNotes r={r} c={c} audio={audio} />
      ) : (
        <div className="sm-focus">
          <strong>{focus.headline}</strong>
          <p>{focus.detail}</p>
          {focus.action && <p>{focus.action}</p>}
          {focus.match && (
            <Listen key={focus.match.loss.callId} c={c} audio={audio} />
          )}
        </div>
      )}
      {!!followups.length && (
        <details className="sm-issue sm-followups">
          <summary>
            {followups.length} {followups.length === 1 ? "lead" : "leads"}{" "}
            {historical ? "needed a follow-up" : "to follow up"}
            {missed
              ? " · " +
                missed +
                " missed " +
                (missed === 1 ? "callback" : "callbacks")
              : ""}
          </summary>
          {historical && (
            <p>
              As of {dateLabel({ from: c.through, through: c.through })}. Check
              the latest activity before calling.
            </p>
          )}
          {followups.map((r) => (
            <div className="sm-follow" key={r.caseId}>
              <strong>
                {r.name} · {r.rep}
              </strong>
              <p>
                {r.reason}
                {r.due && " · " + shortDate(r.due)}
              </p>
              <p>{r.action}</p>
            </div>
          ))}
        </details>
      )}
      {preview && (
        <div className="sm-chat" aria-live="polite">
          {last && !hidden && (
            <div className="sm-reply">
              <button onClick={() => hide(true)} aria-label="Hide reply">
                <X size={15} />
              </button>
              <small>{last.text}</small>
              <p>{last.answer}</p>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input
              maxLength={550}
              value={draft}
              onChange={(e) => edit(e.target.value)}
              aria-label={"Ask about " + name}
              placeholder={
                busy ? "Thinking…" : "Ask about " + (repName || name) + "…"
              }
              disabled={busy}
            />
            <button
              aria-label={"Send " + name + " reply"}
              disabled={!draft.trim() || busy}
            >
              <ArrowUp size={18} />
            </button>
          </form>
        </div>
      )}
      {open && (
        <Details c={{ ...c, priority: focus }} close={() => show(false)}>
          {log.length > 0 && (
            <details>
              <summary>Conversation</summary>
              {log.map((x) => (
                <p key={x.at}>
                  <b>{x.text}</b>
                  <br />
                  {x.answer}
                </p>
              ))}
            </details>
          )}
          {preview && <p>Replies stay in this preview until you close it.</p>}
        </Details>
      )}
    </article>
  );
}
function Summary({
  cards,
  repName,
}: {
  cards: Record<Team, Card>;
  repName: string;
}) {
  return (
    <div className="sm-summary">
      <table aria-label="Sales performance">
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col">Conversations</th>
            <th scope="col">Paid bookings</th>
            <th scope="col">Hold rate</th>
            <th scope="col">Conversion</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((b) => {
            const c = repName
              ? cards[b].reps.find((x) => x.rep === repName)
              : cards[b];
            if (!c)
              return (
                <tr key={b} className={"sm-" + b}>
                  <th scope="row">{teamName(b)}</th>
                  <td data-label="Conversations">0</td>
                  <td data-label="Paid bookings">0</td>
                  <td data-label="Hold rate">—</td>
                  <td data-label="Conversion">—</td>
                </tr>
              );
            return (
              <tr key={b} className={"sm-" + b}>
                <th scope="row">{teamName(b)}</th>
                <td data-label="Conversations">{c.held}</td>
                <td data-label="Paid bookings">{c.paid}</td>
                <td
                  data-label="Hold rate"
                  title={
                    c.held + " conversations from " + c.answers + " answers"
                  }
                >
                  {holdRate(c)}
                </td>
                <td
                  data-label="Conversion"
                  title={c.won + " converted from " + c.held + " conversations"}
                >
                  {conversion(c)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        Goals · {goal.hold}% hold · {goal.conversion}% conversion
        {!repName && " · 1 in 3 leads booked"}
      </p>
    </div>
  );
}
export function SalesManager({
  initial,
  load,
  recent,
  update,
  history,
  ask,
  audio,
  embedded,
  pageTitle,
  dates,
  reviews,
}: Props) {
  const [repName, selectRep] = useState("");
  const [choice, choose] = useState<Choice>("Last 90 days"),
    [data, set] = useState(initial ?? recent);
  const today = sydneyTodayISO(new Date(data?.asOf ?? Date.now()));
  const [custom, setCustom] = useState<Span>(() =>
    selectedDates("Last 7 days", today),
  );
  const [editing, editDates] = useState(false);
  const [draft, edit] = useState(custom);
  const span = selectedDates(choice, today, custom);
  const days = lengthInDays(span);
  const current =
    data && span.through === today && data.reports.hair[days]
      ? data
      : undefined;
  const preset = spanKey(span);
  const ready =
    data?.calendar?.hair[preset] && data.calendar.legal[preset]
      ? data.calendar
      : undefined;
  const [chosen, save] = useState<{
    key: string;
    hair: Card;
    legal: Card;
    asOf: number;
  }>();
  const [dateError, setDateError] = useState("");
  const stamp = data?.asOf;
  const id = stamp + ":" + span.from + ":" + span.through;
  const { from, through } = span;
  const [attempt, again] = useState(0);
  const request = useRef(dates);
  request.current = dates;
  useEffect(() => {
    if (!stamp || current || ready || !request.current) return;
    let live = true;
    setDateError("");
    request
      .current({ from, through })
      .then((result) => {
        if (live) save({ ...result, key: id });
      })
      .catch(() => {
        if (live) setDateError(id);
      });
    return () => {
      live = false;
    };
  }, [id, stamp, current, ready, from, through, attempt]);
  const cards = current
    ? {
        hair: current.reports.hair[days],
        legal: current.reports.legal[days],
        asOf: current.asOf,
      }
    : ready && data
      ? {
          hair: ready.hair[preset],
          legal: ready.legal[preset],
          asOf: data.asOf,
        }
      : chosen?.key === id
        ? chosen
        : undefined;
  useEffect(() => {
    if (!pageTitle || !current?.notices || days !== 90) return;
    const viewed = () => {
      if (!document.hidden)
        markSeen({ asOf: current.asOf, keys: current.notices! });
    };
    viewed();
    document.addEventListener("visibilitychange", viewed);
    return () => document.removeEventListener("visibilitychange", viewed);
  }, [pageTitle, current, days]);
  const repNames = Array.from(
    new Set(
      [
        ...teams.flatMap((b) =>
          [
            ...(cards?.[b].reps ?? []),
            ...(data?.reports[b][90].reps ?? []),
          ].map((r) => r.rep),
        ),
        repName,
      ].filter(Boolean),
    ),
  ).sort();
  const [checking, updating] = useState(false);
  const [error, fail] = useState(false),
    [reload, retry] = useState(0);
  useEffect(() => {
    if (!load) return;
    let live = true,
      pending = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const read = async (canRetry = true) => {
      if (pending) return;
      pending = true;
      try {
        const result = await load();
        if (!live) return;
        set(result);
        fail(false);
        if (
          update &&
          (!result.calendar ||
            !result.hasRepReviews ||
            Date.now() - result.asOf >= refreshAge)
        ) {
          updating(true);
          const updated = await update(result);
          if (live) set(updated);
        }
      } catch {
        if (live) {
          set(undefined);
          if (canRetry) {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              if (live) void read(false);
            }, 1200);
          } else fail(true);
        }
      } finally {
        if (live) updating(false);
        pending = false;
      }
    };
    void read();
    const foreground = () => {
      if (document.visibilityState === "visible") void read();
    };
    const id = setInterval(foreground, 60000);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      live = false;
      clearTimeout(retryTimer);
      clearInterval(id);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [load, update, reload]);

  return (
    <>
      <section
        className={embedded ? "smgr sm-embedded" : "smgr"}
        aria-label="Private Sales Manager"
      >
        <div className="sm-wrap">
          <div className="sm-header">
            <div>
              <div className="sm-private">
                <LockKeyhole size={13} />
                {initial ? "Private preview" : "Peter only"}
              </div>
              {embedded && !pageTitle ? (
                <h2 className="sm-title">Sales Manager</h2>
              ) : (
                <h1 className="sm-title">Sales Manager</h1>
              )}
            </div>
            <div className="sm-period">
              {repNames.length > 0 && (
                <select
                  aria-label="Sales Manager rep"
                  value={repName}
                  onChange={(e) => selectRep(e.target.value)}
                >
                  <option value="">All reps</option>
                  {repNames.map((rep) => (
                    <option key={rep} value={rep}>
                      {rep}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Sydney date range"
                value={editing ? "Custom dates" : choice}
                onChange={(e) => {
                  const next = e.target.value as Choice;
                  editDates(next === "Custom dates");
                  if (next !== "Custom dates") choose(next);
                  else edit(span);
                }}
              >
                {(dates
                  ? choices
                  : windows.map((n) => "Last " + n + " days")
                ).map((label) => (
                  <option key={label}>{label}</option>
                ))}
              </select>
              {choice === "Custom dates" && !editing && (
                <button
                  onClick={() => {
                    edit(span);
                    editDates(true);
                  }}
                >
                  Edit dates
                </button>
              )}
            </div>
          </div>
          {editing && (
            <form
              className="sm-custom"
              onSubmit={(e) => {
                e.preventDefault();
                if (validSpan(draft, today)) {
                  setCustom(draft);
                  choose("Custom dates");
                  editDates(false);
                }
              }}
            >
              <label>
                From
                <input
                  required
                  type="date"
                  max={today}
                  value={draft.from}
                  onChange={(e) => edit({ ...draft, from: e.target.value })}
                />
              </label>
              <label>
                To
                <input
                  required
                  type="date"
                  min={draft.from}
                  max={today}
                  value={draft.through}
                  onChange={(e) => edit({ ...draft, through: e.target.value })}
                />
              </label>
              <button disabled={!validSpan(draft, today)}>Apply</button>
              <button type="button" onClick={() => editDates(false)}>
                Cancel
              </button>
              {!validSpan(draft, today) && (
                <span>Choose up to 366 days ending today or earlier.</span>
              )}
            </form>
          )}
          {data && (
            <p className="sm-date">
              {dateLabel(span)}
              {checking
                ? " · Updating…"
                : !initial && Date.now() - data.asOf >= refreshAge
                  ? " · Last updated " +
                    new Date(data.asOf).toLocaleString("en-AU", {
                      day: "numeric",
                      month: "short",
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: "Australia/Sydney",
                    })
                  : null}
            </p>
          )}
          {error ? (
            <p role="alert">
              {data
                ? "Showing the last saved numbers."
                : "Couldn’t load the private report."}{" "}
              <button
                onClick={() => {
                  fail(false);
                  retry((n) => n + 1);
                }}
              >
                Try again
              </button>
            </p>
          ) : (
            !data && <p role="status">Checking bookings and calls…</p>
          )}
          {data &&
            !cards &&
            (dateError === id ? (
              <p role="alert">
                Couldn’t verify these dates.{" "}
                <button onClick={() => again((n) => n + 1)}>Try again</button>
              </p>
            ) : (
              <p role="status">Checking calls and bookings for these dates…</p>
            ))}
          {data && cards && (
            <>
              {ask && !initial && (
                <ManagerChat
                  key={preset + repName}
                  cards={cards}
                  repName={repName}
                  ask={ask}
                  audio={audio}
                />
              )}
              <Summary cards={cards} repName={repName} />
              <h3 className="sm-subtitle">
                {repName ? repName + "’s calls" : "What needs attention"}
              </h3>
              <div className="sm-pair">
                {teams.map((b) => (
                  <Business
                    key={b + ":" + repName + (repName ? preset : "")}
                    repName={repName}
                    c={cards[b]}
                    asOf={cards.asOf}
                    initial={initial}
                    ask={ask}
                    audio={audio}
                  />
                ))}
              </div>
              {initial && (
                <div className="sm-foot">
                  Saved data · Replies stay in this tab
                </div>
              )}
            </>
          )}
          {history && (
            <button className="sm-history" onClick={history}>
              <Headphones size={15} /> Call history
            </button>
          )}
        </div>
      </section>
      {reviews && (
        <div key={span.from + span.through + repName}>
          {reviews(span, repName)}
        </div>
      )}
    </>
  );
}
