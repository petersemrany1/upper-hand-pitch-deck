import { useEffect, useState } from "react";
import { getShowsByMonth } from "@/utils/shows-by-month.functions";
import { APPOINTMENTS_NEEDED, SHOW_RATE_GOAL, SHOWS_TARGET, judgeMonth, type ShowsMonth } from "@/lib/shows-by-month";
import { sydneyTodayISO } from "@/lib/timezone";

const monthLabel = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
const GOAL_PCT = Math.round(SHOW_RATE_GOAL * 100);

/** One line per appointment month: shows vs 35, and what held it back. */
export function ShowsByMonth({ initial = null }: { initial?: ShowsMonth[] | null } = {}) {
  const [months, setMonths] = useState<ShowsMonth[] | null>(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (initial) return;
    getShowsByMonth().then(setMonths).catch((e) => setError(e instanceof Error ? e.message : "Could not load shows"));
  }, [initial]);
  if (error) return <p className="booking-empty">{error}</p>;
  if (!months) return <div role="status" className="booking-loading"><span>Loading shows…</span></div>;

  const thisMonth = sydneyTodayISO().slice(0, 7);
  return <div className="sm">
    <p className="sm-goal">Goal: <strong>{SHOWS_TARGET} shows a month</strong> — about {APPOINTMENTS_NEEDED} appointments at a {GOAL_PCT}% show rate.</p>
    <table className="sm-table">
      <thead><tr><th>Month</th><th>Shows</th><th>Appointments</th><th>Show rate</th><th>Held back by</th></tr></thead>
      <tbody>{months.filter((m) => m.month <= thisMonth).map((m) => {
        const v = judgeMonth(m, m.month === thisMonth);
        const judged = v.status === "missed" || v.status === "awaiting";
        const lowAppts = judged && !v.enoughAppointments;
        const lowRate = judged && v.goodShowRate === false;
        return <tr key={m.month}>
          <td>{monthLabel(m.month)}{v.status === "in_progress" && <span className="sm-live">In progress</span>}</td>
          <td><strong className={v.status === "hit" ? "sm-ok" : judged ? "sm-bad" : ""}>{m.showed}</strong>{v.status === "hit" && <span className="sm-tick">✓</span>}</td>
          <td className={lowAppts ? "sm-bad" : ""}>{m.booked}</td>
          <td className={lowRate ? "sm-bad" : ""}>{v.showRate === null ? "—" : `${Math.round(v.showRate * 100)}%`}</td>
          <td className="sm-why">{lowAppts && lowRate ? "Appointments + show rate" : lowAppts ? "Not enough appointments" : lowRate ? "Low show rate" : ""}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
