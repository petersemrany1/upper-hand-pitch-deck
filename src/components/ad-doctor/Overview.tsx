import { useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Video,
  Image as Photo,
  ChartNoAxesColumn,
  CircleHelp,
  Search,
  Check,
  PhoneCall,
} from "lucide-react";
import {
  money,
  pct,
  type Feed,
  type Row,
  type Stats,
} from "@/lib/ad-doctor/engine";
import {
  activity,
  asDay,
  cashView,
  count,
  labelFor,
  nextStep,
  status,
  type Step,
} from "@/lib/ad-doctor/workspace";

export function Preview({ ad }: { ad: Row }) {
  const [error, setError] = useState("");
  const Icon = ad.video ? Video : Photo;
  return (
    <span className="dd-preview" aria-hidden="true">
      {ad.thumbnail && ad.thumbnail !== error ? (
        <img
          alt=""
          referrerPolicy="no-referrer"
          src={ad.thumbnail}
          loading="lazy"
          onError={() => setError(ad.thumbnail ?? "")}
        />
      ) : (
        <Icon size={18} />
      )}
    </span>
  );
}
export function Recommendation({
  ad,
  feed,
  act,
  details,
}: {
  ad: Row;
  feed: Feed;
  act: (step: Step) => void;
  details: () => void;
}) {
  const step = nextStep(ad, feed.business === "partners", feed.today);
  return (
    <div className="dd-lead">
      <div className="dd-eyebrow">
        <Sparkles size={16} /> Astra’s recommendation
      </div>
      <h2>{step.title}</h2>
      <div className="dd-feature-name">
        <Preview ad={ad} />
        <span>{ad.name}</span>
      </div>
      <p>{step.why}</p>
      <div className="dd-actions">
        <button className="dd-go" onClick={() => act(step)}>
          {step.button}
          <ArrowRight size={16} />
        </button>
        {step.panel !== "evidence" && (
          <button className="dd-text" onClick={details}>
            {ad.move.basis === "Single no-show" && ad.life.leads > ad.now.leads
              ? "Compare runs"
              : "See why"}{" "}
            <ChevronRight size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
export function Outcome({
  total: s,
  feed,
  from,
  guarded,
  goMissed,
}: {
  total: Stats;
  feed: Feed;
  from: string;
  guarded: boolean;
  goMissed: () => void;
}) {
  const partner = feed.business === "partners",
    bottom = cashView(s, partner, guarded);
  const metrics: [string, number][] = [
    ["Enquiries", s.leads],
    ["Booked", s.booked],
    ...(partner
      ? ([
          ["Signed", s.signed],
          ["Signed & paid", s.paid],
        ] as [string, number][])
      : ([["Attended", s.shows]] as [string, number][])),
  ];
  const unresolved = partner ? s.signed - s.paid : s.pending;
  return (
    <section className="dd-results" aria-label="Results across all matched ads">
      <div className="dd-topline">
        <h3>
          <ChartNoAxesColumn size={18} /> Results
        </h3>
        <small>
          {from || feed.start
            ? asDay(from || feed.start!) + " – " + asDay(feed.today)
            : "All available"}
        </small>
      </div>
      <div className="dd-outcomes">
        {metrics.map(([title, v]) => (
          <div key={title}>
            <span>{title}</span>
            <span
              className="dd-track"
              title={v + " of " + s.leads + " enquiries"}
            >
              <i
                style={{
                  width: s.leads
                    ? Math.min(100, (v / s.leads) * 100) + "%"
                    : "0%",
                }}
              />
            </span>
            <b>{v.toLocaleString("en-AU")}</b>
          </div>
        ))}
      </div>
      <div className="dd-outcome-info">
        {!partner && s.misses > 0 && (
          <button onClick={goMissed}>
            <PhoneCall size={13} />
            {count(s.misses, "no-show")} <ChevronRight size={14} />
          </button>
        )}
        {!!unresolved && (
          <small>
            {unresolved}{" "}
            {partner
              ? "awaiting payment checks"
              : "awaiting attendance results"}
          </small>
        )}
        {!unresolved && !s.misses && s.leads > 0 && (
          <small>
            {partner
              ? pct(s.paid, s.leads) + " of enquiries signed and paid"
              : pct(s.shows, s.leads) + " of enquiries attended"}
          </small>
        )}
      </div>
      <dl className="dd-ledger">
        <div>
          <dt>Ad spend</dt>
          <dd>{money(s.spend)}</dd>
        </div>
        <div>
          <dt>
            {partner
              ? "Payments recorded"
              : s.estimated
                ? "Est. attendance fees"
                : "Attendance fees"}
          </dt>
          <dd>{money(s.amount)}</dd>
        </div>
        <div className="dd-bottomline">
          <dt>{bottom.label}</dt>
          <dd data-positive={bottom.value !== null && bottom.value > 0}>
            {money(bottom.value)}
          </dd>
        </div>
      </dl>
      <small>{bottom.hint}</small>
      <details className="dd-calc">
        <summary>
          <CircleHelp size={14} /> How this is calculated
          <ChevronDown size={14} />
        </summary>
        <p>
          Enquiries are grouped by the day they came in. Later bookings and
          payments stay with the original enquiry.
        </p>
        {partner ? (
          <p>
            Only firms with a signature and verified payment count as paid.
            Repeat packs are tracked separately. Appointment fees are excluded.
          </p>
        ) : (
          <>
            <p>
              Each confirmed billable attendance earns the clinic or firm rate.
              Missed appointments earn $0.{" "}
              {s.estimated
                ? "Some rates use current clinic prices or a weighted pack price."
                : ""}
            </p>
            {bottom.value !== null && (
              <p>
                {money(s.amount)} in fees − {money(s.spend)} spent on ads ={" "}
                {money(bottom.value)} before staffing and overheads.
              </p>
            )}
            {s.labour !== null && s.contribution !== null && !guarded ? (
              <p>
                After {money(s.labour)} in estimated wages and bonuses, the
                estimated contribution is {money(s.contribution)} before
                overheads, credits and refunds.
              </p>
            ) : (
              <p>
                Estimated contribution is unavailable until staff costs, fees
                and spend are verified.
              </p>
            )}
          </>
        )}
      </details>
    </section>
  );
}

export function AdList({
  rows,
  open,
  partner,
  full,
  expand,
  query,
  search,
}: {
  rows: Row[];
  open: (a: Row) => void;
  partner: boolean;
  full: boolean;
  expand: () => void;
  query: string;
  search: (q: string) => void;
}) {
  const [filter, setFilter] = useState("all"),
    [order, setOrder] = useState("priority");
  const active = rows.filter(activity);
  const q = query.toLowerCase().trim();
  const selected = full
    ? rows.filter(
        (a) =>
          (filter === "all" ||
            (filter === "live" && a.live === true) ||
            (filter === "period" && activity(a)) ||
            (filter === "off" && a.live === false)) &&
          [a.name, a.campaign, a.set, a.id].some((x) =>
            x.toLowerCase().includes(q),
          ),
      )
    : active.slice(0, 5);
  if (full && order !== "priority")
    selected.sort((a, b) =>
      order === "spend"
        ? b.now.spend - a.now.spend
        : order === "outcome"
          ? partner
            ? b.now.paid - a.now.paid
            : b.now.shows - a.now.shows
          : (b.now.amount ?? -1) - (a.now.amount ?? -1),
    );
  return (
    <section className="dd-catalog">
      <div className="dd-bar">
        <h3>
          {full ? "All ads" : "Ad performance"}
          <span>{full ? selected.length : active.length}</span>
        </h3>
        {!full && (
          <button className="dd-link" onClick={expand}>
            View all {rows.length} ads <ArrowRight size={15} />
          </button>
        )}
      </div>
      {full && (
        <div className="dd-browse">
          <label>
            <Search size={16} />
            <input
              aria-label="Search ads"
              placeholder="Search ad, campaign or ID"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select
            value={filter}
            aria-label="Filter ads"
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All ads</option>
            <option value="live">Active</option>
            <option value="period">With activity</option>
            <option value="off">Not delivering</option>
          </select>
          <select
            value={order}
            aria-label="Sort ads"
            onChange={(e) => setOrder(e.target.value)}
          >
            <option value="priority">Priority first</option>
            <option value="spend">Highest spend</option>
            <option value="outcome">
              {partner ? "Most paid" : "Most attended"}
            </option>
            <option value="value">
              {partner ? "Highest receipts" : "Highest fees"}
            </option>
          </select>
        </div>
      )}
      {selected.length ? (
        <div className="dd-grid">
          <div className="dd-cols" aria-hidden="true">
            <span>Ad</span>
            <span>Spend</span>
            <span>Enquiries</span>
            <span>Booked</span>
            <span>{partner ? "Paid" : "Attended"}</span>
            <span>{partner ? "Payments" : "Show value"}</span>
            <span>Next step</span>
            <span />
          </div>
          {selected.map((a) => (
            <button className="dd-ad" key={a.key} onClick={() => open(a)}>
              <span className="dd-id">
                <Preview ad={a} />
                <span>
                  <b>{a.name}</b>
                  <small>
                    <i data-live={a.live} />
                    {status(a)}
                    {a.city || a.set ? " · " + (a.city || a.set) : ""}
                  </small>
                </span>
              </span>
              {(
                [
                  ["Spend", money(a.now.spend)],
                  ["Enquiries", a.now.leads],
                  ["Booked", a.now.booked],
                  [
                    partner ? "Paid" : "Attended",
                    partner ? a.now.paid : a.now.shows,
                  ],
                  [partner ? "Payments" : "Show value", money(a.now.amount)],
                ] as const
              ).map(([name, value]) => (
                <span key={name} className="dd-cell">
                  <small>{name}</small>
                  {value}
                </span>
              ))}
              <span className="dd-result">
                <span className={"dd-tag dd-" + a.move.action.split(" ")[0]}>
                  {labelFor(a)}
                </span>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div className="dd-empty">
          {full
            ? "No ads match these filters."
            : "No spend or enquiries in this period."}
          {full && (
            <button
              onClick={() => {
                search("");
                setFilter("all");
              }}
            >
              <Check size={14} />
              Clear filters
            </button>
          )}
        </div>
      )}
    </section>
  );
}
