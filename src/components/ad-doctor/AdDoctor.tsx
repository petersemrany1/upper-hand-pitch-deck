import { useEffect, useState, useMemo, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Stethoscope,
  RefreshCw,
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  Search,
  MessageCircle,
  Scissors,
  AudioLines,
  Play,
  Check,
  Trash2,
  AlertTriangle,
  BookOpen,
  Plus,
  LoaderCircle,
} from "lucide-react";
import {
  getDoctorFeed,
  reviewDoctorCall,
  askDoctor,
  getDoctorVideo,
  inspectAd,
  approveAd,
} from "@/lib/ad-doctor/doctor.functions";
import {
  compare,
  investigate,
  afterAction,
  labels,
  windows,
  periods,
  pct,
  money,
  goals,
  type Feed,
  type Row,
  type Business,
  type Goal,
  type Stats,
  type Event,
  type Call,
} from "@/lib/ad-doctor/engine";
import { Studio } from "./Studio";
import "./doctor.css";

const message = (e: unknown) =>
  e instanceof Error ? e.message : "Could not complete this request.";
const day = (s: string | null) =>
  s
    ? new Date(s + "T12:00:00Z").toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Unknown";
const status = (r: Row) =>
  r.live === true
    ? "Active"
    : r.live === false
      ? "Not delivering"
      : "Status unknown";
