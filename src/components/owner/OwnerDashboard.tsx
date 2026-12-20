import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock } from "lucide-react";
import { getHeadlineNumbers } from "@/lib/ad-spend.functions";
import { getNumbersReport as getLegalNumbersReport } from "@/legal/lib/numbers.functions";
import { getOwnerOverview } from "@/lib/owner-dashboard.functions";
import { wholeAccount } from "@/components/numbers/headline-input";
import { buildAllCities } from "@/legal/components/numbers/model";
import { legalNumbersKey } from "@/legal/components/numbers/headline-input";
import { resolveRange } from "@/components/numbers/format";
import { BUSINESS_COLOR } from "@/lib/business";
import { sydneyTodayISO, APP_TIMEZONE } from "@/lib/timezone";
import {
  COST_PER_SHOW_GOAL, LEGAL_GOAL_YEAR, LEGAL_YEAR_GOAL, dollars, focusMonth, goalFor, goalPace, monthName,
  oneIn, pct, ratio, showRate, yearToDate, type LegalMonth,
} from "@/lib/owner-dashboard";

// Peter's morning page: the dashboard's "Both" view, owner only.
// 1. The Legal shows goal (shows marked vs goal, packs bought that month).
// 2. This month across both businesses: bookings, lead → booking, show rate, cost per show.
// 3. Yesterday's pulse and today's consults, with an alarm when leads stop.

