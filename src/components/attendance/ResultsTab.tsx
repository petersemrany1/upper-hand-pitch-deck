import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getResults } from "@/lib/attendance/desk.functions";
import { GOAL, room, SAID_LABEL, SAID_ORDER, score, tally, textVerdict, type Biz, type Said, type Tally, type Visit } from "@/lib/attendance/model";
import { BizChip, errorText, whenWords } from "./bits";

export const percent = (n: number | null) => (n === null ? "—" : `${Math.floor(n * 10) / 10}%`.replace(".0%", "%"));
const monthWords = (m: string, short = false) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-AU", { month: short ? "short" : "long", ...(short ? {} : { year: "numeric" }), timeZone: "UTC" });
const shift = (m: string, by: number) => { const [y, n] = m.split("-").map(Number); return new Date(Date.UTC(y!, n! - 1 + by, 1)).toISOString().slice(0, 7); };
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** One line on what it takes from here. */
export function roomWords(t: Tally): string {
  const r = room(t), known = t.showed + t.noshow + t.cancelled;
  if (!r.open) return known ? "Every visit this month has a result." : "No visits this month yet.";
  if (!r.reachable) return `${GOAL}% is out of reach this month, even if everyone left shows. Every one who shows still lifts the score.`;
  return r.canLose === 0 ? `All ${r.open} still to come need to show to reach ${GOAL}%.` : `${r.open} still to come. You can lose ${r.canLose} and still reach ${GOAL}%.`;
}
export function Score({ t, big = false, label }: { t: Tally; big?: boolean; label: string }) {
  const s = score(t);
  return (
    <div className={big ? "at-score big" : "at-score"}>
      <span className="at-score-label">{label}</span>
      <b className={s === null ? "" : s >= GOAL ? "good" : "bad"}>{percent(s)}</b>
      <div className="at-bar" role="img" aria-label={`${percent(s)} showed, goal ${GOAL}%`}><i className={s !== null && s >= GOAL ? "good" : ""} style={{ width: `${s ?? 0}%` }} /><em style={{ left: `${GOAL}%` }} /></div>
      <small>{t.showed} showed out of {t.showed + t.noshow + t.cancelled} with a result</small>
    </div>
  );
}

