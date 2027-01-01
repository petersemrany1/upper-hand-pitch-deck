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
  holdRate,
  pct,
  shortDate,
  stages,
  teams,
  teamName,
  windows,
  type Board,
  type Card,
  type Days,
  type Message,
  type Sound,
  type Team,
} from "../lib/sales-manager/model";
import {
  answerLocal,
  interpret,
  working,
} from "../lib/sales-manager/conversation";
import { practice } from "../lib/sales-manager/practice";
import "./sales-manager.css";

type Props = {
  embedded?: boolean;
  initial?: Board;
  load?: () => Promise<Board>;
  history?: () => void;
  ask?: (card: Card, text: string, asOf: number) => Promise<Message>;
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
            {teamName(c.biz)} · {c.days} days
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
        {c.verifiedQueue && (
          <details>
            <summary>Recoverable sales ({c.recover.length})</summary>
            {c.recover.length === 0 ? (
              <p>No supported follow-ups for these dates.</p>
            ) : (
              c.recover.map((r) => (
                <div key={r.caseId} className="sm-follow">
                  <b>
                    {r.name} · {r.rep}
                  </b>
                  <p>
                    {r.reason} {r.due && " · " + shortDate(r.due)}
                  </p>
                  <p>{r.action}</p>
                </div>
              ))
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
                <span>Conversion</span>
                <span>Hold</span>
              </div>
              {c.reps.map((r) => (
                <details key={r.rep}>
                  <summary className="sm-grid">
                    <b>{r.rep}</b>
                    <span>{r.paid}</span>
                    <span>{conversion(r)}</span>
                    <span>{holdRate(r)}</span>
                  </summary>
                  <p>
                    Conversion · {working(r).conversion}
                    <br />
                    Hold · {working(r).hold}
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
                {conversion(w)} conversion · {holdRate(w)} hold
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
            <b>Conversion</b> · {w.conversion}
            <br />
            Matched wins ÷ full conversations
          </p>
          <p>
            <b>Hold</b> · {w.hold}
            <br />
            Full conversations ÷ human answers. Two minutes from pickup, or a
            verified win on a shorter call. Voicemails and calls after booking
            and payment are excluded.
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
function Business({
  c,
  asOf,
  ask,
  audio,
  initial,
}: { c: Card; asOf: number } & Pick<Props, "ask" | "audio" | "initial">) {
  const [open, show] = useState(false),
    [draft, edit] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [log, remember] = useState<Message[]>([]);
  const [hidden, hide] = useState(false);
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
          headline: "Check " + stages[topic].toLowerCase(),
          action: practice[topic],
          match: undefined,
          support: "Based on your feedback.",
        }
      : p;
  const alert = c.alerts.find((a) => a.serious) ?? c.alerts[0];
  async function send() {
    const text = draft.trim();
    if (busy || !text) return;
    wait(true);
    fail("");
    try {
      const at = Date.now(),
        m = interpret(c, text, at);
      const result = ask
        ? await ask(c, text, asOf)
        : {
            text,
            at,
            focus: p.key,
            answer:
              answerLocal({ ...c, priority: focus }, text, log, m, true) ??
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
        <button
          className="sm-more"
          onClick={() => show(true)}
          aria-label={name + " details"}
        >
          Details <ChevronRight size={16} />
        </button>
      </div>
      {alert && (
        <button className="sm-alert" onClick={() => show(true)}>
          {alert.title} <ChevronRight size={16} />
        </button>
      )}
      <div className="sm-metrics">
        {[
          ["Paid bookings", c.paid],
          ["Conversion", conversion(c)],
          ["Hold", holdRate(c)],
        ].map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <b className={String(value).includes("–") ? "sm-range" : ""}>
              {value}
            </b>
          </div>
        ))}
      </div>
      <div className="sm-focus">
        <strong>{focus.headline}</strong>
        <p>{focus.detail}</p>
        {focus.action && <p>{focus.action}</p>}
        {focus.match && (
          <Listen key={focus.match.loss.callId} c={c} audio={audio} />
        )}
      </div>
      {!!c.recover.length && (
        <button className="sm-more" onClick={() => show(true)}>
          Recoverable sales ({c.recover.length}) <ChevronRight size={15} />
        </button>
      )}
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
              busy ? "Thinking…" : "Ask about " + name + " or correct me…"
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
export function SalesManager({
  initial,
  load,
  history,
  ask,
  audio,
  embedded,
}: Props) {
  const [days, choose] = useState<Days>(initial ? 90 : 30),
    [data, set] = useState(initial);
  const [error, fail] = useState(false),
    [reload, retry] = useState(0);
  useEffect(() => {
    if (!load) return;
    let live = true,
      pending = false;
    const read = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await load();
        if (live) {
          set(result);
          fail(false);
        }
      } catch {
        if (live) {
          set(undefined);
          fail(true);
        }
      } finally {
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
      clearInterval(id);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [load, reload]);
  const period = data?.reports.hair[days];
  return (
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
            {embedded ? (
              <h2 className="sm-title">Sales Manager</h2>
            ) : (
              <h1>Sales Manager</h1>
            )}
          </div>
          <div className="sm-period">
            <div role="group" aria-label="Period">
              {windows.map((n) => (
                <button
                  key={n}
                  aria-pressed={n === days}
                  onClick={() => choose(n)}
                >
                  {n} days
                </button>
              ))}
            </div>
          </div>
        </div>
        {period && (
          <p className="sm-date">
            {shortDate(period.from)} – {shortDate(period.through)}{" "}
            {period.through.slice(0, 4)}
            {!initial &&
              data &&
              " · Updated " +
                new Date(data.asOf).toLocaleString("en-AU", {
                  timeZone: "Australia/Sydney",
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })}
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
        {data && (
          <>
            <div className="sm-pair">
              {teams.map((b) => (
                <Business
                  key={b}
                  c={data.reports[b][days]}
                  asOf={data.asOf}
                  initial={initial}
                  ask={ask}
                  audio={audio}
                />
              ))}
            </div>
            <div className="sm-foot">
              <span>
                Targets · {goal.conversion}% conversion · {goal.hold}% hold · 1
                in 3 leads booked
              </span>
              {initial && <span>Saved data · Replies stay in this tab</span>}
            </div>
          </>
        )}
        {history && (
          <button className="sm-history" onClick={history}>
            <Headphones size={15} /> Call history
          </button>
        )}
      </div>
    </section>
  );
}
