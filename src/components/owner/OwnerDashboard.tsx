import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock } from "lucide-react";
import { getHeadlineNumbers } from "@/lib/ad-spend.functions";
import { getNumbersReport as getLegalNumbersReport } from "@/legal/lib/numbers.functions";
import { getOwnerOverview, saveOwnerGoal } from "@/lib/owner-dashboard.functions";
import { getLeaderboard } from "@/utils/sales-call.functions";
import { getLeaderboardFn as getLegalLeaderboard } from "@/legal/bridge/leaderboard";
import { wholeAccount } from "@/components/numbers/headline-input";
import { buildAllCities } from "@/legal/components/numbers/model";
import { legalNumbersKey } from "@/legal/components/numbers/headline-input";
import { resolveRange } from "@/components/numbers/format";
import { BUSINESS_COLOR } from "@/lib/business";
import { sydneyTodayISO, APP_TIMEZONE } from "@/lib/timezone";
import {
  ALLOWED_SHOW_RATE, COST_PER_BOOKING_GOAL, COST_PER_SHOW_GOAL, LEAD_BOOKING_GOAL, LEGAL_GOAL_YEAR, LEGAL_YEAR_GOAL, MARKETING_SHARE,
  TALK_BOOKING_GOAL, adCheck, dollars, goalForBiz, goalPace, monthName, oneIn, pct, ratio, showRate, trend, yearToDate,
  type Biz, type LegalMonth, type MonthShows, type SavedGoals,
} from "@/lib/owner-dashboard";

// Peter's morning page: the dashboard's "Both" view, owner only.
// 1. This month's shows against the goal he types in, Hair and Legal.
// 2. Sales: 1 in X leads booked (aim 1 in 3) and each rep's rate with people
//    they properly talk to (aim 50%), against last month.
// 3. Ads: cost per show and per booking against the 20%-of-sales budget.
// 4. Yesterday's pulse and today's consults. Then the Legal 2027 plan.

const INK = "#111111", MUTED = "#6b6b6b", FAINT = "#8a8a86", LINE = "#ececea";
const GOOD = "#2f6f4f", WATCH = "#8a5a2b", BAD = "#b03030";
const HAIR = BUSINESS_COLOR.hair.fg, LEGAL = BUSINESS_COLOR.legal.fg;
const CARD = { background: "#fff", border: "0.5px solid #e8e8e6", borderRadius: 14, padding: "20px 22px" } as const;
const LABEL = { fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", color: FAINT, fontWeight: 600 } as const;
const TONE = { good: GOOD, watch: WATCH, behind: BAD } as const;


const CSS = `
.owner-dash{max-width:1080px;margin:0 auto;padding:24px 20px 48px;display:flex;flex-direction:column;gap:16px;font-variant-numeric:tabular-nums}
.owner-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
.owner-tiles>div{padding:2px 18px;min-width:0}
.owner-tiles>div+div{border-left:0.5px solid ${LINE}}
.owner-tiles>div:first-child{padding-left:0}
.owner-goal{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:28px}
.owner-months{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px}
.owner-pulse{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.owner-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
@media (max-width:860px){
 .owner-tiles{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:18px}
 .owner-tiles>div{padding:0 12px}.owner-tiles>div:nth-child(odd){padding-left:0;border-left:0}
 .owner-goal{grid-template-columns:1fr}
 .owner-months{grid-template-columns:repeat(6,minmax(0,1fr));row-gap:12px}
 .owner-pulse{grid-template-columns:1fr}
 .owner-pair{grid-template-columns:1fr}
}`;

function Dot({ color }: { color: string }) {
  return <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 99, background: color, marginRight: 5, verticalAlign: 1 }} />;
}

function Split({ hair, legal }: { hair: ReactNode; legal: ReactNode }) {
  return (
    <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8, display: "flex", flexWrap: "wrap", gap: "2px 12px" }}>
      <span><Dot color={HAIR} />Hair {hair}</span>
      <span><Dot color={LEGAL} />Legal {legal}</span>
    </div>
  );
}

function Tile({ label, value, sub, split }: { label: string; value: string; sub?: string; split: ReactNode }) {
  return (
    <div>
      <div style={LABEL}>{label}</div>
      <div style={{ fontSize: 38, fontWeight: 650, color: INK, letterSpacing: -1, lineHeight: 1.05, marginTop: 6 }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>{sub}</div>}
      {split}
    </div>
  );
}

