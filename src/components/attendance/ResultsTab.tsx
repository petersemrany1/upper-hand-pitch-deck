import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import { getResults } from "@/lib/attendance/desk.functions";
import { dayWords } from "@/lib/attendance/messages";
import { GOAL, SAID_LABEL, SAID_ORDER, score, split, tally, weekOf, type Biz, type State, type Tally, type Visit } from "@/lib/attendance/model";
import { BizChip, BizLabel, errorText, percent, whenWords } from "./bits";
import { rateZone } from "./rateZones";
import { RateChart, type Point } from "./RateChart";

const monthWords = (m: string, style: "full" | "long" | "short" = "full") => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-AU", { month: style === "short" ? "short" : "long", ...(style === "full" ? { year: "numeric" } : {}), timeZone: "UTC" });
const shift = (m: string, by: number) => { const [y, n] = m.split("-").map(Number); return new Date(Date.UTC(y!, n! - 1 + by, 1)).toISOString().slice(0, 7); };
const known = (t: Tally) => t.showed + t.noshow + t.cancelled;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const dayName = (date: string) => DAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]!;

const SPLITS = {
  said: { label: "What they told us", of: (v: Visit) => SAID_LABEL[v.said], order: SAID_ORDER.map((s) => SAID_LABEL[s]) },
  place: { label: "Clinic or firm", of: (v: Visit) => v.place, order: null },
  rep: { label: "Who booked them", of: (v: Visit) => v.rep ?? "Not recorded", order: null },
  day: { label: "Day of the week", of: (v: Visit) => dayName(v.date), order: DAYS },
} as const;
type SplitId = keyof typeof SPLITS;
type Pick = { title: string; test(v: Visit): boolean };

