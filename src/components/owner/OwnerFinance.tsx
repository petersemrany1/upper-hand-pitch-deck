import type { Scenario } from "@/lib/owner-outlook";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ALLOWED_SHOW_RATE, PRICE_PER_SHOW, monthName, type OwnerReport } from "@/lib/owner-dashboard";
import { add, amounts, monthDays, units, type Amount, type FeeGroup } from "@/lib/owner-finance";

type Reports = { hair: OwnerReport; legal: OwnerReport };
const money = (cents: Amount, precise = false) =>
  cents == null
    ? "—"
    : (cents / 100).toLocaleString("en-AU", {
        style: "currency",
        currency: "AUD",
        minimumFractionDigits: precise ? 2 : 0,
        maximumFractionDigits: precise ? 2 : 0,
      });
const pct = (v: number) => v.toLocaleString("en-AU", { style: "percent", maximumFractionDigits: 1 });
const margin = (profit: Amount, revenue: Amount) =>
  profit != null && revenue ? pct(profit / revenue) + " margin" : "";
const formula = (groups: FeeGroup[]) =>
  groups.map((g) => g.count + " × " + money(g.cents, !!(g.cents % 100))).join(" + ");

const quantity = (n: number) => n.toLocaleString("en-AU", { maximumFractionDigits: 2 });
function totals({ hair, legal }: Reports, target = false, scenario: Scenario = "weighted") {
  const h = amounts(hair.finance, hair.activity, target, scenario),
    l = amounts(legal.finance, legal.activity, target);
  return {
    h,
    l,
    earned: add(h.earned, l.earned),
    profit: add(h.profit, l.profit),
    costs: add(h.costs, l.costs),
    extraSales: (h.plan?.bookings ?? 0) + (l.plan?.bookings ?? 0),
    additionalRevenue: add(h.additionalRevenue, l.additionalRevenue),
    forecastRevenue: add(h.forecastRevenue, l.forecastRevenue),
    forecastCosts: add(h.forecastCosts, l.forecastCosts),
    forecastProfit: add(h.forecastProfit, l.forecastProfit),
    partial: h.partial || l.partial,
    unpriced: hair.finance.unpricedShows + legal.finance.unpricedShows,
    remaining: units(hair.finance.remaining) + units(legal.finance.remaining),
    hairShows: units(hair.finance.earned),
    legalShows: units(legal.finance.earned),
  };
}

function Summary({
  label,
  month,
  value,
  note,
  profit = false,
  warning = false,
}: {
  label: string;
  month?: string;
  value: Amount;
  note: string;
  profit?: boolean;
  warning?: boolean;
}) {
  return (
    <span className="oh-sum">
      <span>
        {label}
        {month && <span className="oh-forecast-month"> for {month}</span>}
      </span>
      <strong className={profit && value != null && value !== 0 ? (value < 0 ? "loss" : "gain") : ""}>
        {money(value)}
      </strong>
      <small className={warning ? "caution" : ""}>{note}</small>
    </span>
  );
}

