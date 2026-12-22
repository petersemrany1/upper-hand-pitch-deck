import { useState } from "react";
import { Copy, Check, Play } from "lucide-react";
import { passage, type Script } from "@/lib/sales-director/script";
import {
  coachingDays,
  clock,
  steps,
  keys,
  buckets,
  type Example,
} from "@/lib/sales-director/daily";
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
export function DailyCoach({
  calls,
  open,
  player,
}: {
  calls: Entry[];
  open: (id: string) => void;
  player: (example: Example) => React.ReactNode;
}) {
  const days = coachingDays(calls);
  const [which, pick] = useState("");
  const [selected, set] = useState("");
  const [copied, copy] = useState("");
  const day = days.find((d) => d.label === which) ?? days[0];
  if (!day) return null;
  const { message, groups, peer, scores } = day;
  const active = groups.find((g) => day.label + g.id === selected);
  const inspect = (c: Entry) => (
    <button className="sd-evidence" key={c.id} onClick={() => open(c.id)}>
      <b>{clock.format(c.at)}</b>
      <span>{c.script?.read?.decision ?? "Open call"}</span>
    </button>
  );
  return (
    <section className="sd-panel sd-daily" aria-label="Daily coaching draft">
      <div className="sd-daily-heading">
        <h2>Tomorrow’s coaching</h2>
        {days.length > 1 ? (
          <select
            aria-label="Coaching day and rep"
            value={day.label}
            onChange={(e) => {
              pick(e.target.value);
              set("");
            }}
          >
            {days.map((d) => (
              <option key={d.label}>{d.label}</option>
            ))}
          </select>
        ) : (
          <span>{day.label}</span>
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
              Copy draft
            </>
          )}
        </button>
      </div>
      <div className="sd-message">
        {message.split("\n\n").map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
      </div>
      <div className="sd-buckets">
        {groups.map((g) => (
          <button
            key={g.id}
            aria-expanded={active === g}
            onClick={() => set(active === g ? "" : day.label + g.id)}
          >
            <b>{g.people.length}</b> {g.label}
          </button>
        ))}
      </div>
      {active && (
        <div className="sd-drill">
          {day.group
            .filter((c) => active.people.some((p) => p.lead === c.lead))
            .map(inspect)}
          {active.id === "funding" && <FundingNote />}
        </div>
      )}
      <div className="sd-proof">
        <small>
          {day.reviewed}/{day.total} unsold calls reviewed · {day.scored.length}
          /{day.people.length - day.paid.length - day.other} unsold enquiries
          checked against the script
          {copied === "error" ? " · Select the text to copy it." : ""}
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
}: {
  script: Script;
  rep: string;
  seek: (s: number) => void;
  recorded: boolean;
}) {
  const [full, expand] = useState(false);
  const { read, lines } = script;
  const p = read?.practice;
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
  const anchor = at ?? earlier ?? read?.anchor ?? 0;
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
        {p ? (
          <p>
            <b>{p.stage}</b>
            {p.observation}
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
      {read && (!p || anchor === earlier || decision) && (
        <div className="sd-practise">
          <h3>{p && !decision ? "What to practise" : "Next call"}</h3>
          {(!p || decision) && (
            <p>
              {p ? read.why + " " : ""}
              {read.next}
            </p>
          )}
          <blockquote>“{p && !decision ? p.question : read.say}”</blockquote>
        </div>
      )}
      {(superLine >= 0 ||
        p?.bucket === "funding" ||
        p?.bucket === "price" ||
        read?.focus === "Payment options") && <FundingNote />}
    </div>
  );
}
