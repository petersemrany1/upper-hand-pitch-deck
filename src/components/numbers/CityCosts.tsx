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
import { cityPeriods } from "@/lib/city-periods";
import type { View } from "@/lib/ad-doctor/workspace";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import "./city-costs.css";

const aud = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});
const money = (c: number | null) => (c === null ? "—" : aud.format(c / 100));
type Props = {
  business: Area;
  owner: string;
  from?: string;
  to: string;
  city: string;
  basis: Basis;
  move: (p: View) => void;
  refresh: number;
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
}: Props) {
  const load = useServerFn(getCityCosts);
  const today = sydneyTodayISO();
  const common = cityPeriods(today).some(
    (p) => p.start === from && p.end === to,
  );
  const query = useQuery({
    queryKey: [
      "city-costs",
      owner,
      business,
      basis,
      refresh,
      common ? today : [from, to],
    ],
    queryFn: () => load({ data: { business, from, to, basis } }),
    retry: false,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });
  const data = query.data?.find(
    (item) => item.from === from && item.to === to,
  )?.result;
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
      </div>
      {basis === "leads" && (
        <small>Includes later visits for leads received in these dates.</small>
      )}
      {query.isFetching && data && (
        <small role="status">Refreshing results…</small>
      )}
      {query.isError && data && (
        <small role="alert">
          Refresh failed. Showing the last loaded results.
        </small>
      )}
      {!data && (query.isError || query.isSuccess) ? (
        <p role="alert">
          Couldn’t verify this range.{" "}
          <button onClick={() => void query.refetch()}>Retry</button>
        </p>
      ) : !data ? (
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
  const amount = (n: number | null, note?: string) =>
    note && row.hasShows ? (
      <>
        {money(n)}
        <span className="cc-note">{note}</span>
      </>
    ) : (
      money(n)
    );
  return [
    amount(
      row.marketing ?? row.recordedMarketing,
      row.marketing === null
        ? row.recordedMarketing === null
          ? "No ad data"
          : "Recorded"
        : undefined,
    ),
    amount(
      row.labour ?? row.recordedLabour,
      row.labour === null
        ? row.recordedLabour === null
          ? "No invoice"
          : "Partial"
        : undefined,
    ),
    amount(
      row.total ?? row.subtotal,
      row.total === null && row.subtotal !== null ? "Partial" : undefined,
    ),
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
      {row?.hasShows && row.total === null && (
        <small>
          Partial figures include only recorded costs.{" "}
          {row.labour === null && "Some invoices are missing. "}
          {row.marketing === null && "Ad spend isn’t fully verified."}
        </small>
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
