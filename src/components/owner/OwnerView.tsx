import { OwnerFinance } from "./OwnerFinance";
import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Waves,
  Moon,
  Pencil,
  RefreshCw,
  Scale,
  Sun,
  Sunrise,
  Target,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { APP_TIMEZONE, sydneyTodayISO } from "@/lib/timezone";
import { BUSINESS_LABEL } from "@/lib/business";
import {
  ALLOWED_SHOW_RATE,
  COST_PER_SHOW_GOAL,
  LEAD_BOOKING_GOAL,
  LEGAL_GOAL_YEAR,
  MARKETING_SHARE,
  PRICE_PER_SHOW,
  goalForBiz,
  legalYear,
  monthName,
  oneIn,
  overall,
  ratio,
  showRate,
  type Biz,
  type BusinessPeriod,
  type OwnerReport,
  type MonthActivity,
} from "@/lib/owner-dashboard";
import { conversion, goal as callGoal, holdRate, type CallRates } from "@/lib/sales-manager/model";
import { dateLabel, type Span } from "@/lib/sales-manager/period";
import { BusinessDates, type Selection } from "./BusinessDates";
import "./owner.css";

type SaveGoal = (business: Biz, month: string, shows: number) => Promise<void>;
type Props = {
  period?: {
    choice: Selection;
    change: (next: Selection) => void;
    span: Span;
    rows?: Record<Biz, BusinessPeriod | undefined>;
  };
  rates?: Record<Biz, CallRates>;
  rateError?: boolean;
  ratesLoading?: boolean;
  now: Date;
  hair?: OwnerReport;
  legal?: OwnerReport;
  fetching: boolean;
  errors: Record<Biz, boolean>;
  updated: number;
  refresh: () => void;
  saveGoal: SaveGoal;
};
type Detail = "sales" | "marketing" | "goals";
const count = (n: number) => n.toLocaleString("en-AU");
const cash = (value: number, exact = false) =>
  "$" +
  value.toLocaleString("en-AU", {
    minimumFractionDigits: exact ? 2 : 0,
    maximumFractionDigits: exact ? 2 : 0,
  });
const percent = (value: number | null) =>
  value === null ? "—" : value.toLocaleString("en-AU", { style: "percent", maximumFractionDigits: 1 });
const multiple = (value: number | null) => (value === null ? "—" : value.toFixed(2) + "×");
const business = (biz: Biz) => BUSINESS_LABEL[biz];
const tone = (value: number | null, target: number, low = false) =>
  value === null ? "" : (low ? value <= target : value >= target) ? "good" : "short";
const dateText = (day: string) => Number(day.slice(8)) + " " + monthName(day).slice(0, 3);

