import { Fragment, useEffect, useState, useMemo, useRef } from "react";
import {
  ArrowDown,
  X,
  ArrowUp,
  ChevronRight,
  ChevronDown,
  Search,
  Video,
  MapPin,
  LoaderCircle,
  CircleHelp,
  Play,
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { getWatchStats } from "@/lib/ad-doctor/doctor.functions";
import { type Feed, type Row } from "@/lib/ad-doctor/engine";
import { activity, status, count } from "@/lib/ad-doctor/workspace";
import {
  leaderboard,
  citySections,
  matchesSearch,
  blendedShowCost,
  showStatus,
  showTargets,
  type ShowTotals,
  codeFor,
  cash,
  formula,
  percent,
  names,
  sortBy,
  priority,
  importedVideo,
  type VideoCounts,
  type CreativeRow,
  type Sort,
  type Order,
} from "@/lib/ad-doctor/leaderboard";

import { Preview } from "./AdPreview";
import { ShowCost } from "./ShowCost";

function display(key: Order, value: number | null) {
  if (value === null) return "—";
  if (["hook", "hold", "rate"].includes(key)) return percent(value);
  if (["cpb", "cps", "spend", "cpp"].includes(key)) return cash(value);
  return value.toLocaleString("en-AU");
}
const performance: Order[] = [
  "spend",
  "leads",
  "booked",
  "rate",
  "cpb",
  "shows",
  "cps",
];
const films: Order[] = [
  "impressions",
  "hooks",
  "hook",
  "holds",
  "hold",
  "booked",
];
const acquisition: Order[] = [
  "spend",
  "leads",
  "booked",
  "rate",
  "cpb",
  "signed",
  "paid",
  "cpp",
];
function valueHint(x: CreativeRow["stats"], k: Order) {
  const insufficient = "No verified result for this calculation";
  if (k === "spend" && x.spendUnavailable)
    return "Ad confirmed by Meta export. No spend history available.";
  if (x[k] === null) return insufficient;
  switch (k) {
    case "rate":
      return x.booked + " booked ÷ " + x.leads + " enquiries × 100";
    case "cpb":
      return cash(x.spend) + " ÷ " + x.booked + " booked";
    case "cps":
      return formula(x);
    case "cpp":
      return cash(x.spend) + " ÷ " + x.paid + " signed and paid";
    case "hook":
      return (
        x.hooks +
        " three-second plays ÷ " +
        x.impressions +
        " impressions × 100"
      );
    case "hold":
      return x.holds + " ThruPlays ÷ " + x.hooks + " three-second plays × 100";
    default:
      return names[k];
  }
}
function Line({
  business,
  entry,
  columns,
  sort,
  video,
  open,
  all,
  needsID,
}: {
  business: Feed["business"];
  entry: CreativeRow;
  columns: Order[];
  sort: Sort;
  video: boolean;
  open: (a: Row) => void;
  all: boolean;
  needsID: boolean;
}) {
  const { source: a, stats: x, rows } = entry;
  const [expanded, set] = useState(false);
  const multi = rows.length > 1;
  const sub = [
    x.spendUnavailable ? "Spend unavailable" : "",
    multi ? count(rows.length, "upload") : "",
    needsID ? codeFor(a) : "",
    entry.markets.length > 1
      ? entry.markets.join(" · ")
      : all && a.city
        ? a.city
        : "",
    !multi && a.set !== a.name && a.set !== a.campaign ? a.set : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const toggle = () => set((v) => !v);
  const live = rows.some((r) => r.live === true);
  const rowStatus = live
    ? "Active"
    : rows.every((r) => r.live === false)
      ? "Not delivering"
      : "Delivery unknown";
  return (
    <Fragment>
      <tr className="lb-entry" data-open={expanded} onClick={toggle}>
        <th scope="row">
          <div className="lb-item">
            <span
              className="lb-position"
              data-leader={entry.rank === 1 && !!x[sort.by]}
            >
              {entry.rank ?? "–"}
            </span>
            <Preview ad={a} business={business} />
            <button
              className="lb-expand"
              aria-expanded={expanded}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
            >
              <span className="lb-identity">
                <strong>{a.name}</strong>
                <small title={sub}>
                  <i data-live={live} title={rowStatus} />
                  <span className="lb-reader">{rowStatus} </span>
                  {sub || codeFor(a)}
                </small>
              </span>
              <ChevronDown className="lb-reveal" size={15} />
            </button>
          </div>
        </th>
        {columns.map((k) => (
          <td
            key={k}
            data-key={k}
            data-active={sort.by === k}
            data-empty={x[k] === null}
            title={k === "cps" ? undefined : valueHint(x, k)}
          >
            <span className="lb-mobile-key">{names[k]}</span>
            {k === "cps" ? (
              <ShowCost stats={x} value={x.cps} />
            ) : (
              <b>
                {display(k, k === "spend" && x.spendUnavailable ? null : x[k])}
              </b>
            )}
            {(k === "rate" || k === "hook" || k === "hold") &&
              x[k] !== null && (
                <span className="lb-meter" aria-hidden="true">
                  <i style={{ width: Math.min(100, x[k]! * 100) + "%" }} />
                </span>
              )}
          </td>
        ))}
      </tr>
      {expanded && (
        <tr className="lb-details">
          <td colSpan={columns.length + 1}>
            <div className="lb-breakdown">
              <div className="lb-formula">
                {video ? (
                  <>
                    <span>
                      {x.hook !== null
                        ? valueHint(x, "hook") + " = " + percent(x.hook)
                        : "Hook rate unavailable"}
                    </span>
                    <span>
                      {x.hold !== null
                        ? valueHint(x, "hold") + " = " + percent(x.hold)
                        : "Hold rate unavailable"}
                    </span>
                    {x.invalid && (
                      <span>Meta counts conflict. Rates withheld.</span>
                    )}
                  </>
                ) : (
                  <>
                    {(
                      [
                        "rate",
                        "cpb",
                        columns.includes("paid") ? "cpp" : "cps",
                      ] as Order[]
                    ).map(
                      (k) =>
                        x[k] !== null && (
                          <span key={k}>
                            {k === "cps" && x.resolved < x.booked
                              ? "Estimated · "
                              : ""}
                            {valueHint(x, k)} ={" "}
                            {display(
                              k,
                              k === "spend" && x.spendUnavailable ? null : x[k],
                            )}
                          </span>
                        ),
                    )}
                    {x.pending > 0 && <span>{x.pending} pending</span>}
                  </>
                )}
              </div>
              {rows.map((r) => (
                <button
                  className="lb-upload"
                  key={r.key}
                  onClick={() => open(r)}
                >
                  <span>
                    <strong>{r.name}</strong>
                    <small>
                      {[
                        r.city,
                        r.set && r.set !== r.campaign && "Ad set · " + r.set,
                        r.campaign && "Campaign · " + r.campaign,
                        status(r),
                        r.id ? "Ad " + r.id : "Unverified upload",
                        r.video
                          ? "Video " + r.video
                          : r.creative
                            ? "Creative " + r.creative
                            : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <span>
                    <small>
                      {r.spendUnavailable
                        ? "Spend unavailable"
                        : cash(r.now.spend) + " spent"}{" "}
                      · {r.now.booked} booked
                    </small>{" "}
                    View ad <ChevronRight size={14} />
                  </span>
                </button>
              ))}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function BlendedCost({
  stats,
  business,
  overall = false,
  filtered = false,
}: {
  stats: ShowTotals;
  business: Feed["business"];
  overall?: boolean;
  filtered?: boolean;
}) {
  const target = showTargets[business];
  const status = showStatus(stats.cps, business);
  const partial = stats.missing > 0;
  const label = overall
    ? filtered
      ? "Filtered cost per show"
      : "Overall cost per show"
    : "Cost / show";
  return (
    <div
      className={overall ? "lb-blended" : "lb-city-cost"}
      data-tone={status?.tone}
    >
      <div className="lb-cost-main">
        <span className="lb-cost-label">{label}</span>
        <div className="lb-cost-value">
          <ShowCost stats={stats} value={stats.cps} />
          {status && <span className="lb-cost-status">{status.label}</span>}
          {stats.cps === null && (
            <span className="lb-cost-empty">
              {partial && !stats.spend
                ? "Spend unavailable"
                : stats.resolved
                  ? "No shows"
                  : stats.booked
                    ? "Awaiting results"
                    : "No bookings"}
            </span>
          )}
        </div>
        {overall && target && (
          <span className="lb-cost-target">
            Goal ${target.goal / 100}
            {target.limit !== undefined && " · Limit $" + target.limit / 100}
          </span>
        )}
        {partial && !!stats.spend && (
          <span className="lb-cost-partial">
            {count(stats.missing, "ad")} excluded · missing spend
          </span>
        )}
      </div>
      {overall && (
        <dl className="lb-cost-basis">
          <div>
            <dt>Spend</dt>
            <dd>{partial && !stats.spend ? "—" : cash(stats.spend)}</dd>
          </div>
          <div>
            <dt>Booked</dt>
            <dd>{stats.booked}</dd>
          </div>
          <div>
            <dt>Cost / booking</dt>
            <dd>{cash(stats.cpb)}</dd>
          </div>
          <div>
            <dt>Attended in period</dt>
            <dd>{stats.attended}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

const cityId = (name: string) => "ad-doctor-city-" + encodeURIComponent(name);
function jumpToCity(name: string) {
  const section = document.getElementById(cityId(name));
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: "start" });
}

export function Board({
  feed,
  rows,
  days,
  from,
  video,
  open,
  all,
  setAll,
  marketFilter,
  clearMarket,
  showHistory,
  query,
  search,
  refresh,
}: {
  feed: Feed;
  rows: Row[];
  days: number;
  from: string;
  video: boolean;
  open: (a: Row) => void;
  all: boolean;
  setAll: (value: boolean) => void;
  marketFilter: string;
  clearMarket: () => void;
  showHistory: () => void;
  query: string;
  search: (v: string) => void;
  refresh: number;
}) {
  const partner = feed.business === "partners";
  const standard = priority(partner);
  // Board is keyed by tab, so a sort chosen here never sticks to another board.
  const [sort, order] = useState<Sort>(standard);
  const custom = sort.by !== standard.by || sort.asc;
  const columns: Order[] = video
    ? [...films, standard.by]
    : partner
      ? acquisition
      : performance;
  const rankingOptions = [
    standard.by,
    ...columns.filter((k) => k !== standard.by),
  ];
  const [inactive, showInactive] = useState(false);
  const read = useServerFn(getWatchStats);
  const [metrics, setMetrics] = useState<{
    key: string;
    values: VideoCounts[];
    error: boolean;
  }>();
  const request = [feed.business, days, feed.today, refresh].join("/");
  useEffect(() => {
    if (!video || partner) return;
    let alive = true;
    read({ data: { business: feed.business, days } })
      .then((result) => {
        if (result.today !== feed.today) throw Error("New day");
        if (alive)
          setMetrics({ key: request, values: result.values, error: false });
      })
      .catch(() => {
        if (alive) setMetrics({ key: request, values: [], error: true });
      });
    return () => {
      alive = false;
    };
  }, [video, request, partner, days, feed.business, feed.today, read]);
  const fallback = metrics?.key === request && metrics.error;
  const loading = video && !partner && metrics?.key !== request;
  const counts = useMemo(
    () =>
      !video
        ? []
        : partner || fallback
          ? importedVideo(feed.delivery, from, feed.today)
          : metrics?.key === request
            ? metrics.values
            : [],
    [partner, video, from, feed, metrics, request, fallback],
  );
  const term = query.trim().toLowerCase();
  const active = useMemo(() => rows.filter(activity), [rows]);
  const legalCities = feed.business === "legal" && !all;
  const visible = inactive || (!active.length && !legalCities) ? rows : active;
  const groups = useMemo(() => {
    const ranked = leaderboard(visible, counts, all, sort, partner)
      .map((group) => ({
        ...group,
        entries: group.entries.filter((e) =>
          e.rows.some((r) => matchesSearch(r, term)),
        ),
      }))
      .filter((c) => c.entries.length);
    return legalCities && days ? citySections(ranked, rows, term) : ranked;
  }, [visible, counts, all, sort, partner, term, legalCities, days, rows]);
  const pendingCity = useRef<string | null>(null);
  const viewHistory = (city: string) => {
    pendingCity.current = city;
    showHistory();
  };
  useEffect(() => {
    if (!days && !loading && pendingCity.current) {
      jumpToCity(pendingCity.current);
      pendingCity.current = null;
    }
  }, [days, loading, groups]);
  const items = groups.flatMap((g) => g.entries);
  const byCity = !partner && !all && !video;
  const noWatch = items.every(
    (e) => e.stats.hook === null && e.stats.hold === null,
  );
  const change = (key: Order) => order(sortBy(key, sort, partner));
  return (
    <section className="lb">
      <div className="lb-tools">
        {!partner && (
          <div className="lb-toggle" role="group" aria-label="Group creatives">
            <button aria-pressed={all} onClick={() => setAll(true)}>
              All cities
            </button>
            <button aria-pressed={!all} onClick={() => setAll(false)}>
              By city
            </button>
          </div>
        )}
        <label className="lb-find">
          <Search size={15} />
          <input
            aria-label="Search ads"
            type="search"
            placeholder="Find a creative"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="lb-sort" role="group" aria-label="Leaderboard order">
          <label>
            <span>Rank by</span>
            <select
              aria-label="Rank by"
              value={sort.by}
              onChange={(e) => change(e.target.value as Order)}
            >
              {rankingOptions.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </label>
          <button
            className="lb-direction"
            title={sort.asc ? "Switch to high to low" : "Switch to low to high"}
            onClick={() => order({ ...sort, asc: !sort.asc })}
          >
            {sort.asc ? (
              <ArrowUp aria-hidden size={15} />
            ) : (
              <ArrowDown aria-hidden size={15} />
            )}
            {sort.asc ? "Low to high" : "High to low"}
          </button>
          {custom && (
            <button
              className="lb-reset"
              title={"Rank by " + names[standard.by] + ", high to low"}
              onClick={() => order(standard)}
            >
              Reset sort
            </button>
          )}
        </div>
      </div>
      {marketFilter && (
        <button className="lb-selected-city" onClick={clearMarket}>
          {marketFilter} only <X size={14} aria-hidden /> Show all cities
        </button>
      )}
      {legalCities && !loading && groups.length > 1 && (
        <nav className="lb-cities" aria-label="Jump to city">
          {groups.map(({ city, entries }) => (
            <button
              key={city}
              aria-controls={cityId(city)}
              onClick={() => jumpToCity(city)}
            >
              <strong>{city}</strong>
              <span>
                {entries.length
                  ? entries.reduce((sum, e) => sum + e.stats.shows, 0) +
                    " attended"
                  : "No activity"}
              </span>
              <ArrowDown size={13} aria-hidden />
            </button>
          ))}
        </nav>
      )}
      {byCity && items.length > 0 && (
        <BlendedCost
          stats={blendedShowCost(items)}
          business={feed.business}
          overall
          filtered={!!term || !!marketFilter}
        />
      )}
      {video && (
        <div className="lb-guide">
          <div>
            <Play size={15} />
            <strong>Hook</strong> How often an impression became a 3-second
            play.
          </div>
          <div>
            <Video size={15} />
            <strong>Hold</strong> ThruPlays per 3-second play.
          </div>
        </div>
      )}
      {loading ? (
        <div className="dd-skeleton" role="status">
          <LoaderCircle size={18} className="dd-spin" />
          Getting video plays from Meta…
        </div>
      ) : (
        <>
          {video && (fallback || noWatch) && !!items.length && (
            <p className="dd-warn">
              {fallback
                ? "Live video data unavailable. Showing only complete imported counts. "
                : ""}
              {noWatch
                ? "No verified video rates for these dates. Try a longer period."
                : ""}
            </p>
          )}
          {groups.map(({ city, entries }) => {
            if (!entries.length)
              return (
                <section
                  className="lb-city lb-quiet"
                  key={city}
                  id={cityId(city)}
                  tabIndex={-1}
                >
                  <div className="lb-title">
                    <h2>
                      <MapPin size={17} />
                      {city}
                    </h2>
                    <small>No spend or enquiries in this period</small>
                    <button onClick={() => viewHistory(city)}>
                      View all time
                    </button>
                  </div>
                </section>
              );
            const namesInCity = entries.map((e) =>
              e.source.name.trim().toLowerCase(),
            );
            return (
              <section
                className="lb-city"
                key={city}
                id={cityId(city)}
                tabIndex={-1}
              >
                <div className="lb-title">
                  <h2>
                    {!partner && !all && <MapPin size={17} />}
                    {city}
                  </h2>
                  <small>{count(entries.length, "creative")}</small>
                  {byCity && (
                    <BlendedCost
                      stats={blendedShowCost(entries)}
                      business={feed.business}
                    />
                  )}
                </div>
                <div className="lb-grid">
                  <table
                    aria-label={
                      city +
                      " " +
                      (video ? "Hook and hold" : "creative leaderboard")
                    }
                  >
                    <thead>
                      <tr>
                        <th scope="col">Creative</th>
                        {columns.map((k) => (
                          <th
                            key={k}
                            data-stat={k}
                            scope="col"
                            aria-sort={
                              sort.by === k
                                ? sort.asc
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <button onClick={() => change(k)}>
                              {names[k]}
                              {sort.by === k &&
                                (sort.asc ? (
                                  <ArrowUp size={13} />
                                ) : (
                                  <ArrowDown size={13} />
                                ))}
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((e) => (
                        <Line
                          business={feed.business}
                          key={e.id}
                          entry={e}
                          columns={columns}
                          sort={sort}
                          open={open}
                          video={video}
                          all={all}
                          needsID={
                            namesInCity.filter(
                              (x) => x === e.source.name.trim().toLowerCase(),
                            ).length > 1
                          }
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
          {!groups.length && (
            <div className="dd-empty">
              {term
                ? "No creative matches this search."
                : "No ads in this selection."}
              {term && <button onClick={() => search("")}>Clear search</button>}
            </div>
          )}
        </>
      )}
      <div className="lb-bottom">
        {rows.length > active.length && (active.length > 0 || legalCities) && (
          <button className="dd-link" onClick={() => showInactive(!inactive)}>
            {inactive
              ? "Hide inactive uploads"
              : "Include " +
                count(rows.length - active.length, "upload") +
                " with no activity"}
          </button>
        )}
        <details>
          <summary>
            <CircleHelp size={14} /> How the rankings work
          </summary>
          <p>
            Matching video IDs are grouped together. Where a video ID is
            unavailable, the same creative ID can link uploads. Separate IDs
            stay separate even when names match. Select a row to check each
            upload. Select its picture to preview it.
          </p>
          {video ? (
            <p>
              Hook = 3-second plays ÷ impressions × 100. Hold = ThruPlays ÷
              3-second plays × 100. A ThruPlay is 15 seconds or completion for a
              shorter video. These are viewing signals, not proof of which scene
              kept people watching. Missing counts show a dash.
            </p>
          ) : (
            <p>
              Book rate = booked ÷ enquiries × 100. Bookings follow the original
              enquiry date. Pending bookings do not count as attended.{" "}
              {!partner &&
                "Cost per show uses the average booking cost divided by the share who attended among visits due in the period with a recorded outcome. ≈ means some bookings are excluded. Select the eye for the calculation. "}
              {partner
                ? "Acquisition counts a firm once it has signed and paid."
                : feed.business === "hair"
                  ? "The standard fee is $800 plus GST per billable show."
                  : "The standard fee is $1,850 plus GST per billable show."}{" "}
              A dash means the result can’t be calculated.
            </p>
          )}
        </details>
      </div>
    </section>
  );
}