type Rep = { id: string; name: string; calls: number; convos: number; bookings: number };
type Sales = { month: Rep[]; last: Rep[]; today: Rep[] };

export function OwnerDashboard() {
  const today = sydneyTodayISO();
  const month = resolveRange("month", "", "") as { from: string; to: string };
  const last = resolveRange("lastmonth", "", "") as { from: string; to: string };

  const loadHair = useServerFn(getHeadlineNumbers);
  const loadLegal = useServerFn(getLegalNumbersReport);
  const loadOwner = useServerFn(getOwnerOverview);
  const loadHairReps = useServerFn(getLeaderboard);
  const opts = { staleTime: 60_000, refetchInterval: 5 * 60_000 };

  const hairFunnel = (r: { from: string; to: string }) => ({
    queryKey: ["owner-hair-headline", r.from, r.to],
    queryFn: async (): Promise<Funnel> => {
      const d = await loadHair({ data: { from: r.from, to: r.to } });
      const a = wholeAccount(d.locations);
      return { leads: a.leads, booked: a.booked, spend: a.spend, spendComplete: true };
    }, ...opts,
  });
  const legalFunnel = (r: { from: string; to: string }) => ({
    queryKey: [...legalNumbersKey(r.from, r.to, true), "owner"],
    queryFn: async (): Promise<Funnel> => {
      const d = await loadLegal({ data: { from: r.from, to: r.to, excludePeter: false } });
      const { all } = buildAllCities(d.locations ?? [], d.labourByLocation ?? [], d.revenueByLocation ?? []);
      return { leads: all.leads, booked: all.booked, spend: all.spend, spendComplete: d.coverageComplete };
    }, ...opts,
  });
  const hairNow = useQuery(hairFunnel(month)), hairLast = useQuery(hairFunnel(last));
  const legalNow = useQuery(legalFunnel(month)), legalLast = useQuery(legalFunnel(last));
  const owner = useQuery({ queryKey: ["owner-overview", month.from, month.to], queryFn: () => loadOwner({ data: month }), ...opts });

  const hairReps = useQuery({
    queryKey: ["owner-hair-reps", today],
    queryFn: async (): Promise<Sales> => {
      const [m, l, t] = await Promise.all((["month", "lastmonth", "today"] as const).map((range) => loadHairReps({ data: { range } })));
      return { month: m.rows, last: l.rows, today: t.rows };
    }, ...opts,
  });
  const legalReps = useQuery({
    queryKey: ["owner-legal-reps", today],
    queryFn: async (): Promise<Sales> => {
      const [m, l, t] = await Promise.all((["month", "lastmonth", "today"] as const).map((range) => getLegalLeaderboard({ data: { range } })));
      return { month: m.rows, last: l.rows, today: t.rows };
    }, ...opts,
  });

  const caption = new Date().toLocaleDateString("en-AU", { timeZone: APP_TIMEZONE, weekday: "long", day: "numeric", month: "long" });
  const hour = Number(new Date().toLocaleString("en-AU", { timeZone: APP_TIMEZONE, hour: "numeric", hour12: false }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const rates = owner.data?.showRates;
  const thisMonth = monthName(today.slice(0, 7));

  return (
    <main className="owner-dash" style={{ fontFamily: "var(--font-body, system-ui), sans-serif", color: INK }}>
      <style>{CSS}</style>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, color: MUTED }}>{caption}</div>
          <h1 style={{ fontSize: 28, fontWeight: 650, letterSpacing: -0.6, margin: "2px 0 0" }}>{greet}, Peter.</h1>
        </div>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: MUTED, border: `0.5px solid ${LINE}`, background: "#fff", borderRadius: 99, padding: "5px 10px" }}>
          <Lock size={12} /> Only you can see this page
        </span>
      </header>

      <Heading n={1} title={`${thisMonth} goals`} sub="Shows so far against your goal" />
      <div className="owner-pair">
        <MonthGoal biz="hair" data={owner.data} error={owner.error?.message} />
        <MonthGoal biz="legal" data={owner.data} error={owner.error?.message} />
      </div>

      <Heading n={2} title="Sales" sub="Aim: book 1 in 3 leads, and half the people the reps properly talk to" />
      <div className="owner-pair">
        <SalesBox biz="hair" now={hairNow.data} last={hairLast.data} reps={hairReps.data} error={hairNow.error?.message ?? hairReps.error?.message} />
        <SalesBox biz="legal" now={legalNow.data} last={legalLast.data} reps={legalReps.data} error={legalNow.error?.message ?? legalReps.error?.message} />
      </div>

      <Heading n={3} title="Ads" sub="Aim: ads cost no more than 20% of what a show earns, allowing a 75% show rate" />
      <div className="owner-pair">
        <AdBox biz="hair" now={hairNow.data} last={hairLast.data} rate={rates ? showRate(rates.hair.showed, rates.hair.noShows) : null} error={hairNow.error?.message} />
        <AdBox biz="legal" now={legalNow.data} last={legalLast.data} rate={rates ? showRate(rates.legal.showed, rates.legal.noShows) : null} error={legalNow.error?.message} />
      </div>

      <Heading n={4} title="Yesterday and today" />
      <Pulse data={owner.data} />

      <LegalYear months={owner.data?.legalMonths} today={owner.data?.today ?? today} goals={owner.data?.goals} />
    </main>
  );
}

