import { directorDaily } from "@/lib/sales-director/director.functions";
import { sydneyTodayISO } from "@/lib/timezone";
import { useEffect, useState } from "react";
import { Copy, Check, Play } from "lucide-react";
import {
  coachingDays,
  passage,
  type Script,
} from "@/lib/sales-director/script";
import type { Entry } from "@/lib/sales-director/summary";
export function DailyCoach({ calls }: { calls: Entry[] }) {
  const days = coachingDays(calls);
  const [which, pick] = useState("");
  const [copied, setCopied] = useState("");
  const day = days.find((d) => d.label === which) ?? days[0];
  const [summary, ready] = useState<{ key: string; message: string }>();
  const rep = day?.rep,
    at = day?.at,
    n = day?.reviewed;
  const key = day?.label + "-" + n + "-" + day?.total;
  useEffect(() => {
    if (
      !at ||
      !n ||
      n < 2 ||
      !(rep === "Bec" || rep === "Nina" || rep === "Peter")
    )
      return;
    let live = true;
    directorDaily({ data: { rep, day: sydneyTodayISO(new Date(at)) } })
      .then((message) => {
        if (live) ready({ key, message: message ?? "" });
      })
      .catch(() => {
        if (live) ready({ key, message: "" });
      });
    return () => {
      live = false;
    };
  }, [key, rep, at, n]);
  if (!day) return null;
  const writing = day.reviewed >= 2 && summary?.key !== key;
  const message = writing
    ? ""
    : (summary?.key === key && summary.message) || day.message;

  return (
    <section className="sd-panel sd-daily" aria-label="Daily coaching draft">
      <div className="sd-daily-heading">
        <h2>Tomorrow’s coaching</h2>
        {days.length > 1 ? (
          <select
            aria-label="Coaching day and rep"
            value={day.label}
            onChange={(e) => pick(e.target.value)}
          >
            {days.map((d) => (
              <option key={d.label}>{d.label}</option>
            ))}
          </select>
        ) : (
          <span>{day.label}</span>
        )}
        {message && (
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message);
                setCopied(message);
              } catch {
                setCopied("error");
              }
            }}
          >
            {copied === message ? (
              <>
                <Check size={14} /> Copied
              </>
            ) : (
              <>
                <Copy size={14} /> Copy draft
              </>
            )}
          </button>
        )}
      </div>
      {message ? (
        <p>{message}</p>
      ) : (
        <p>
          {writing
            ? "Reading the day’s reviews…"
            : day.reviewed === day.total
              ? "No clear coaching point in these calls."
              : "Waiting for enough call evidence to draft a message."}
        </p>
      )}
      <small>
        {day.reviewed} of {day.total} unsold{" "}
        {day.total === 1 ? "call" : "calls"} reviewed
        {message && summary?.key !== key && day.count > 1
          ? " · " + day.focus + " came up in " + day.count + " enquiries"
          : ""}
        {copied === "error" ? " · Select the text above to copy it." : ""}
      </small>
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
  const { from, to } = passage(lines, read?.anchor ?? 0);
  const shown = full ? lines : lines.slice(from, to);
  const timed = lines.slice(from, to).find((l) => l.at !== null);
  const pending = ["queued", "running"].includes(script.state);
  const uncertain = shown.some((l) => l.source === "inferred");
  return (
    <div className="sd-script">
      <div className="sd-conclusion">
        <h2>
          {read?.decision ??
            (pending ? "Review in progress" : "Reason unconfirmed")}
        </h2>
        {read ? (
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
      {lines.length > 0 ? (
        <div>
          <div className="sd-dialogue-head">
            <h3>
              {full ? "Full transcript" : read ? "The exchange" : "Transcript"}
            </h3>
            {timed && recorded && (
              <button onClick={() => seek(Math.max(0, timed.at! - 3))}>
                <Play size={13} /> Play exchange
              </button>
            )}
          </div>
          <div className="sd-dialogue" key={full ? "full" : "excerpt"}>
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
                  data-anchor={read?.anchor === index}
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
          {(from > 0 || to < lines.length) && (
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
      {read && (
        <div className="sd-practise">
          <h3>Next call</h3>
          <p>{read.next}</p>
          <blockquote>“{read.say}”</blockquote>
        </div>
      )}
    </div>
  );
}
