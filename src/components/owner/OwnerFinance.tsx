import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ALLOWED_SHOW_RATE, PRICE_PER_SHOW, monthName, type OwnerReport } from "@/lib/owner-dashboard";
import { add, amounts, units, type Amount, type FeeGroup } from "@/lib/owner-finance";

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

function totals({ hair, legal }: Reports, target = false) {
  const h = amounts(hair.finance, hair.activity, target),
    l = amounts(legal.finance, legal.activity, target);
  return {
    h,
    l,
    earned: add(h.earned, l.earned),
    expected: add(h.expected, l.expected),
    profit: add(h.profit, l.profit),
    expectedProfit: add(h.expectedProfit, l.expectedProfit),
    costs: add(h.costs, l.costs),
    partial: h.partial || l.partial,
    unpriced: hair.finance.unpricedShows + legal.finance.unpricedShows,
    booked: units(hair.finance.booked) + units(legal.finance.booked),
    showed: units(hair.finance.earned) + units(legal.finance.earned),
  };
}

function Summary({
  label,
  value,
  note,
  profit = false,
  warning = false,
}: {
  label: string;
  value: Amount;
  note: string;
  profit?: boolean;
  warning?: boolean;
}) {
  return (
    <span className="oh-sum">
      <span>{label}</span>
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
  const singleRate = !hair?.finance?.booked.length
    ? t?.l.rate
    : !legal?.finance?.booked.length
      ? t?.h.rate
      : null;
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
                ? t.showed + " confirmed " + (t.showed === 1 ? "show" : "shows")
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
          label="Expected revenue"
          value={t?.expected ?? null}
          note={
            t
              ? t.expected === null
                ? "Awaiting show rate"
                : t.booked && singleRate != null
                  ? t.booked + (t.booked === 1 ? " booking" : " bookings") + " × " + pct(singleRate)
                  : "From " + t.booked + " eligible " + (t.booked === 1 ? "booking" : "bookings")
              : ""
          }
        />
        <Summary
          label="Expected gross profit"
          value={t?.expectedProfit ?? null}
          profit
          note={
            t
              ? margin(t.expectedProfit, t.expected) ||
                warning ||
                (t.expected === null ? "Awaiting show rate" : "After direct costs")
              : ""
          }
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

function FeeMath({ name, report, target }: { name: string; report: OwnerReport; target: boolean }) {
  const f = report.finance;
  const { rate, earned, expected } = amounts(f, report.activity, target);
  const w = f.wages;
  const standard = PRICE_PER_SHOW[name === "Hair" ? "hair" : "legal"];
  const gaps = [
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
        Bookings ·{" "}
        {!f.booked.length
          ? "No eligible bookings"
          : rate == null
            ? "No recorded show rate yet"
            : (f.booked.length > 1 ? "(" + formula(f.booked) + ")" : formula(f.booked)) +
              " × " +
              pct(rate) +
              " ≈ " +
              money(expected, true)}
      </p>
      {!!(f.freeShows || f.freeBookings || f.excludedBookings) && (
        <p>
          Excluded ·{" "}
          {[
            f.freeShows && f.freeShows + " free " + (f.freeShows === 1 ? "show" : "shows"),
            f.freeBookings && f.freeBookings + " free " + (f.freeBookings === 1 ? "booking" : "bookings"),
            f.excludedBookings && f.excludedBookings + " cancelled or disqualified",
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
  const h = hair.finance,
    l = legal.finance;
  const month = hair.today.slice(0, 7);
  const t = totals({ hair, legal }, target);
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
            1–{Number(hair.today.slice(-2))} {monthName(month)} · AUD before GST
          </DialogDescription>
        </div>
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
                <th scope="col">{monthName(month)}</th>
                <th scope="col">Hair</th>
                <th scope="col">Legal</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              <Row title="Revenue" hair={t.h.earned} legal={t.l.earned} />
              <Row title="Gross profit" hair={t.h.profit} legal={t.l.profit} emphasis />
            </tbody>
            <tbody>
              <Row title="Meta ads" hair={h.ads} legal={l.ads} />
              <Row title="Rep hours" hair={h.wages?.wages ?? null} legal={l.wages?.wages ?? null} />
              <Row title="Booking bonuses" hair={h.wages?.bonuses ?? null} legal={l.wages?.bonuses ?? null} />
              <Row
                title={t.partial ? "Known costs" : "Total costs"}
                hair={t.h.costs}
                legal={t.l.costs}
                emphasis
              />
            </tbody>
            <tbody>
              <Row title="Expected revenue" hair={t.h.expected} legal={t.l.expected} />
              <Row
                title="Expected gross profit"
                hair={t.h.expectedProfit}
                legal={t.l.expectedProfit}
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
                "Shows · " + margin(t.profit, t.earned)}
            </span>
          )}
          <span>
            {t.expected && t.expectedProfit != null
              ? "Expected · " + margin(t.expectedProfit, t.expected)
              : ""}
          </span>
        </div>
        <div className="oh-fin-maths">
          <FeeMath name="Hair" report={hair} target={target} />
          <FeeMath name="Legal" report={legal} target={target} />
        </div>
        <div>
          <p>
            Revenue counts confirmed shows this month. Expected revenue uses bookings made this month at{" "}
            {target ? "the target show rate" : "each business’s current show rate"}. These totals overlap.
          </p>
          <p>
            Gross profit = revenue − Meta ads − sales hours − booking bonuses to date. Scott Logan is
            excluded. {t.partial && "Missing pay rates need review before gross profit can be shown."}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
