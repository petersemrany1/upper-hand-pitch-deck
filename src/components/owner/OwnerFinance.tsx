import { useState } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ALLOWED_SHOW_RATE, monthName, type OwnerReport } from "@/lib/owner-dashboard";
import { add, amounts, units, validCost, type Amount, type FeeGroup } from "@/lib/owner-finance";

export type SaveCosts = (values: { month: string; hair: number; legal: number }) => Promise<void>;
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
    estimated: hair.finance.fallbackShows + legal.finance.fallbackShows > 0,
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

export function OwnerFinance({ hair, legal, saveCosts }: Partial<Reports> & { saveCosts: SaveCosts }) {
  const [open, setOpen] = useState(false);
  const t = hair?.finance && legal?.finance ? totals({ hair, legal }) : null;
  const warning = !t ? "" : t.costs === null ? "Costs unavailable" : t.partial ? "Partial costs" : "";
  const costsLabel =
    t?.costs == null
      ? warning
      : t.partial
        ? "Partial costs · " + money(t.costs)
        : money(t.costs) + " in costs";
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
          label={t?.estimated ? "Est. revenue so far" : "Revenue so far"}
          value={t?.earned ?? null}
          note={t ? t.showed + " billable " + (t.showed === 1 ? "show" : "shows") : ""}
        />
        <Summary
          label="Est. gross profit"
          value={t?.profit ?? null}
          profit
          note={costsLabel}
          warning={!!warning}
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
        <FinanceDetails hair={hair} legal={legal} close={() => setOpen(false)} saveCosts={saveCosts} />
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
  const gaps = [
    w === null && "rep costs unavailable",
    w?.missingHours && w.missingHours + " h without a rate",
    w?.missingBonuses && w.missingBonuses + " unpriced booking bonuses",
    w?.unassignedCalls && w.unassignedCalls + " calls without a rep",
    f.ads === null && "ad spend incomplete",
    f.extra === null && "other costs unavailable",
  ].filter(Boolean);
  return (
    <div className="oh-maths">
      <h3>{name}</h3>
      <p>Shows · {f.earned.length ? formula(f.earned) + " = " + money(earned, true) : "No billable shows"}</p>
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
      {!!f.fallbackShows && (
        <p>
          {f.fallbackShows} {f.fallbackShows === 1 ? "show uses" : "shows use"}{" "}
          {name === "Hair" ? "clinic list or standard pricing" : "average pack or standard pricing"}.
        </p>
      )}
      {!!gaps.length && <p className="caution">{gaps.join(" · ")}</p>}
    </div>
  );
}

function FinanceDetails({
  hair,
  legal,
  close,
  saveCosts,
}: Reports & { close: () => void; saveCosts: SaveCosts }) {
  const [target, setTarget] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const h = hair.finance,
    l = legal.finance;
  const [a, setA] = useState(String((h.extra ?? 0) / 100)),
    [b, setB] = useState(String((l.extra ?? 0) / 100));
  const month = hair.today.slice(0, 7);
  const t = totals({ hair, legal }, target);
  const save = async () => {
    const cents = (value: string) =>
      /^\d+(\.\d{1,2})?$/.test(value.trim()) ? Math.round(Number(value) * 100) : null;
    const hairCost = cents(a),
      legalCost = cents(b);
    if (!validCost(hairCost) || !validCost(legalCost)) {
      setError("Enter both amounts in dollars, including zero if needed.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await saveCosts({ month, hair: hairCost, legal: legalCost });
      setEditing(false);
    } catch {
      setError("Couldn’t save costs. Try again.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !saving) close();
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
              <Row title="Revenue so far" hair={t.h.earned} legal={t.l.earned} />
              <Row title="Expected revenue" hair={t.h.expected} legal={t.l.expected} />
            </tbody>
            <tbody>
              <Row title="Meta ads" hair={h.ads} legal={l.ads} />
              <Row title="Rep hours" hair={h.wages?.wages ?? null} legal={l.wages?.wages ?? null} />
              <Row title="Booking bonuses" hair={h.wages?.bonuses ?? null} legal={l.wages?.bonuses ?? null} />
              <Row title="Other direct costs" hair={h.extra} legal={l.extra} />
              <Row
                title={t.partial ? "Known costs" : "Total costs"}
                hair={t.h.costs}
                legal={t.l.costs}
                emphasis
              />
            </tbody>
            <tbody>
              <Row title="Est. gross profit" hair={t.h.profit} legal={t.l.profit} emphasis />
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
          <span>
            {t.partial ? (
              <strong className="caution">Partial costs · see below</strong>
            ) : (
              margin(t.profit, t.earned)
            )}
          </span>
          {!editing && h.extra !== null && l.extra !== null && (
            <button type="button" className="oh-cost-edit" onClick={() => setEditing(true)}>
              <Pencil aria-hidden size={13} /> Edit other costs
            </button>
          )}
        </div>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <p>
              Other direct costs incurred in {monthName(month)}, excluding GST. Leave out ads, rep hours and
              booking bonuses already listed.
            </p>
            <div className="oh-cost-fields">
              <label>
                Hair ($)
                <input
                  inputMode="decimal"
                  value={a}
                  disabled={saving}
                  onChange={(e) => setA(e.target.value)}
                />
              </label>
              <label>
                Legal ($)
                <input
                  inputMode="decimal"
                  value={b}
                  disabled={saving}
                  onChange={(e) => setB(e.target.value)}
                />
              </label>
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="oh-actions">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setA(String((h.extra ?? 0) / 100));
                  setB(String((l.extra ?? 0) / 100));
                  setError("");
                  setEditing(false);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="oh-primary" disabled={saving}>
                {saving ? "Saving…" : "Save costs"}
              </button>
            </div>
          </form>
        )}
        <div className="oh-fin-maths">
          <FeeMath name="Hair" report={hair} target={target} />
          <FeeMath name="Legal" report={legal} target={target} />
        </div>
        <div>
          <p>
            Revenue uses confirmed visits this month, including earlier bookings. Expected revenue models this
            month’s bookings at {target ? "the target rate" : "each business’s current show rate"}, including
            visits scheduled later. The two amounts overlap.
          </p>
          <p>
            Gross profit = revenue − direct costs to date.{" "}
            {t.partial ? "Unpriced work is excluded, so profit may be overstated. " : ""}Includes recorded
            owner time. Excludes future costs, overheads and tax.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
