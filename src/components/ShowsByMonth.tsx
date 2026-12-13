import { useEffect, useState } from "react";
import { AlertTriangle, CalendarCheck2, CheckCircle2, Clock3, Target, Users, Percent } from "lucide-react";
import { getShowsByMonth } from "@/utils/shows-by-month.functions";
import { APPOINTMENTS_NEEDED, SHOW_RATE_GOAL, SHOWS_TARGET, judgeMonth, type ShowsMonth } from "@/lib/shows-by-month";
import { sydneyTodayISO } from "@/lib/timezone";

const monthLabel = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
const pct = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)}%`);
const GOAL_PCT = Math.round(SHOW_RATE_GOAL * 100);

/** One row per appointment month: did we hit 35 shows, and if not, why. */
export function ShowsByMonth({ initial = null }: { initial?: ShowsMonth[] | null } = {}) {
  const [months, setMonths] = useState<ShowsMonth[] | null>(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (initial) return;
    getShowsByMonth().then(setMonths).catch((e) => setError(e instanceof Error ? e.message : "Could not load shows"));
  }, [initial]);
  if (error) return <p className="booking-empty">{error}</p>;
  if (!months) return <div role="status" className="booking-loading"><div className="booking-chart-skeleton" /><span>Loading shows…</span></div>;

  const thisMonth = sydneyTodayISO().slice(0, 7);
  const rows = months.filter((m) => m.month <= thisMonth).map((m) => ({ m, v: judgeMonth(m, m.month === thisMonth) }));
  const finished = rows.filter((r) => r.v.status === "hit" || r.v.status === "missed");
  const hits = finished.filter((r) => r.v.status === "hit").length;
  const scale = Math.max(SHOWS_TARGET * 1.4, ...rows.map((r) => Math.max(r.m.showed, r.v.projected)));

  return <div className="sm">
    <div className="sm-summary">
      <div className="sm-summary-card sm-goal">
        <span className="sm-summary-icon"><Target size={16} /></span>
        <div><span className="sm-label">Monthly goal</span><strong>{SHOWS_TARGET} shows</strong></div>
      </div>
      <div className="sm-summary-card">
        <span className="sm-summary-icon"><CheckCircle2 size={16} /></span>
        <div><span className="sm-label">Goal hit</span><strong>{hits} of {finished.length} <small>finished months</small></strong></div>
      </div>
      <div className="sm-summary-card sm-recipe">
        <span className="sm-summary-icon"><CalendarCheck2 size={16} /></span>
        <div><span className="sm-label">What it takes</span><strong>{APPOINTMENTS_NEEDED}+ appointments <small>×</small> {GOAL_PCT}% show rate</strong></div>
      </div>
    </div>

    <ol className="sm-list" aria-label="Shows per month">
      {rows.map(({ m, v }) => {
        const chip = v.status === "hit" ? { cls: "ok", text: "Goal hit", Icon: CheckCircle2 }
          : v.status === "missed" ? { cls: "bad", text: `Missed by ${SHOWS_TARGET - m.showed}`, Icon: AlertTriangle }
          : v.status === "in_progress" ? { cls: "live", text: "In progress", Icon: Clock3 }
          : { cls: "wait", text: "Awaiting outcomes", Icon: Clock3 };
        const note = v.status === "in_progress" ? `${m.pending} appointment${m.pending === 1 ? "" : "s"} still to come · on pace for ~${v.projected}`
          : v.status === "awaiting" ? `${m.pending} not marked by the clinic yet · likely ~${v.projected}`
          : v.status === "hit" ? `${m.showed - SHOWS_TARGET} above goal` : null;
        return <li key={m.month} className={`sm-row is-${v.status}`}>
          <div className="sm-month">
            <span className="sm-month-name">{monthLabel(m.month)}</span>
            <span className={`sm-chip ${chip.cls}`}><chip.Icon size={12} />{chip.text}</span>
          </div>
          <div className="sm-shows">
            <div className="sm-figure"><strong>{m.showed}</strong><span>/ {SHOWS_TARGET} shows</span></div>
            <div className="sm-bar" role="img" aria-label={`${m.showed} of ${SHOWS_TARGET} shows`}>
              {v.projected > m.showed && <span className="sm-bar-projected" style={{ width: `${Math.min(100, (v.projected / scale) * 100)}%` }} />}
              <span className={`sm-bar-fill ${chip.cls}`} style={{ width: `${Math.min(100, (m.showed / scale) * 100)}%` }} />
              <i className="sm-bar-target" style={{ left: `${(SHOWS_TARGET / scale) * 100}%` }} />
            </div>
            {note && <span className="sm-note">{note}</span>}
          </div>
          <div className={`sm-metric ${v.enoughAppointments ? "ok" : v.status === "in_progress" || v.status === "hit" ? "" : "bad"}`}>
            <span className="sm-label"><Users size={12} />Appointments</span>
            <strong>{m.booked}</strong>
            <span className="sm-hint">{v.enoughAppointments ? "✓ " : ""}need {APPOINTMENTS_NEEDED}</span>
          </div>
          <div className={`sm-metric ${v.goodShowRate === null ? "" : v.goodShowRate ? "ok" : v.status === "in_progress" || v.status === "hit" ? "" : "bad"}`}>
            <span className="sm-label"><Percent size={12} />Show rate</span>
            <strong>{pct(v.showRate)}</strong>
            <span className="sm-hint">{v.goodShowRate ? "✓ " : ""}goal {GOAL_PCT}%</span>
          </div>
          {v.reason && <div className="sm-reason"><AlertTriangle size={13} />{v.reason}</div>}
        </li>;
      })}
    </ol>
    <p className="sm-footnote">Appointments = consults scheduled for that month (1st to last day). Show rate = shows ÷ consults with an outcome. No-shows, cancellations and disqualified consults count as not shown.</p>
  </div>;
}
