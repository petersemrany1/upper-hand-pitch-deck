import { useState, type ReactNode } from "react";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock, RefreshCw, Target, TrendingUp, Megaphone, CalendarDays, ArrowUpRight, ArrowDownRight } from "lucide-react";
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
// A headline strip for the whole business, then one panel per question with
// Hair and Legal side by side:
// 1. This month's shows against the goal he types in.
// 2. Sales: 1 in X leads booked (aim 1 in 3) and each rep's rate with people
//    they properly talk to (aim 50%), against last month.
// 3. Ads: cost per show and per booking against the 20%-of-sales budget.
// 4. Yesterday's pulse and today's consults. Then the Legal 2027 plan.
// Redesigned 2026-12-21 (Peter: "needs to be the masterpiece of the app").

const HAIR = BUSINESS_COLOR.hair.fg, LEGAL = BUSINESS_COLOR.legal.fg;
const NAME = { hair: "Hair Transplants", legal: "Legal" } as const;
const COLOR = { hair: HAIR, legal: LEGAL } as const;
const SOFT = { hair: BUSINESS_COLOR.hair.border, legal: BUSINESS_COLOR.legal.border } as const;

type Tone = "good" | "watch" | "behind" | "none";
const TONE_TEXT: Record<Tone, string> = { good: "#067647", watch: "#b54708", behind: "#b42318", none: "#71717a" };
const TONE_LABEL: Record<Exclude<Tone, "none">, string> = { good: "On track", watch: "Watch", behind: "Behind" };
const toneFor = (v: number | null, goal: number, lowerIsBetter = false): Tone => {
  if (v === null) return "none";
  const ok = lowerIsBetter ? v <= goal : v >= goal;
  if (ok) return "good";
  const close = lowerIsBetter ? v <= goal * 1.15 : v >= goal * 0.8;
  return close ? "watch" : "behind";
};