const NAME = { hair: "Hair Transplants", legal: "Legal" } as const;
const COLOR = { hair: HAIR, legal: LEGAL } as const;

function Heading({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
      <span style={{ fontSize: 12, color: FAINT, fontWeight: 700 }}>{n}</span>
      <h2 style={{ fontSize: 18, fontWeight: 650, margin: 0, letterSpacing: -0.3 }}>{title}</h2>
      {sub && <span style={{ fontSize: 12.5, color: MUTED }}>{sub}</span>}
    </div>
  );
}

function BizCard({ biz, children }: { biz: Biz; children: ReactNode }) {
  return (
    <section style={{ ...CARD, borderTop: `3px solid ${COLOR[biz]}` }} aria-label={NAME[biz]}>
      <div style={{ ...LABEL, color: COLOR[biz] }}>{NAME[biz]}</div>
      {children}
    </section>
  );
}

function Wait({ error }: { error?: string }) {
  return <p style={{ fontSize: 13, color: error ? BAD : MUTED, marginTop: 12 }}>{error ? `Could not load: ${error}` : "Loading…"}</p>;
}

type OwnerData = Awaited<ReturnType<typeof getOwnerOverview>>;

function MonthGoal({ biz, data, error }: { biz: Biz; data?: OwnerData; error?: string }) {
  const qc = useQueryClient();
  const save = useServerFn(saveOwnerGoal);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  if (!data) return <BizCard biz={biz}><Wait error={error} /></BizCard>;

  const month = data.today.slice(0, 7);
  const m: MonthShows | undefined = biz === "hair" ? data.hairMonth : data.legalMonths.find((r) => r.month === month);
  if (!m) return <BizCard biz={biz}><Wait /></BizCard>;
  const goal = goalForBiz(biz, month, data.goals);
  const pace = goalPace(m, data.today, goal);
  const rate = showRate(data.showRates[biz].showed, data.showRates[biz].noShows);
  const legalM = biz === "legal" ? data.legalMonths.find((r) => r.month === month) : undefined;

  const submit = async () => {
    const n = Math.round(Number(draft));
    if (!Number.isFinite(n) || n < 0) { setSaveError("Type a number."); return; }
    setSaving(true); setSaveError(null);
    try {
      await save({ data: { business: biz, month, shows: n } });
      await qc.invalidateQueries({ queryKey: ["owner-overview"] });
      setEditing(false);
    } catch (e) { setSaveError((e as Error).message); } finally { setSaving(false); }
  };
  const editor = editing ? (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
      <input autoFocus type="number" min={0} inputMode="numeric" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`${NAME[biz]} shows goal for ${monthName(month)}`}
        style={{ width: 90, fontSize: 14, padding: "6px 8px", border: `1px solid ${LINE}`, borderRadius: 8 }} />
      <span style={{ fontSize: 13, color: MUTED }}>shows in {monthName(month)}</span>
      <button type="submit" disabled={saving} style={BTN_DARK}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" onClick={() => setEditing(false)} style={BTN}>Cancel</button>
      {saveError && <span style={{ fontSize: 12.5, color: BAD, width: "100%" }}>{saveError}</span>}
    </form>
  ) : (
    <button type="button" onClick={() => { setDraft(goal ? String(goal) : ""); setEditing(true); }} style={{ ...BTN, marginTop: 10 }}>
      {goal ? "Change goal" : `Set ${monthName(month)} goal`}
    </button>
  );

  return (
    <BizCard biz={biz}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 10 }}>
        <span style={{ fontSize: 48, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1 }}>{m.shows}</span>
        <span style={{ fontSize: 18, color: FAINT, fontWeight: 600 }}>{goal ? `/ ${goal} shows` : "shows"}</span>
      </div>
      {pace ? (
        <>
          <Bar shows={pace.shows} booked={pace.booked} goal={pace.goal} color={COLOR[biz]} light={BUSINESS_COLOR[biz].border} />
          <div style={{ fontSize: 13.5, color: TONE[pace.tone], fontWeight: 600, marginTop: 10 }}>{pace.line}</div>
        </>
      ) : (
        <div style={{ fontSize: 13.5, color: MUTED, marginTop: 10 }}>No goal set for {monthName(month)}. {m.bookedIn + m.awaiting} more booked in.</div>
      )}
      <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>
        Show rate {pct(rate)}{rate !== null && rate < ALLOWED_SHOW_RATE ? <b style={{ color: BAD, fontWeight: 600 }}> · under the 75% we allow for</b> : null}
        {m.noShows ? ` · ${m.noShows} no-show${m.noShows === 1 ? "" : "s"}` : ""}
      </div>
      {legalM && (
        <div style={{ fontSize: 12.5, color: MUTED, marginTop: 4 }}>
          Shows bought this month: <b style={{ color: INK }}>{legalM.soldShows}</b>
          {data.legalOwed ? ` · owed to firms ${data.legalOwed.remaining} (${data.legalOwed.toBook} not booked yet)` : ""}
        </div>
      )}
      {editor}
    </BizCard>
  );
}