export function OwnerView({
  period,
  rates,
  rateError,
  ratesLoading,
  now,
  hair,
  legal,
  updated,
  fetching,
  errors,
  refresh,
  saveGoal,
}: Props) {
  const today = sydneyTodayISO(now),
    month = monthName(today);
  const hour = +now.toLocaleTimeString("en-GB", {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    hourCycle: "h23",
  });
  const [greeting, Icon] =
    hour < 12
      ? (["Good morning", Sunrise] as const)
      : hour < 17
        ? (["Good afternoon", Sun] as const)
        : (["Good evening", Moon] as const);
  const date = now.toLocaleDateString("en-AU", {
    timeZone: APP_TIMEZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = updated
    ? new Date(updated).toLocaleTimeString("en-AU", {
        timeZone: APP_TIMEZONE,
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
  const stale = (hair && errors.hair) || (legal && errors.legal);
  return (
    <div className="owner-home">
      <div className="oh-page">
        <header className="oh-welcome">
          <h1>
            {greeting}, Peter <Icon aria-hidden size={27} strokeWidth={1.7} />
          </h1>
          <div className="oh-tools">
            <span className="oh-date">
              <CalendarDays size={15} aria-hidden />
              {date}
            </span>
            {time && (
              <span className="oh-timestamp" role="status">
                {stale ? "Refresh failed · " : "Updated "}
                {time}
              </span>
            )}
            <button
              className="oh-refresh"
              type="button"
              aria-label="Refresh dashboard"
              title="Refresh dashboard"
              disabled={fetching}
              onClick={refresh}
            >
              <RefreshCw size={15} className={fetching ? "oh-spin" : ""} />
            </button>
          </div>
        </header>
        <Highlights month={month} hair={hair?.activity} legal={legal?.activity} />
        <OwnerFinance hair={hair} legal={legal} />
        {period && <BusinessDates today={today} choice={period.choice} change={period.change} />}
        <div className="oh-pair">
          {(["hair", "legal"] as const).map((biz) => (
            <Business
              key={biz + (period ? period.span.from + period.span.through : "")}
              biz={biz}
              report={biz === "hair" ? hair : legal}
              span={period?.span}
              breakdown={period?.rows ? period.rows[biz] : biz === "hair" ? hair : legal}
              rates={rates?.[biz]}
              rateState={rateError ? "error" : ratesLoading ? "loading" : undefined}
              error={errors[biz]}
              refresh={refresh}
              saveGoal={saveGoal}
            />
          ))}
        </div>
        <Year report={legal} error={errors.legal} saveGoal={saveGoal} />
      </div>
    </div>
  );
}

function DailyBars({
  hair,
  legal,
  month,
  label,
}: {
  hair: number[];
  legal: number[];
  month: string;
  label: string;
}) {
  const max = Math.max(1, ...hair.map((n, i) => n + legal[i]));
  return (
    <div className="oh-bars" role="img" aria-label={label + " by day in " + month}>
      {hair.map((n, i) => (
        <span key={i} title={`${i + 1} ${month} · Hair ${n} · Legal ${legal[i]}`}>
          <i style={{ height: (legal[i] / max) * 100 + "%" }} />
          <i style={{ height: (n / max) * 100 + "%" }} />
        </span>
      ))}
    </div>
  );
}

function Highlights({ month, hair, legal }: { month: string; hair?: MonthActivity; legal?: MonthActivity }) {
  const total = hair && legal ? overall(hair, legal) : null;
  const rate = total?.rate ?? null;
  return (
    <section className="oh-totals" aria-label={"Both businesses in " + month}>
      {(["shows", "bookings"] as const).map((key) => {
        const title = key === "shows" ? "Shows" : "Bookings";
        const series = key === "shows" ? "dailyShows" : "dailyBookings";
        return (
          <div className="oh-headline" key={key}>
            <div>
              <h2>
                {title} in {month}
              </h2>
              <strong>{total ? count(total[key]) : "—"}</strong>
              <div className="oh-key">
                <span>
                  Hair <b>{hair?.[key] ?? "—"}</b>
                </span>
                <span>
                  Legal <b>{legal?.[key] ?? "—"}</b>
                </span>
              </div>
            </div>
            {hair && legal && (
              <DailyBars hair={hair[series]} legal={legal[series]} month={month} label={title} />
            )}
          </div>
        );
      })}
      <div className="oh-headline oh-overall">
        <div>
          <h2>Overall show rate</h2>
          <strong>{percent(rate)}</strong>
          <div className="oh-key">
            {total && rate !== null
              ? `${total.shows} showed · ${total.missed} missed`
              : total
                ? "No results yet"
                : "—"}
          </div>
        </div>
        <svg className="oh-ring" aria-hidden viewBox="0 0 88 88">
          <circle cx="44" cy="44" r="37" fill="none" stroke="#ffffff21" strokeWidth="8" />
          {rate !== null && rate > 0 && (
            <circle
              cx="44"
              cy="44"
              r="37"
              fill="none"
              stroke="#6ee3c0"
              strokeWidth="8"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={rate * 100 + " 100"}
              transform="rotate(-90 44 44)"
            />
          )}
        </svg>
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  hint,
  state = "",
  aside,
}: {
  label: string;
  value: string;
  hint: ReactNode;
  state?: string;
  aside?: string;
}) {
  return (
    <span className={"oh-metric " + state}>
      <span>{label}</span>
      <span className="oh-value">
        <strong>{value}</strong>
        {aside && <span>{aside}</span>}
      </span>
      <small>{hint}</small>
    </span>
  );
}

function callHint(
  rates: CallRates | undefined,
  state: "loading" | "error" | undefined,
  kind: "hold" | "conversion",
) {
  if (!rates) return state === "loading" ? "Loading…" : "Rates unavailable";
  if (state === "error") return "Last saved · " + dateText(rates.through);
  const [n, d] = kind === "hold" ? [rates.held, rates.answers] : [rates.won, rates.held];
  if (!d) return kind === "hold" ? "No answered calls" : "No conversations";
  return (
    <>
      {count(n)} of {count(d)}
      <span className="oh-call-aim"> · Aim {callGoal[kind]}%</span>
    </>
  );
}

function Business({
  biz,
  report,
  breakdown,
  span,
  rates,
  rateState,
  error,
  refresh,
  saveGoal,
}: {
  biz: Biz;
  report?: OwnerReport;
  span?: Span;
  breakdown?: BusinessPeriod;
  rates?: CallRates;
  rateState?: "loading" | "error";
  error: boolean;
  refresh: () => void;
  saveGoal: SaveGoal;
}) {
  const [open, setOpen] = useState<Detail | null>(null);
  const Icon = biz === "hair" ? Waves : Scale;
  const a = breakdown?.activity,
    s = breakdown?.sales,
    m = breakdown?.marketing;
  const rate = a ? showRate(a.shows, a.missed) : null;
  const converted = s ? ratio(s.converted, s.called) : null;
  const goal = report?.goals ? goalForBiz(biz, report.today.slice(0, 7), report.goals) : null;
  const limit = COST_PER_SHOW_GOAL[biz];
  const cost = m?.cost ?? null;
  const estimate = !!m && cost !== null && m.resolved < m.booked;
  const difference = cost === null ? null : cost - limit;
  const delta =
    difference === null
      ? ""
      : Math.abs(difference) < 0.005
        ? "At target"
        : cash(Math.abs(difference), Math.abs(difference) < 1) + (difference > 0 ? " over" : " under");
  const status = cost === null ? "" : tone(cost, limit, true);
  return (
    <section className={"oh-business oh-" + biz} aria-label={business(biz)}>
      <div className="oh-bizhead">
        <span className="oh-emblem">
          <Icon size={21} strokeWidth={1.85} aria-hidden />
        </span>
        <h2>{business(biz)}</h2>
        {report && breakdown && (
          <button
            className="oh-link"
            onClick={() => setOpen("goals")}
            aria-label={business(biz) + " monthly show goal"}
          >
            {goal
              ? `${monthName(report.today).slice(0, 3)} · ${report.activity.shows} / ${count(goal)} shows`
              : report.goals
                ? "Set goal"
                : "Goal unavailable"}{" "}
            <Pencil size={12} aria-hidden />
          </button>
        )}
      </div>
      {report && a && breakdown ? (
        <>
          <button
            className="oh-section"
            aria-label={business(biz) + " sales breakdown"}
            onClick={() => setOpen("sales")}
          >
            <span className="oh-section-title">
              Sales
              <ChevronRight size={15} aria-hidden />
              {s && s.leads > 0 && (
                <small>
                  {count(s.called)} called · {count(s.leads - s.called)} uncalled
                </small>
              )}
            </span>
            <span className="oh-grid">
              <Metric
                label="Leads booked after a call"
                state={tone(converted, LEAD_BOOKING_GOAL)}
                value={s ? oneIn(s.converted, s.called) : "—"}
                hint={
                  !s ? (
                    "Calls unavailable"
                  ) : !s.leads ? (
                    "No new leads"
                  ) : !s.called ? (
                    "None called yet"
                  ) : (
                    <>
                      {s.converted} of {s.called} leads · Aim 1 in 3
                    </>
                  )
                }
              />
              <Metric
                label="Show rate"
                state={tone(rate, ALLOWED_SHOW_RATE)}
                value={percent(rate)}
                hint={
                  rate === null ? (
                    "No results yet"
                  ) : (
                    <>
                      {a.shows} of {a.shows + a.missed} · Aim {percent(ALLOWED_SHOW_RATE)}
                    </>
                  )
                }
              />
            </span>
            {(rates || rateState) && (
              <span className="oh-grid oh-call-rates">
                <Metric
                  label="Hold rate"
                  value={rates ? holdRate(rates) : "—"}
                  state={rates ? tone(ratio(rates.held, rates.answers), callGoal.hold / 100) : ""}
                  hint={callHint(rates, rateState, "hold")}
                />
                <Metric
                  label="Conversion"
                  value={rates ? conversion(rates) : "—"}
                  state={rates ? tone(ratio(rates.won, rates.held), callGoal.conversion / 100) : ""}
                  hint={callHint(rates, rateState, "conversion")}
                />
              </span>
            )}
          </button>
          <button
            className="oh-section"
            aria-label={business(biz) + " marketing breakdown"}
            onClick={() => setOpen("marketing")}
          >
            <span className="oh-section-title">
              Marketing
              <ChevronRight size={15} aria-hidden />
              <small>
                {m && m.through < (span?.through ?? report.today)
                  ? "Through " + dateText(m.through) + " · "
                  : ""}
                {m ? `${cash(m.spend, true)} spent` : "Spend unavailable"}
              </small>
            </span>
            <span className="oh-grid">
              <Metric
                label={estimate ? "Est. cost per show" : "Cost per show"}
                value={cost === null ? "—" : cash(cost, Math.abs(cost - limit) < 1 && cost !== limit)}
                state={status}
                aside={m?.share != null ? percent(m.share) : undefined}
                hint={
                  !m ? (
                    "Check ad data"
                  ) : !m.spend ? (
                    "No ad spend"
                  ) : cost === null ? (
                    "No ad shows yet"
                  ) : (
                    <>
                      <b>{delta}</b> · {cash(limit)} target
                    </>
                  )
                }
              />
              <Metric
                label="Est. return on ad spend"
                value={multiple(m?.roas ?? null)}
                hint={
                  m?.roas != null ? (
                    <>
                      {m.billable} {m.billable === 1 ? "show" : "shows"} × {cash(PRICE_PER_SHOW[biz])}
                    </>
                  ) : !m ? (
                    "Awaiting ad data"
                  ) : m.spend ? (
                    "Awaiting results"
                  ) : (
                    "No ad spend"
                  )
                }
              />
            </span>
          </button>
          {open && (
            <Details
              biz={biz}
              report={open === "goals" ? report : { ...report, ...breakdown }}
              span={span}
              mode={open}
              rates={rates}
              close={() => setOpen(null)}
              saveGoal={saveGoal}
            />
          )}
        </>
      ) : error ? (
        <div className="oh-placeholder" role="alert">
          Couldn’t load {business(biz)}.{" "}
          <button className="oh-link" onClick={refresh}>
            Retry
          </button>
        </div>
      ) : (
        <div className="oh-placeholder" role="status" aria-label={"Loading " + business(biz)}>
          <div />
          <div />
        </div>
      )}
    </section>
  );
}

function Year({ report, error, saveGoal }: { report?: OwnerReport; error: boolean; saveGoal: SaveGoal }) {
  const [month, setMonth] = useState("");
  const rows = report?.goals ? legalYear(report.legalShows, report.goals) : [];
  const total = rows.reduce((t, r) => t + r.goal, 0);
  const done = rows.reduce((t, r) => t + r.shows, 0);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.goal, r.shows)));
  const current = report?.today.slice(0, 7) ?? "";
  return (
    <section className="oh-year" aria-label={"Legal goal for " + LEGAL_GOAL_YEAR}>
      <div className="oh-goal-heading">
        <h2>
          <Target size={17} aria-hidden />
          Legal goal · {LEGAL_GOAL_YEAR}
        </h2>
        <strong>
          {total ? count(total) : "—"} <small>shows</small>
        </strong>
        {rows.length > 0 && (
          <span>
            {current < rows[0].month
              ? "Starts 1 January"
              : count(done) + " attended · " + percent(done / total)}
          </span>
        )}
      </div>
      <div className="oh-months">
        {rows.map((r) => (
          <button
            key={r.month}
            className={r.month === current ? "current" : ""}
            onClick={() => setMonth(r.month)}
            aria-label={`${monthName(r.month)} ${LEGAL_GOAL_YEAR} · ${r.shows} attended · goal ${r.goal} · edit goal`}
            title={`${monthName(r.month)} · ${r.shows} attended · target ${r.goal} · edit`}
          >
            <b>
              {r.month <= current ? r.shows + "/" : ""}
              {r.goal}
            </b>
            <span className="oh-column">
              <i style={{ height: (100 * r.goal) / max + "%" }} />
              <i style={{ height: (100 * r.shows) / max + "%" }} />
            </span>
            <span>{monthName(r.month).slice(0, 3)}</span>
          </button>
        ))}
        {!rows.length && (error || report) && <p role="status">Goals unavailable</p>}
      </div>
      {month && report && (
        <Details
          mode="goals"
          biz="legal"
          month={month}
          report={report}
          close={() => setMonth("")}
          saveGoal={saveGoal}
        />
      )}
    </section>
  );
}

type DetailsProps = {
  biz: Biz;
  mode: Detail;
  span?: Span;
  rates?: CallRates;
  month?: string;
  report: OwnerReport;
  saveGoal: SaveGoal;
  close: () => void;
};
function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="oh-line">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}
function Details({ biz, mode, month, report, rates, span, close, saveGoal }: DetailsProps) {
  const { today, activity: a, sales: s, marketing: m, goals } = report;
  const key = month ?? today.slice(0, 7),
    fee = PRICE_PER_SHOW[biz];
  const goal = goalForBiz(biz, key, goals);
  const [draft, setDraft] = useState(goal?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const edit = mode === "goals",
    ads = mode === "marketing";
  const title = edit ? "show goal" : ads ? "marketing" : "sales";
  const range = { from: span?.from ?? key + "-01", through: ads && m ? m.through : (span?.through ?? today) };
  const date = edit ? monthName(key) + " " + key.slice(0, 4) : dateLabel(range);
  const current = month ? report.legalShows[Number(month.slice(5)) - 1] : a.shows;
  const submit = async (n: number) => {
    setSaving(true);
    setError(false);
    try {
      await saveGoal(biz, key, n);
      close();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };
  const href = ads
    ? `/numbers?biz=${biz}&view=ads&layout=combined&from=${range.from}&to=${range.through}`
    : `/leaderboard?biz=${biz}`;
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !saving) close();
      }}
    >
      <DialogContent className="oh-dialog" overlayClassName="oh-overlay">
        <div>
          <DialogTitle>
            {BUSINESS_LABEL[biz]} {title}
          </DialogTitle>
          <DialogDescription>{date}</DialogDescription>
        </div>
        {edit ? (
          !goals ? (
            <p>Couldn’t load your saved goals. Refresh to try again.</p>
          ) : (
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                void submit(Number(draft));
              }}
            >
              {key <= today.slice(0, 7) && (
                <Line label="Confirmed shows">
                  {current}
                  {goal ? " of " + goal : ""}
                </Line>
              )}
              {key === today.slice(0, 7) && <Line label="Still to come this month">{a.upcoming}</Line>}
              <label>
                Monthly show goal
                <input
                  required
                  min={1}
                  max={100000}
                  step={1}
                  type="number"
                  inputMode="numeric"
                  value={draft}
                  onChange={(ev) => setDraft(ev.target.value)}
                />
              </label>
              {error && <p role="alert">Couldn’t save your goal. Try again.</p>}
              <div className="oh-actions">
                {goals[biz][key] && (
                  <button type="button" disabled={saving} onClick={() => void submit(0)}>
                    {goalForBiz(biz, key) ? "Restore original goal" : "Clear goal"}
                  </button>
                )}
                <button className="oh-primary" disabled={saving} type="submit">
                  {saving ? "Saving…" : "Save goal"}
                </button>
              </div>
            </form>
          )
        ) : (
          <>
            {ads ? (
              !m ? (
                <p>
                  Ad spend is incomplete or couldn’t be verified. Costs and returns are hidden until the feed
                  is up to date.
                </p>
              ) : m.spend === 0 ? (
                <div>
                  <Line label="Meta spend">{cash(0, true)}</Line>
                  <p>No spend recorded for these dates. Cost per show and return on ad spend don’t apply.</p>
                </div>
              ) : (
                <div>
                  <Line label="Meta spend">{cash(m.spend, true)}</Line>
                  <Line label="Matched enquiries">
                    {m.matched} · {m.unmatched} unmatched
                  </Line>
                  {m.matched > 0 && (
                    <Line label="Cost per matched lead">
                      {cash(m.spend, true)} ÷ {m.matched} = {cash(m.spend / m.matched, true)}
                    </Line>
                  )}
                  <Line label="Ad leads booked">{m.booked}</Line>
                  <Line label="With a result">
                    {m.attended} showed · {m.resolved - m.attended} missed
                  </Line>
                  <Line label="Waiting for a result">{m.booked - m.resolved}</Line>
                  <h3>{m.resolved < m.booked ? "Estimated cost per show" : "Cost per show"}</h3>
                  {m.cost !== null ? (
                    <>
                      <p>
                        {cash(m.spend, true)} ÷ {m.booked} booked × {m.resolved} with results ÷ {m.attended}{" "}
                        shows = <strong>{cash(m.cost, true)}</strong>
                      </p>
                      <p>
                        {cash(m.cost, true)} ÷ {cash(fee)} = {percent(m.share)} of the show fee.
                      </p>
                    </>
                  ) : (
                    <p>Cost needs verified spend and at least one attended appointment.</p>
                  )}
                  {m.booked > m.resolved && (
                    <p>
                      We split spend evenly across ad bookings and exclude the share for future and unmarked
                      visits.
                    </p>
                  )}
                  <Line label="Target">
                    {cash(fee)} × {percent(MARKETING_SHARE)} = {cash(COST_PER_SHOW_GOAL[biz])}
                  </Line>
                  <h3>Return on ad spend so far</h3>
                  {m.roas !== null && (
                    <p>
                      {m.billable} shows × {cash(fee)} ÷ {cash(m.spend, true)} ={" "}
                      <strong>{multiple(m.roas)}</strong>
                    </p>
                  )}
                  <p>
                    Confirmed shows from matched ads in this period at the standard fee before GST, divided by
                    all ad spend. Free and upcoming visits earn $0.
                  </p>
                </div>
              )
            ) : (
              <div>
                <Line label="Bookings made in this period">{a.bookings}</Line>
                <p>
                  Counts each appointment when booked, including older enquiries and visits scheduled for
                  later.
                </p>
                <h3>Booking rate per lead called</h3>
                {s ? (
                  <>
                    <Line label="New enquiries">{s.leads}</Line>
                    <Line label="Called at least once">
                      {s.called} · {s.leads - s.called} uncalled
                    </Line>
                    {s.called > 0 && (
                      <Line label="Booked after a call">
                        {s.converted} ÷ {s.called} = {percent(ratio(s.converted, s.called))}
                      </Line>
                    )}
                    <p>
                      Each new lead counts once, including unanswered calls. Only bookings made after the
                      first dial count here.
                    </p>
                  </>
                ) : (
                  <p>Call data unavailable.</p>
                )}
                <h3>Attendance in this period</h3>
                <Line label="Show rate">
                  {a.shows + a.missed
                    ? `${a.shows} ÷ (${a.shows} + ${a.missed}) = ${percent(showRate(a.shows, a.missed))}`
                    : "No results yet"}
                </Line>
                <Line label="Excluded">
                  {a.upcoming} upcoming · {a.awaiting} unmarked
                </Line>
                <p>
                  Overall show rate combines both businesses’ shows and divides by all shows plus no-shows.
                </p>
                {rates && (
                  <>
                    <h3>Sales calls · {dateLabel(rates)}</h3>
                    <Line label="Hold rate">
                      {rates.answers ? `${rates.held} ÷ ${rates.answers} = ${holdRate(rates)}` : "No answers"}
                    </Line>
                    <p>Conversations divided by answered sales calls. Aim for {callGoal.hold}%.</p>
                    <Line label="Conversion">
                      {rates.held
                        ? `${rates.won} ÷ ${rates.held} = ${conversion(rates)}`
                        : "No conversations"}
                    </Line>
                    <p>
                      Conversations that led to a paid booking divided by all conversations. Aim for{" "}
                      {callGoal.conversion}%. Bookings count here on the call date.
                    </p>
                  </>
                )}
              </div>
            )}
            <a href={href} className="oh-primary">
              {ads ? "View ads" : "View sales leaderboard"}
              <ArrowUpRight size={16} />
            </a>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
