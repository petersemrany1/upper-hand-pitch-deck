import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { getCityCosts, recordReportPay } from "@/lib/city-costs.functions";
import {
  cost,
  labour,
  perShow,
  reps,
  validPay,
  wages,
  type Area,
  type Basis,
  type City,
  type Report,
  type Rep,
} from "@/lib/city-costs";
import type { View } from "@/lib/ad-doctor/workspace";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import "./city-costs.css";

const aud = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});
const money = (c: number | null) => (c === null ? "—" : aud.format(c / 100));
const hours = (h: number) => (h / 100).toFixed(2) + " h";
const date = (s: string) =>
  new Date(s + "T12:00Z").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const estimate = (row: City) =>
  reps.some((r) => row[r].estimated || row[r].allocated);
type Props = {
  business: Area;
  owner: string;
  from?: string;
  to: string;
  city: string;
  basis: Basis;
  move: (p: View) => void;
  refresh: number;
  editDates: () => void;
};
export default function CityCosts({
  business,
  owner,
  from,
  to,
  city,
  basis,
  move,
  refresh,
  editDates,
}: Props) {
  const load = useServerFn(getCityCosts);
  const query = useQuery({
    queryKey: ["city-costs", owner, business, from, to, basis, refresh],
    queryFn: () => load({ data: { business, from, to, basis } }),
    retry: false,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });
  const data = query.data;
  const pick = (market: string) => move({ market: market || undefined });
  return (
    <section className="city-costs numbers-summary">
      <div className="cc-bar">
        <div className="dd-segments" aria-label="Count results by">
          <button
            aria-pressed={basis === "work"}
            onClick={() => move({ basis: "work" })}
          >
            Work &amp; visits
          </button>
          <button
            aria-pressed={basis === "leads"}
            onClick={() => move({ basis: "leads" })}
          >
            Leads received
          </button>
        </div>
        <button className="cc-date" onClick={editDates}>
          {from ? date(from) : "All history"} – {date(to)} · Sydney{" "}
          <ChevronRight size={14} />
        </button>
      </div>
      <p className="cc-note">
        {basis === "work"
          ? "Ads run, hours worked, bonuses earned and visits attended during these dates."
          : "Ads run and leads received during these dates. Includes later work and confirmed visits for those leads."}{" "}
        {to === sydneyTodayISO() && "Today is still in progress."}
      </p>
      {query.isError ? (
        <p role="alert">
          Couldn’t verify this range.{" "}
          <button onClick={() => void query.refetch()}>Retry</button>
        </p>
      ) : !data || query.isFetching ? (
        <p role="status" className="cc-loading">
          <LoaderCircle size={17} className="dd-spin" /> Checking spend, paid
          hours and visits…
        </p>
      ) : (
        <Results data={data} city={city} pick={pick} business={business} />
      )}
    </section>
  );
}
export function Results({
  data,
  city,
  pick,
  business,
}: {
  data: Report;
  city: string;
  pick: (city: string) => void;
  business: Area;
}) {
  const row = city ? data.rows.find((r) => r.city === city) : data.all;
  const adsOk = data.source !== "Unavailable",
    complete = adsOk && data.source !== "Recorded only";
  const total = (r: City) =>
    complete && validPay(r) && !data.unknown ? cost(r) : null;
  const unit = (r: City) =>
    total(r) === null ? null : perShow(cost(r), r.shows);
  const wage = (r: City) => (validPay(r) ? wages(r) : null);
  const notes = [...data.notices];
  if (data.used.some((i) => i.period_from < data.from || i.period_to > data.to))
    notes.push(
      "Part of an invoice falls outside these dates. Hours are allocated by daily phone shifts.",
    );
  if (!complete)
    notes.unshift(
      adsOk
        ? "Ad spend could not be fully checked. Only recorded spend is shown."
        : "Ad spend is unavailable. Combined costs are hidden.",
    );
  if (data.rows.some((r) => r.city === "Unassigned"))
    notes.push(
      "Unassigned costs stay in All cities. They are excluded from named cities.",
    );
  return (
    <>
      <div className="num-heading">
        <h2>Cost per show · {business === "hair" ? "Hair" : "Legal"}</h2>
        <select
          aria-label="Select city"
          value={city}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">All cities</option>
          {city && !row && <option value={city}>{city}</option>}
          {data.rows.map((r) => (
            <option key={r.city}>{r.city}</option>
          ))}
        </select>
      </div>
      {!row ? (
        <p>
          No activity in {city} for these dates.{" "}
          <button onClick={() => pick("")}>All cities</button>
        </p>
      ) : (
        <>
          <div className="num-kpi cc-stats">
            <div>
              <span>
                {estimate(row) ? "Estimated cost / show" : "Cost / show"}
              </span>
              <strong>{money(unit(row))}</strong>
              <small>
                {row.shows
                  ? money(total(row)) + " ÷ " + row.shows + " shows"
                  : "No confirmed shows"}
              </small>
            </div>
            <div>
              <span>Marketing</span>
              <strong>{money(adsOk ? row.ads : null)}</strong>
              <small>
                {data.source === "Meta" ? "Meta account checked" : data.source}{" "}
                · {money(complete ? perShow(row.ads, row.shows) : null)} / show
              </small>
            </div>
            <div>
              <span>Labour</span>
              <strong>{money(wage(row))}</strong>
              <small>
                {validPay(row)
                  ? money(perShow(wages(row), row.shows)) + " / show"
                  : "Check rates"}{" "}
                ·{" "}
                {row.Nina.estimated || row.Bec.estimated
                  ? "Includes estimates"
                  : row.Nina.allocated || row.Bec.allocated
                    ? "Allocated"
                    : wages(row)
                      ? "Invoice basis"
                      : "No recorded cost"}
              </small>
            </div>
            <div>
              <span>Confirmed shows</span>
              <strong>{row.shows}</strong>
              <small>
                {row.open} unconfirmed · {row.leads} leads
              </small>
            </div>
          </div>
          {notes.map((n) => (
            <p key={n} className="cc-alert">
              {n}
            </p>
          ))}
          <div className="num-heading">
            <h2>Labour · {row.city}</h2>
            <small>Australian dollars</small>
          </div>
          <div className="cc-reps">
            {reps.map((name) => {
              const p = row[name];
              return (
                <article key={name}>
                  <header>
                    <b>{name}</b>
                    <strong>{money(p.missing ? null : labour(p))}</strong>
                  </header>
                  <div>
                    <span>
                      Work · {hours(p.worked)}{" "}
                      {p.rateList.length === 1 &&
                        " · " + money(p.rateList[0]) + "/h"}
                    </span>
                    <b>{money(p.missing ? null : p.wages)}</b>
                  </div>
                  <div>
                    <span>Training · {hours(p.training)}</span>
                    <b>{money(p.trainingCost)}</b>
                  </div>
                  <div>
                    <span>Booking bonuses · {p.bookings} booked</span>
                    <b>{money(p.missing ? null : p.bonuses)}</b>
                  </div>
                  <small>
                    {Math.floor(p.talk / 3600)}h {Math.floor(p.talk / 60) % 60}m{" "}
                    {p.talk % 60}s on calls ·{" "}
                    {p.missing
                      ? "Rate missing"
                      : p.estimated
                        ? "Includes call-based estimates"
                        : !labour(p)
                          ? "No recorded cost"
                          : p.allocated
                            ? "Invoice share"
                            : "Invoiced"}
                  </small>
                </article>
              );
            })}
          </div>
        </>
      )}
      <div className="num-heading">
        <h2>Compare cities</h2>
        <small>Select a city for its breakdown</small>
      </div>
      <div className="num-table cc-table">
        <table>
          <thead>
            <tr>
              {[
                "City",
                "Shows",
                "Ads",
                "Nina",
                "Bec",
                "Labour",
                "Total",
                "Cost / show",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...data.rows, data.all].map((r) => (
              <tr key={r.city} data-current={row === r}>
                <th scope="row">
                  <button onClick={() => pick(r === data.all ? "" : r.city)}>
                    {r.city}
                    <ChevronRight size={13} />
                  </button>
                </th>
                <td>{r.shows}</td>
                <td>{money(adsOk ? r.ads : null)}</td>
                {reps.map((rep) => (
                  <td key={rep}>
                    {money(r[rep].missing ? null : labour(r[rep]))}
                  </td>
                ))}
                <td>{money(wage(r))}</td>
                <td>{money(total(r))}</td>
                <td>
                  <b>{money(unit(r))}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="cc-note">
        City costs are allocations. Ad spend follows the campaign city. Hours
        and training follow each rep’s workdays, then their share of talk time
        in each city. Bonuses follow bookings. All cities uses total costs ÷
        total confirmed shows.
      </p>
      <details className="num-about">
        <summary>Check the invoices and calculation</summary>
        <p>
          Work hours include time between calls. Without an invoice, the report
          uses corrected hours or estimates shifts from call activity, with a
          five-minute minimum and a new shift after a gap over 45 minutes. The
          first booking per lead counts once. The invoice replaces estimated
          hours and bonuses for the dates it covers.
        </p>
        <p>
          Below are full invoice amounts before splitting by date or city.
          Numbers records costs only. It does not verify bank transfers or make
          payments.
        </p>
        {data.used.length === 0 && <p>No invoices matched this selection.</p>}
        {data.used.map((i) => (
          <p key={i.rep + i.period_from}>
            <b>
              {i.rep} · {date(i.period_from)} – {date(i.period_to)}
            </b>
            <br />({i.sales_hours} h + {i.training_hours} h training) ×{" "}
            {money(i.hourly_cents)} + {money(i.bonus_cents)} for{" "}
            {i.booking_count} bookings ={" "}
            {money(
              Math.round((i.sales_hours + i.training_hours) * i.hourly_cents) +
                i.bonus_cents,
            )}
            {i.special_date &&
              " · Includes " +
                money(i.special_cents) +
                " for " +
                i.special_count +
                " on " +
                date(i.special_date)}
          </p>
        ))}
      </details>
      <Entry business={business} />
    </>
  );
}
function Entry({ business }: { business: Area }) {
  const save = useServerFn(recordReportPay),
    client = useQueryClient();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      values = new FormData(form);
    const value = (k: string) => String(values.get(k));
    const cents = (k: string) => Math.round(Number(value(k)) * 100);
    setBusy(true);
    setMessage("");
    try {
      await save({
        data: {
          business,
          rep: value("rep") as Rep,
          period_from: value("start"),
          period_to: value("end"),
          sales_hours: Number(value("work")),
          training_hours: Number(value("training")),
          hourly_cents: cents("rate"),
          booking_count: Number(value("bookings")),
          bonus_cents: cents("bonuses"),
        },
      });
      form.reset();
      setMessage("Saved to Numbers.");
      await client.invalidateQueries({ queryKey: ["city-costs"] });
    } catch {
      setMessage(
        "Could not confirm the entry. Check dates and existing invoices before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="num-about">
      <summary>
        Record an invoice for {business === "hair" ? "Hair" : "Legal"}
      </summary>
      <p>
        Enter only this business’s share. Use up to 14 days with no overlapping
        dates for this rep. This changes reporting only.
      </p>
      <form onSubmit={submit} className="cc-entry">
        <label>
          Rep
          <select name="rep">
            {reps.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input name="start" type="date" max={sydneyTodayISO()} required />
        </label>
        <label>
          To
          <input name="end" type="date" max={sydneyTodayISO()} required />
        </label>
        {Object.entries({
          work: "Work hours",
          training: "Training hours",
          rate: "Hourly rate ($)",
          bookings: "Bookings",
          bonuses: "Total bonuses ($)",
        }).map(([name, label]) => (
          <label key={name}>
            {label}
            <input
              type="number"
              name={name}
              step={name === "bookings" ? 1 : 0.01}
              min={name === "rate" ? 0.01 : 0}
              required
              defaultValue={name === "training" ? 0 : undefined}
            />
          </label>
        ))}
        <button disabled={busy} className="dd-main" type="submit">
          Save to Numbers
        </button>
      </form>
      <p role="status">{message}</p>
    </details>
  );
}