export function ResultsTab({ today }: { today: string }) {
  const load = useServerFn(getResults);
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [business, setBusiness] = useState<Biz | "both">("both");
  const [every, setEvery] = useState<"month" | "week">("month");
  const [by, setBy] = useState<SplitId>("said");
  const [picked, setPicked] = useState<Pick | null>(null);
  const q = useQuery({ queryKey: ["attendance", "results", month], queryFn: () => load({ data: { month } }), staleTime: 60_000 });
  const mine = <T extends { business: Biz }>(list: readonly T[]) => list.filter((v) => business === "both" || v.business === business);
  const rows = useMemo(() => mine(q.data?.rows ?? []), [q.data, business]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useMemo(() => [...mine(q.data?.history ?? []), ...rows], [q.data, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = tally(rows), n = known(t);
  const months: Point[] = [-5, -4, -3, -2, -1, 0].map((d) => shift(month, d)).map((m) => ({ key: m, label: monthWords(m, "short"), full: monthWords(m) + (m === current ? ", so far" : ""), t: tally(all.filter((v) => v.date.startsWith(m))) }));
  const weeks: Point[] = split(all, (v) => weekOf(v.date)).sort((a, b) => a.name.localeCompare(b.name)).filter((w) => known(w.t)).slice(-12)
    .map((w) => ({ key: w.name, label: dayWords(w.name).replace(/^\w+ (\d+ \w{3}).*/, "$1"), full: `Week of ${dayWords(w.name).replace(/^\w+ /, "")}`, t: w.t }));
  const now = score(t), before = score(months[4]!.t);
  const move = now === null || before === null ? null : Math.abs(now - before) < 0.5 ? 0 : now - before;
  const Arrow = move === null || move === 0 ? ArrowRight : move > 0 ? ArrowUpRight : ArrowDownRight;
  const reset = (fn: () => void) => { fn(); setPicked(null); };
  const show = (title: string, test: Pick["test"]) => setPicked(picked?.title === title ? null : { title, test });
  const tile = (label: string, state: State, count: number, share = true) => (
    <button type="button" key={state} className={state} aria-pressed={picked?.title === label} onClick={() => show(label, (v) => v.state === state)}>
      <span><i />{label}</span><b>{count}</b>{share && <small>{n ? percent((count / n) * 100) : "—"}</small>}
    </button>
  );
  const kind = SPLITS[by];
  const groups = split(rows, kind.of).filter((g) => known(g.t))
    .sort((a, b) => (kind.order ? kind.order.indexOf(a.name as never) - kind.order.indexOf(b.name as never) : known(b.t) - known(a.t) || a.name.localeCompare(b.name)));
  const sum = (of: "calls" | "saved", key: string) => (["hair", "legal"] as const).filter((b) => business === "both" || b === business).reduce((s, b) => s + ((q.data?.[of][b] as Record<string, number> | undefined)?.[key] ?? 0), 0);

  return (
    <div className="at-results">
      <div className="at-filters">
        <div className="at-month">
          <button type="button" aria-label="Previous month" onClick={() => reset(() => setMonth(shift(month, -1)))}><ChevronLeft size={18} /></button>
          <h2>{monthWords(month)}</h2>
          <button type="button" aria-label="Next month" disabled={month >= current} onClick={() => reset(() => setMonth(shift(month, 1)))}><ChevronRight size={18} /></button>
        </div>
        <div className="at-tabs small" role="group" aria-label="Business">{(["both", "hair", "legal"] as const).map((b) => <button type="button" key={b} data-at-business={b === "both" ? undefined : b} aria-pressed={business === b} onClick={() => reset(() => setBusiness(b))}>{b === "both" ? "Both" : <BizLabel business={b} />}</button>)}</div>
      </div>
      {q.isError ? <div className="at-notice" role="alert">{errorText(q.error)} <button type="button" className="at-link" onClick={() => void q.refetch()}>Try again</button></div>
        : !q.data ? <div className="at-notice at-muted" role="status">Counting visits, texts and calls…</div> : <>
          <section className="at-panel">
            <header><h3>{monthWords(month, "long")} in numbers</h3><p><b>{t.booked}</b> booked in</p></header>
            {n > 0 && <div className="at-share" aria-hidden="true">{([["showed", t.showed], ["noshow", t.noshow], ["cancelled", t.cancelled]] as const).filter(([, c]) => c).map(([s, c]) => <i key={s} className={s} style={{ flexGrow: c }} />)}</div>}
            <div className="at-tiles">{tile("Showed up", "showed", t.showed)}{tile("Didn't show", "noshow", t.noshow)}{tile("Cancelled", "cancelled", t.cancelled)}</div>
            <div className="at-tiles waiting">{tile("Still to come", "upcoming", t.upcoming, false)}{tile("Not marked yet", "unmarked", t.unmarked, false)}</div>
            {picked && <div className="at-picked"><header><h3>{picked.title}</h3><button type="button" aria-label="Close" onClick={() => setPicked(null)}><X size={18} /></button></header><PeopleList rows={rows.filter(picked.test)} today={today} /></div>}
          </section>

          <section className="at-panel">
            <header><h3>Show-up rate</h3><div className="at-tabs small" role="group" aria-label="Graph by">{(["month", "week"] as const).map((e) => <button type="button" key={e} aria-pressed={every === e} onClick={() => setEvery(e)}>{e === "month" ? "By month" : "By week"}</button>)}</div></header>
            {move !== null && <p className={`at-move ${move > 0 ? "good" : move < 0 ? "bad" : ""}`}><Arrow size={24} />{move > 0 ? "Getting better" : move < 0 ? "Getting worse" : "About the same"}<span>{percent(before)} in {monthWords(shift(month, -1), "long")}, {percent(now)} in {monthWords(month, "long")}</span></p>}
            <RateChart points={every === "month" ? months : weeks} />
          </section>

          <section className="at-panel">
            <header><h3>Who shows up</h3></header>
            <div className="at-tabs small" role="group" aria-label="Split by">{(Object.keys(SPLITS) as SplitId[]).map((id) => <button type="button" key={id} aria-pressed={by === id} onClick={() => setBy(id)}>{SPLITS[id].label}</button>)}</div>
            {!groups.length && <p className="at-muted">No results this month yet.</p>}
            <ul className="at-rates">{groups.map((g) => { const s = score(g.t)!; return (
              <li key={g.name} data-zone={rateZone(s)}>
                <span>{g.name}</span>
                <div className="at-rate" aria-hidden="true"><i style={{ width: `${s}%` }} /><em style={{ left: `${GOAL}%` }} /></div>
                <b>{percent(s)}</b>
                <small>{g.t.showed} of {known(g.t)} showed</small>
              </li>); })}</ul>
            {groups.length > 0 && <p className="at-key"><em /> {GOAL}% goal</p>}
          </section>

          <section className="at-panel">
            <header><h3>Calls and saves</h3></header>
            <dl className="at-facts">
              {([["Calls made", sum("calls", "made")], ["Calls answered", sum("calls", "answered")], ["Missed, then booked again", sum("saved", "rebooked")], ["Of those, showed up", sum("saved", "showed")]] as const).map(([label, v]) => <div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}
            </dl>
          </section>
          <p className="at-muted at-small">The rate counts people with a result. Cancelled counts against it. A moved visit counts on its new date.</p>
        </>}
    </div>
  );
}
function PeopleList({ rows, today }: { rows: Visit[]; today: string }) {
  if (!rows.length) return <p className="at-muted">Nobody.</p>;
  return <div className="at-table"><table><thead><tr><th>Name</th><th>Visit</th><th>Where</th><th>What they told us</th></tr></thead>
    <tbody>{[...rows].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((v) => <tr key={v.key}><td>{v.name} <BizChip business={v.business} /></td><td>{whenWords(v, today)}</td><td>{v.place}</td><td>{SAID_LABEL[v.said]}</td></tr>)}</tbody></table></div>;
}