type Funnel = { leads: number; booked: number; spend: number; spendComplete: boolean };

const sumReps = (rows: Rep[]) => rows.reduce((a, r) => ({ convos: a.convos + r.convos, bookings: a.bookings + r.bookings }), { convos: 0, bookings: 0 });

function Arrow({ t }: { t: ReturnType<typeof trend> }) {
  if (!t || t === "flat") return null;
  return t === "up" ? <span style={{ color: GOOD }}> ▲</span> : <span style={{ color: BAD }}> ▼ dropping</span>;
}

function SalesBox({ biz, now, last, reps, error }: { biz: Biz; now?: Funnel; last?: Funnel; reps?: Sales; error?: string }) {
  if (!now || !reps) return <BizCard biz={biz}><Wait error={error} /></BizCard>;
  const book = ratio(now.booked, now.leads), bookLast = last ? ratio(last.booked, last.leads) : null;
  const team = sumReps(reps.month), teamLast = sumReps(reps.last);
  const talk = ratio(team.bookings, team.convos), talkLast = ratio(teamLast.bookings, teamLast.convos);
  const onToday = new Set(reps.today.filter((r) => r.calls > 0).map((r) => r.id));
  const lastById = new Map(reps.last.map((r) => [r.id, r]));
  const rows = reps.month.filter((r) => r.calls > 0 || onToday.has(r.id)).sort((a, b) => b.bookings - a.bookings || b.convos - a.convos);
  const toneOf = (v: number | null, goal: number) => (v === null ? MUTED : v >= goal ? GOOD : v >= goal * 0.8 ? WATCH : BAD);

  return (
    <BizCard biz={biz}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 12 }}>
        <div>
          <div style={{ fontSize: 34, fontWeight: 680, letterSpacing: -1, color: toneOf(book, LEAD_BOOKING_GOAL) }}>{oneIn(now.booked, now.leads) ?? "—"}</div>
          <div style={{ fontSize: 12.5, color: MUTED }}>leads booked ({now.booked} of {now.leads}) · aim 1 in 3</div>
          <div style={{ fontSize: 12, color: FAINT, marginTop: 3 }}>Last month {last ? oneIn(last.booked, last.leads) ?? "—" : "…"}<Arrow t={trend(book, bookLast)} /></div>
        </div>
        <div>
          <div style={{ fontSize: 34, fontWeight: 680, letterSpacing: -1, color: toneOf(talk, TALK_BOOKING_GOAL) }}>{pct(talk)}</div>
          <div style={{ fontSize: 12.5, color: MUTED }}>of people spoken to booked ({team.bookings} of {team.convos}) · aim 50%</div>
          <div style={{ fontSize: 12, color: FAINT, marginTop: 3 }}>Last month {pct(talkLast)}<Arrow t={trend(talk, talkLast)} /></div>
        </div>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 16 }}>
        <thead>
          <tr style={{ color: FAINT, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, textAlign: "right" }}>
            <th style={{ textAlign: "left", fontWeight: 600, padding: "6px 0" }}>Rep</th>
            <th style={{ fontWeight: 600 }}>Spoke to</th>
            <th style={{ fontWeight: 600 }}>Booked</th>
            <th style={{ fontWeight: 600 }}>Rate</th>
            <th style={{ fontWeight: 600 }}>Last month</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5} style={{ padding: "10px 0", color: MUTED }}>No sales calls this month yet.</td></tr>}
          {rows.map((r) => {
            const rate = ratio(r.bookings, r.convos);
            const lr = lastById.get(r.id), lastRate = lr ? ratio(lr.bookings, lr.convos) : null;
            return (
              <tr key={r.id} style={{ borderTop: `0.5px solid ${LINE}`, textAlign: "right" }}>
                <td style={{ textAlign: "left", padding: "8px 0" }}>
                  {r.name}{onToday.has(r.id) && <span style={{ fontSize: 11, color: GOOD, marginLeft: 6 }}>● on today</span>}
                </td>
                <td>{r.convos}</td>
                <td>{r.bookings}</td>
                <td style={{ fontWeight: 650, color: toneOf(rate, TALK_BOOKING_GOAL) }}>{rate === null ? "—" : `${pct(rate)}${oneIn(r.bookings, r.convos) ? ` · ${oneIn(r.bookings, r.convos)}` : ""}`}</td>
                <td style={{ color: MUTED }}>{pct(lastRate)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ fontSize: 11.5, color: FAINT, marginTop: 8 }}>"Spoke to" = a call of 2 minutes or more. Lead counts are leads that came in this month.</div>
    </BizCard>
  );
}

function AdBox({ biz, now, last, rate, error }: { biz: Biz; now?: Funnel; last?: Funnel; rate: number | null; error?: string }) {
  if (!now) return <BizCard biz={biz}><Wait error={error} /></BizCard>;
  const c = adCheck(biz, now.spend, now.booked, rate);
  const prev = last ? adCheck(biz, last.spend, last.booked, null) : null;
  const tone = c.tone === "none" ? MUTED : TONE[c.tone];
  return (
    <BizCard biz={biz}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 10 }}>
        <span style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1.2, lineHeight: 1, color: tone }}>{dollars(c.costPerShow)}</span>
        <span style={{ fontSize: 15, color: FAINT, fontWeight: 600 }}>a show · budget {dollars(COST_PER_SHOW_GOAL[biz])}</span>
      </div>
      <div style={{ fontSize: 13.5, color: tone, fontWeight: 600, marginTop: 8 }}>{c.line}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12, marginTop: 14, borderTop: `0.5px solid ${LINE}`, paddingTop: 12 }}>
        <Small label="Per booking" value={dollars(c.costPerBooking)} sub={`budget ${dollars(COST_PER_BOOKING_GOAL[biz])}`} bad={c.costPerBooking !== null && c.costPerBooking > COST_PER_BOOKING_GOAL[biz]} />
        <Small label="Ads ÷ sales" value={pct(c.shareOfSales)} sub="aim 20%" bad={c.shareOfSales !== null && c.shareOfSales > MARKETING_SHARE} />
        <Small label="Spent" value={dollars(now.spend)} sub={`${now.booked} booking${now.booked === 1 ? "" : "s"}`} />
      </div>
      <div style={{ fontSize: 12, color: FAINT, marginTop: 10 }}>
        Cost per show uses {c.realShowRate ? `this month's show rate (${pct(c.showRateUsed)})` : "a 75% show rate (no outcomes marked yet)"}.
        {prev?.costPerBooking != null && ` Last month ${dollars(prev.costPerBooking)} a booking.`}
        {!now.spendComplete && " Some ad spend still coming in."}
      </div>
    </BizCard>
  );
}

