import { useEffect, useState } from "react";
import { getShowsByMonth } from "@/utils/shows-by-month.functions";
import { SHOWS_TARGET, type ShowsMonth } from "@/lib/shows-by-month";
import { sydneyTodayISO } from "@/lib/timezone";

const monthLabel = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });

/** Shows per month, counted by the month they were booked, against the 35 floor. */
export function ShowsByMonth() {
  const [months, setMonths] = useState<ShowsMonth[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getShowsByMonth().then(setMonths).catch((e) => setError(e instanceof Error ? e.message : "Could not load shows"));
  }, []);
  if (error) return <p className="booking-empty">{error}</p>;
  if (!months) return <div role="status" className="booking-loading"><span>Loading shows…</span></div>;
  const thisMonth = sydneyTodayISO().slice(0, 7);
  return <div className="booking-shows">
    <p className="booking-shows-intro">Booked = bookings made between the 1st and the last day of that month (whatever day the appointment is for). Shows = how many of those people turned up. Target: <strong>{SHOWS_TARGET} shows</strong> a month.</p>
    <div className="booking-table-scroll" tabIndex={0} role="region" aria-label="Shows per month">
      <table>
        <thead><tr><th scope="col">Month booked</th><th scope="col">Shows</th><th scope="col">Booked</th><th scope="col">Show rate</th><th scope="col">No-show / cancelled</th><th scope="col">No outcome yet</th></tr></thead>
        <tbody>{months.map((m) => {
          const hit = m.showed >= SHOWS_TARGET;
          const inProgress = m.month === thisMonth;
          const decided = m.showed + m.noShow;
          return <tr key={m.month}>
            <th scope="row">{monthLabel(m.month)}{inProgress && <span className="shows-progress">In progress</span>}</th>
            <td><strong className={hit ? "shows-hit" : inProgress || m.pending ? "" : "shows-miss"}>{m.showed}</strong>{hit ? " ✓" : inProgress ? " so far" : m.pending ? ` · ${m.pending} still to be marked` : ` (${SHOWS_TARGET - m.showed} short)`}</td>
            <td>{m.booked}</td>
            <td>{decided ? `${Math.round((m.showed / decided) * 100)}%` : "—"}</td>
            <td>{m.noShow}</td>
            <td>{m.pending || ""}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </div>;
}