export function OwnerFinance({ hair, legal }: Partial<Reports>) {
  const [open, setOpen] = useState(false);
  const t = hair?.finance && legal?.finance ? totals({ hair, legal }) : null;
  const warning = !t ? "" : t.costs === null ? "Costs unavailable" : t.partial ? "Partial costs" : "";
  const costsLabel =
    t?.costs == null
      ? warning
      : t.partial
        ? "Partial costs · " + money(t.costs)
        : money(t.costs) + " in ads & sales";
  const month = hair && monthName(hair.today);
  const forecastWarning = t?.unpriced
    ? "Waiting for fees"
    : t && (!t.h.plan || !t.l.plan)
      ? "Forecast unavailable"
      : t?.forecastRevenue === null
        ? "Awaiting show rate"
        : "";
  return (
    <section aria-label="Revenue and gross profit" className="oh-finance">
      <button
        type="button"
        className="oh-summary"
        disabled={!t}
        aria-haspopup="dialog"
        aria-label="Revenue and gross profit breakdown"
        onClick={() => setOpen(true)}
      >
        <Summary
          label="Revenue"
          value={t?.earned ?? null}
          note={
            t?.unpriced
              ? t.unpriced + (t.unpriced === 1 ? " fee to confirm" : " fees to confirm")
              : t
                ? t.hairShows + " Hair · " + t.legalShows + " Legal"
                : ""
          }
          warning={!!t?.unpriced}
        />
        <Summary
          label="Gross profit"
          value={t?.profit ?? null}
          profit
          note={t?.unpriced ? "Waiting for fees" : costsLabel}
          warning={!!warning || !!t?.unpriced}
        />
        <Summary
          label="Forecasted revenue"
          month={month}
          value={t?.forecastRevenue ?? null}
          note={
            forecastWarning ||
            (t
              ? t.remaining +
                " left · " +
                (t.extraSales > 0 ? "~" + quantity(t.extraSales) + " new bookings" : "no new bookings")
              : "")
          }
          warning={!!forecastWarning}
        />
        <Summary
          label="Forecasted gross profit"
          value={t?.forecastProfit ?? null}
          profit
          note={warning || forecastWarning || (t ? money(t.forecastCosts) + " in costs" : "")}
          warning={!!warning || !!forecastWarning}
        />
        <ChevronRight className="oh-finance-arrow" aria-hidden size={17} />
      </button>
      {open && t && hair && legal && (
        <FinanceDetails hair={hair} legal={legal} close={() => setOpen(false)} />
      )}
    </section>
  );
}

function Row({
  title,
  hair,
  legal,
  emphasis = false,
}: {
  title: string;
  hair: Amount;
  legal: Amount;
  emphasis?: boolean;
}) {
  return (
    <tr className={emphasis ? "result" : ""}>
      <th scope="row">{title}</th>
      <td>{money(hair, true)}</td>
      <td>{money(legal, true)}</td>
      <td>{money(add(hair, legal), true)}</td>
    </tr>
  );
}