const INK = "#111111", MUTED = "#6b6b6b", FAINT = "#8a8a86", LINE = "#ececea";
const GOOD = "#2f6f4f", WATCH = "#8a5a2b", BAD = "#b03030";
const HAIR = BUSINESS_COLOR.hair.fg, LEGAL = BUSINESS_COLOR.legal.fg;
const CARD = { background: "#fff", border: "0.5px solid #e8e8e6", borderRadius: 14, padding: "20px 22px" } as const;
const LABEL = { fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", color: FAINT, fontWeight: 600 } as const;
const TONE = { good: GOOD, watch: WATCH, behind: BAD } as const;

type Funnel = { leads: number; booked: number; expectedShows: number; spend: number; bookingsMade: number | null; spendComplete: boolean };

const CSS = `
.owner-dash{max-width:1080px;margin:0 auto;padding:24px 20px 48px;display:flex;flex-direction:column;gap:16px;font-variant-numeric:tabular-nums}
.owner-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
.owner-tiles>div{padding:2px 18px;min-width:0}
.owner-tiles>div+div{border-left:0.5px solid ${LINE}}
.owner-tiles>div:first-child{padding-left:0}
.owner-goal{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:28px}
.owner-months{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px}
.owner-pulse{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
@media (max-width:860px){
 .owner-tiles{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:18px}
 .owner-tiles>div{padding:0 12px}.owner-tiles>div:nth-child(odd){padding-left:0;border-left:0}
 .owner-goal{grid-template-columns:1fr}
 .owner-months{grid-template-columns:repeat(6,minmax(0,1fr));row-gap:12px}
 .owner-pulse{grid-template-columns:1fr}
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

export function OwnerDashboard() {
  const [rangeKey, setRangeKey] = useState<"month" | "lastmonth">("month");
  const range = resolveRange(rangeKey, "", "") as { from: string; to: string };
  const today = sydneyTodayISO();

  const loadHair = useServerFn(getHeadlineNumbers);
  const loadLegal = useServerFn(getLegalNumbersReport);
  const loadOwner = useServerFn(getOwnerOverview);

  const hair = useQuery({
    queryKey: ["owner-hair-headline", range.from, range.to],
    queryFn: () => loadHair({ data: { from: range.from, to: range.to } }),
    staleTime: 60_000, refetchInterval: 5 * 60_000,
  });
  const legal = useQuery({
    queryKey: legalNumbersKey(range.from, range.to, true),
    queryFn: () => loadLegal({ data: { from: range.from, to: range.to, excludePeter: false } }),
    staleTime: 60_000, refetchInterval: 5 * 60_000,
  });
  const owner = useQuery({
    queryKey: ["owner-overview", range.from, range.to],
    queryFn: () => loadOwner({ data: range }),
    staleTime: 60_000, refetchInterval: 5 * 60_000,
  });

  const hairF: Funnel | null = hair.data ? (() => {
    const a = wholeAccount(hair.data.locations);
    return { leads: a.leads, booked: a.booked, expectedShows: a.showed + a.upcoming + a.needsOutcome, spend: a.spend, bookingsMade: hair.data.headlineCounts?.bookingsMade ?? null, spendComplete: true };
  })() : null;
  const legalF: Funnel | null = legal.data ? (() => {
    const { all } = buildAllCities(legal.data.locations ?? [], legal.data.labourByLocation ?? [], legal.data.revenueByLocation ?? []);
    return { leads: all.leads, booked: all.booked, expectedShows: all.showed + all.upcoming + all.needsOutcome, spend: all.spend, bookingsMade: legal.data.headlineCounts?.bookingsMade ?? null, spendComplete: legal.data.coverageComplete };
  })() : null;

  const caption = new Date().toLocaleDateString("en-AU", { timeZone: APP_TIMEZONE, weekday: "long", day: "numeric", month: "long" });
  const hour = Number(new Date().toLocaleString("en-AU", { timeZone: APP_TIMEZONE, hour: "numeric", hour12: false }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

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

      <GoalCard months={owner.data?.legalMonths} today={owner.data?.today ?? today} owed={owner.data?.legalOwed} error={owner.error?.message} />

      <section style={CARD} aria-label="Both businesses">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 18 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Both businesses · {rangeKey === "month" ? `${monthName(today.slice(0, 7))} so far` : monthName(range.from.slice(0, 7))}</div>
          <div role="group" aria-label="Period" style={{ display: "inline-flex", background: "#f4f4f2", borderRadius: 99, padding: 3 }}>
            {(["month", "lastmonth"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={rangeKey === k} onClick={() => setRangeKey(k)}
                style={{ fontSize: 12.5, padding: "5px 12px", borderRadius: 99, border: 0, cursor: "pointer", background: rangeKey === k ? "#fff" : "transparent", color: rangeKey === k ? INK : MUTED, boxShadow: rangeKey === k ? "0 1px 2px rgba(0,0,0,.08)" : "none" }}>
                {k === "month" ? "This month" : "Last month"}
              </button>
            ))}
          </div>
        </div>
        <BothTiles hair={hairF} legal={legalF} rates={owner.data?.showRates} failed={!!(hair.error || legal.error)} />
      </section>

      <Pulse data={owner.data} />
    </main>
  );
}

function GoalCard({ months, today, owed, error }: {
  months?: LegalMonth[]; today: string; error?: string;
  owed?: { remaining: number; booked: number; toBook: number; firms: number };
}) {
  const focus = focusMonth(today);
  const m = months?.find((r) => r.month === focus);
  const pace = m ? goalPace(m, today) : null;
  const ytd = months ? yearToDate(months, today) : null;
  const current = months?.find((r) => r.month === today.slice(0, 7));
  const beforeYear = today.slice(0, 4) < String(LEGAL_GOAL_YEAR);
  const goalMonths = months?.filter((r) => goalFor(r.month) !== null) ?? [];
  const max = Math.max(180, ...goalMonths.map((r) => r.shows + r.bookedIn + r.awaiting));

  return (
    <section style={{ ...CARD, borderTop: `3px solid ${LEGAL}` }} aria-label="Legal shows goal">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div style={{ ...LABEL, color: LEGAL }}>Legal shows goal · {LEGAL_GOAL_YEAR}</div>
        {ytd && !beforeYear && <div style={{ fontSize: 12.5, color: MUTED }}>Year so far {ytd.shows} of {ytd.goal} · {LEGAL_YEAR_GOAL.toLocaleString("en-AU")} for the year</div>}
        {beforeYear && <div style={{ fontSize: 12.5, color: MUTED }}>{LEGAL_YEAR_GOAL.toLocaleString("en-AU")} shows for the year · starts 1 January</div>}
      </div>
      {error ? <p style={{ color: BAD, fontSize: 13 }}>Could not load: {error}</p> : !pace || !m ? <p style={{ color: MUTED, fontSize: 13, marginTop: 14 }}>Loading…</p> : (
        <>
          <div className="owner-goal" style={{ marginTop: 14 }}>
            <div>
              <div style={{ fontSize: 13, color: MUTED }}>{monthName(focus)}{beforeYear ? " (next month)" : ""}</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 2 }}>
                <span style={{ fontSize: 52, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1 }}>{pace.shows}</span>
                <span style={{ fontSize: 20, color: FAINT, fontWeight: 600 }}>/ {pace.goal} shows</span>
              </div>
              <Bar shows={pace.shows} booked={pace.booked} goal={pace.goal} />
              <div style={{ fontSize: 13.5, color: TONE[pace.tone], fontWeight: 600, marginTop: 10 }}>{pace.line}</div>
              <div style={{ fontSize: 12, color: FAINT, marginTop: 4 }}>A show counts once it's marked Show in the portal. Lighter blue = booked in, not happened yet.</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <Stat label={`Shows bought in ${monthName(focus)}`} value={String(m.soldShows)}
                sub={m.soldPacks ? `${m.soldPacks} pack${m.soldPacks === 1 ? "" : "s"} · ${dollars(m.soldValue)}` : "No packs bought yet"} />
              {beforeYear && current && (
                <Stat label={`${monthName(current.month)} so far`} value={`${current.shows} shows`}
                  sub={`${current.soldShows} shows bought · ${current.bookedIn} still booked in`} />
              )}
              {owed && <Stat label="Shows owed to firms" value={String(owed.remaining)}
                sub={owed.toBook ? `${owed.toBook} not booked yet · ${owed.booked} booked in` : "All booked in"} />}
            </div>
          </div>
          <div className="owner-months" style={{ marginTop: 22, borderTop: `0.5px solid ${LINE}`, paddingTop: 14 }}>
            {goalMonths.map((r) => {
              const g = goalFor(r.month)!;
              const isFocus = r.month === focus, past = r.month < today.slice(0, 7);
              const hit = r.shows >= g;
              return (
                <div key={r.month} title={`${monthName(r.month)}: ${r.shows} shows of ${g} · ${r.soldShows} bought that month`} style={{ textAlign: "center" }}>
                  <div style={{ height: 64, display: "flex", alignItems: "flex-end", justifyContent: "center", position: "relative" }}>
                    <div style={{ position: "absolute", bottom: 0, width: 18, height: `${(g / max) * 100}%`, border: `1px dashed ${isFocus ? LEGAL : "#cfcfcb"}`, borderRadius: 3 }} />
                    <div style={{ width: 18, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
                      <div style={{ height: `${((r.bookedIn + r.awaiting) / max) * 100}%`, background: BUSINESS_COLOR.legal.border, borderRadius: "3px 3px 0 0" }} />
                      <div style={{ height: `${(r.shows / max) * 100}%`, background: past && !hit ? BAD : LEGAL }} />
                    </div>
                  </div>
                  <div style={{ fontSize: 11, fontWeight: isFocus ? 700 : 500, color: isFocus ? INK : MUTED, marginTop: 4 }}>{monthName(r.month).slice(0, 3)}</div>
                  <div style={{ fontSize: 11, color: FAINT }}>{r.shows}/{g}</div>
                  <div style={{ fontSize: 10.5, color: FAINT }} aria-label="bought">{r.soldShows ? `+${r.soldShows} sold` : " "}</div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function Bar({ shows, booked, goal }: { shows: number; booked: number; goal: number }) {
  const s = Math.min(100, (shows / goal) * 100), b = Math.min(100 - s, (booked / goal) * 100);
  return (
    <div style={{ height: 10, borderRadius: 99, background: "#f0f0ee", overflow: "hidden", display: "flex", marginTop: 12 }} aria-hidden>
      <div style={{ width: `${s}%`, background: LEGAL }} />
      <div style={{ width: `${b}%`, background: BUSINESS_COLOR.legal.border }} />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div>
      <div style={LABEL}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 650, letterSpacing: -0.5, marginTop: 3 }}>{value}</div>
      <div style={{ fontSize: 12.5, color: MUTED, marginTop: 2 }}>{sub}</div>
    </div>
  );
}

function BothTiles({ hair, legal, rates, failed }: {
  hair: Funnel | null; legal: Funnel | null; failed: boolean;
  rates?: { hair: { showed: number; noShows: number }; legal: { showed: number; noShows: number } };
}) {
  if (!hair || !legal || !rates)
    return <div style={{ fontSize: 13, color: failed ? BAD : MUTED }}>{failed ? "Could not load one of the businesses. Refresh to try again." : "Loading both businesses…"}</div>;

  const bookings = (hair.bookingsMade ?? 0) + (legal.bookingsMade ?? 0);
  const leads = hair.leads + legal.leads, booked = hair.booked + legal.booked;
  const conv = ratio(booked, leads);
  const hairRate = showRate(rates.hair.showed, rates.hair.noShows), legalRate = showRate(rates.legal.showed, rates.legal.noShows);
  const allRate = showRate(rates.hair.showed + rates.legal.showed, rates.hair.noShows + rates.legal.noShows);
  const noShows = rates.hair.noShows + rates.legal.noShows, marked = noShows + rates.hair.showed + rates.legal.showed;
  const cps = (f: Funnel) => (f.expectedShows > 0 ? f.spend / f.expectedShows : null);
  const allCps = hair.expectedShows + legal.expectedShows > 0 ? (hair.spend + legal.spend) / (hair.expectedShows + legal.expectedShows) : null;
  const cpsTag = (v: number | null, goal: number) => {
    if (v === null) return <>—</>;
    return <><b style={{ color: v <= goal ? GOOD : BAD, fontWeight: 600 }}>{dollars(v)}</b> <span style={{ color: FAINT }}>(goal {dollars(goal)})</span></>;
  };
  const noShowLine = noShows === 0 ? (marked ? "no no-shows yet" : "no outcomes marked yet") : `${oneIn(noShows, marked)} didn't turn up`;

  return (
    <div className="owner-tiles">
      <Tile label="Bookings" value={bookings.toLocaleString("en-AU")} sub="made this period"
        split={<Split hair={<b style={{ color: INK }}>{hair.bookingsMade ?? "—"}</b>} legal={<b style={{ color: INK }}>{legal.bookingsMade ?? "—"}</b>} />} />
      <Tile label="Lead → booking" value={pct(conv)} sub={oneIn(booked, leads) ? `${oneIn(booked, leads)} leads books` : "no leads yet"}
        split={<Split hair={pct(ratio(hair.booked, hair.leads))} legal={pct(ratio(legal.booked, legal.leads))} />} />
      <Tile label="Show rate" value={pct(allRate)} sub={noShowLine}
        split={<Split hair={pct(hairRate)} legal={pct(legalRate)} />} />
      <Tile label="Ad cost per show" value={dollars(allCps)} sub={legal.spendComplete ? "ad spend ÷ shows from these leads" : "Legal spend still coming in"}
        split={<Split hair={cpsTag(cps(hair), COST_PER_SHOW_GOAL.hair)} legal={cpsTag(cps(legal), COST_PER_SHOW_GOAL.legal)} />} />
    </div>
  );
}

type OwnerData = Awaited<ReturnType<typeof getOwnerOverview>>;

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
