import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { getCityCosts, recordReportPay } from "@/lib/city-costs.functions";
import {
  reps,
  type Area,
  type Basis,
  type Report,
  type Rep,
} from "@/lib/city-costs";
import type { View } from "@/lib/ad-doctor/workspace";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import type { cityMonths } from "./city-periods";
import "./city-costs.css";

const aud = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});
const money = (c: number | null) => (c === null ? "—" : aud.format(c / 100));
const date = (s: string) =>
  new Date(s + "T12:00Z").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
type Props = {
  business: Area;
  owner: string;
  from?: string;
  to: string;
  city: string;
  basis: Basis;
  move: (p: View) => void;
  refresh: number;
  months: ReturnType<typeof cityMonths>;
  activePeriod: string;
  pickPeriod: (selection: string) => void;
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
  months,
  activePeriod,
  pickPeriod,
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
      <div className="cc-periods" role="group" aria-label="Quick date ranges">
        {[
          { key: "7", label: "1 week" },
          { key: "14", label: "2 weeks" },
          ...months,
        ].map(({ key, label }) => (
          <button
            type="button"
            key={key}
            className={activePeriod === key ? "dd-main" : undefined}
            aria-pressed={activePeriod === key}
            onClick={() => pickPeriod(key)}
          >
            {label}
          </button>
        ))}
      </div>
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
        <button className="cc-date" onClick={() => pickPeriod("custom")}>
          {from ? date(from) : "All history"} – {date(to)} · Sydney{" "}
          <ChevronRight size={14} />
        </button>
      </div>
      {basis === "leads" && (
        <small>Includes later visits for leads received in these dates.</small>
      )}
      {query.isError ? (
        <p role="alert">
          Couldn’t verify this range.{" "}
          <button onClick={() => void query.refetch()}>Retry</button>
        </p>
      ) : !data || query.isFetching ? (
        <p role="status" className="cc-loading">
          <LoaderCircle size={17} className="dd-spin" /> Loading costs and show
          rates…
        </p>
      ) : (
        <Results data={data} city={city} pick={pick} business={business} />
      )}
    </section>
  );
}
const labels = [
  "Marketing per show",
  "Labour per show",
  "Total per show",
  "Show rate",
];
const percent = new Intl.NumberFormat("en-AU", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
function values(row: Report["all"]) {
  const amount = (n: number | null) =>
    n === null && row.hasShows ? "Pending" : money(n);
  return [
    amount(row.marketing),
    amount(row.labour),
    amount(row.total),
    row.showRate === null ? "—" : percent.format(row.showRate),
  ];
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
  return (
    <>
      <div className="num-heading">
        <h2>
          {business === "hair" ? "Hair" : "Legal"} · {city || "All cities"}
        </h2>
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
        <div className="num-kpi cc-stats">
          {values(row).map((value, i) => (
            <div key={labels[i]}>
              <span>{labels[i]}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      )}
      {row && !row.hasShows && <small>No confirmed shows</small>}
      {row?.hasShows && row.labour === null && <small>Awaiting invoices</small>}
      {row?.hasShows && row.marketing === null && (
        <small>Awaiting verified ad spend</small>
      )}
      {row?.hasShows && row.allocated && (
        <small>Labour allocated from invoices</small>
      )}
      {data.rows.length > 0 && (
        <div className="num-table cc-table">
          <table aria-label="Compare cities">
            <thead>
              <tr>
                <th scope="col">City</th>
                {labels.map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ...data.rows.filter((r) => r.city !== city),
                ...(city ? [data.all] : []),
              ].map((r) => (
                <tr key={r.city}>
                  <th scope="row">
                    <button onClick={() => pick(r === data.all ? "" : r.city)}>
                      {r.city}
                      <ChevronRight size={13} />
                    </button>
                  </th>
                  {values(r).map((value, i) => (
                    <td key={labels[i]}>{value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