function FeeMath({
  name,
  report,
  values,
}: {
  name: string;
  report: OwnerReport;
  values: ReturnType<typeof amounts>;
}) {
  const f = report.finance;
  const { rate, earned, additionalRevenue, plan, newRevenue } = values;
  const w = f.wages;
  const standard = PRICE_PER_SHOW[name === "Hair" ? "hair" : "legal"];
  const gaps = [
    !plan && "Forecast inputs unavailable",
    w === null && "rep costs unavailable",
    w?.missingHours && w.missingHours + " h without a rate",
    w?.missingBonuses && w.missingBonuses + " unpriced booking bonuses",
    w?.unassignedCalls && w.unassignedCalls + " calls without a rep",
    f.ads === null && "ad spend incomplete",
  ].filter(Boolean);
  return (
    <div className="oh-maths">
      <h3>{name}</h3>
      <p>
        Shows ·{" "}
        {f.unpricedShows
          ? "Fee confirmation needed"
          : f.earned.length
            ? formula(f.earned) + " = " + money(earned, true)
            : "No billable shows"}
      </p>
      <p>
        Remaining ·{" "}
        {!f.remaining.length
          ? "No billable visits left"
          : rate == null
            ? units(f.remaining) + " left, awaiting a show rate"
            : (f.remaining.length > 1 ? "(" + formula(f.remaining) + ")" : formula(f.remaining)) +
              " × " +
              pct(rate) +
              " ≈ " +
              money(additionalRevenue, true)}
      </p>
      {!!plan && plan.bookings > 0 && (
        <p>
          New · ~{quantity(plan.bookings)} bookings · ~{quantity(plan.inMonth)} billable visits this month
          {plan.fees > 0 && rate != null && (
            <>
              {" "}
              · {money(plan.fees, true)} × {pct(rate)} ≈ {money(newRevenue, true)}
            </>
          )}
        </p>
      )}
      {!!plan && rate != null && (
        <p>
          Forecast · {quantity(report.activity.bookings + plan.bookings)} bookings ·{" "}
          {quantity(units(f.earned) + (units(f.remaining) + plan.inMonth) * rate)} billable shows
        </p>
      )}
      {!!(f.freeShows || f.freeUpcoming || report.activity.awaiting) && (
        <p>
          Excluded ·{" "}
          {[
            f.freeShows && f.freeShows + " free " + (f.freeShows === 1 ? "show" : "shows"),
            f.freeUpcoming && f.freeUpcoming + " free upcoming",
            report.activity.awaiting && report.activity.awaiting + " unmarked",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {!!f.firmRateShows && (
        <p>
          {f.firmRateShows} {f.firmRateShows === 1 ? "show uses" : "shows use"} the firm’s recorded pack rate.
          All eligible packs agree.
        </p>
      )}
      {!!f.listRateShows && (
        <p>
          {f.listRateShows} {f.listRateShows === 1 ? "show uses" : "shows use"} the clinic’s listed fee.
        </p>
      )}
      {!!f.standardRateShows && (
        <p>
          {f.standardRateShows} {f.standardRateShows === 1 ? "show uses" : "shows use"} your standard{" "}
          {money(standard * 100)} fee. No pack rate is recorded.
        </p>
      )}
      {!!f.unpricedShows && (
        <p className="caution">
          {f.unpricedShows} {f.unpricedShows === 1 ? "show needs" : "shows need"} a pack price. The firm has
          different rates.
        </p>
      )}
      {!!gaps.length && <p className="caution">{gaps.join(" · ")}</p>}
    </div>
  );
}

function FinanceDetails({ hair, legal, close }: Reports & { close: () => void }) {
  const [target, setTarget] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("weighted");
  const h = hair.finance,
    l = legal.finance;
  const month = monthName(hair.today);
  const days = monthDays(hair.today);
  const t = totals({ hair, legal }, target, scenario);
  const model = h.outlook;
  const history = model?.history;
  const pending = model?.decision === "pending";
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="oh-dialog oh-money-dialog" overlayClassName="oh-overlay">
        <div>
          <DialogTitle>Revenue &amp; gross profit</DialogTitle>
          <DialogDescription>
            1–{days.elapsed} {month} · Forecast to {days.total} {month} · AUD before GST
          </DialogDescription>
        </div>
        {pending && (
          <div className="oh-fin-controls oh-branch">
            <strong>Bec · 22 Dec</strong>
            <div role="group" aria-label="Bec booking scenarios">
              {(["weighted", "continue", "pause"] as const).map((s) => (
                <button type="button" key={s} aria-pressed={scenario === s} onClick={() => setScenario(s)}>
                  {s === "weighted" ? "Forecast" : s === "continue" ? "1+ · continue" : "0 · pause"}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="oh-fin-controls">
          <strong>Forecast show rate</strong>
          <div role="group" aria-label="Forecast show rate">
            <button type="button" aria-pressed={!target} onClick={() => setTarget(false)}>
              Current
            </button>
            <button type="button" aria-pressed={target} onClick={() => setTarget(true)}>
              {pct(ALLOWED_SHOW_RATE)} target
            </button>
          </div>
        </div>
        <div className="oh-fin-table">
          <table aria-label="Revenue and costs by business">
            <thead>
              <tr>
                <th scope="col">{month}</th>
                <th scope="col">Hair</th>
                <th scope="col">Legal</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              <Row title="Revenue" hair={t.h.earned} legal={t.l.earned} />
              <Row title="Meta ads" hair={h.ads} legal={l.ads} />
              <Row title="Rep wages" hair={h.wages?.wages ?? null} legal={l.wages?.wages ?? null} />
              <Row title="Booking bonuses" hair={h.wages?.bonuses ?? null} legal={l.wages?.bonuses ?? null} />
              <Row title={t.partial ? "Known costs" : "Costs so far"} hair={t.h.costs} legal={t.l.costs} />
              <Row title="Gross profit" hair={t.h.profit} legal={t.l.profit} emphasis />
            </tbody>
            <tbody>
              <Row
                title="Revenue from visits left"
                hair={t.h.additionalRevenue}
                legal={t.l.additionalRevenue}
              />
              <Row title="From new bookings" hair={t.h.newRevenue} legal={t.l.newRevenue} />
              <Row
                title="Forecasted revenue"
                hair={t.h.forecastRevenue}
                legal={t.l.forecastRevenue}
                emphasis
              />
              <Row title="Remaining costs" hair={t.h.additionalCosts} legal={t.l.additionalCosts} />
              <Row title="Full-month costs" hair={t.h.forecastCosts} legal={t.l.forecastCosts} />
              <Row
                title="Forecasted gross profit"
                hair={t.h.forecastProfit}
                legal={t.l.forecastProfit}
                emphasis
              />
            </tbody>
          </table>
        </div>
        <div className="oh-fin-controls">
          {t.partial ? (
            <strong className="caution">Partial costs · see below</strong>
          ) : (
            <span>
              {t.earned != null &&
                t.earned > 0 &&
                t.profit != null &&
                "So far · " + margin(t.profit, t.earned)}
            </span>
          )}
          <span>
            {t.forecastRevenue && t.forecastProfit != null
              ? "Forecast · " + margin(t.forecastProfit, t.forecastRevenue)
              : ""}
          </span>
        </div>
        <div className="oh-fin-maths">
          <FeeMath name="Hair" report={hair} values={t.h} />
          <FeeMath name="Legal" report={legal} values={t.l} />
        </div>
        <div>
          {model && history && (
            <>
              <p>
                <b>Bec</b> · {history.booked} bookings ÷ {history.days} weekday shifts ={" "}
                {quantity(history.booked / history.days)} per shift. {history.wins} shifts had a booking.
              </p>
              {pending ? (
                <p>
                  {scenario === "weighted"
                    ? "The forecast uses the share of shifts with a booking over the past 60 days."
                    : scenario === "pause"
                      ? "Zero bookings on 22 Dec assumes a pause from 23 Dec."
                      : "At least one booking on 22 Dec assumes Bec continues."}{" "}
                  {model.days.length} possible workdays, excluding weekends and NSW public holidays. Nina
                  expected 11 Jan.
                </p>
              ) : (
                <p>
                  {model.decision === "pause"
                    ? "Assumes Hair ads and sales pause until Nina’s expected return on 11 Jan."
                    : "Assumes Bec continues until Nina’s expected return on 11 Jan."}
                </p>
              )}
            </>
          )}
          {t.h.plan && t.l.plan && (
            <p>
              <b>Remaining costs</b> · {money(t.h.plan.ads + t.l.plan.ads, true)} ads +{" "}
              {money(t.h.plan.wages + t.l.plan.wages, true)} wages +{" "}
              {money(t.h.plan.bonuses + t.l.plan.bonuses, true)} bonuses.
            </p>
          )}
          <details className="oh-method">
            <summary>How the forecast works</summary>
            <p>
              Forecasted revenue = revenue earned + remaining and projected new visits in {month} at{" "}
              {target
                ? "75%"
                : "each business’s current show rate, using recent results if there are none this month"}
              . Past unmarked visits stay out.
            </p>
            <p>
              New Hair visits use booking delays and available clinic slots. Sales workdays exclude weekends
              and NSW public holidays. Legal uses this month’s weekday pace.
            </p>
            {model && (
              <p>
                Hair ad spend uses {money(model.adDaily, true)} per day based on the last week or the restart
                period. The forecast allows ads to run on non-working days until a planned pause. No ads or
                rosters are changed.
              </p>
            )}
            <p>
              Gross profit = revenue − ads − rep wages − booking bonuses. Scott Logan is excluded.{" "}
              {t.partial && "Missing pay rates need review before gross profit can be shown."}
            </p>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  );
}
