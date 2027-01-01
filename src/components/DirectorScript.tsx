import { goal } from "@/lib/sales-manager/model";
import { useState } from "react";
import { Copy, Check, Play, ChevronDown, ChevronRight } from "lucide-react";
import { passage, type Script } from "@/lib/sales-director/script";
import {
  coachingDays,
  pausePlan,
  clock,
  steps,
  keys,
  buckets,
  type Example,
} from "@/lib/sales-director/daily";
import { scenario } from "@/lib/sales-director/recovery";
import type { Entry } from "@/lib/sales-director/summary";
const sampleDate = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
function FundingNote() {
  const base =
    "https://www.ato.gov.au/individuals-and-families/super-for-individuals-and-families/super/withdrawing-and-using-your-super/early-access-to-super/access-on-compassionate-grounds/";
  return (
    <details className="sd-audit">
      <summary>Could super apply?</summary>
      <p>
        A declined plan or citizenship alone doesn’t qualify someone. Current
        temporary residents are excluded. The ATO considers Australian citizens,
        permanent residents and New Zealand citizens, with rules for former
        residents. Don’t infer immigration status from the call.
      </p>
      <p>
        A cosmetic goal alone doesn’t qualify. Treatment must be needed for a
        life-threatening condition, acute or chronic pain or an acute or chronic
        mental illness, and not readily available publicly.
      </p>
      <p>
        The ATO requires evidence the applicant cannot otherwise pay, an
        outstanding eligible expense, two reports including one from a relevant
        specialist, and a quote or invoice. Borrowed amounts have extra rules.
      </p>
      <p>
        The ATO charges no application processing fee. A registered tax agent
        may charge separately for help. Verify any quoted fee and who charges
        it. Refer eligibility questions to the ATO and the caller’s doctor.
      </p>
      <a
        href={
          base + "eligibility-conditions-for-compassionate-release-of-super"
        }
        target="_blank"
        rel="noreferrer"
      >
        ATO eligibility
      </a>{" "}
      ·{" "}
      <a
        href={
          base +
          "eligible-expenses-for-compassionate-release-of-super/medical-treatment"
        }
        target="_blank"
        rel="noreferrer"
      >
        Medical requirements
      </a>
    </details>
  );
}
function TargetPlan({
  gap,
  questions,
  interrupted,
  paid,
  reality,
}: {
  paid: number;
  reality: string;
  gap: number;
  questions: number;
  interrupted: number;
}) {
  const max = Math.min(questions, gap);
  const [choice, choose] = useState<number>();
  const best = scenario(gap, questions, interrupted, max);
  const s = scenario(
    gap,
    questions,
    interrupted,
    choice ??
      (best.short
        ? max
        : Math.round((gap * questions) / Math.max(1, questions + interrupted))),
  );
  if (!questions && !interrupted)
    return (
      <div className="sd-target">
        No confirmed questions or interruptions to model. Check the recorded
        outcomes below.
      </div>
    );
  if (!questions || !interrupted || best.short)
    return (
      <div className="sd-target">
        {best.short
          ? "Even if all " +
            (questions + interrupted) +
            " with questions or interruptions paid, the gap would still be " +
            best.short +
            ". Review lead fit and the other outcomes."
          : interrupted
            ? "Reaching the target from interruptions alone would take " +
              gap +
              " of " +
              interrupted +
              " paid bookings."
            : "Reaching the target from the group with questions would take " +
              gap +
              " of " +
              questions +
              " paid bookings."}
      </div>
    );
  return (
    <div className="sd-target">
      <div>
        <strong>What it would have taken</strong>
        <small>
          {reality ||
            (best.need
              ? "If all " +
                questions +
                " with questions paid, you’d still need " +
                best.need +
                " from interruptions."
              : "Try a mix of paid bookings across both groups. Coaching scenario only.")}
        </small>
      </div>
      <div className="sd-equation">
        {paid > 0 && (
          <>
            <div>
              <strong>{paid}</strong>
              <span>paid</span>
            </div>
            <b>+</b>
          </>
        )}
        <label>
          <select
            aria-label="Hypothetical paid bookings from people with questions"
            value={s.wins}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {Array.from({ length: max + 1 }, (_, i) => (
              <option key={i} value={i}>
                {i} of {questions}
              </option>
            ))}
          </select>
          <span>with questions</span>
        </label>
        <b>+</b>
        <div aria-live="polite">
          <strong>
            {s.fromInterruptions} of {interrupted}
          </strong>
          <span>interrupted</span>
        </div>
        <b>=</b>
        <div aria-live="polite">
          <strong>{paid + s.wins + s.fromInterruptions} paid</strong>
          <span>
            {s.short
              ? s.short + " still short"
              : paid
                ? "incl. " + paid + " actual"
                : "target met"}
          </span>
        </div>
      </div>
    </div>
  );
}
export function DailyCoach({
  details = false,
  showCalls,
  calls,
  open,
  player,
}: {
  details?: boolean;
  showCalls?: () => void;
  calls: Entry[];
  open: (id: string) => void;
  player: (example: Example) => React.ReactNode;
}) {
  const days = coachingDays(calls);
  const [which, pick] = useState("");
  const [selected, set] = useState("");
  const [copied, copy] = useState("");
  const [draft, showDraft] = useState(false);
  const day = days.find((d) => d.label === which) ?? days[0];
  if (!day) return null;
  const { message, peer, scores, nQuestions, pauses, remaining } = day;
  const inspect = (c: Entry) => (
    <button className="sd-evidence" key={c.id} onClick={() => open(c.id)}>
      <b>{clock.format(c.at)}</b>
      <span>{c.script?.read?.decision ?? "Open call"}</span>
    </button>
  );
  const sorted = [...day.groups].sort(
    (a, b) => b.people.length - a.people.length,
  );
  const unsold = day.people.length - day.paid.length - day.other;
  const switcher = days.length > 1 && (
    <select
      aria-label="Coaching day and rep"
      value={day.label}
      onChange={(e) => {
        pick(e.target.value);
        set("");
        showDraft(false);
      }}
    >
      {days.map((d) => (
        <option key={d.label}>{d.label}</option>
      ))}
    </select>
  );
  const recovered = day.recovered.map(({ c, win }) => (
    <button
      key={c.id}
      className="sd-pause sd-recovered"
      onClick={() => open(c.id)}
    >
      <span className="sd-pause-top">
        <strong>{win.title}</strong>
        <span>{clock.format(c.at)}</span>
        <ChevronRight size={15} />
      </span>
      <small>
        {win.returned
          ? "Called back " + sampleDate.format(win.returned.at) + " · "
          : ""}
        Paid {sampleDate.format(win.paidAt)}
      </small>
    </button>
  ));
  const reason = (g: (typeof day.groups)[number]) => {
    const active = selected === day.label + g.id;
    return (
      <div className="sd-reason" key={g.id}>
        <button
          aria-label={g.people.length + " " + g.label}
          aria-expanded={active}
          onClick={() => set(active ? "" : day.label + g.id)}
        >
          <b>{g.people.length}</b>
          <span>{g.label}</span>
          <ChevronDown size={15} />
        </button>
        {active && (
          <div className="sd-drill">
            {g.id === "timing" ? (
              <>
                {pauses.map(({ c, plan }) => (
                  <button
                    type="button"
                    className="sd-pause"
                    key={c.id}
                    onClick={() => open(c.id)}
                  >
                    <span className="sd-pause-top">
                      <strong>{plan.title}</strong>
                      <span>{clock.format(c.at)}</span>
                      <ChevronRight size={15} />
                    </span>
                    <span>{plan.move}</span>
                    <small>{plan.status}</small>
                  </button>
                ))}
                {recovered.length > 0 && (
                  <>
                    <small>Already paid · Excluded above</small>
                    {recovered}
                  </>
                )}
              </>
            ) : (
              <>
                {g.people.map((person) => (
                  <div className="sd-person" key={person.lead}>
                    <b>{person.name}</b> · {person.label}
                    {day.group
                      .filter((c) => c.lead === person.lead)
                      .map(inspect)}
                  </div>
                ))}
                {g.id === "funding" && <FundingNote />}
              </>
            )}
          </div>
        )}
      </div>
    );
  };
  if (!details)
    return (
      <section className="sd-daily sd-summary" aria-label="Daily coaching">
        {switcher && <div className="sd-choose">Daily review {switcher}</div>}
        <div className="sd-summary-grid" key={day.label}>
          <div className="sd-panel sd-plan">
            <div className="sd-block-title">
              <h2>
                {unsold ? unsold + " without a sale" : "No unpaid enquiries"}
              </h2>
              {showCalls && (
                <button onClick={showCalls}>
                  View calls <ChevronRight size={14} />
                </button>
              )}
            </div>
            {sorted.map(reason)}
            {!pauses.length && recovered}
            {!sorted.length && !recovered.length && (
              <p>All {day.people.length} booked and paid.</p>
            )}
          </div>
          <div className="sd-summary-side">
            <div className="sd-panel sd-focus">
              <div className="sd-kicker">
                Coach {day.rep}
                {day.decision && " · " + day.topic}
              </div>
              <h2>{day.decision ? day.insight : day.topic}</h2>
              {day.exchange && (
                <div className="sd-turns" aria-label="From the transcript">
                  <b>
                    Caller <small>{stamp(day.exchange.from)}</small>
                  </b>
                  <span>“{day.exchange.caller}”</span>
                  <b>
                    {day.rep} <small>{stamp(day.exchange.to)}</small>
                  </b>
                  <span>“{day.exchange.reply}”</span>
                </div>
              )}
              {!day.decision && <p>{day.insight}</p>}
              {day.question && (
                <blockquote>
                  <span>{day.exchange ? "Try instead" : "Try this"}</span> “
                  {day.question}”
                </blockquote>
              )}
              {day.decision && (
                <p className="sd-stated">
                  <b>Outcome</b> {day.decision}
                </p>
              )}
              <div className="sd-actions">
                {day.example && (
                  <button
                    className="sd-main-action"
                    onClick={() => open(day.example!.id)}
                  >
                    <Play size={14} />
                    Review {clock.format(day.example.at)}
                  </button>
                )}
                <button
                  className="sd-note-action"
                  aria-expanded={draft}
                  onClick={() => showDraft(!draft)}
                >
                  Coaching note <ChevronDown size={14} />
                </button>
              </div>
              {draft && (
                <div className="sd-message">
                  {message.split("\n\n").map((part, i) =>
                    part.startsWith("• ") ? (
                      <ul key={i}>
                        {part.split("\n").map((line, j) => (
                          <li key={j}>{line.replace(/^• /, "")}</li>
                        ))}
                      </ul>
                    ) : (
                      <p key={i}>{part}</p>
                    ),
                  )}
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(message);
                        copy(message);
                      } catch {
                        copy("error");
                      }
                    }}
                  >
                    {copied === message ? (
                      <>
                        <Check size={14} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        Copy note
                      </>
                    )}
                  </button>
                  {copied === "error" && (
                    <small>Select the text to copy it.</small>
                  )}
                </div>
              )}
            </div>
            {day.priority && (
              <button
                className="sd-panel sd-next"
                onClick={() => open(day.priority!.c.id)}
              >
                <span>
                  <strong>
                    {day.priority.plan.rank === 0
                      ? "Check the deposit follow-up"
                      : day.priority.plan.title}
                  </strong>
                  <small>{day.priority.plan.status}</small>
                </span>
                <ChevronRight size={17} />
              </button>
            )}
          </div>
        </div>
      </section>
    );
  return (
    <section
      className="sd-panel sd-daily sd-depth"
      aria-label="Coaching details"
    >
      <div className="sd-daily-heading">
        <h2>
          {remaining
            ? remaining +
              " more paid " +
              (remaining === 1 ? "booking" : "bookings") +
              " to reach " +
              goal.conversion +
              "%"
            : goal.conversion + "% target reached"}
        </h2>
        {switcher || <span>{day.label}</span>}
        <span className="sd-formula">
          {day.people.length} × {goal.conversion}% → {day.goal} needed ·{" "}
          {day.paid.length} paid
          {day.other ? " · " + day.other + " paid elsewhere" : ""}
        </span>
      </div>
      {remaining > 0 && (
        <TargetPlan
          key={day.label}
          gap={remaining}
          paid={day.paid.length}
          reality={day.reality}
          questions={nQuestions}
          interrupted={pauses.length}
        />
      )}
      {recovered.length > 0 && (
        <div className="sd-plan">
          <h3>Recovered after an interruption</h3>
          {recovered}
        </div>
      )}
      <div className="sd-proof">
        <small>
          {day.reviewed}/{day.total} unsold calls reviewed · {day.scored.length}
          /{day.people.length - day.paid.length - day.other} unsold enquiries
          checked against the script
        </small>
        {day.scored.length > 0 && (
          <details key={day.label} className="sd-audit">
            <summary>Check the script</summary>
            <p>
              One count per unsold enquiry. Reconnected calls are combined. Only
              assessable steps count. Select a step to check the calls.
              {day.wording > 0 &&
                " " +
                  day.wording +
                  " older or incomplete reviews use wording matches. Check the exchange before judging a missed step."}
            </p>
            {scores.map((s) => (
              <details key={s.name}>
                <summary>
                  {s.name}{" "}
                  <b>
                    {s.total
                      ? s.done.length +
                        " / " +
                        s.total +
                        (day.wording ? " matched" : " heard")
                      : "Not assessed"}
                  </b>
                </summary>
                {s.missed.length > 0 && (
                  <>
                    <small>
                      {day.wording
                        ? "No wording match"
                        : "Not heard in the available transcript"}
                    </small>
                    {s.missed.map(inspect)}
                  </>
                )}
                {s.done.length > 0 && (
                  <>
                    <small>Heard</small>
                    {s.done.map(inspect)}
                  </>
                )}
              </details>
            ))}
          </details>
        )}
        {peer && (
          <details key={peer.id} className="sd-audit">
            <summary>
              {peer.rep} · Paid booking · {sampleDate.format(peer.at)}
            </summary>
            <p>“{peer.words}”</p>
            <small>
              Speaker inferred from a mixed transcript. Booking and deposit
              confirmed. Use the question as a practice example.
            </small>
            {player(peer)}
          </details>
        )}
      </div>
    </section>
  );
}
const stamp = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
export function CallScript({
  script,
  rep,
  seek,
  recorded,
  entry,
}: {
  entry?: Entry;
  script: Script;
  rep: string;
  seek: (s: number) => void;
  recorded: boolean;
}) {
  const [full, expand] = useState(false);
  const { read, lines } = script;
  const p = read?.practice;
  const won = entry?.recovered;
  const plan = entry && !won ? pausePlan(entry) : undefined;
  const superLine = lines.findIndex((l) =>
    /\bsuper(?:annuation)?\b/i.test(l.text),
  );
  const feeLine =
    superLine < 0
      ? -1
      : lines.findIndex(
          (l, i) =>
            i >= superLine &&
            i <= superLine + 15 &&
            /fee to apply|application fee|fee for (?:the )?application|charge.{0,22}apply/i.test(
              l.text,
            ),
        );
  const [at, change] = useState<number>();
  const earlier = p && p.early - 1;
  const anchor =
    at ?? (plan || won ? read?.anchor : earlier) ?? read?.anchor ?? 0;
  const decision = anchor === read?.anchor;
  const point = (n: number) => {
    change(n);
    expand(false);
  };
  const { from, to } = passage(lines, anchor);
  const shown = full ? lines : lines.slice(from, to);
  const timed = lines.slice(from, to).find((l) => l.at !== null);
  const pending = ["queued", "running"].includes(script.state);
  const uncertain = shown.some((l) => l.source === "inferred");
  return (
    <div className="sd-script">
      <div className="sd-conclusion">
        {p?.wording && (
          <small className="sd-source">
            Wording check · Verify the exchange
          </small>
        )}
        <h2>
          {read?.decision ??
            (pending ? "Review in progress" : "Reason unconfirmed")}
        </h2>
        {won ? (
          <div className="sd-return">
            <h3>Booked and paid {sampleDate.format(won.paidAt)}</h3>
            {won.returned && (
              <p>
                Return call {sampleDate.format(won.returned.at)}. Review how{" "}
                {rep} resumed the conversation.
              </p>
            )}
          </div>
        ) : plan ? (
          <p>
            <b>At the interruption</b>
            {plan.move}
          </p>
        ) : p ? (
          <p>
            <b>{p.stage}</b> {p.observation}
          </p>
        ) : read ? (
          <p>
            <b>Coach’s read</b> {read.why}
          </p>
        ) : (
          <p>
            {pending
              ? "You can check the available conversation below."
              : "There isn’t enough verified evidence for a diagnosis."}
          </p>
        )}
      </div>
      {plan && (
        <div className="sd-return">
          <h3>What happened next</h3>
          <p>{entry?.followThrough?.outcome ?? entry?.label}</p>
          {entry?.followThrough?.evidence && (
            <small>{entry.followThrough.evidence}</small>
          )}
          <p>
            <b>Now</b> {plan.next}
          </p>
        </div>
      )}
      {feeLine >= 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
          <strong>Check the super fee</strong>
          <p>
            The ATO processes applications free. Check who quoted the fee and
            what it covers before coaching the rep.
          </p>
          <button
            className="font-semibold underline"
            onClick={() => point(feeLine)}
          >
            See the fee exchange
          </button>
        </div>
      )}
      {p && read && (
        <>
          <div className="sd-pivot">
            <button
              aria-pressed={!full && anchor === p.early - 1}
              onClick={() => point(p.early - 1)}
            >
              Coaching moment
            </button>
            <button
              aria-pressed={!full && decision}
              onClick={() => point(read.anchor)}
            >
              Decision
            </button>
            <button aria-pressed={full} onClick={() => expand(!full)}>
              Full transcript
            </button>
          </div>
          <details className="sd-audit">
            <summary>Script check · {buckets[p.bucket]}</summary>
            {keys.map((k) => (
              <button
                className="sd-step"
                key={k}
                disabled={p.marks[k] <= 0}
                onClick={() => point(p.marks[k] - 1)}
              >
                <span>{steps[k]}</span>
                <b>
                  {p.marks[k] > 0
                    ? "See words ›"
                    : p.marks[k] === 0
                      ? p.wording
                        ? "No match"
                        : "Not heard"
                      : "Not assessed"}
                </b>
              </button>
            ))}
            <small>
              Checks use the available transcript. An unassessed step may have
              been irrelevant, unclear or cut short.
            </small>
          </details>
        </>
      )}
      {lines.length > 0 ? (
        <div>
          <div className="sd-dialogue-head">
            <h3>
              {anchor === feeLine && !full
                ? "Super fee"
                : full
                  ? "Full transcript"
                  : p
                    ? decision
                      ? "The decision"
                      : anchor === earlier
                        ? "What happened"
                        : steps[
                            keys.find((k) => p.marks[k] === anchor + 1) ??
                              "intro"
                          ]
                    : read
                      ? "The exchange"
                      : "Transcript"}
            </h3>
            {!full && timed && recorded && (
              <button onClick={() => seek(Math.max(0, timed.at! - 3))}>
                <Play size={13} /> Play exchange
              </button>
            )}
          </div>
          <div className="sd-dialogue" key={full ? "full" : anchor}>
            {shown.map((l, i) => {
              const index = full ? i : i + from;
              const name =
                l.who === "rep"
                  ? rep
                  : l.who === "caller"
                    ? "Caller"
                    : "Unclear";
              return (
                <div
                  key={index}
                  data-role={l.who}
                  data-anchor={anchor === index}
                >
                  <div>
                    <b>
                      {name}
                      {l.source === "inferred" ? "*" : ""}
                    </b>
                    {l.at !== null && recorded && (
                      <button
                        aria-label={"Play from " + stamp(l.at)}
                        onClick={() => seek(Math.max(0, l.at! - 1))}
                      >
                        {stamp(l.at)}
                      </button>
                    )}
                  </div>
                  <p>{l.text}</p>
                </div>
              );
            })}
          </div>
          <div className="sd-source">
            Auto-transcribed{script.dual ? " · Separate audio channels" : ""}
            {uncertain ? " · * Speaker inferred" : ""}
            {shown.some((l) => l.text.includes("[private]"))
              ? " · Private details hidden"
              : ""}
          </div>
          {!p && (from > 0 || to < lines.length) && (
            <button
              className="sd-expand"
              aria-expanded={full}
              onClick={() => expand(!full)}
            >
              {full ? "Back to the exchange" : "Full transcript"}
            </button>
          )}
        </div>
      ) : (
        <p>No transcript available for this call.</p>
      )}
      {!won && read && (!p || anchor === earlier || decision) && (
        <div className="sd-practise">
          <h3>
            {plan && decision
              ? "What to say at the interruption"
              : p && !decision
                ? "What to practise"
                : "Next call"}
          </h3>
          {(!p || decision) && !plan && (
            <p>
              {p ? read.why + " " : ""}
              {read.next}
            </p>
          )}
          <blockquote>
            “
            {plan && decision
              ? plan.say
              : p && !decision
                ? p.question
                : read.say}
            ”
          </blockquote>
        </div>
      )}
      {(superLine >= 0 ||
        p?.bucket === "funding" ||
        p?.bucket === "price" ||
        read?.focus === "Payment options") && <FundingNote />}
    </div>
  );
}