const CSS = `
.od{--ink:#18181b;--muted:#71717a;--faint:#a1a1aa;--line:#e9e9ec;--panel:#fff;--page:#f6f6f7;
 background:var(--page);min-height:100%;color:var(--ink);font-family:"Inter",var(--font-body,system-ui),sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.od *{box-sizing:border-box}
.od-wrap{max-width:1280px;margin:0 auto;padding:28px 32px 56px;display:flex;flex-direction:column;gap:20px}
.od-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px}
.od-date{font-size:13px;color:var(--muted);font-weight:500}
.od-title{font-size:30px;font-weight:680;letter-spacing:-.8px;margin:2px 0 0;line-height:1.15}
.od-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.od-chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);background:#fff;border:1px solid var(--line);border-radius:99px;padding:5px 10px;line-height:1}
.od-btn{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:550;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:8px;padding:6px 11px;cursor:pointer;transition:background .15s,border-color .15s}
.od-btn:hover{background:#f4f4f5;border-color:#dcdce0}
.od-btn:disabled{opacity:.55;cursor:default}
.od-btn.dark{background:var(--ink);color:#fff;border-color:var(--ink)}
.od-btn.dark:hover{background:#27272a}
.od-live{width:7px;height:7px;border-radius:99px;background:#12b76a;box-shadow:0 0 0 3px #12b76a22}
.od-spin{animation:od-spin 1s linear infinite}@keyframes od-spin{to{transform:rotate(360deg)}}

.od-hero{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:0 1px 2px #1018280a}
.od-kpi{padding:20px 22px;min-width:0}
.od-kpi+.od-kpi{border-left:1px solid var(--line)}
.od-label{font-size:11.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.od-big{font-size:34px;font-weight:700;letter-spacing:-1.2px;line-height:1.05;margin-top:8px}
.od-sub{font-size:12.5px;color:var(--muted);margin-top:4px}
.od-split{display:flex;flex-direction:column;gap:5px;margin-top:14px}
.od-split-row{display:grid;grid-template-columns:62px 1fr auto;align-items:center;gap:8px;font-size:12px;color:var(--muted)}
.od-split-bar{height:5px;border-radius:99px;background:#f1f1f3;overflow:hidden}
.od-split-bar>i{display:block;height:100%;border-radius:99px}
.od-split-row b{color:var(--ink);font-weight:600}

.od-panel{background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:0 1px 2px #1018280a;overflow:hidden}
.od-panel-head{display:flex;align-items:center;gap:12px;padding:16px 22px;border-bottom:1px solid var(--line)}
.od-icon{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:#f4f4f5;color:#3f3f46;flex:none}
.od-panel-title{font-size:15px;font-weight:650;letter-spacing:-.2px;margin:0}
.od-panel-sub{font-size:12.5px;color:var(--muted);margin-top:1px}
.od-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.od-col{padding:20px 22px 22px;min-width:0}
.od-col+.od-col{border-left:1px solid var(--line)}
.od-biz{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:22px}
.od-biz-name{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:650}
.od-biz-name i{width:8px;height:8px;border-radius:3px;display:inline-block}

.od-pill{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;border-radius:99px;padding:3px 9px;white-space:nowrap}
.od-pill::before{content:"";width:6px;height:6px;border-radius:99px;background:currentColor}
.od-pill.good{color:#067647;background:#ecfdf3}.od-pill.watch{color:#b54708;background:#fffaeb}.od-pill.behind{color:#b42318;background:#fef3f2}.od-pill.none{color:#52525b;background:#f4f4f5}

.od-num{display:flex;align-items:baseline;gap:8px;margin-top:14px;flex-wrap:wrap}
.od-num strong{font-size:44px;font-weight:720;letter-spacing:-1.6px;line-height:1}
.od-num span{font-size:15px;color:var(--faint);font-weight:600}
.od-line{font-size:13.5px;font-weight:600;margin-top:12px;line-height:1.4}
.od-meta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:var(--muted);margin-top:12px}
.od-meta b{color:var(--ink);font-weight:600}
.od-meta .bad{color:#b42318;font-weight:600}

.od-track{position:relative;height:10px;border-radius:99px;background:#f1f1f3;margin-top:16px;overflow:visible}
.od-track .fill{position:absolute;top:0;bottom:0;left:0;border-radius:99px}
.od-track .mark{position:absolute;top:-5px;bottom:-5px;width:2px;border-radius:2px;background:var(--ink)}
.od-track-legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11.5px;color:var(--muted);margin-top:9px}
.od-track-legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:-0.5px}

.od-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}
.od-metric{border:1px solid var(--line);border-radius:12px;padding:14px 14px 13px;min-width:0}
.od-metric .v{font-size:28px;font-weight:700;letter-spacing:-.9px;line-height:1.1;margin-top:6px}
.od-metric .s{font-size:12px;color:var(--muted);margin-top:3px;line-height:1.35}
.od-metric .t{font-size:11.5px;color:var(--faint);margin-top:8px;display:flex;align-items:center;gap:3px}
.od-gauge{position:relative;height:6px;border-radius:99px;background:#f1f1f3;margin-top:10px}
.od-gauge .fill{position:absolute;inset:0 auto 0 0;border-radius:99px}
.od-gauge .aim{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--ink);opacity:.55;border-radius:2px}

.od-reps{margin-top:16px;border-top:1px solid var(--line)}
.od-rep{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1.6fr) 64px;align-items:center;gap:14px;padding:11px 0;border-bottom:1px solid #f2f2f4}
.od-rep:last-child{border-bottom:0}
.od-who{display:flex;align-items:center;gap:10px;min-width:0}
.od-av{width:30px;height:30px;border-radius:99px;display:grid;place-items:center;font-size:12px;font-weight:650;flex:none}
.od-who-name{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.od-who-sub{font-size:11.5px;color:var(--muted)}
.od-on{color:#067647;font-weight:600}
.od-rate-top{display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}
.od-rate-top b{font-weight:650}
.od-last{text-align:right;font-size:12px;color:var(--muted)}
.od-last b{display:block;color:var(--ink);font-size:12.5px;font-weight:600}
.od-note{font-size:11.5px;color:var(--faint);margin-top:12px;line-height:1.45}

.od-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
.od-stat .v{font-size:20px;font-weight:680;letter-spacing:-.4px;margin-top:4px}
.od-stat .s{font-size:12px;color:var(--muted)}

.od-pulse{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px}
.od-pulse .cell{border-radius:12px;background:#fafafa;border:1px solid #f0f0f2;padding:12px 14px}
.od-pulse .v{font-size:28px;font-weight:700;letter-spacing:-.8px;line-height:1.1}
.od-pulse .s{font-size:12px;color:var(--muted);margin-top:2px}
.od-alert{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;font-weight:550;color:#b42318;background:#fef3f2;border:1px solid #fee4e2;border-radius:10px;padding:9px 12px;margin-top:12px}

.od-year{padding:20px 22px 18px}
.od-months{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;align-items:end;margin-top:8px}
.od-mcol{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.od-mbar{position:relative;width:100%;max-width:34px;height:110px;display:flex;align-items:flex-end}
.od-mbar .goal{position:absolute;left:0;right:0;bottom:0;border:1.5px dashed #d4d4d8;border-radius:6px 6px 3px 3px}
.od-mbar .done{position:relative;width:100%;border-radius:6px 6px 3px 3px}
.od-mname{font-size:11.5px;font-weight:600;color:var(--muted)}
.od-mname.now{color:var(--ink)}
.od-mval{font-size:11px;color:var(--faint);white-space:nowrap}

.od-edit{display:flex;gap:6px;align-items:center;margin-top:14px;flex-wrap:wrap}
.od-edit input{width:92px;font-size:14px;padding:6px 9px;border:1px solid #d4d4d8;border-radius:8px;outline:none}
.od-edit input:focus{border-color:var(--ink);box-shadow:0 0 0 3px #18181b14}

.od-sk{border-radius:8px;background:linear-gradient(90deg,#f1f1f3 0%,#f8f8f9 50%,#f1f1f3 100%);background-size:200% 100%;animation:od-sk 1.3s ease-in-out infinite}
@keyframes od-sk{0%{background-position:100% 0}100%{background-position:-100% 0}}
.od-err{font-size:13px;color:#b42318;margin-top:14px}

@media (max-width:1000px){
 .od-hero{grid-template-columns:repeat(2,minmax(0,1fr))}
 .od-kpi:nth-child(3){border-left:0}
 .od-kpi:nth-child(n+3){border-top:1px solid var(--line)}
}
@media (max-width:860px){
 .od-wrap{padding:20px 16px 40px}
 .od-cols{grid-template-columns:1fr}
 .od-col+.od-col{border-left:0;border-top:1px solid var(--line)}
 .od-months{grid-template-columns:repeat(6,minmax(0,1fr));row-gap:16px}
}
@media (max-width:520px){
 .od-hero{grid-template-columns:1fr}
 .od-kpi+.od-kpi{border-left:0;border-top:1px solid var(--line)}
 .od-metrics{grid-template-columns:1fr}.od-pulse{gap:8px}.od-pulse .cell{padding:10px}.od-pulse .v{font-size:22px}
 .od-rep{grid-template-columns:minmax(0,1fr) 64px}.od-rep .od-rate{grid-column:1/-1}
}`;

