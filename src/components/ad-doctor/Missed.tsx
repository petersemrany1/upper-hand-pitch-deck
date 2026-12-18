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
    load({ data: { business: b, days } })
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
  }, [days, b, load, attempt]);
  const ads = new Map(feed.ads.map((a) => [a.key, a]));
  const visits = new Map(
    feed.events.map((e) => [
      e.lead,
      {
        ad: ads.get(e.key),
        city: ads.get(e.key)?.city || e.city || "City unknown",
      },
    ]),
  );
  const list = (items ?? []).filter(
    (m) => visits.has(m.lead) && (!city || visits.get(m.lead)?.city === city),
  );
  const frequent = patterns(list);
  const next = list
    .filter((v) => v.finding.reviewed && !advice[v.id])
    .slice(0, 30);
  async function analyse() {
    if (busy || !next.length) return;
    pending(true);
    fail("");
    try {
      const result = await review({
        data: { business: b, days, ids: next.map((m) => m.id) },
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
      <div className="ns-heading">
        <div>
          <h2>No-shows{items ? " · " + list.length : ""}</h2>
          <small>By missed appointment date · Private to you</small>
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
          Checking missed visits and earlier calls…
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
              <div>No shared signal found in the available evidence.</div>
            )}
            <small>
              Possible explanations only. Each person counts once per pattern.{" "}
              {count(list.filter((x) => !x.finding.reviewed).length, "visit")}{" "}
              without usable earlier call text.
            </small>
          </div>
          <div className="ns-list">
            {list.map((m) => {
              const source = visits.get(m.lead)!,
                f = m.finding;
              const [step, hypothesis, check] = issues[f.cause],
                answer = advice[m.id];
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
                    <span>
                      <b>{answer ? "Astra’s view" : step}</b>
                      <span>{answer?.hypothesis ?? hypothesis}</span>
                      <small>{answer?.check ?? check}</small>
                    </span>
                    <ChevronDown size={17} />
                  </summary>
                  <div className="ns-record">
                    <b>{source.ad?.name || "Creative unverified"}</b>
                    <p>
                      {f.reviewed
                        ? count(f.reviewed, "call") +
                          " with text before this visit. "
                        : ""}
                      {f.steps.length
                        ? "Topics found · " + f.steps.join(", ") + ". "
                        : ""}
                      {!m.calls.length
                        ? "No recording linked before this date."
                        : ""}
                    </p>
                    {m.calls.map((c) => (
                      <div key={c.id}>{recording(c, m.lead)}</div>
                    ))}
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
