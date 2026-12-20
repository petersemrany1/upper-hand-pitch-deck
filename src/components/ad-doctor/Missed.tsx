import { reliableRead } from "@/lib/reliable-read";
import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { LoaderCircle, Sparkles, ChevronDown } from "lucide-react";
import {
  getMissedVisits,
  reviewMissedVisits,
} from "@/lib/ad-doctor/doctor.functions";
import { patterns, issues, type Miss } from "@/lib/ad-doctor/attendance";
import { type Call, type Feed } from "@/lib/ad-doctor/engine";
import { count, asDay } from "@/lib/ad-doctor/workspace";

import { addDays } from "@/legal/lib/reporting-period";
import { formatSydney } from "@/legal/lib/timezone";
import type { TextItem } from "@/lib/ad-doctor/visit-history";

const stamp = (at: string) =>
  formatSydney(at, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const textLabel: Record<TextItem["kind"], string> = {
  reminder: "Reminder",
  ack: "Confirmation sent by team",
  failed: "Reminder failed",
  unverified: "Reminder status unverified",
  reply: "Reply to reminder",
  inbound: "Incoming text",
};
function EvidenceSummary({ item: m }: { item: Miss }) {
  const msg = m.sms?.highlight;
  const call = m.calls.find((c) => c.excerpts?.length);
  const excerpt = call?.excerpts?.[0];
  const shortYes =
    msg &&
    /^\s*(yes|y|ok|okay|confirmed|thanks|thank you|sure)[!., ]*$/i.test(
      msg.body,
    );
  return (
    <span className="ns-words">
      <b>{m.sms?.label ?? "Reminder records unavailable"}</b>
      {msg && (
        <span>
          {msg.body ? <q>{msg.body}</q> : "Reply without text"}{" "}
          <small>
            {stamp(msg.at)} · SMS{msg.phase ? " · " + msg.phase : ""}
          </small>
        </span>
      )}
      {excerpt && (!msg || shortYes) && (
        <span>
          <q>{excerpt.quote}</q>{" "}
          <small>Call transcript · {call?.phase} · Possible context only</small>
        </span>
      )}
      {!excerpt && (!msg || shortYes) && (
        <span>
          {m.calls.length || msg
            ? "No specific reason found in the saved words."
            : "No two-way call found to explain the absence."}
        </span>
      )}
    </span>
  );
}
export function Missed({
  feed,
  days,
  recording,
  city,
}: {
  feed: Feed;
  days: number;
  recording: (c: Call, lead: string) => ReactNode;
  city: string;
}) {
  const b = feed.business === "hair" ? "hair" : "legal";
  const load = useServerFn(getMissedVisits),
    review = useServerFn(reviewMissedVisits);
  const [items, set] = useState<Miss[]>(),
    [error, fail] = useState(""),
    [busy, pending] = useState(false),
    [attempt, retry] = useState(0);
  const [advice, save] = useState<
    Record<string, { hypothesis: string; check: string }>
  >({});
  useEffect(() => {
    let current = true;
    fail("");
    reliableRead(
      () => load({ data: { business: b, days, through: feed.today } }),
      20000,
      () => current,
    )
      .then((result) => {
        if (current) set(result);
      })
      .catch(() => {
        if (current)
          fail(
            "Couldn’t load the private call review. Check Sales Director access or try again.",
          );
      });
    return () => {
      current = false;
    };
  }, [days, b, load, attempt, feed.today]);
  const ads = new Map(feed.ads.map((a) => [a.key, a]));
  const visits = new Map(
    [...feed.events, ...(feed.direct ?? [])].map((e) => [
      e.lead,
      {
        ad: ads.get(e.key),
        city: (ads.get(e.key)?.city ?? e.city).trim() || "Other",
      },
    ]),
  );
  const list = (items ?? []).filter(
    (m) => visits.has(m.lead) && (!city || visits.get(m.lead)?.city === city),
  );
  const start = days ? addDays(feed.today, 1 - days) : "";
  const expected = feed.appointments?.filter(
    (v) =>
      v.state === "missed" &&
      v.day &&
      v.day >= start &&
      v.day <= feed.today &&
      (!city || (visits.get(v.lead ?? "")?.city ?? "Other") === city),
  ).length;
  const frequent = patterns(list);
  const next = list
    .filter(
      (v) => v.finding.reviewed && v.finding.signals.length && !advice[v.id],
    )
    .slice(0, 30);
  async function analyse() {
    if (busy || !next.length) return;
    pending(true);
    fail("");
    try {
      const result = await review({
        data: {
          business: b,
          days,
          through: feed.today,
          ids: next.map((m) => m.id),
        },
      });
      if (!result.length) throw Error();
      save((prev) => ({
        ...prev,
        ...Object.fromEntries(result.map((r) => [r.id, r])),
      }));
      if (result.length < next.length)
        fail(
          "Some visits still need review. Only supported answers are shown.",
        );
    } catch {
      fail(
        "Astra couldn’t complete the review. The checks below still use the saved call text.",
      );
    } finally {
      pending(false);
    }
  }
  return (
    <section className="ns">
      {items && expected != null && expected !== list.length && (
        <p className="dd-warn">
          There are {expected} missed appointments in the calendar.{" "}
          {list.length} have a linked enquiry available to review.
        </p>
      )}
      <div className="ns-heading">
        <div>
          <h2>No-shows{items ? " · " + list.length : ""}</h2>
          <small>
            By missed appointment date · Private to you · Times in Sydney
          </small>
        </div>
        {next.length > 0 && (
          <button className="dd-main" disabled={busy} onClick={analyse}>
            <Sparkles size={16} />
            {busy ? "Reviewing…" : "Ask Astra to review " + next.length}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="dd-warn">
          {error}{" "}
          {!items && (
            <button onClick={() => retry((n) => n + 1)}>Try again</button>
          )}
        </p>
      )}
      {!items && !error && (
        <div role="status" className="dd-skeleton">
          <LoaderCircle size={18} className="dd-spin" />
          Checking reminder replies and conversations…
        </div>
      )}
      {items && !list.length && (
        <div className="dd-empty">
          No missed appointments linked to ad enquiries in this period.
        </div>
      )}
      {!!list.length && (
        <>
          <div className="ns-pattern">
            <h3>What keeps coming up</h3>
            {frequent.length ? (
              frequent.slice(0, 3).map((p) => (
                <div key={p.cause}>
                  <b>{issues[p.cause][0]}</b> · {p.n} of {p.total} people with
                  evidence <span>{issues[p.cause][2]}</span>
                </div>
              ))
            ) : (
              <div>
                No repeated concerns found in these conversations or texts.
              </div>
            )}
            <small>
              These are possible concerns. The cause may be different. Each
              person counts once per pattern.
            </small>
          </div>
          <div className="ns-list">
            {list.map((m) => {
              const source = visits.get(m.lead)!,
                f = m.finding;
              const answer = advice[m.id];
              return (
                <details key={m.id} className="ns-case">
                  <summary>
                    <span>
                      <strong>{m.name}</strong>
                      <small>
                        {source.city} · {asDay(m.day)}
                        {m.recovered ? " · Later attended" : ""}
                      </small>
                    </span>
                    <EvidenceSummary item={m} />
                    <ChevronDown size={17} />
                  </summary>
                  <div className="ns-record">
                    <small>{source.ad?.name || "Creative unverified"}</small>
                    <h4>Reminders and replies</h4>
                    {m.sms?.items.length ? (
                      <ol className="ns-sms">
                        {m.sms.items.map((text, i) => (
                          <li
                            key={i}
                            data-inbound={
                              text.kind === "inbound" || text.kind === "reply"
                            }
                          >
                            <small>
                              {textLabel[text.kind]} · {stamp(text.at)}
                              {text.phase ? " · " + text.phase : ""}
                              {text.status ? " · " + text.status : ""}
                            </small>
                            {text.body ? (
                              <q>{text.body}</q>
                            ) : (
                              <span>Message text unavailable</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p>{m.sms?.label ?? "Reminder records unavailable"}</p>
                    )}
                    <h4>{count(m.calls.length, "two-way call")}</h4>
                    {m.calls.length > 0 && (
                      <small>
                        Quotes come from saved transcripts and may contain
                        transcription errors. A quote alone can’t establish who
                        said it or why the visit was missed.
                      </small>
                    )}
                    {m.calls.map((c) => (
                      <div className="ns-talk" key={c.id}>
                        <small>
                          {c.phase}
                          {c.at ? " · " + stamp(c.at) : ""}
                        </small>
                        {c.excerpts?.map((q) => (
                          <blockquote key={q.quote}>
                            <b>{issues[q.topic][0]} mentioned</b>{" "}
                            <q>{q.quote}</q>
                          </blockquote>
                        ))}
                        {recording(c, m.lead)}
                      </div>
                    ))}
                    {!m.calls.length && (
                      <p>
                        No call with evidence of a two-way conversation was
                        found.
                      </p>
                    )}
                    {f.signals
                      .filter((k) =>
                        ["expectations", "confirmation", "deposit"].includes(k),
                      )
                      .map((k) => (
                        <p key={k}>
                          <b>{issues[k][0]}</b> · {issues[k][1]}
                        </p>
                      ))}
                    {answer && (
                      <p>
                        <b>Astra’s follow-up question</b> · {answer.check}
                      </p>
                    )}
                    <small className="ns-window">
                      Includes follow-up through three days after the visit,
                      stopping at the next booking. Missed dials, voicemail and
                      unverified conversations are hidden.
                    </small>
                    <a
                      href={
                        (b === "hair"
                          ? "/sales-call?biz=hair&leadId="
                          : "/sales-call?biz=legal&lead=") +
                        encodeURIComponent(m.lead)
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open enquiry
                    </a>
                  </div>
                </details>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