type Rep = { id: string; name: string; calls: number; convos: number; bookings: number };
type Sales = { month: Rep[]; last: Rep[]; today: Rep[] };
type Funnel = { leads: number; booked: number; spend: number; spendComplete: boolean };
type OwnerData = Awaited<ReturnType<typeof getOwnerOverview>>;

export function OwnerDashboard() {
  const today = sydneyTodayISO();
  const month = resolveRange("month", "", "") as { from: string; to: string };
  const last = resolveRange("lastmonth", "", "") as { from: string; to: string };
  const qc = useQueryClient();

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

  const fetching = useIsFetching({ predicate: (q) => String(q.queryKey[0]).startsWith("owner") || String(q.queryKey[0]).startsWith("legal") }) > 0;
  const refreshAll = () => {
    for (const key of ["owner-overview", "owner-hair-headline", "owner-hair-reps", "owner-legal-reps"]) void qc.invalidateQueries({ queryKey: [key] });
    void legalNow.refetch(); void legalLast.refetch();
  };
  const updatedAt = Math.max(owner.dataUpdatedAt, hairNow.dataUpdatedAt, legalNow.dataUpdatedAt);
  const updated = updatedAt ? new Date(updatedAt).toLocaleTimeString("en-AU", { timeZone: APP_TIMEZONE, hour: "numeric", minute: "2-digit" }) : null;

  const caption = new Date().toLocaleDateString("en-AU", { timeZone: APP_TIMEZONE, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const hour = Number(new Date().toLocaleString("en-AU", { timeZone: APP_TIMEZONE, hour: "numeric", hour12: false }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const rates = owner.data?.showRates;
  const thisMonth = monthName(today.slice(0, 7));

  return (
    <div className="od">
      <style>{CSS}</style>
      <main className="od-wrap">
        <header className="od-head">
          <div>
            <div className="od-date">{caption}</div>
            <h1 className="od-title">{greet}, Peter</h1>
          </div>
          <div className="od-tools">
            <span className="od-chip"><span className="od-live" />{updated ? `Live · updated ${updated}` : "Loading live figures"}</span>
            <button type="button" className="od-btn" onClick={refreshAll} disabled={fetching} aria-label="Refresh figures">
              <RefreshCw size={13} className={fetching ? "od-spin" : undefined} /> Refresh
            </button>
            <span className="od-chip"><Lock size={12} /> Only you see this page</span>
          </div>
        </header>

        <Hero data={owner.data} hair={hairNow.data} legal={legalNow.data} month={thisMonth} />

        <Panel icon={<Target size={16} />} title={`${thisMonth} goals`} sub="Shows so far against the goal you set. The black tick is where you should be by today.">
          <MonthGoal biz="hair" data={owner.data} error={owner.error?.message} />
          <MonthGoal biz="legal" data={owner.data} error={owner.error?.message} />
        </Panel>

        <Panel icon={<TrendingUp size={16} />} title="Sales" sub="Aim: book 1 in 3 leads, and half of the people the reps properly talk to.">
          <SalesCol biz="hair" now={hairNow.data} last={hairLast.data} reps={hairReps.data} error={hairNow.error?.message ?? hairReps.error?.message} />
          <SalesCol biz="legal" now={legalNow.data} last={legalLast.data} reps={legalReps.data} error={legalNow.error?.message ?? legalReps.error?.message} />
        </Panel>

        <Panel icon={<Megaphone size={16} />} title="Ads" sub="Aim: ads cost no more than 20% of what a show earns, allowing a 75% show rate.">
          <AdCol biz="hair" now={hairNow.data} last={hairLast.data} rate={rates ? showRate(rates.hair.showed, rates.hair.noShows) : null} error={hairNow.error?.message} />
          <AdCol biz="legal" now={legalNow.data} last={legalLast.data} rate={rates ? showRate(rates.legal.showed, rates.legal.noShows) : null} error={legalNow.error?.message} />
        </Panel>

        <Panel icon={<CalendarDays size={16} />} title="Yesterday and today" sub="New leads and bookings from yesterday, and the consults in the diary today.">
          <PulseCol biz="hair" data={owner.data} error={owner.error?.message} />
          <PulseCol biz="legal" data={owner.data} error={owner.error?.message} />
        </Panel>

        <LegalYear months={owner.data?.legalMonths} today={owner.data?.today ?? today} goals={owner.data?.goals} />
      </main>
    </div>
  );
}

// ---------- building blocks ----------

function Panel({ icon, title, sub, children }: { icon: ReactNode; title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="od-panel" aria-label={title}>
      <div className="od-panel-head">
        <span className="od-icon">{icon}</span>
        <div>
          <h2 className="od-panel-title">{title}</h2>
          {sub && <div className="od-panel-sub">{sub}</div>}
        </div>
      </div>
      <div className="od-cols">{children}</div>
    </section>
  );
}

function Col({ biz, status, children }: { biz: Biz; status?: ReactNode; children: ReactNode }) {
  return (
    <div className="od-col" aria-label={NAME[biz]}>
      <div className="od-biz">
        <span className="od-biz-name" style={{ color: COLOR[biz] }}><i style={{ background: COLOR[biz] }} />{NAME[biz]}</span>
        {status}
      </div>
      {children}
    </div>
  );
}

function Pill({ tone, children }: { tone: Tone; children?: ReactNode }) {
  return <span className={`od-pill ${tone}`}>{children ?? (tone === "none" ? "No data yet" : TONE_LABEL[tone])}</span>;
}

function Skeleton({ error }: { error?: string }) {
  if (error) return <p className="od-err">Couldn't load this: {error}</p>;
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="od-sk" style={{ height: 40, width: "45%", marginTop: 16 }} />
      <div className="od-sk" style={{ height: 10, width: "100%", marginTop: 18 }} />
      <div className="od-sk" style={{ height: 12, width: "70%", marginTop: 14 }} />
      <div className="od-sk" style={{ height: 12, width: "55%", marginTop: 8 }} />
    </div>
  );
}

function Trend({ t, label }: { t: ReturnType<typeof trend>; label: string }) {
  return (
    <div className="t">
      {label}
      {t === "up" && <ArrowUpRight size={13} color="#067647" aria-label="up" />}
      {t === "down" && <ArrowDownRight size={13} color="#b42318" aria-label="down" />}
    </div>
  );
}

// ---------- headline strip ----------

function Hero({ data, hair, legal, month }: { data?: OwnerData; hair?: Funnel; legal?: Funnel; month: string }) {
  const m = data?.today.slice(0, 7);
  const hairShows = data?.hairMonth.shows ?? null;
  const legalShows = data ? data.legalMonths.find((r) => r.month === m)?.shows ?? 0 : null;
  const hairGoal = data && m ? goalForBiz("hair", m, data.goals) : null;
  const legalGoal = data && m ? goalForBiz("legal", m, data.goals) : null;
  const booked = hair && legal ? hair.booked + legal.booked : null;
  const leads = hair && legal ? hair.leads + legal.leads : null;
  const spend = hair && legal ? hair.spend + legal.spend : null;
  const consults = data ? data.consultsToday.hair + data.consultsToday.legal : null;
  const bookRate = booked !== null && leads ? booked / leads : null;

  const splitMax = (a: number | null, b: number | null) => Math.max(1, a ?? 0, b ?? 0);
  return (
    <section className="od-hero" aria-label="This month at a glance">
      <Kpi label={`Shows in ${month}`} value={hairShows === null || legalShows === null ? null : String(hairShows + legalShows)}
        sub={hairGoal && legalGoal ? `Goal ${hairGoal + legalGoal} across both` : hairGoal ? `Hair goal ${hairGoal} · Legal not set` : legalGoal ? `Legal goal ${legalGoal} · Hair not set` : "Set a goal below"}
        hair={hairShows} legal={legalShows} max={splitMax(hairShows, legalShows)} />
      <Kpi label="Leads booked" value={booked === null || leads === null ? null : oneIn(booked, leads) ?? "—"}
        sub={booked === null ? "" : `${booked} of ${leads} leads · aim 1 in 3`} tone={toneFor(bookRate, LEAD_BOOKING_GOAL)}
        hair={hair?.booked ?? null} legal={legal?.booked ?? null} max={splitMax(hair?.booked ?? null, legal?.booked ?? null)} suffix=" booked" />
      <Kpi label="Ad spend" value={spend === null ? null : dollars(spend)} sub={`This month so far`}
        hair={hair?.spend ?? null} legal={legal?.spend ?? null} max={splitMax(hair?.spend ?? null, legal?.spend ?? null)} money />
      <Kpi label="Consults today" value={consults === null ? null : String(consults)} sub="In the diary for today"
        hair={data?.consultsToday.hair ?? null} legal={data?.consultsToday.legal ?? null} max={splitMax(data?.consultsToday.hair ?? null, data?.consultsToday.legal ?? null)} />
    </section>
  );
}

function Kpi({ label, value, sub, tone, hair, legal, max, money, suffix = "" }: {
  label: string; value: string | null; sub?: string; tone?: Tone; hair: number | null; legal: number | null; max: number; money?: boolean; suffix?: string;
}) {
  const fmt = (n: number | null) => (n === null ? "—" : money ? dollars(n) : `${n}${suffix}`);
  return (
    <div className="od-kpi">
      <div className="od-label">{label}</div>
      {value === null ? <div className="od-sk" style={{ height: 34, width: "50%", marginTop: 10 }} /> : (
        <div className="od-big" style={{ color: tone && tone !== "none" ? TONE_TEXT[tone] : undefined }}>{value}</div>
      )}
      {sub && <div className="od-sub">{sub}</div>}
      <div className="od-split">
        {(["hair", "legal"] as const).map((b) => {
          const v = b === "hair" ? hair : legal;
          return (
            <div className="od-split-row" key={b}>
              <span>{b === "hair" ? "Hair" : "Legal"}</span>
              <span className="od-split-bar"><i style={{ width: `${v === null ? 0 : Math.max(v > 0 ? 4 : 0, (v / max) * 100)}%`, background: COLOR[b] }} /></span>
              <b>{fmt(v)}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 1. goals ----------

function MonthGoal({ biz, data, error }: { biz: Biz; data?: OwnerData; error?: string }) {
  const qc = useQueryClient();
  const save = useServerFn(saveOwnerGoal);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  if (!data) return <Col biz={biz}><Skeleton error={error} /></Col>;

  const month = data.today.slice(0, 7);
  const m: MonthShows | undefined = biz === "hair" ? data.hairMonth : data.legalMonths.find((r) => r.month === month);
  if (!m) return <Col biz={biz}><Skeleton /></Col>;
  const goal = goalForBiz(biz, month, data.goals);
  const pace = goalPace(m, data.today, goal);
  const rate = showRate(data.showRates[biz].showed, data.showRates[biz].noShows);
  const legalM = biz === "legal" ? data.legalMonths.find((r) => r.month === month) : undefined;
  const booked = m.bookedIn + m.awaiting;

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

  const scale = Math.max(goal ?? 0, m.shows + booked, 1);
  const showsW = (m.shows / scale) * 100, bookedW = (booked / scale) * 100;

  return (
    <Col biz={biz} status={pace ? <Pill tone={pace.tone} /> : <Pill tone="none">No goal set</Pill>}>
      <div className="od-num">
        <strong>{m.shows}</strong>
        <span>{goal ? `of ${goal} shows` : "shows so far"}</span>
      </div>
      <div className="od-track" role="img" aria-label={`${m.shows} shows, ${booked} more booked${goal ? `, goal ${goal}` : ""}`}>
        <div className="fill" style={{ width: `${Math.min(100, showsW + bookedW)}%`, background: SOFT[biz] }} />
        <div className="fill" style={{ width: `${Math.min(100, showsW)}%`, background: COLOR[biz] }} />
        {pace && pace.started && <div className="mark" style={{ left: `calc(${Math.min(100, (pace.dueByToday / scale) * 100)}% - 1px)` }} title={`${pace.dueByToday} due by today`} />}
      </div>
      <div className="od-track-legend">
        <span><i style={{ background: COLOR[biz] }} />{m.shows} showed</span>
        <span><i style={{ background: SOFT[biz] }} />{booked} still booked in</span>
        {pace?.started && <span><i style={{ background: "#18181b", width: 2 }} />{pace.dueByToday} due by today</span>}
      </div>
      {pace ? (
        <div className="od-line" style={{ color: TONE_TEXT[pace.tone] }}>{pace.line}</div>
      ) : (
        <div className="od-line" style={{ color: "#52525b" }}>Set a goal for {monthName(month)} to see if you're on pace.</div>
      )}
      <div className="od-meta">
        <span>Show rate <b>{pct(rate)}</b>{rate !== null && rate < ALLOWED_SHOW_RATE && <span className="bad"> · under 75%</span>}</span>
        {m.noShows > 0 && <span><b>{m.noShows}</b> no-show{m.noShows === 1 ? "" : "s"}</span>}
        {legalM && <span>Shows bought <b>{legalM.soldShows}</b></span>}
        {legalM && data.legalOwed && <span>Owed to firms <b>{data.legalOwed.remaining}</b> ({data.legalOwed.toBook} not booked)</span>}
      </div>
      {editing ? (
        <form className="od-edit" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <input autoFocus type="number" min={0} inputMode="numeric" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`${NAME[biz]} shows goal for ${monthName(month)}`} />
          <span style={{ fontSize: 13, color: "#71717a" }}>shows in {monthName(month)}</span>
          <button type="submit" className="od-btn dark" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" className="od-btn" onClick={() => setEditing(false)}>Cancel</button>
          {saveError && <span style={{ fontSize: 12.5, color: "#b42318", width: "100%" }}>{saveError}</span>}
        </form>
      ) : (
        <div className="od-edit">
          <button type="button" className="od-btn" onClick={() => { setDraft(goal ? String(goal) : ""); setEditing(true); }}>
            {goal ? "Change goal" : `Set ${monthName(month)} goal`}
          </button>
        </div>
      )}
    </Col>
  );
}

// ---------- 2. sales ----------

const sumReps = (rows: Rep[]) => rows.reduce((a, r) => ({ convos: a.convos + r.convos, bookings: a.bookings + r.bookings }), { convos: 0, bookings: 0 });
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

function Gauge({ value, aim, tone, max = 1 }: { value: number | null; aim: number; tone: Tone; max?: number }) {
  return (
    <div className="od-gauge" aria-hidden>
      <div className="fill" style={{ width: `${value === null ? 0 : Math.min(100, (value / max) * 100)}%`, background: TONE_TEXT[tone] }} />
      <div className="aim" style={{ left: `calc(${Math.min(100, (aim / max) * 100)}% - 1px)` }} />
    </div>
  );
}

function SalesCol({ biz, now, last, reps, error }: { biz: Biz; now?: Funnel; last?: Funnel; reps?: Sales; error?: string }) {
  if (!now || !reps) return <Col biz={biz}><Skeleton error={error} /></Col>;
  const book = ratio(now.booked, now.leads), bookLast = last ? ratio(last.booked, last.leads) : null;
  const team = sumReps(reps.month), teamLast = sumReps(reps.last);
  const talk = ratio(team.bookings, team.convos), talkLast = ratio(teamLast.bookings, teamLast.convos);
  const onToday = new Set(reps.today.filter((r) => r.calls > 0).map((r) => r.id));
  const lastById = new Map(reps.last.map((r) => [r.id, r]));
  const rows = reps.month.filter((r) => r.calls > 0 || onToday.has(r.id)).sort((a, b) => b.bookings - a.bookings || b.convos - a.convos);
  const bookTone = toneFor(book, LEAD_BOOKING_GOAL), talkTone = toneFor(talk, TALK_BOOKING_GOAL);
  const worst: Tone = [bookTone, talkTone].includes("behind") ? "behind" : [bookTone, talkTone].includes("watch") ? "watch" : bookTone === "none" && talkTone === "none" ? "none" : "good";

  return (
    <Col biz={biz} status={<Pill tone={worst} />}>
      <div className="od-metrics">
        <div className="od-metric">
          <div className="od-label">Leads booked</div>
          <div className="v" style={{ color: TONE_TEXT[bookTone] }}>{oneIn(now.booked, now.leads) ?? "—"}</div>
          <div className="s">{now.booked} of {now.leads} leads · aim 1 in 3</div>
          <Gauge value={book} aim={LEAD_BOOKING_GOAL} tone={bookTone} max={0.6} />
          <Trend t={trend(book, bookLast)} label={`Last month ${last ? oneIn(last.booked, last.leads) ?? "—" : "…"}`} />
        </div>
        <div className="od-metric">
          <div className="od-label">Spoken to, booked</div>
          <div className="v" style={{ color: TONE_TEXT[talkTone] }}>{pct(talk)}</div>
          <div className="s">{team.bookings} of {team.convos} people · aim 50%</div>
          <Gauge value={talk} aim={TALK_BOOKING_GOAL} tone={talkTone} />
          <Trend t={trend(talk, talkLast)} label={`Last month ${pct(talkLast)}`} />
        </div>
      </div>
      <div className="od-reps" role="table" aria-label={`${NAME[biz]} reps this month`}>
        {rows.length === 0 && <div style={{ padding: "14px 0 0", fontSize: 13, color: "#71717a" }}>No sales calls this month yet.</div>}
        {rows.map((r) => {
          const rate = ratio(r.bookings, r.convos);
          const tone = toneFor(rate, TALK_BOOKING_GOAL);
          const lr = lastById.get(r.id), lastRate = lr ? ratio(lr.bookings, lr.convos) : null;
          return (
            <div className="od-rep" role="row" key={r.id}>
              <div className="od-who">
                <span className="od-av" style={{ background: BUSINESS_COLOR[biz].bg, color: COLOR[biz] }}>{initials(r.name)}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="od-who-name">{r.name}</div>
                  <div className="od-who-sub">{onToday.has(r.id) ? <span className="od-on">● Calling today</span> : `${r.bookings} booked`}</div>
                </div>
              </div>
              <div className="od-rate">
                <div className="od-rate-top"><span>{r.bookings} of {r.convos} spoken to</span><b style={{ color: TONE_TEXT[tone] }}>{pct(rate)}</b></div>
                <Gauge value={rate} aim={TALK_BOOKING_GOAL} tone={tone} />
              </div>
              <div className="od-last">Last month<b>{pct(lastRate)}</b></div>
            </div>
          );
        })}
      </div>
      <div className="od-note">"Spoken to" means a call of 2 minutes or more. Lead counts are leads that came in this month.</div>
    </Col>
  );
}

// ---------- 3. ads ----------

function AdCol({ biz, now, last, rate, error }: { biz: Biz; now?: Funnel; last?: Funnel; rate: number | null; error?: string }) {
  if (!now) return <Col biz={biz}><Skeleton error={error} /></Col>;
  const c = adCheck(biz, now.spend, now.booked, rate);
  const prev = last ? adCheck(biz, last.spend, last.booked, null) : null;
  const budget = COST_PER_SHOW_GOAL[biz];
  const scale = Math.max(budget * 1.6, (c.costPerShow ?? 0) * 1.12);
  const tone: Tone = c.tone;
  return (
    <Col biz={biz} status={<Pill tone={tone}>{tone === "none" ? "No spend yet" : tone === "good" ? "In budget" : tone === "watch" ? "Just over" : "Over budget"}</Pill>}>
      <div className="od-num">
        <strong style={{ color: tone === "none" ? undefined : TONE_TEXT[tone] }}>{dollars(c.costPerShow)}</strong>
        <span>per show · budget {dollars(budget)}</span>
      </div>
      <div className="od-track" role="img" aria-label={`Cost per show ${dollars(c.costPerShow)} against a ${dollars(budget)} budget`}>
        <div className="fill" style={{ width: `${c.costPerShow === null ? 0 : Math.min(100, (c.costPerShow / scale) * 100)}%`, background: TONE_TEXT[tone] }} />
        <div className="mark" style={{ left: `calc(${(budget / scale) * 100}% - 1px)` }} title={`Budget ${dollars(budget)}`} />
      </div>
      <div className="od-track-legend"><span><i style={{ background: "#18181b", width: 2 }} />Budget {dollars(budget)} a show</span></div>
      <div className="od-line" style={{ color: TONE_TEXT[tone] }}>{c.line}</div>
      <div className="od-stats">
        <div className="od-stat">
          <div className="od-label">Per booking</div>
          <div className="v" style={{ color: c.costPerBooking !== null && c.costPerBooking > COST_PER_BOOKING_GOAL[biz] ? TONE_TEXT.behind : undefined }}>{dollars(c.costPerBooking)}</div>
          <div className="s">budget {dollars(COST_PER_BOOKING_GOAL[biz])}</div>
        </div>
        <div className="od-stat">
          <div className="od-label">Ads ÷ sales</div>
          <div className="v" style={{ color: c.shareOfSales !== null && c.shareOfSales > MARKETING_SHARE ? TONE_TEXT.behind : undefined }}>{pct(c.shareOfSales)}</div>
          <div className="s">aim 20%</div>
        </div>
        <div className="od-stat">
          <div className="od-label">Spent</div>
          <div className="v">{dollars(now.spend)}</div>
          <div className="s">{now.booked} booking{now.booked === 1 ? "" : "s"}</div>
        </div>
      </div>
      <div className="od-note">
        Cost per show uses {c.realShowRate ? `this month's show rate (${pct(c.showRateUsed)})` : "a 75% show rate (no outcomes marked yet)"}.
        {prev?.costPerBooking != null && ` Last month was ${dollars(prev.costPerBooking)} a booking.`}
        {!now.spendComplete && " Some ad spend is still coming in."}
      </div>
    </Col>
  );
}

// ---------- 4. yesterday and today ----------

function PulseCol({ biz, data, error }: { biz: Biz; data?: OwnerData; error?: string }) {
  if (!data) return <Col biz={biz}><Skeleton error={error} /></Col>;
  const y = data.yesterday[biz], today = data.consultsToday[biz];
  return (
    <Col biz={biz} status={y.leads === 0 ? <Pill tone="behind">No leads yesterday</Pill> : undefined}>
      <div className="od-pulse">
        <div className="cell"><div className="v" style={{ color: y.leads === 0 ? TONE_TEXT.behind : undefined }}>{y.leads}</div><div className="s">Leads yesterday</div></div>
        <div className="cell"><div className="v">{y.bookings}</div><div className="s">Booked yesterday</div></div>
        <div className="cell"><div className="v">{today}</div><div className="s">Consults today</div></div>
      </div>
      {y.leads === 0 && <div className="od-alert">No leads came in yesterday. Check the ads and the lead feed.</div>}
    </Col>
  );
}

// ---------- Legal year plan ----------

function LegalYear({ months, today, goals }: { months?: LegalMonth[]; today: string; goals?: SavedGoals }) {
  if (!months) return null;
  const ytd = yearToDate(months, today);
  const goalMonths = months.filter((r) => r.month.startsWith(String(LEGAL_GOAL_YEAR)));
  const g = (r: LegalMonth) => goalForBiz("legal", r.month, goals) ?? 0;
  const max = Math.max(1, ...goalMonths.map((r) => Math.max(g(r), r.shows + r.bookedIn + r.awaiting)));
  const current = today.slice(0, 7);
  const before = today.slice(0, 4) < String(LEGAL_GOAL_YEAR);
  return (
    <section className="od-panel" aria-label="Legal goals for the year">
      <div className="od-panel-head">
        <span className="od-icon" style={{ background: BUSINESS_COLOR.legal.bg, color: LEGAL }}><Target size={16} /></span>
        <div style={{ flex: 1 }}>
          <h2 className="od-panel-title">Legal {LEGAL_GOAL_YEAR} plan</h2>
          <div className="od-panel-sub">{LEGAL_YEAR_GOAL.toLocaleString("en-AU")} shows for the year. Dashed outline is each month's goal.</div>
        </div>
        <span className="od-chip">{before ? "Starts 1 January" : `Year so far ${ytd.shows} of ${ytd.goal}`}</span>
      </div>
      <div className="od-year">
        <div className="od-months">
          {goalMonths.map((r) => {
            const goal = g(r), past = r.month < current, hit = r.shows >= goal, now = r.month === current;
            const done = r.shows, pending = r.bookedIn + r.awaiting;
            return (
              <div key={r.month} className="od-mcol" title={`${monthName(r.month)}: ${r.shows} shows of ${goal} · ${r.soldShows} bought that month`}>
                <div className="od-mbar">
                  <div className="goal" style={{ height: `${(goal / max) * 100}%`, borderColor: now ? LEGAL : undefined }} />
                  <div style={{ width: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", position: "relative" }}>
                    {pending > 0 && <div style={{ height: `${(pending / max) * 100}%`, background: BUSINESS_COLOR.legal.border, borderRadius: done ? "6px 6px 0 0" : "6px 6px 3px 3px" }} />}
                    {done > 0 && <div className="done" style={{ height: `${(done / max) * 100}%`, background: past && !hit ? TONE_TEXT.behind : LEGAL, borderRadius: pending ? "0 0 3px 3px" : undefined }} />}
                  </div>
                </div>
                <div className={`od-mname${now ? " now" : ""}`}>{monthName(r.month).slice(0, 3)}</div>
                <div className="od-mval">{r.shows} / {goal}</div>
                {r.soldShows > 0 && <div className="od-mval" style={{ color: "#067647" }}>+{r.soldShows} sold</div>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