function Small({ label, value, sub, bad }: { label: string; value: string; sub: string; bad?: boolean }) {
  return (
    <div>
      <div style={LABEL}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 650, marginTop: 3, color: bad ? BAD : INK }}>{value}</div>
      <div style={{ fontSize: 12, color: MUTED }}>{sub}</div>
    </div>
  );
}

function LegalYear({ months, today, goals }: { months?: LegalMonth[]; today: string; goals?: SavedGoals }) {
  if (!months) return null;
  const ytd = yearToDate(months, today);
  const goalMonths = months.filter((r) => r.month.startsWith(String(LEGAL_GOAL_YEAR)));
  const g = (r: LegalMonth) => goalForBiz("legal", r.month, goals) ?? 0;
  const max = Math.max(1, ...goalMonths.map((r) => Math.max(g(r), r.shows + r.bookedIn + r.awaiting)));
  const current = today.slice(0, 7);
  return (
    <section style={{ ...CARD, marginTop: 6 }} aria-label="Legal goals for the year">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div style={{ ...LABEL, color: LEGAL }}>Legal {LEGAL_GOAL_YEAR} plan</div>
        <div style={{ fontSize: 12.5, color: MUTED }}>
          {today.slice(0, 4) < String(LEGAL_GOAL_YEAR) ? `${LEGAL_YEAR_GOAL.toLocaleString("en-AU")} shows for the year · starts 1 January` : `Year so far ${ytd.shows} of ${ytd.goal}`}
        </div>
      </div>
      <div className="owner-months" style={{ marginTop: 14 }}>
        {goalMonths.map((r) => {
          const goal = g(r), past = r.month < current, hit = r.shows >= goal;
          return (
            <div key={r.month} title={`${monthName(r.month)}: ${r.shows} shows of ${goal} · ${r.soldShows} bought that month`} style={{ textAlign: "center" }}>
              <div style={{ height: 54, display: "flex", alignItems: "flex-end", justifyContent: "center", position: "relative" }}>
                <div style={{ position: "absolute", bottom: 0, width: 16, height: `${(goal / max) * 100}%`, border: `1px dashed ${r.month === current ? LEGAL : "#cfcfcb"}`, borderRadius: 3 }} />
                <div style={{ width: 16, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
                  <div style={{ height: `${((r.bookedIn + r.awaiting) / max) * 100}%`, background: BUSINESS_COLOR.legal.border, borderRadius: "3px 3px 0 0" }} />
                  <div style={{ height: `${(r.shows / max) * 100}%`, background: past && !hit ? BAD : LEGAL }} />
                </div>
              </div>
              <div style={{ fontSize: 11, color: MUTED, marginTop: 4 }}>{monthName(r.month).slice(0, 3)}</div>
              <div style={{ fontSize: 11, color: FAINT }}>{r.shows}/{goal}</div>
              <div style={{ fontSize: 10.5, color: FAINT }}>{r.soldShows ? `+${r.soldShows} sold` : "\u00a0"}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const BTN = { fontSize: 12.5, padding: "5px 11px", borderRadius: 99, border: `0.5px solid ${LINE}`, background: "#fff", color: INK, cursor: "pointer" } as const;
const BTN_DARK = { ...BTN, background: INK, color: "#fff", border: `0.5px solid ${INK}` } as const;

function Bar({ shows, booked, goal, color, light }: { shows: number; booked: number; goal: number; color: string; light: string }) {
  const s = Math.min(100, (shows / goal) * 100), b = Math.min(100 - s, (booked / goal) * 100);
  return (
    <div style={{ height: 10, borderRadius: 99, background: "#f0f0ee", overflow: "hidden", display: "flex", marginTop: 12 }} aria-hidden>
      <div style={{ width: `${s}%`, background: color }} />
      <div style={{ width: `${b}%`, background: light }} />
    </div>
  );
}

function Pulse({ data }: { data?: OwnerData }) {
  if (!data) return null;
  const rows = [
    { key: "hair" as const, name: "Hair Transplants", color: HAIR, y: data.yesterday.hair, today: data.consultsToday.hair },
    { key: "legal" as const, name: "Legal", color: LEGAL, y: data.yesterday.legal, today: data.consultsToday.legal },
  ];
  return (
    <section className="owner-pulse" aria-label="Yesterday and today">
      {rows.map((r) => (
        <div key={r.key} style={{ ...CARD, borderLeft: `3px solid ${r.color}` }}>
          <div style={{ ...LABEL, color: r.color }}>{r.name}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", marginTop: 10 }}>
            <Mini label="Leads yesterday" value={r.y.leads} alarm={r.y.leads === 0} />
            <Mini label="Booked yesterday" value={r.y.bookings} />
            <Mini label="Consults today" value={r.today} />
          </div>
          {r.y.leads === 0 && <div style={{ fontSize: 12.5, color: BAD, marginTop: 10, fontWeight: 600 }}>No leads came in yesterday. Check the ads and the lead feed.</div>}
        </div>
      ))}
    </section>
  );
}

function Mini({ label, value, alarm }: { label: string; value: number; alarm?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 26, fontWeight: 650, color: alarm ? BAD : INK, letterSpacing: -0.5 }}>{value}</div>
      <div style={{ fontSize: 12, color: MUTED }}>{label}</div>
    </div>
  );
}
