import { explanations } from "@/lib/ad-doctor/attribution";
import { useEffect, useState, useMemo, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  PlayCircle,
  ChevronRight,
  ArrowUp,
  Sparkles,
  CalendarDays,
  ChevronDown,
  SlidersHorizontal,
  X,
  Layers,
  PhoneMissed,
  History,
  Activity,
  RefreshCw,
  ArrowUpRight,
  Scissors,
  AudioLines,
  Check,
  Trash2,
  AlertTriangle,
  BookOpen,
  Plus,
  LoaderCircle,
} from "lucide-react";
import {
  getDoctorFeed,
  getLeaderboard,
  reviewDoctorCall,
  askDoctor,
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
import { Board } from "./Leaderboard";
import { useArtwork } from "./useArtwork";
import { Preview } from "./AdPreview";
import { Breakdown } from "./ShowCost";
import { Missed } from "./Missed";
import { canReview } from "@/lib/sales-director/evidence";
import "./leaderboard.css";
import {
  belongs,
  boardSettings,
  count,
  status,
  periodName,
  groupNames,
  nextStep,
  type Range,
  type View,
  type Slice,
  type Panel,
  type Section,
} from "@/lib/ad-doctor/workspace";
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
type RouterProps = {
  state: View;
  navigate: (next: View, replace?: boolean) => void;
};
export function AdDoctor({
  owner,
  state,
  navigate,
}: RouterProps & { owner: string }) {
  const business = state.account ?? "hair";
  return (
    <div className="dd">
      <Area
        owner={owner}
        state={state}
        navigate={navigate}
        business={business}
        key={business}
      />
    </div>
  );
}
// Only the active signed-in owner can reuse an in-memory board. Never write
// lead records, call data or video links to local storage.
const recent = new Map<string, { at: number; value: Feed }>();
const pendingBoards = new Map<string, Promise<Feed>>();
function priorBoard(key: string) {
  const last = recent.get(key);
  return last && Date.now() - last.at < 60000 ? last.value : null;
}
function Area({
  owner,
  business: b,
  state,
  navigate,
}: RouterProps & { owner: string; business: Business }) {
  const load = useServerFn(getDoctorFeed),
    quick = useServerFn(getLeaderboard),
    journal = useJournal(owner, b);
  const tab = !state.view || state.view === "overview" ? "ads" : state.view;
  const full = tab === "review" || tab === "history" || tab === "studio";
  const cacheKey = owner + "|" + b;
  const [base, setBase] = useState<Feed | null>(() =>
    typeof window !== "undefined" ? priorBoard(cacheKey) : null,
  );
  const [detail, setDetail] = useState<Feed | null>(null);
  // Reuse the leaderboard immediately. A fast feed has deliberately omitted
  // calls and wages. Do not diagnose "uncalled" until those records arrive.
  const feed = full ? (detail ?? base) : base;
  const waitingForCalls = full && !detail;
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState(""),
    [filters, setFilters] = useState(false);
  const { days, all } = boardSettings(state);
  const questionBox = useRef<HTMLDialogElement>(null);
  const city = state.market ?? "",
    goal = state.goal ?? "auto",
    screen = state.panel ?? "evidence",
    group = state.group ?? "all";
  const mountedStudio = useRef(false),
    anchor = useRef<HTMLDivElement>(null);
  const move = (patch: View, replace = false) =>
    navigate({ ...state, ...patch }, replace);
  const switchTab = (view: Section) =>
    move({
      view,
      ad: undefined,
      panel: undefined,
      origin: undefined,
      group: undefined,
    });
  const setPeriod = (range: Range) => move({ range, group: undefined }, true);
  useEffect(() => {
    anchor.current?.scrollIntoView({ block: "start" });
    setFilters(false);
  }, [tab, state.ad, screen, b]);
  const lastRefresh = useRef(0);
  const hasBoard = useRef(!!base);
  useEffect(() => {
    let current = true;
    const force = refresh !== lastRefresh.current;
    lastRefresh.current = refresh;
    setError("");
    const cached = priorBoard(cacheKey);
    if (!force && (full ? detail : cached)) {
      if (!full) setBase(cached);
      setLoading(false);
      return;
    }
    if (force) {
      recent.delete(cacheKey);
      if (!full) setDetail(null);
    }
    setLoading(true);
    if (full && !hasBoard.current) {
      const warm =
        pendingBoards.get(cacheKey) ?? quick({ data: { business: b } });
      pendingBoards.set(cacheKey, warm);
      warm
        .then((value) => {
          if (current) {
            hasBoard.current = true;
            setBase(value);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (pendingBoards.get(cacheKey) === warm)
            pendingBoards.delete(cacheKey);
        });
    }
    const request = full
      ? load({ data: { business: b } })
      : (pendingBoards.get(cacheKey) ?? quick({ data: { business: b } }));
    if (!full) pendingBoards.set(cacheKey, request);
    request
      .then((value) => {
        if (!full) {
          recent.set(cacheKey, { at: Date.now(), value });
          for (const key of recent.keys())
            if (!priorBoard(key)) recent.delete(key);
        }
        if (!current) return;
        hasBoard.current = true;
        if (full) {
          setDetail(value);
          setBase(value);
          recent.delete(cacheKey);
        } else {
          setBase(value);
          setDetail(null);
        }
      })
      .catch((e) => {
        if (current) setError(message(e));
      })
      .finally(() => {
        if (pendingBoards.get(cacheKey) === request)
          pendingBoards.delete(cacheKey);
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [load, quick, refresh, b, full, cacheKey, detail]);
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
  const rows = useArtwork(feed, report?.rows ?? []),
    partner = b === "partners";
  const r = state.ad ? rows.find((a) => "ad-" + a.key === state.ad) : rows[0];
  const cities = [
    ...new Set(feed?.ads.map((a) => a.city).filter(Boolean)),
  ].sort();
  const open = (a: Row, panel: Panel = "evidence", group: Slice = "all") =>
    move({
      view: "review",
      ad: "ad-" + a.key,
      panel,
      group,
      origin: tab === "review" ? state.origin : tab === "studio" ? "ads" : tab,
    });
  const studio = (a: Row) =>
    move({
      view: "studio",
      ad: "ad-" + a.key,
      panel: undefined,
      group: undefined,
    });
  const save: Save = (text, kind, a) =>
    journal.save({
      ad: a?.key ?? "",
      name: a?.name ?? labels[b],
      date: new Date().toISOString(),
      text,
      kind,
      stats: a?.now,
    });
  const options: [Section, string, typeof Layers][] = [
    ["ads", "Ads", Layers],
    ["hooks", "Hook & Hold", PlayCircle],
  ];
  if (!partner && canReview(owner, "admin"))
    options.push(["missed", "No-shows", PhoneMissed]);
  const filterCount = Number(!!city) + Number(goal !== "auto");
  const warning = report?.warnings.length ?? 0;
  const goBack =
    state.origin && state.origin !== "overview" ? state.origin : "ads";
  return (
    <div ref={anchor} className="dd-inner">
      <header>
        <div className="dd-brand">
          <span className="dd-mark">
            <Activity size={23} strokeWidth={2.2} />
          </span>
          <h1>Ad Doctor</h1>
        </div>
        <label className="dd-business">
          <select
            aria-label="Business"
            value={b}
            onChange={(e) =>
              navigate({
                account: e.target.value as Business,
                range:
                  e.target.value === "legal" || b === "legal"
                    ? undefined
                    : days,
                view: tab === "hooks" ? "hooks" : "ads",
              })
            }
          >
            {(Object.keys(labels) as Business[]).map((business) => (
              <option key={business} value={business}>
                {labels[business]}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
        <div className="dd-tools">
          <label className="dd-dates">
            <CalendarDays size={16} />
            <select
              aria-label="Analysis period"
              value={days}
              onChange={(e) => setPeriod(Number(e.target.value) as Range)}
            >
              {windows.map((d) => (
                <option value={d} key={d}>
                  {periodName(d)}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          <button
            className="dd-main lb-ask"
            disabled={!r}
            onClick={() =>
              tab === "review"
                ? move({ panel: "ask", group: undefined }, true)
                : questionBox.current?.showModal()
            }
          >
            <Sparkles size={16} /> Ask Astra
          </button>
          <button
            className="dd-reload"
            aria-label="Refresh results"
            title="Refresh results"
            disabled={loading}
            onClick={() => setRefresh((x) => x + 1)}
          >
            <RefreshCw size={16} className={loading ? "dd-spin" : ""} />
          </button>
        </div>
      </header>
      <dialog
        className="lb-question"
        ref={questionBox}
        aria-label="Ask Astra"
        onClick={(e) => {
          if (e.target === e.currentTarget) questionBox.current?.close();
        }}
      >
        <div>
          <div className="ns-heading">
            <h2>Ask Astra</h2>
            <button
              aria-label="Close"
              onClick={() => questionBox.current?.close()}
            >
              <X size={16} />
            </button>
          </div>
          <small>
            {labels[b]} · {city || "All markets"} · {periodName(days)}
          </small>
          {r && (
            <Ask
              key={[days, city, goal, tab, r.key].join("|")}
              {...{ r, b, days, goal, journal, save }}
              market={city}
              overview={tab !== "review"}
              watch={tab === "hooks"}
            />
          )}
        </div>
      </dialog>
      {filters && (
        <div className="dd-filter-panel">
          {!!cities.length && (
            <label>
              Market
              <select
                value={city}
                onChange={(e) =>
                  move(
                    {
                      market: e.target.value || undefined,
                      view: tab === "review" ? "overview" : tab,
                      ad: undefined,
                      group: undefined,
                    },
                    true,
                  )
                }
              >
                <option value="">All markets</option>
                {cities.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Optimise for
            <select
              value={goal}
              onChange={(e) => move({ goal: e.target.value as Goal }, true)}
            >
              {Object.entries(goals).map(([k, v]) => (
                <option key={k} value={k}>
                  {k === "auto"
                    ? "Best next step"
                    : k === "volume" && partner
                      ? "Paying partners"
                      : v}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => move({ market: undefined, goal: undefined }, true)}
          >
            Reset
          </button>
          <button className="dd-main" onClick={() => setFilters(false)}>
            Done
          </button>
        </div>
      )}
      <nav aria-label="Ad Doctor" className="dd-tabs">
        {options.map(([v, label, Icon]) => (
          <button
            key={v}
            onClick={() => switchTab(v)}
            aria-current={
              (tab === "review" ? "ads" : tab) === v ? "page" : undefined
            }
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
        <div className="lb-more">
          <button
            className="dd-filter"
            title="Filters"
            aria-label="Filters"
            aria-expanded={filters}
            onClick={() => setFilters(!filters)}
          >
            <SlidersHorizontal size={15} />
            <span>{city || "Filters"}</span>
            {filterCount && !city ? " · " + filterCount : ""}
          </button>
        </div>
      </nav>
      {tab === "studio" || tab === "history" ? (
        <button className="dd-back" onClick={() => switchTab("ads")}>
          <ArrowLeft size={15} /> Back to Ads
        </button>
      ) : null}
      {feed?.reviewError && (
        <div className="dd-warn">
          Saved reviews are unavailable. Showing current activity.
        </div>
      )}
      {journal.error && <p role="alert">{journal.error}</p>}
      {error && (
        <div role="alert" className="dd-warn">
          <AlertTriangle size={17} />{" "}
          <strong>
            {feed && waitingForCalls
              ? "Call history and labour costs are unavailable"
              : feed
                ? "Couldn’t refresh. Showing the previous results."
                : "Couldn’t load this report"}
          </strong>
          <p>{error}</p>
          <button onClick={() => setRefresh((x) => x + 1)}>Try again</button>
        </div>
      )}
      {loading && !feed && (
        <div className="dd-skeleton" role="status">
          <LoaderCircle size={20} className="dd-spin" />{" "}
          {full
            ? "Getting call history and costs…"
            : "Loading creatives and bookings…"}
        </div>
      )}
      {feed && report && !!warning && <Coverage feed={feed} report={report} />}
      {feed && report && (tab === "ads" || tab === "hooks") && (
        <Board
          key={tab}
          {...{ feed, rows, days, open, all, query, refresh }}
          marketFilter={city}
          clearMarket={() => move({ market: undefined }, true)}
          setAll={(combined) =>
            move({ layout: combined ? "combined" : "city" }, true)
          }
          showHistory={() => setPeriod(0)}
          search={setQuery}
          from={report.from}
          video={tab === "hooks"}
        />
      )}
      {feed && tab === "missed" && !partner && canReview(owner, "admin") && (
        <Missed
          key={days + "|" + refresh}
          {...{ feed, days, city }}
          recording={(c, lead) => (
            <Recording
              c={c}
              lead={lead}
              b={b}
              analysis={feed.features?.calls}
            />
          )}
        />
      )}
      {tab === "missed" && !canReview(owner, "admin") && (
        <p>This review is private to the owner.</p>
      )}
      {tab === "review" && feed && !r && (
        <div className="dd-empty">
          This ad isn’t in this selection.
          <button onClick={() => switchTab("ads")}>Find an ad</button>
        </div>
      )}
      {tab === "review" && feed && r && (
        <article className="dd-review" key={r.key}>
          <button className="dd-back" onClick={() => switchTab(goBack)}>
            <ArrowLeft size={15} />
            Back to {options.find((x) => x[0] === goBack)?.[1] ?? "Saved work"}
          </button>
          <div className="dd-review-title">
            <Preview ad={r} business={b} />
            <div>
              <h2>{r.name}</h2>
              <small>
                {[
                  status(r),
                  r.campaign && "Campaign · " + r.campaign,
                  r.set === r.name || r.set === r.campaign ? "" : r.set,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
            <button onClick={() => studio(r)}>
              <Scissors size={15} />
              Make variation
            </button>
          </div>
          <div className="dd-segments">
            {(
              [
                ["evidence", "Results"],
                ["calls", partner ? "Applications" : "Enquiries"],
                ["ask", "Ask Astra"],
                ["plan", "Plan"],
              ] as [Panel, string][]
            ).map(([v, label]) => (
              <button
                key={v}
                aria-pressed={screen === v}
                onClick={() => move({ panel: v, group: undefined }, true)}
              >
                {label}
              </button>
            ))}
          </div>
          {waitingForCalls && !error && (
            <div className="lb-wait" role="status">
              <LoaderCircle size={14} className="dd-spin" /> Checking calls and
              labour costs…
            </div>
          )}
          {screen === "evidence" && (
            <Evidence
              r={r}
              feed={feed}
              open={(a) =>
                move({
                  market: undefined,
                  ad: "ad-" + a.key,
                  panel: "evidence",
                  group: undefined,
                })
              }
              days={days}
              warnings={report!.warnings}
              ready={!waitingForCalls}
            />
          )}
          {screen === "calls" && !waitingForCalls && (
            <Enquiries
              {...{ r, feed, group }}
              choose={(group) => move({ group }, true)}
            />
          )}
          {screen === "ask" && !waitingForCalls && (
            <Ask
              key={[r.key, days, goal].join("|")}
              {...{ r, b, days, goal, journal, save }}
              market={city}
            />
          )}
          {screen === "plan" && !waitingForCalls && (
            <Plan
              r={r}
              feed={feed}
              save={save}
              done={() => switchTab("history")}
            />
          )}
        </article>
      )}
      <div hidden={tab !== "studio"}>
        {tab === "studio" && feed && (
          <div className="dd-bar">
            <h3>Creative studio</h3>
            {!!rows.length && (
              <select
                aria-label="Source ad"
                value={r?.key ?? ""}
                onChange={(e) => move({ ad: "ad-" + e.target.value }, true)}
              >
                {!r && <option value="">Choose an ad</option>}
                {rows.map((a) => (
                  <option key={a.key} value={a.key}>
                    {a.name} · {a.city || a.set}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {(tab === "studio" || mountedStudio.current) && (
          <Studio
            features={feed?.features}
            business={b}
            row={r}
            rows={rows}
            save={save}
            active={tab === "studio"}
            mounted={mountedStudio}
          />
        )}
      </div>
      {tab === "history" && (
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
          <h3>Your plans, notes and results</h3>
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
                  <button onClick={() => open(a, "plan")}>
                    Review outcome <ChevronRight size={15} />
                  </button>
                )}
              </section>
            );
          })}
        </>
      )}
      {feed && tab !== "studio" && tab !== "history" && (
        <div className="lb-secondary">
          <button onClick={() => switchTab("studio")}>
            <Scissors size={14} /> Creative studio
          </button>
          <button onClick={() => switchTab("history")}>
            <History size={14} /> Saved work
          </button>
        </div>
      )}
      {feed && report && !warning && <Coverage feed={feed} report={report} />}
    </div>
  );
}
function Coverage({
  feed,
  report,
}: {
  feed: Feed;
  report: ReturnType<typeof compare>;
}) {
  const { other, recovered, unresolved } = report.attribution;
  const u = report.unmatched,
    w = report.warnings,
    partner = feed.business === "partners";
  return (
    <details className={w.length ? "dd-warn" : "dd-range"}>
      <summary>
        {w.length
          ? w[0]
          : "Data and calculations · " +
            day(feed.start) +
            " – " +
            day(feed.end)}
      </summary>
      <p>
        Available spend from {day(feed.start)} to {day(feed.end)} in Sydney
        time.{" "}
        {feed.lastDelivery && feed.lastDelivery !== feed.end
          ? "Last delivery was " + day(feed.lastDelivery) + ". "
          : ""}
        Today’s numbers can change. Earlier ads may predate the first import.
      </p>
      {w.slice(1).map((t) => (
        <p key={t}>{t}</p>
      ))}
      {!partner && (
        <>
          <p>
            <strong>Enquiries in this view</strong>
            <br />
            {report.totals.leads} matched to ads + {u.leads} unassigned +{" "}
            {other} website or manual = {report.totals.leads + u.leads + other}{" "}
            total
          </p>
          {recovered.length > 0 && (
            <p>
              <strong>Included in matched enquiries</strong>
              {recovered.map(([reason, n]) => (
                <span key={reason} className="block">
                  {n} · {explanations[reason]}
                </span>
              ))}
            </p>
          )}
          {unresolved.length > 0 && (
            <p>
              <strong>Still unassigned</strong>
              {unresolved.map(([reason, n]) => (
                <span key={reason} className="block">
                  {n} · {explanations[reason]}
                </span>
              ))}
            </p>
          )}
        </>
      )}
      {u.leads > 0 && (
        <p>
          Excluded from ad totals until an ad ID can be confirmed · {u.leads}{" "}
          enquiries, {u.booked} booked,{" "}
          {partner
            ? u.signed + " signed, " + u.paid + " paid"
            : u.shows + " attended"}
          .
        </p>
      )}
      {!!feed.gaps.length && (
        <p>{count(feed.gaps.length, "unverified date")} in the full history.</p>
      )}
      <p>
        Results follow the enquiry date. Only matched enquiries count.{" "}
        {partner
          ? "Receipts and paid repeat orders are separate from attendance fees."
          : "Estimated contribution is attendance fees minus ad spend, estimated wages and bonuses. Overheads, refunds, credits and other costs can change the result."}{" "}
        Reviewing an ad or saving a plan makes no change in Meta.
      </p>
    </details>
  );
}
function Enquiries({
  r,
  feed,
  group,
  choose,
}: {
  r: Row;
  feed: Feed;
  group: Slice;
  choose: (g: Slice) => void;
}) {
  const partner = feed.business === "partners",
    groups: Slice[] = partner
      ? ["all", "uncalled", "booked", "pending", "paid"]
      : ["all", "uncalled", "booked", "attended", "missed", "pending"];
  const items = r.events
    .filter((e) => belongs(e, group))
    .sort((a, b) =>
      group === "pending"
        ? (a.due || "~").localeCompare(b.due || "~")
        : Number(b.missed) - Number(a.missed) || b.day.localeCompare(a.day),
    );
  return (
    <section>
      <div className="dd-bar">
        <h3>
          {groupNames[group]} <span>{items.length}</span>
        </h3>
        <select
          aria-label="Filter enquiries"
          value={group}
          onChange={(e) => choose(e.target.value as Slice)}
        >
          {groups.map((g) => (
            <option key={g} value={g}>
              {groupNames[g]} ({r.events.filter((e) => belongs(e, g)).length})
            </option>
          ))}
        </select>
      </div>
      <p>
        {group === "uncalled"
          ? "Open the enquiry and check the timeline. A missing call link can also mean the call was logged elsewhere."
          : group === "pending"
            ? partner
              ? "Confirm the payment against the signed agreement."
              : "Check the appointment date and record the outcome after the visit."
            : group === "missed"
              ? "Check what was agreed before the missed visit. Start with the earlier recording if available."
              : "Select an enquiry for its call history and recorded topics."}
      </p>
      {!items.length && (
        <div className="dd-empty">
          No enquiries match this selection.
          {group !== "all" && (
            <button onClick={() => choose("all")}>See all enquiries</button>
          )}
        </div>
      )}
      {items.map((e) => (
        <Case
          key={group + e.lead}
          expanded={items.length === 1 && group !== "all"}
          event={e}
          analysis={feed.features?.calls}
          b={feed.business}
          name={
            e.paid
              ? "Paid"
              : e.signed
                ? "Signed"
                : e.showed
                  ? "Attended"
                  : e.missed
                    ? "Missed"
                    : e.booked
                      ? "Booked"
                      : "Enquiry"
          }
        />
      ))}
    </section>
  );
}

type Save = (text: string, kind: Entry["kind"], a?: Row) => void;
function Evidence({
  r,
  feed,
  days,
  open,
  warnings,
  ready,
}: {
  ready: boolean;
  r: Row;
  feed: Feed;
  days: number;
  open: (r: Row) => void;
  warnings: string[];
}) {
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
        {ready && (
          <>
            <h3>{nextStep(r, p, feed.today).title}</h3>
            <p>{nextStep(r, p, feed.today).why}</p>
            <p>{r.move.next}</p>
          </>
        )}
        {r.spendUnavailable && (
          <p>Confirmed by Meta export. No spend history is available.</p>
        )}
        {!r.spendUnavailable && days > 0 && r.life.leads > r.now.leads && (
          <div className="dd-compare">
            {[
              {
                period: "Before this period",
                leads: r.life.leads - a.leads,
                spend: r.life.spend - a.spend,
                wins: p ? r.life.paid - a.paid : r.life.shows - a.shows,
              },
              {
                period: periodName(days),
                leads: a.leads,
                spend: a.spend,
                wins: p ? a.paid : a.shows,
              },
            ].map((x) => (
              <div key={x.period}>
                <small>{x.period}</small>
                <strong>
                  {x.wins} {p ? "signed & paid" : "attended"}
                </strong>
                <span>
                  {count(x.leads, "enquiry", "enquiries")} · {money(x.spend)}{" "}
                  spent
                </span>
              </div>
            ))}
          </div>
        )}
        {r.videoTest && <p>Video review · {r.videoTest}</p>}
        {r.id && (
          <div className="dd-actions">
            <Preview ad={r} business={b} label />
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
      </section>
      <h3>Recent results and full history</h3>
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
                  <td>{r.spendUnavailable ? "—" : money(x.spend)}</td>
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
        <h3>{p ? "Cash received" : "Fees and costs"}</h3>
        {p ? (
          <p>
            {a.paid} signed and paying partners. Recorded payments{" "}
            {money(a.amount)}. Paid repeat orders {money(a.repeatValue)} shown
            separately. Delivery costs and full profitability are unverified.
          </p>
        ) : (
          <>
            <p>
              {b === "hair" ? "$800" : "$1,850"} plus GST per billable visit.
              {a.amount === null ? (
                " These visits need reconciliation."
              ) : (
                <>
                  {" "}
                  Standard value before GST <strong>{money(a.amount)}</strong>
                  .{" "}
                </>
              )}
            </p>
            {!!a.booked && <Breakdown stats={a} value={a.cost} />}
            {!r.spendUnavailable && a.amount !== null && !warnings.length && (
              <p>
                {money(a.amount)} in fees − {money(a.spend)} in ad spend
                {ready && a.labour !== null && a.contribution !== null ? (
                  <>
                    {" "}
                    − {money(a.labour)} in estimated labour ={" "}
                    <strong>{money(a.contribution)}</strong> before overheads.
                  </>
                ) : (
                  <>
                    {" "}
                    = <strong>{money(a.amount - a.spend)}</strong> before labour
                    and overheads.{ready ? " Staff costs are incomplete." : ""}
                  </>
                )}
              </p>
            )}
          </>
        )}
        {ready && (
          <small>
            {count(a.calls, "linked call")} · {a.reviewed} with saved analysis.
          </small>
        )}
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
  expanded = false,
}: {
  event: Event;
  expanded?: boolean;
  analysis?: boolean;
  b: Business;
  name: string;
}) {
  const [shown, setShown] = useState(expanded);
  const finding = investigate(e);
  return (
    <details
      className="dd-case"
      open={shown}
      onToggle={(x) => setShown(x.currentTarget.open)}
    >
      <summary>
        <strong>
          {name} #{e.lead.slice(-6).toUpperCase()}
        </strong>{" "}
        · {day(e.day)} · {count(e.calls.length, "call")}{" "}
        {e.due && "· Appointment " + day(e.due)}
        {e.missedDates.length > 0 &&
          "· Missed " + e.missedDates.map(day).join(", ")}
        {e.showed && e.missedDates.length > 0 && " · Later attended"}
      </summary>
      {shown && (
        <>
          {!e.clinicEnquiry && (
            <a
              target="_blank"
              rel="noreferrer"
              href={
                (b === "partners"
                  ? "/crm?biz=legal&firm="
                  : b === "legal"
                    ? "/sales-call?biz=legal&lead="
                    : "/sales-call?biz=hair&leadId=") +
                encodeURIComponent(e.lead)
              }
            >
              {b === "partners" ? "Open application" : "Open enquiry"}
              <ArrowUpRight size={14} />
            </a>
          )}
          {!!e.missedDates.length && (
            <aside>
              <p>
                {count(finding.prior, "call")} before the missed date ·{" "}
                {finding.after} on or after it. {finding.topics.join(" · ")}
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
                    Start here ·{" "}
                    {finding.prior === 1
                      ? "call before the missed visit"
                      : "longest recording before the missed visit"}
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
  market,
  overview = false,
  watch = false,
}: {
  r: Row;
  b: Business;
  days: Range;
  goal: Goal;
  journal: Journal;
  save: Save;
  market: string;
  overview?: boolean;
  watch?: boolean;
}) {
  const ask = useServerFn(askDoctor),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [chat, setChat] = useState<{ question: string; answer: string }[]>([]),
    [saved, setSaved] = useState(false);
  const notes = journal.entries.filter(
    (x) =>
      (overview || x.ad === r.key) && ["Correction", "Result"].includes(x.kind),
  );
  const prompts = watch
    ? [
        [
          "Best hook?",
          "Which creative has the strongest supported hook rate and how many plays and impressions? Compare sample sizes.",
        ],
        [
          "Best hold?",
          "Compare ThruPlays per 3-second play. Which holds attention?",
        ],
        [
          "What should I combine?",
          "Which opening and middle are worth testing together? Give the evidence and limitations.",
        ],
      ]
    : overview
      ? [
          [
            "What should I do today?",
            "Across these ads, what is the single best thing to do today? Check all available history, calls, spend and pending results first.",
          ],
          [
            "Which ad should I bring back?",
            "Which earlier ad is worth trying again? Compare similar uploads, spend and confirmed results. Say if none qualify.",
          ],
          [
            "What should I film?",
            "What one new hook should I film based on these results? Give me the actual words and how to test it.",
          ],
        ]
      : [
          [
            "Why this recommendation?",
            "Why is this the best action for this ad? What would change your mind?",
          ],
          [
            "Ad or follow-up?",
            "Is the problem this ad or the follow-up? Cite the call evidence and gaps.",
          ],
          [
            "Compare older ads",
            "Compare earlier uploads against this ad and explain what changed.",
          ],
        ];
  async function submit(text: string, label = text) {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const answer = await ask({
        data: {
          business: b,
          market,
          watch,
          scope: overview ? "business" : "ad",
          id: r.key,
          days,
          goal,
          question: text.trim(),
          script: false,
          notes: [
            ...notes
              .slice(0, 6)
              .map((e) => e.name + " · " + e.kind + " · " + e.text),
            ...chat
              .slice(-3)
              .flatMap((m) => ["Owner · " + m.question, "Astra · " + m.answer]),
          ].map((t) => t.slice(0, 2200)),
        },
      });
      setChat((old) => [...old, { question: label, answer }]);
      setQ("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={overview ? "dd-ask" : "dd-panel dd-ask"}
      aria-label="Ask Astra"
    >
      {!overview && (
        <>
          <h3>Ask Astra about this ad</h3>
          <p>
            {r.move.title} · {r.move.why}
          </p>
          {!!notes.length && (
            <details>
              <summary>Saved notes ({notes.length})</summary>
              {notes.map((n) => (
                <p key={n.date}>{n.text}</p>
              ))}
            </details>
          )}
        </>
      )}
      <div aria-live="polite">
        {chat.map((turn, i) => (
          <div className="dd-reply" key={i}>
            <b>{turn.question}</b>
            <p className="dd-pre">{turn.answer}</p>
          </div>
        ))}
        {busy && (
          <p className="dd-wait">
            <LoaderCircle size={16} className="dd-spin" />
            Checking all available history…
          </p>
        )}
      </div>
      {error && (
        <p className="dd-warn" role="alert">
          {error}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(q);
        }}
      >
        <div className="dd-compose">
          <Sparkles size={17} />
          <textarea
            rows={1}
            maxLength={2000}
            aria-label={
              overview ? "Ask Astra about your ads" : "Ask Astra about this ad"
            }
            value={q}
            disabled={busy}
            placeholder={
              chat.length
                ? "Ask a follow-up…"
                : overview
                  ? "Ask Astra about your ads…"
                  : "Ask about this ad…"
            }
            onChange={(e) => {
              setSaved(false);
              setQ(e.target.value);
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void submit(q);
              }
            }}
          />
          <button
            disabled={busy || !q.trim()}
            className="dd-send"
            aria-label="Ask Astra"
            title="Ask Astra"
          >
            <ArrowUp size={18} />
          </button>
        </div>
        {!q && !chat.length && (
          <div className="dd-suggestions">
            {prompts.map(([title, text]) => (
              <button
                type="button"
                disabled={busy}
                key={title}
                onClick={() => void submit(text, title)}
              >
                {title}
              </button>
            ))}
          </div>
        )}
        {q.trim() && (
          <div className="dd-sendhelp">
            <small>Enter to ask · Leave out client details</small>
            {!overview && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  save(q, "Correction", r);
                  setQ("");
                  setSaved(true);
                }}
              >
                <BookOpen size={14} />
                Save as a correction
              </button>
            )}
          </div>
        )}
        {saved && (
          <small role="status">
            Saved for future questions on this device.
          </small>
        )}
      </form>
    </section>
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