const tag = (r: Row) => (
  <span className={"dd-tag dd-" + r.move.action.split(" ")[0]}>
    {r.move.action}
  </span>
);
type Entry = {
  ad: string;
  name: string;
  date: string;
  text: string;
  kind: "Correction" | "Plan" | "Result" | "Brief";
  stats?: Stats;
  applied?: string;
};
function useJournal(owner: string, b: Business) {
  const key = "bold:doctor:v1:" + owner + ":" + b;
  const [error, setError] = useState("");
  const [entries, setEntries] = useState<Entry[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  });
  function update(items: Entry[]) {
    setEntries(items);
    try {
      localStorage.setItem(key, JSON.stringify(items));
      setError("");
    } catch {
      setError(
        "Could not save locally. These notes will disappear when you leave.",
      );
    }
  }
  return {
    entries,
    save: (e: Entry) => update([e, ...entries]),
    applied: (e: Entry, date: string | undefined) =>
      update(entries.map((x) => (x === e ? { ...x, applied: date } : x))),
    remove: (e: Entry) => update(entries.filter((a) => a !== e)),
    error,
  };
}
type Journal = ReturnType<typeof useJournal>;
export function AdDoctor({ owner }: { owner: string }) {
  const [business, setBusiness] = useState<Business>("hair");
  return (
    <div className="dd">
      <header>
        <div className="dd-h">
          <span className="dd-icon">
            <Stethoscope size={24} />
          </span>
          <h1>Ad Doctor</h1>
        </div>
        <nav aria-label="Business">
          {(Object.keys(labels) as Business[]).map((b) => (
            <button
              key={b}
              aria-pressed={business === b}
              onClick={() => setBusiness(b)}
            >
              {labels[b]}
            </button>
          ))}
        </nav>
      </header>
      <Area key={business} owner={owner} business={business} />
    </div>
  );
}
function Area({ owner, business: b }: { owner: string; business: Business }) {
  const load = useServerFn(getDoctorFeed),
    journal = useJournal(owner, b);
  const [feed, setFeed] = useState<Feed | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState("Today"),
    [key, setKey] = useState(""),
    [days, setDays] = useState<(typeof windows)[number]>(30),
    [goal, setGoal] = useState<Goal>("auto"),
    [city, setCity] = useState(""),
    [query, setQuery] = useState("");
  const mountedStudio = useRef(false);
  const anchor = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState("Evidence");
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    load({ data: { business: b } })
      .then((v) => {
        if (current) setFeed(v);
      })
      .catch((e) => {
        if (current) {
          setFeed(null);
          setError(message(e));
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [refresh, b, load]);
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (!document.hidden) setRefresh((x) => x + 1);
      },
      15 * 60 * 1000,
    );
    return () => clearInterval(timer);
  }, []);
  const report = useMemo(
    () => (feed ? compare(feed, days, city, goal) : null),
    [feed, days, city, goal],
  );
  const rows = report?.rows ?? [],
    total = report?.totals,
    r =
      (tab === "Review" || tab === "Creative studio") && key
        ? rows.find((x) => x.key === key)
        : rows[0];
  const partner = b === "partners",
    cities = [...new Set(feed?.ads.map((x) => x.city).filter(Boolean))].sort();
  const noShows = rows
    .flatMap((a) =>
      a.events
        .filter((e) => e.missedDates.length || e.missed)
        .map((e) => ({ a, e })),
    )
    .sort((a, b) => b.e.day.localeCompare(a.e.day));
  const open = (a: Row, page = "Evidence") => {
    setKey(a.key);
    setScreen(page);
    setTab("Review");
    anchor.current?.scrollIntoView({ block: "start" });
  };
  const save = (text: string, kind: Entry["kind"], a?: Row) =>
    journal.save({
      ad: a?.key ?? "",
      name: a?.name ?? labels[b],
      date: new Date().toISOString(),
      text,
      kind,
      stats: a?.now,
    });
  const options = [
    "Today",
    "All ads",
    ...(!partner ? ["No-shows"] : []),
    "Creative studio",
    "Decisions",
  ];
  const switchTab = (name: string) => {
    setTab(name);
    setQuery("");
  };
  const fix = (fn: () => void) => {
    fn();
    if (tab === "Review") setTab("Today");
    setKey("");
  };
  return (
    <>
      <div className="dd-tabs" ref={anchor}>
        {options.map((x) => (
          <button key={x} onClick={() => switchTab(x)} aria-pressed={x === tab}>
            {x}
            {x === "No-shows" && noShows.length > 0
              ? " · " + noShows.length
              : ""}
          </button>
        ))}
      </div>
      <div className="dd-tools">
        <select
          aria-label="Analysis period"
          value={days}
          onChange={(e) =>
            fix(() => setDays(Number(e.target.value) as typeof days))
          }
        >
          {windows.map((d) => (
            <option key={d} value={d}>
              {d === 0 || d === 1 ? periods(d) : "Last " + periods(d)}
            </option>
          ))}
        </select>
        {!!cities.length && (
          <select
            aria-label="Market"
            value={city}
            onChange={(e) => fix(() => setCity(e.target.value))}
          >
            <option value="">All markets</option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
        <select
          aria-label="Goal for this decision"
          value={goal}
          onChange={(e) => setGoal(e.target.value as Goal)}
        >
          {Object.entries(goals).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button
          className="dd-refresh"
          disabled={loading}
          onClick={() => setRefresh((x) => x + 1)}
        >
          <RefreshCw size={15} className={loading ? "dd-spin" : ""} />
          {loading ? "Checking…" : "Refresh"}
        </button>
      </div>
      {feed?.reviewError && (
        <div className="dd-warn">
          Saved reviews are unavailable. Showing current activity only.
        </div>
      )}
      {journal.error && <p role="alert">{journal.error}</p>}
      {error && (
        <div className="dd-warn" role="alert">
          <AlertTriangle size={17} />
          <div>
            <strong>Report unavailable</strong>
            <p>{error}</p>No figures or decisions have been substituted.
          </div>
        </div>
      )}
      {loading && !feed && (
        <p className="dd-load" role="status">
          <LoaderCircle className="dd-spin" /> Checking spend, calls and
          bookings across available history…
        </p>
      )}
      {feed && report && (
        <details className={report.warnings.length ? "dd-warn" : "dd-range"}>
          <summary>
            {report.warnings.length
              ? "Review coverage · " + report.warnings[0]
              : "Available spend · " +
                day(feed.start) +
                " – " +
                day(feed.end) +
                " · Sydney"}
          </summary>
          <p>
            Spend records from {day(feed.start)} through {day(feed.end)}.{" "}
            {feed.lastDelivery && feed.lastDelivery !== feed.end && (
              <>Last delivery was {day(feed.lastDelivery)}. </>
            )}
            Today can change. The first import may be later than the first
            campaign. Results follow the enquiry date, including later outcomes.
            Only matched enquiries are counted.
          </p>
          {report.warnings.slice(1).map((t) => (
            <p key={t}>{t}</p>
          ))}
          {report.unmatched.leads > 0 && (
            <p>
              Excluded from ad results · {report.unmatched.leads} enquiries,{" "}
              {report.unmatched.booked} booked,{" "}
              {partner
                ? report.unmatched.signed +
                  " signed and " +
                  report.unmatched.paid +
                  " signed and paid"
                : report.unmatched.shows + " attended"}
              . Check original ad IDs before assigning these outcomes.
            </p>
          )}
          {!!feed.gaps.length && (
            <p>{feed.gaps.length} unverified dates in the full history.</p>
          )}
          <p>
            {partner
              ? "Receipts include recorded payments only. Repeat orders are shown separately. Appointment fees belong to the delivery report and must not be added to receipts."
              : "Estimated contribution = attendance fees − ad spend − allocated wages − booking bonuses. Untracked costs, overheads, credits and refunds can change the result. No-show fees are zero. Unknown sale outcomes stay unknown."}
          </p>
          <p>
            Spend changes require review. Comparisons use ads from the same
            campaign and market. Wide or overlapping conversion ranges call for
            caution. A saved plan does not change Meta. Live adjustments require
            a separate approval.
          </p>
        </details>
      )}
      {feed && total && tab === "Today" && (
        <>
          <div className="dd-kpis">
            {[
              ["Ad spend", money(total.spend)],
              ["Enquiries", total.leads.toLocaleString()],
              [
                partner ? "Signed & paid" : "Attended",
                partner ? total.paid : total.shows,
              ],
              [
                partner ? "Payments recorded" : "Show value",
                money(total.amount),
              ],
              [
                partner ? "Paid repeat orders" : "Est. contribution",
                partner
                  ? money(total.repeatValue)
                  : money(report!.warnings.length ? null : total.contribution),
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b>{value}</b>
              </div>
            ))}
          </div>
          {partner && total.signed > total.paid && (
            <p>
              {total.signed} marked signed − {total.paid} with verified payments
              ={" "}
              <strong>
                {total.signed - total.paid} awaiting payment checks
              </strong>
              . Only linked receipts count towards paid results.
            </p>
          )}
          {!partner &&
            total.labour === null &&
            total.amount !== null &&
            !report!.warnings.length && (
              <p>
                {money(total.amount)} show value − {money(total.spend)} ad spend
                = <strong>{money(total.amount - total.spend)}</strong> before
                labour, bonuses and overheads. Some staff costs are missing.
              </p>
            )}
          {r ? (
            <>
              <section className="dd-hero">
                <div className="dd-meta">
                  <span>FIRST PRIORITY</span>
                  <span>{r.move.basis}</span>
                </div>
                <h2>{r.move.title}</h2>
                <strong>{r.name}</strong>
                <p>{r.move.why}</p>
                <p>{r.move.next}</p>
                {r.videoTest && <p>Video review · {r.videoTest}</p>}
                <div className="dd-actions">
                  <button className="dd-main" onClick={() => open(r)}>
                    See the evidence <ArrowRight size={16} />
                  </button>
                  <button onClick={() => open(r, "Ask")}>
                    <MessageCircle size={16} />
                    Question this
                  </button>
                </div>
              </section>
              <div className="dd-between">
                <h3>Other ads to review</h3>
                <button onClick={() => switchTab("All ads")}>
                  See all {rows.length}
                  <ChevronRight size={15} />
                </button>
              </div>
              <List rows={rows.slice(1, 6)} open={open} partner={partner} />
            </>
          ) : (
            <p>No ads available for this market.</p>
          )}
        </>
      )}
      {tab === "All ads" && feed && (
        <>
          <label className="dd-search">
            <Search size={16} />
            <input
              aria-label="Find ads"
              placeholder="Find a name, campaign or ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <List
            rows={rows.filter((a) =>
              [a.name, a.campaign, a.id, a.set]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase()),
            )}
            open={open}
            partner={partner}
          />
        </>
      )}
      {tab === "No-shows" && feed && (
        <>
          <h3>Missed appointments</h3>
          <p>
            Each row is an enquiry. Open it to hear calls and check what
            happened before the appointment.
          </p>
          {noShows.length === 0 && (
            <p>No linked no-shows for the selected enquiries.</p>
          )}
          {noShows.map(({ a, e }) => (
            <Case
              key={e.lead}
              event={e}
              b={b}
              name={a.name}
              analysis={feed?.features?.calls}
            />
          ))}
        </>
      )}
      {tab === "Review" && r && feed && (
        <article className="dd-review" key={r.key}>
          <button className="dd-back" onClick={() => switchTab("All ads")}>
            ← All ads
          </button>
          <div className="dd-between">
            <h2>{r.name}</h2>
            {tag(r)}
          </div>
          <p>
            {r.campaign} · {r.set} · {status(r)} · {r.id || "No ID"}
          </p>
          <div className="dd-actions">
            {["Evidence", "Calls", "Ask", "Plan"].map((x) => (
              <button
                key={x}
                aria-pressed={screen === x}
                onClick={() => setScreen(x)}
              >
                {x}
              </button>
            ))}
            <button onClick={() => switchTab("Creative studio")}>
              <Scissors size={15} />
              Make variation
            </button>
          </div>
          {screen === "Evidence" && (
            <Evidence
              r={r}
              feed={feed}
              open={(a) => {
                setCity("");
                open(a);
              }}
              days={days}
              warnings={report!.warnings}
            />
          )}
          {screen === "Calls" && (
            <>
              <p>
                Topics are mentions in available call notes or transcripts.
                Listen to confirm context. A mention alone cannot establish why
                somebody missed an appointment.
              </p>
              {r.events
                .slice()
                .sort(
                  (a, b) =>
                    Number(b.missed) - Number(a.missed) ||
                    b.day.localeCompare(a.day),
                )
                .map((e) => (
                  <Case
                    analysis={feed.features?.calls}
                    key={e.lead}
                    event={e}
                    b={b}
                    name={
                      e.showed
                        ? "Attended"
                        : e.missed
                          ? "Missed"
                          : e.booked
                            ? "Booked"
                            : "Enquiry"
                    }
                  />
                ))}
              {!r.events.length && <p>No matched calls for this period.</p>}
            </>
          )}
          {screen === "Ask" && <Ask {...{ r, b, days, goal, journal, save }} />}
          {screen === "Plan" && (
            <Plan
              r={r}
              feed={feed}
              save={save}
              done={() => setTab("Decisions")}
            />
          )}
        </article>
      )}
      <div hidden={tab !== "Creative studio"}>
        {(tab === "Creative studio" || mountedStudio.current) && (
          <Studio
            features={feed?.features}
            business={b}
            row={r}
            rows={rows}
            save={save}
            active={tab === "Creative studio"}
            mounted={mountedStudio}
          />
        )}
      </div>
      {tab === "Decisions" && (
        <>
          {!!feed?.reports?.length && (
            <>
              <h3>Saved reviews</h3>
              {feed.reports.slice(0, 10).map((e, i) => (
                <details className="dd-case" key={i}>
                  <summary>
                    {day(e.through)} · {e.kind} · {e.title}
                  </summary>
                  <strong>{e.name}</strong>
                  <p>{e.why}</p>
                </details>
              ))}
            </>
          )}
          <h3>What changed</h3>
          <p>
            Saved in this browser for your account and this business. A plan is
            a draft. Record the result after you act on it.
          </p>
          {!journal.entries.length && (
            <p>No plans or corrections yet. Open an ad to start.</p>
          )}
          {journal.entries.map((e, i) => {
            const a = rows.find((x) => x.key === e.ad);
            const result =
              feed && e.applied ? afterAction(feed, e.ad, e.applied) : null;

            return (
              <section className="dd-panel" key={e.date + i}>
                <div className="dd-between">
                  <small>
                    {e.kind} · {day(e.date.slice(0, 10))}
                  </small>
                  <button
                    aria-label="Remove entry"
                    onClick={() => journal.remove(e)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <strong>{e.name}</strong>
                <p className="dd-pre">{e.text}</p>
                {e.kind === "Plan" && feed && (
                  <>
                    <p>
                      {e.applied
                        ? "Marked as tried on " + day(e.applied) + "."
                        : "Still a draft. Only mark it tried after making the change in Meta."}
                    </p>
                    {e.applied &&
                      (!result ? (
                        <p>
                          Waiting for complete days on both sides of the change.
                        </p>
                      ) : (
                        <p>
                          Comparing {result.days} full day(s) on each side.
                          Spend {money(result.before.spend)} →{" "}
                          {money(result.after.spend)}.{" "}
                          {partner ? "Paying partners" : "Shows"}{" "}
                          {partner ? result.before.paid : result.before.shows} →{" "}
                          {partner ? result.after.paid : result.after.shows}.
                          Pending {result.after.pending}. This comparison alone
                          cannot establish cause.
                        </p>
                      ))}
                    <button
                      onClick={() =>
                        journal.applied(e, e.applied ? undefined : feed.today)
                      }
                    >
                      {e.applied ? "Undo tried status" : "I tried this today"}
                    </button>
                  </>
                )}
                {a && (
                  <button onClick={() => open(a, "Plan")}>
                    Review outcome <ChevronRight size={15} />
                  </button>
                )}
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
function List({
  rows,
  open,
  partner,
}: {
  rows: Row[];
  open: (r: Row) => void;
  partner: boolean;
}) {
  if (!rows.length) return <p>No other ads in this view.</p>;
  return (
    <div className="dd-list">
      {rows.map((a) => (
        <button key={a.key} onClick={() => open(a)}>
          <span>
            <b>{a.name}</b>
            <small>
              {a.city || a.campaign} · {status(a)}
            </small>
          </span>
          <span>
            <b>{money(a.now.spend)}</b>
            <small>Spend</small>
          </span>
          <span>
            <b>
              {a.now.leads} / {a.now.booked} /{" "}
              {partner ? a.now.paid : a.now.shows}
            </b>
            <small>Leads / booked / {partner ? "paid" : "shows"}</small>
          </span>
          <span>
            <b>{money(a.now.amount)}</b>
            <small>{partner ? "Recorded" : "Show value"}</small>
          </span>
          {tag(a)}
          <ChevronRight size={17} />
        </button>
      ))}
    </div>
  );
}

type Save = (text: string, kind: Entry["kind"], a?: Row) => void;
function Evidence({
  r,
  feed,
  days,
  open,
  warnings,
}: {
  r: Row;
  feed: Feed;
  days: number;
  open: (r: Row) => void;
  warnings: string[];
}) {
  const getVideo = useServerFn(getDoctorVideo),
    [src, setSrc] = useState(""),
    [note, setNote] = useState("");
  const b = feed.business,
    p = b === "partners",
    a = r.now;
  const all = useMemo(() => compare(feed, 0, "", "auto").rows, [feed]);
  const relatives = all.filter(
    (o) => r.matches.includes(o.key) || r.similar.includes(o.key),
  );
  return (
    <>
      <section className="dd-panel">
        <h3>{r.move.title}</h3>
        <p>{r.move.why}</p>
        <p>{r.move.next}</p>
        {r.videoTest && <p>Video review · {r.videoTest}</p>}
        {r.id && (
          <div className="dd-actions">
            <button
              onClick={async () => {
                setNote("Looking up video…");
                try {
                  setSrc(await getVideo({ data: { business: b, id: r.id } }));
                  setNote("");
                } catch (e) {
                  setNote(message(e));
                }
              }}
            >
              <Play size={15} />
              Watch ad
            </button>
            <a
              href={
                "https://adsmanager.facebook.com/adsmanager/manage/ads?selected_ad_ids=" +
                encodeURIComponent(r.id)
              }
              target="_blank"
              rel="noreferrer"
            >
              Open in Meta <ArrowUpRight size={15} />
            </a>
          </div>
        )}
        {note && <p>{note}</p>}
        {src && <video className="dd-video" controls playsInline src={src} />}
      </section>
      <h3>Compare the runs</h3>
      <div className="dd-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Period",
                "Spend",
                "Leads",
                "Booked",
                ...(p
                  ? ["Signed", "Paid", "Pending", "Paid orders"]
                  : ["Attended", "Missed", "Pending", "Sales confirmed"]),
                p ? "Receipts" : "Show value",
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {windows.map((d) => {
              const x = compare(feed, d, "", "auto").rows.find(
                (o) => o.key === r.key,
              )!.now;
              return (
                <tr key={d} className={d === days ? "dd-selected" : ""}>
                  <th>{periods(d)}</th>
                  <td>{money(x.spend)}</td>
                  <td>{x.leads}</td>
                  <td>{x.booked}</td>
                  <td>{p ? x.signed : x.shows}</td>
                  <td>{p ? x.paid : x.misses}</td>
                  <td>{x.pending}</td>
                  <td>{p ? money(x.repeatValue) : x.sales}</td>
                  <td>{money(x.amount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className="dd-panel">
        <h3>{p ? "Cash received" : "What BOLD keeps"}</h3>
        {p ? (
          <p>
            {a.paid} signed and paying partners. Recorded payments{" "}
            {money(a.amount)}. Paid repeat orders {money(a.repeatValue)} shown
            separately. Delivery costs and full profitability are unverified.
          </p>
        ) : (
          <>
            <p>
              {money(a.amount)} in attendance fees − {money(a.spend)} spend −{" "}
              {money(a.labour)} estimated labour ={" "}
              <strong>{money(warnings.length ? null : a.contribution)}</strong>{" "}
              estimated contribution.
            </p>
            <p>
              {a.shows
                ? money(a.spend) +
                  " ÷ " +
                  a.shows +
                  " shows = " +
                  money(a.cost) +
                  " ad cost per attendance. "
                : ""}
              {a.estimated
                ? "Uses current clinic or weighted pack rates. "
                : ""}
              {a.unknown > 0 ? a.unknown + " values unknown. " : ""}
              {a.sales} confirmed follow-on sales. Unreported outcomes are
              unknown.
            </p>
          </>
        )}
        <p>
          {a.calls} linked calls · {a.reviewed} with saved analysis.{" "}
          {a.topics.map(([t, n]) => t + " (" + n + ")").join(" · ")}
        </p>
        <p>
          {a.impressions
            ? a.hooks +
              " three-second plays ÷ " +
              a.impressions +
              " measured impressions = " +
              pct(a.hooks, a.impressions) +
              ". " +
              a.holds +
              " ThruPlays ÷ " +
              a.hooks +
              " three-second plays = " +
              pct(a.holds, a.hooks) +
              "."
            : "No comparable watch metrics in this view."}
        </p>
      </section>
      <h3>Other uploads across all dates</h3>
      {!relatives.length && (
        <p>
          No shared video ID or matching name found. A separately uploaded edit
          may have another ID.
        </p>
      )}
      {relatives.map((o) => (
        <button className="dd-related" key={o.key} onClick={() => open(o)}>
          <span>
            {o.name} · {o.city || o.campaign}
            <small>
              {r.matches.includes(o.key)
                ? "Same Meta video ID"
                : "Similar name only"}{" "}
              · {money(o.life.spend)} ·{" "}
              {p ? o.life.paid + " paid" : o.life.shows + " shows"}
            </small>
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
    </>
  );
}
function Case({
  event: e,
  analysis,
  b,
  name,
}: {
  event: Event;
  analysis?: boolean;
  b: Business;
  name: string;
}) {
  const [shown, setShown] = useState(false);
  const finding = investigate(e);
  return (
    <details
      className="dd-case"
      onToggle={(x) => setShown(x.currentTarget.open)}
    >
      <summary>
        {name} · {day(e.day)} · {e.calls.length} calls{" "}
        {e.missedDates.length > 0 && "· Missed " + e.missedDates.join(", ")}{" "}
        {e.showed && e.missedDates.length > 0 && "· Later attended"}
      </summary>
      {shown && (
        <>
          {!!e.missedDates.length && (
            <aside>
              <p>
                {finding.prior} calls before the missed date · {finding.after}{" "}
                on or after it. {finding.topics.join(" · ")}
              </p>
              <p>{finding.next}</p>
            </aside>
          )}
          {!e.calls.length && (
            <p>
              No call linked. Check routing and response time before drawing a
              conclusion.
            </p>
          )}
          {[...e.calls]
            .sort(
              (a, b) =>
                Number(b.id === finding.best) - Number(a.id === finding.best),
            )
            .map((c) => (
              <div key={c.id}>
                {c.id === finding.best && (
                  <strong>
                    Start here · longest recorded call before the missed date
                  </strong>
                )}
                <Recording analysis={analysis} c={c} lead={e.lead} b={b} />
              </div>
            ))}
        </>
      )}
    </details>
  );
}
function Recording({
  c,
  lead,
  b,
  analysis,
}: {
  analysis?: boolean;
  c: Call;
  lead: string;
  b: Business;
}) {
  const get = useServerFn(reviewDoctorCall),
    audio = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [review, setReview] = useState<{
    seconds: number;
    evidence: string;
    hypothesis: string;
    test: string;
  } | null>(c.analysis ?? null);
  async function run(analyse: boolean) {
    setBusy(true);
    setError("");
    try {
      const res = await get({ data: { business: b, lead, id: c.id, analyse } });
      if (res.audio) setSrc(res.audio);
      if (res.assessment) setReview(res.assessment);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dd-call">
      <p>
        {day(c.date)} · {c.seconds}s ·{" "}
        {c.topics.join(", ") || "No saved topic evidence"}
      </p>
      {c.recorded ? (
        <div className="dd-actions">
          {!src && (
            <button disabled={busy} onClick={() => run(false)}>
              <AudioLines size={15} />
              Listen
            </button>
          )}
          {analysis && (
            <button disabled={busy} onClick={() => run(true)}>
              {busy ? "Working…" : "Analyse recording"}
            </button>
          )}
        </div>
      ) : (
        <small>No recording available</small>
      )}
      {error && <p role="alert">{error}</p>}
      {src && <audio controls ref={audio} src={src} />}
      {review && (
        <>
          <p>
            <b>Heard</b> · {review.evidence}
          </p>
          <p>
            <b>Possible explanation</b> · {review.hypothesis}
          </p>
          <p>{review.test}</p>
          {src && review.seconds <= c.seconds && (
            <button
              onClick={() => {
                if (audio.current) {
                  audio.current.currentTime = review.seconds;
                  void audio.current.play();
                }
              }}
            >
              Play from {Math.floor(review.seconds)}s
            </button>
          )}
        </>
      )}
    </div>
  );
}
function Ask({
  r,
  b,
  days,
  goal,
  journal,
  save,
}: {
  r: Row;
  b: Business;
  days: (typeof windows)[number];
  goal: Goal;
  journal: Journal;
  save: Save;
}) {
  const ask = useServerFn(askDoctor),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [chat, setChat] = useState<string[]>([]);
  const notes = journal.entries.filter(
    (x) => x.ad === r.key && ["Correction", "Result"].includes(x.kind),
  );
  async function submit(text: string) {
    setBusy(true);
    setError("");
    try {
      const reply = await ask({
        data: {
          business: b,
          id: r.key,
          days,
          goal,
          question: text,
          script: false,
          notes: [
            ...notes.slice(0, 6).map((e) => e.kind + ": " + e.text),
            ...chat.slice(-6),
          ].map((x) => x.slice(0, 2200)),
        },
      });
      setChat([...chat, text, reply]);
      setQ("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dd-panel">
      <h3>Question this decision</h3>
      <p>
        {r.move.title} · {r.move.why}
      </p>
      {notes.map((n, i) => (
        <p key={i}>
          <b>{n.kind}</b> · {n.text}
        </p>
      ))}
      {chat.map((x, i) => (
        <p className="dd-pre" key={i}>
          <b>{i % 2 ? "Ad Doctor" : "You"}</b>
          {"\n"}
          {x}
        </p>
      ))}
      <div className="dd-actions">
        {[
          "Did you check earlier uploads?",
          "Is this the ad or the calls?",
          "What would change your mind?",
        ].map((t) => (
          <button disabled={busy} key={t} onClick={() => submit(t)}>
            {t}
          </button>
        ))}
      </div>
      <textarea
        maxLength={2000}
        value={q}
        placeholder="Tell me what I might have missed…"
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="dd-actions">
        <button
          className="dd-main"
          disabled={busy || !q.trim()}
          onClick={() => submit(q)}
        >
          {busy ? "Rechecking history…" : "Ask Ad Doctor"}
        </button>
        <button
          disabled={busy || !q.trim()}
          onClick={() => {
            save(q, "Correction", r);
            setQ("");
          }}
        >
          <BookOpen size={15} />
          Remember for this ad
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <small>
        Remembered corrections inform later reviews on this device. Leave out
        client details. Your notes never overwrite recorded outcomes.
      </small>
    </div>
  );
}
function Plan({
  r,
  feed,
  save,
  done,
}: {
  r: Row;
  feed: Feed;
  save: Save;
  done: () => void;
}) {
  const [text, setText] = useState(r.move.title + ". " + r.move.next),
    [result, setResult] = useState("");
  return (
    <section className="dd-panel">
      <h3>Review before acting</h3>
      <p>
        {r.name} · {r.id} · {r.campaign}
      </p>
      <textarea
        aria-label="Draft action"
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="dd-actions">
        <button
          className="dd-main"
          disabled={!text.trim()}
          onClick={() => {
            save(text, "Plan", r);
            done();
          }}
        >
          <Check size={16} />
          Save plan
        </button>
        <a href="/meta-ads" target="_blank" rel="noreferrer">
          Open Meta Ads builder <ArrowUpRight size={15} />
        </a>
      </div>
      <p>
        This saves the plan and current figures here. Publishing or changing
        spend is a separate step.
      </p>
      <LiveReview {...{ r, feed, save, done }} />
      <h3>What actually happened?</h3>
      <textarea
        placeholder="Record the change you made and the observed result…"
        value={result}
        maxLength={2000}
        onChange={(e) => setResult(e.target.value)}
      />
      <button
        disabled={!result.trim()}
        onClick={() => {
          save(result, "Result", r);
          done();
        }}
      >
        Remember outcome
      </button>
      <small>Latest report through {day(feed.end)}.</small>
    </section>
  );
}

function LiveReview({
  r,
  feed,
  save,
  done,
}: {
  r: Row;
  feed: Feed;
  save: Save;
  done: () => void;
}) {
  const inspect = useServerFn(inspectAd),
    apply = useServerFn(approveAd);
  const [preview, setPreview] = useState<Awaited<
      ReturnType<typeof inspectAd>
    > | null>(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [amount, setAmount] = useState("");
  const pause = r.move.action === "Pause review";
  if (
    !feed.liveActions ||
    (!pause && r.move.action !== "Scale test") ||
    !r.live
  )
    return null;
  const a = preview?.target;
  const eligible =
    !!a &&
    (pause ||
      (preview?.siblings === 1 &&
        !!Number(a.adset.daily_budget) &&
        !Number(a.campaign.daily_budget)));
  const cents = pause
    ? 0
    : /^\d+(\.\d{1,2})?$/.test(amount)
      ? Math.round(Number(amount) * 100)
      : 0;
  async function review() {
    setNotice("");
    setBusy(true);
    setAmount("");
    try {
      setPreview(
        await inspect({ data: { id: r.id, business: feed.business } }),
      );
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function approve() {
    if (!a || !preview || busy || !eligible) return;
    setBusy(true);
    setPreview(null);
    try {
      await apply({
        data: {
          business: feed.business,
          id: r.id,
          decision: pause ? "pause" : "increase",
          expected: a,
          approved: true,
          inspectedAt: preview.inspectedAt,
          cents,
        },
      });
      save(
        pause
          ? "Confirmed paused in Meta · " + a.id
          : "Confirmed daily budget change on ad set " +
              a.adset.id +
              " from " +
              money(Number(a.adset.daily_budget)) +
              " to " +
              money(cents),
        "Result",
        r,
      );
      done();
    } catch (e) {
      setNotice(message(e) + " Verify Meta before any further action.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dd-case">
      <strong>Live change</strong>
      <p>
        Only the approval button below can change Meta. It checks the target
        again before sending.
      </p>
      {!a ? (
        <button disabled={busy} onClick={review}>
          {busy ? "Checking Meta…" : "Review live settings"}
        </button>
      ) : (
        <>
          <p>
            Ad {a.name} · {a.id} · {a.campaign.name} · {a.adset.name}
          </p>
          {!eligible ? (
            <p>
              Shared or unsupported budget. Review the full campaign in Ads
              Manager.
            </p>
          ) : (
            <>
              {!pause && (
                <label>
                  Current daily ad set budget{" "}
                  {money(Number(a.adset.daily_budget))}. New AUD amount{" "}
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
              )}
              <div className="dd-actions">
                <button
                  disabled={
                    busy ||
                    (!pause &&
                      (!Number.isSafeInteger(cents) ||
                        cents <= Number(a.adset.daily_budget)))
                  }
                  onClick={approve}
                >
                  {pause
                    ? "Approve and pause this live ad"
                    : "Approve new daily budget of " + money(cents)}
                </button>
                <button disabled={busy} onClick={() => setPreview(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
    </div>
  );
}