type Pick = { title: string; test(v: Visit): boolean };
export function ResultsTab({ business, today }: { business: Biz | "both"; today: string }) {
  const load = useServerFn(getResults);
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [picked, setPicked] = useState<Pick | null>(null);
  const q = useQuery({ queryKey: ["attendance", "results", month], queryFn: () => load({ data: { month } }), staleTime: 60_000 });
  const rows = useMemo(() => (q.data?.rows ?? []).filter((v) => business === "both" || v.business === business), [q.data, business]);
  const t = tally(rows);
  const show = (title: string, test: Pick["test"]) => setPicked(picked?.title === title ? null : { title, test });
  const tiles: [string, number, Pick["test"]][] = [
    ["Booked in", t.booked, () => true], ["Showed up", t.showed, (v) => v.state === "showed"], ["Didn't show", t.noshow, (v) => v.state === "noshow"],
    ["Cancelled", t.cancelled, (v) => v.state === "cancelled"], ["Not marked yet", t.unmarked, (v) => v.state === "unmarked"], ["Still to come", t.upcoming, (v) => v.state === "upcoming"],
  ];
  const said = SAID_ORDER.map((s) => ({ s, t: tally(rows.filter((v) => v.said === s)) }));
  const missed = (s: Said) => (v: Visit) => v.said === s && v.state === "noshow";
  const silent = said.find((x) => x.s === "nothing")!.t.noshow, yesGone = said.find((x) => x.s === "yes_text")!.t.noshow;
  return (
    <div className="at-results">
      <div className="at-month">
        <button type="button" className="at-btn" aria-label="Previous month" onClick={() => { setMonth(shift(month, -1)); setPicked(null); }}><ChevronLeft size={15} /></button>
        <h2>{monthWords(month)}</h2>
        <button type="button" className="at-btn" aria-label="Next month" disabled={month >= current} onClick={() => { setMonth(shift(month, 1)); setPicked(null); }}><ChevronRight size={15} /></button>
      </div>
      {q.isError ? <div className="at-box" role="alert">{errorText(q.error)} <button type="button" className="at-link" onClick={() => void q.refetch()}>Try again</button></div>
        : !q.data ? <div className="at-box at-muted" role="status">Counting visits, texts and calls…</div> : <>
          <section className="at-box at-scores">
            <Score big t={t} label={`Showed up. Goal ${GOAL}%`} />
            {business === "both" && <div className="at-split"><Score t={tally(rows.filter((v) => v.business === "hair"))} label="Hair" /><Score t={tally(rows.filter((v) => v.business === "legal"))} label="Legal" /></div>}
            <p className="at-room">{month === current ? roomWords(t) : t.unmarked ? `${people(t.unmarked)} still not marked, so this score can change.` : "Every visit this month has a result."}</p>
            <p className="at-muted">Cancelled counts against the score. A moved visit counts on its new date. Not marked yet doesn&apos;t count until it&apos;s marked.</p>
          </section>
          <div className="at-tiles">{tiles.map(([label, n, test]) => <button type="button" key={label} aria-pressed={picked?.title === label} onClick={() => show(label, test)}><b>{n}</b><span>{label}</span></button>)}</div>
          <section className="at-box">
            <h3>Are the texts working?</h3>
            <p className="at-verdict">{textVerdict(rows)}</p>
            {t.noshow > 0 && <p>Of {people(t.noshow)} who didn&apos;t show, {yesGone} had said yes by text and {silent} never answered a text or a call.</p>}
            <div className="at-table"><table>
              <thead><tr><th>What they told us</th><th>People</th><th>Showed</th><th>Didn&apos;t show</th><th>Cancelled</th><th>Show rate</th></tr></thead>
              <tbody>{said.map(({ s, t: x }) => <tr key={s}><td>{SAID_LABEL[s]}</td><td>{x.booked}</td><td>{x.showed}</td><td>{x.noshow ? <button type="button" className="at-link" onClick={() => show(`${SAID_LABEL[s]}, didn't show`, missed(s))}>{x.noshow}</button> : 0}</td><td>{x.cancelled}</td><td><b>{percent(score(x))}</b></td></tr>)}</tbody>
            </table></div>
          </section>
          {picked && <section className="at-box"><h3>{picked.title}</h3><PeopleList rows={rows.filter(picked.test)} today={today} /></section>}
          <section className="at-box at-two">
            <div><h3>Calls and saves this month</h3><p>{q.data.calls.made} calls made, {q.data.calls.answered} answered.</p><p>{people(q.data.saved.rebooked)} who missed a visit booked again. {q.data.saved.showed} of them showed.</p><p className="at-muted">Hair and Legal together.</p></div>
            <div><h3>Last six months</h3><table><tbody>{q.data.trend.map((m) => <tr key={m.month}><td>{monthWords(m.month, true)}</td><td><b className={m.score === null ? "" : m.score >= GOAL ? "good" : "bad"}>{percent(m.score)}</b></td><td>{m.tally.showed} of {m.tally.showed + m.tally.noshow + m.tally.cancelled}</td></tr>)}</tbody></table><p className="at-muted">Hair and Legal together.</p></div>
          </section>
        </>}
    </div>
  );
}
function PeopleList({ rows, today }: { rows: Visit[]; today: string }) {
  if (!rows.length) return <p className="at-muted">Nobody.</p>;
  const word = { showed: "Showed", noshow: "Didn't show", cancelled: "Cancelled", unmarked: "Not marked yet", upcoming: "Still to come", excluded: "" };
  return <div className="at-table"><table><thead><tr><th>Name</th><th>Visit</th><th>Where</th><th>What they told us</th><th>Result</th></tr></thead>
    <tbody>{[...rows].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((v) => <tr key={v.key}><td>{v.name} <BizChip business={v.business} /></td><td>{whenWords(v, today)}</td><td>{v.place}</td><td>{SAID_LABEL[v.said]}</td><td>{word[v.state]}</td></tr>)}</tbody></table></div>;
}
