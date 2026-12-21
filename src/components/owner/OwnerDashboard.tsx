import { useState } from "react";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Lock, RefreshCw, Sparkles, Users } from "lucide-react";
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
  ALLOWED_SHOW_RATE, COST_PER_BOOKING_GOAL, COST_PER_SHOW_GOAL, LEAD_BOOKING_GOAL, LEGAL_GOAL_YEAR, LEGAL_YEAR_GOAL,
  TALK_BOOKING_GOAL, adCheck, dollars, goalForBiz, goalPace, monthName, oneIn, pct, ratio, showRate, yearToDate,
  type Biz, type LegalMonth, type MonthShows, type SavedGoals,
} from "@/lib/owner-dashboard";

// Peter's morning page: the dashboard's "Both" view, owner only.
// Read top to bottom: (1) a branded header with the four numbers that matter,
// (2) "Needs your attention" in plain English, (3) one scorecard per business
// where every line says on track / watch / behind against its aim, then
// (4) the Legal 2027 plan. Same data and maths as before; 2026-12-21 rebuilt
// after Peter said it was confusing and must be "the showpiece".

const NAME = { hair: "Hair Transplants", legal: "Legal" } as const;
const COLOR = { hair: BUSINESS_COLOR.hair.fg, legal: BUSINESS_COLOR.legal.fg } as const;
const SOFT = { hair: BUSINESS_COLOR.hair.border, legal: BUSINESS_COLOR.legal.border } as const;
const TINT = { hair: BUSINESS_COLOR.hair.bg, legal: BUSINESS_COLOR.legal.bg } as const;
const BLUE = "#1d33ff", NAVY = "#0b1033";

type Tone = "good" | "watch" | "behind" | "none";
const INK: Record<Tone, string> = { good: "#067647", watch: "#b54708", behind: "#c01f14", none: "#71717a" };
const WORD: Record<Tone, string> = { good: "On track", watch: "Watch", behind: "Behind", none: "No data" };
const toneFor = (v: number | null, goal: number, lowerIsBetter = false): Tone => {
  if (v === null) return "none";
  if (lowerIsBetter ? v <= goal : v >= goal) return "good";
  return (lowerIsBetter ? v <= goal * 1.15 : v >= goal * 0.8) ? "watch" : "behind";
};
const worst = (ts: Tone[]): Tone => (ts.includes("behind") ? "behind" : ts.includes("watch") ? "watch" : ts.every((t) => t === "none") ? "none" : "good");

const CSS = `
.od{--ink:#0f1222;--muted:#667085;--faint:#98a2b3;--line:#e7e9f0;--page:#f4f5f9;
 background:var(--page);min-height:100%;color:var(--ink);font-family:Inter,var(--font-body,system-ui),sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.od *{box-sizing:border-box}
.od button{font:inherit;cursor:pointer}

.od-top{position:relative;overflow:hidden;color:#fff;background:radial-gradient(900px 380px at 85% -10%,#2a44ff66,transparent 60%),radial-gradient(700px 300px at -5% 120%,#1d33ff40,transparent 60%),${NAVY}}
.od-top::after{content:"";position:absolute;inset:0;background-image:linear-gradient(#ffffff08 1px,transparent 1px),linear-gradient(90deg,#ffffff08 1px,transparent 1px);background-size:44px 44px;mask-image:linear-gradient(#000,transparent 85%);pointer-events:none}
.od-top-in{position:relative;z-index:1;max-width:1240px;margin:0 auto;padding:26px 32px 30px}
.od-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.od-brand{display:flex;align-items:center;gap:10px;font-size:12.5px;font-weight:600;color:#c7ccf0;letter-spacing:.02em}
.od-brand img{width:28px;height:28px;border-radius:99px;background:#fff}
.od-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.od-chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#c7ccf0;background:#ffffff12;border:1px solid #ffffff1f;border-radius:99px;padding:6px 11px;line-height:1}
.od-live{width:7px;height:7px;border-radius:99px;background:#32d583;box-shadow:0 0 0 3px #32d58333}
.od-rbtn{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:#fff;background:#ffffff1a;border:1px solid #ffffff2e;border-radius:99px;padding:6px 12px}
.od-rbtn:hover{background:#ffffff26}.od-rbtn:disabled{opacity:.6}
.od-spin{animation:od-spin 1s linear infinite}@keyframes od-spin{to{transform:rotate(360deg)}}
.od-hello{margin-top:22px}
.od-hello .d{font-size:13px;color:#aab1d6;font-weight:500}
.od-hello h1{color:#fff;font-size:34px;font-weight:750;letter-spacing:-1px;margin:4px 0 0;line-height:1.1}
.od-hello p{font-size:15px;color:#c7ccf0;margin:8px 0 0;max-width:720px;line-height:1.5}
.od-hello p b{color:#fff}
.od-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:22px}
.od-kpi{background:#ffffff0f;border:1px solid #ffffff1c;border-radius:16px;padding:16px 18px;backdrop-filter:blur(6px);min-width:0}
.od-kpi .l{font-size:12px;font-weight:600;color:#aab1d6;letter-spacing:.02em}
.od-kpi .v{font-size:34px;font-weight:760;letter-spacing:-1.2px;line-height:1.05;margin-top:8px}
.od-kpi .s{font-size:12.5px;color:#aab1d6;margin-top:4px;min-height:16px}
.od-kpi .split{display:flex;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid #ffffff14;font-size:12px;color:#c7ccf0}
.od-kpi .split span{display:inline-flex;align-items:center;gap:6px}
.od-kpi .split i{width:7px;height:7px;border-radius:2px;display:inline-block}
.od-kpi .split b{color:#fff;font-weight:650}
.od-kbar{height:6px;border-radius:99px;background:#ffffff1f;margin-top:10px;overflow:hidden;display:flex}
.od-kbar i{height:100%}

.od-wrap{max-width:1240px;margin:0 auto;padding:22px 32px 60px;display:flex;flex-direction:column;gap:18px}
.od-card{background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:0 1px 2px #1018280d,0 12px 32px -20px #10182833}
.od-sec-title{display:flex;align-items:center;gap:10px;font-size:15.5px;font-weight:700;letter-spacing:-.2px;margin:0}
.od-sec-title .ic{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;flex:none}

.od-attn{padding:18px 20px}
.od-attn-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px}
.od-item{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:#fcfcfd}
.od-item .dot{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;flex:none}
.od-item b{display:block;font-size:14px;font-weight:650;line-height:1.35}
.od-item .why{display:block;font-size:12.5px;color:var(--muted);margin-top:2px;line-height:1.4}
.od-tag{display:inline-block;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;border-radius:5px;padding:2px 6px;margin-bottom:4px}
.od-allgood{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:14px;font-weight:600;color:#067647}

.od-biz{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.od-bcard{overflow:hidden;display:flex;flex-direction:column}
.od-bhead{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid var(--line);position:relative}
.od-bhead .stripe{position:absolute;left:0;top:0;bottom:0;width:4px}
.od-bhead .mono{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;font-weight:800;font-size:14px;color:#fff;flex:none}
.od-bhead h2{margin:0;font-size:17px;font-weight:720;letter-spacing:-.3px}
.od-bhead .sub{font-size:12.5px;color:var(--muted)}
.od-pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:650;border-radius:99px;padding:4px 10px;white-space:nowrap;margin-left:auto}
.od-pill::before{content:"";width:7px;height:7px;border-radius:99px;background:currentColor}
.od-pill.good{color:#067647;background:#ecfdf3}.od-pill.watch{color:#b54708;background:#fffaeb}.od-pill.behind{color:#c01f14;background:#fef3f2}.od-pill.none{color:#475467;background:#f2f4f7}

.od-goal{display:flex;gap:18px;align-items:center;padding:18px 20px}
.od-ring{position:relative;width:112px;height:112px;flex:none}
.od-ring svg{transform:rotate(-90deg)}
.od-ring .c{position:absolute;inset:0;display:grid;place-items:center;text-align:center}
.od-ring .c b{display:block;font-size:30px;font-weight:780;letter-spacing:-1px;line-height:1}
.od-ring .c span{display:block;font-size:11.5px;color:var(--muted);margin-top:3px}
.od-goal-txt{min-width:0;flex:1}
.od-goal-txt .h{font-size:12px;font-weight:650;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.od-goal-txt .line{font-size:14.5px;font-weight:650;margin-top:5px;line-height:1.4}
.od-goal-txt .meta{font-size:12.5px;color:var(--muted);margin-top:6px;line-height:1.5}
.od-goal-txt .meta b{color:var(--ink);font-weight:650}
.od-link{border:0;background:none;padding:0;margin-top:8px;font-size:13px;font-weight:650;color:${BLUE}}
.od-edit{display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap}
.od-edit input{width:80px;font-size:14px;padding:6px 9px;border:1.5px solid #d0d5dd;border-radius:8px;outline:none}
.od-edit input:focus{border-color:${BLUE};box-shadow:0 0 0 3px #1d33ff1f}
.od-btn{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;border-radius:8px;padding:6px 11px;border:1px solid #d0d5dd;background:#fff;color:var(--ink)}
.od-btn.pri{background:${BLUE};border-color:${BLUE};color:#fff}

.od-score{padding:4px 20px 6px;border-top:1px solid var(--line)}
.od-srow{display:grid;grid-template-columns:minmax(0,1fr) auto 92px;align-items:center;gap:14px;padding:12px 0;border-bottom:1px solid #f0f1f5}
.od-srow:last-child{border-bottom:0}
.od-srow .k{font-size:13.5px;font-weight:600}
.od-srow .k span{display:block;font-size:12px;font-weight:500;color:var(--faint);margin-top:2px}
.od-srow .v{font-size:20px;font-weight:740;letter-spacing:-.5px;text-align:right}
.od-srow .st{justify-self:end}
.od-srow .od-pill{margin:0;font-size:11.5px;padding:3px 9px}

.od-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--line);background:#fafbfc}
.od-strip div{padding:13px 20px}
.od-strip div+div{border-left:1px solid var(--line)}
.od-strip b{display:block;font-size:22px;font-weight:740;letter-spacing:-.5px}
.od-strip span{font-size:12px;color:var(--muted)}

.od-team{padding:14px 20px 18px;border-top:1px solid var(--line)}
.od-team .h{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:650;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px}
.od-rep{display:grid;grid-template-columns:minmax(0,1fr) 120px 46px;gap:12px;align-items:center;padding:8px 0}
.od-who{display:flex;align-items:center;gap:10px;min-width:0}
.od-av{width:30px;height:30px;border-radius:99px;display:grid;place-items:center;font-size:11.5px;font-weight:700;flex:none;position:relative}
.od-av.on::after{content:"";position:absolute;right:-1px;bottom:-1px;width:9px;height:9px;border-radius:99px;background:#12b76a;border:2px solid #fff}
.od-who .nm{display:block;font-size:13.5px;font-weight:620;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.od-who .sub{display:block;font-size:11.5px;color:var(--faint)}
.od-rbar{position:relative;height:7px;border-radius:99px;background:#eef0f4}
.od-rbar i{position:absolute;left:0;top:0;bottom:0;border-radius:99px}
.od-rbar em{position:absolute;top:-4px;bottom:-4px;width:2px;background:#0f1222;opacity:.45;border-radius:2px}
.od-rep .r{font-size:13.5px;font-weight:720;text-align:right}
.od-empty{font-size:13px;color:var(--muted);padding:6px 0}

.od-year{padding:18px 20px 20px}
.od-months{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;align-items:end;margin-top:16px}
.od-mcol{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.od-mbar{position:relative;width:100%;max-width:36px;height:110px;display:flex;align-items:flex-end}
.od-mbar .g{position:absolute;left:0;right:0;bottom:0;border:1.5px dashed #c9cede;border-radius:7px 7px 3px 3px}
.od-mname{font-size:11.5px;font-weight:650;color:var(--muted)}.od-mname.now{color:${BLUE}}
.od-mval{font-size:11px;color:var(--faint);white-space:nowrap}

.od-sk{border-radius:8px;background:linear-gradient(90deg,#eef0f4 0%,#f7f8fa 50%,#eef0f4 100%);background-size:200% 100%;animation:od-sk 1.3s ease-in-out infinite}
.od-top .od-sk{background:linear-gradient(90deg,#ffffff14 0%,#ffffff26 50%,#ffffff14 100%);background-size:200% 100%}
@keyframes od-sk{0%{background-position:100% 0}100%{background-position:-100% 0}}
.od-err{font-size:13px;color:#c01f14;padding:16px 20px}
.od-foot{font-size:12px;color:var(--faint);text-align:center;line-height:1.6}

@media (max-width:1060px){.od-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.od-biz{grid-template-columns:1fr}}
@media (max-width:700px){
 .od-top-in{padding:18px 16px 22px}.od-wrap{padding:16px 12px 40px}
 .od-hello h1{font-size:27px}.od-kpi .v{font-size:28px}
 .od-attn-list{grid-template-columns:1fr}
 .od-months{grid-template-columns:repeat(6,minmax(0,1fr));row-gap:16px}
 .od-goal{padding:16px}.od-ring{width:96px;height:96px}
 .od-score,.od-team{padding-left:16px;padding-right:16px}.od-strip div{padding:12px 14px}
 .od-rep{grid-template-columns:minmax(0,1fr) 80px 42px}
}
@media (max-width:420px){.od-kpis{grid-template-columns:1fr 1fr;gap:8px}.od-kpi{padding:13px}.od-kpi .split{flex-direction:column;gap:3px}}
`;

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

  const caption = new Date().toLocaleDateString("en-AU", { timeZone: APP_TIMEZONE, weekday: "long", day: "numeric", month: "long" });
  const hour = Number(new Date().toLocaleString("en-AU", { timeZone: APP_TIMEZONE, hour: "numeric", hour12: false }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const thisMonth = monthName(today.slice(0, 7));

  const hair = summarise("hair", owner.data, hairNow.data, hairReps.data);
  const legal = summarise("legal", owner.data, legalNow.data, legalReps.data);
  const items = owner.data && hairNow.data && legalNow.data ? attention(hair, legal) : null;
  const behind = items?.filter((i) => i.tone !== "good").length ?? 0;

  return (
    <div className="od">
      <style>{CSS}</style>
      <section className="od-top">
        <div className="od-top-in">
          <div className="od-row">
            <div className="od-brand"><img src="/media/bold-logo.png" alt="" />BOLD · Owner view</div>
            <div className="od-tools">
              <span className="od-chip"><span className="od-live" />{updated ? `Live · ${updated}` : "Loading"}</span>
              <button type="button" className="od-rbtn" onClick={refreshAll} disabled={fetching} aria-label="Refresh figures">
                <RefreshCw size={13} className={fetching ? "od-spin" : undefined} /> Refresh
              </button>
              <span className="od-chip"><Lock size={12} /> Only you</span>
            </div>
          </div>
          <div className="od-hello">
            <div className="d">{caption}</div>
            <h1>{greet}, Peter</h1>
            <p>
              {items === null ? "Pulling today's figures…" : behind === 0
                ? <>Everything is <b>on track</b> for {thisMonth}.</>
                : <><b>{behind} thing{behind === 1 ? "" : "s"}</b> need{behind === 1 ? "s" : ""} you today. Here's {thisMonth} so far across both businesses.</>}
            </p>
          </div>
          <Kpis hair={hair} legal={legal} month={thisMonth} />
        </div>
      </section>

      <main className="od-wrap">
        <Attention items={items} />
        <div className="od-biz">
          <BizCard s={hair} data={owner.data} last={hairLast.data} error={owner.error?.message ?? hairNow.error?.message} />
          <BizCard s={legal} data={owner.data} last={legalLast.data} error={owner.error?.message ?? legalNow.error?.message} />
        </div>
        <LegalYear months={owner.data?.legalMonths} today={owner.data?.today ?? today} goals={owner.data?.goals} />
        <div className="od-foot">"Spoken to" means a sales call of 2 minutes or more. Cost per show allows for the real show rate once outcomes are marked, otherwise 75%. Refreshes every 5 minutes.</div>
      </main>
    </div>
  );
}

// ---------- the maths for one business, in one place ----------

type Line = { key: string; label: string; aim: string; value: string; tone: Tone };
type Summary = {
  biz: Biz; ready: boolean;
  month?: MonthShows; goal: number | null; pace: ReturnType<typeof goalPace>;
  funnel?: Funnel; reps?: Sales; rate: number | null;
  lines: Line[]; status: Tone;
  yesterday?: { leads: number; bookings: number }; consultsToday: number | null;
};

function summarise(biz: Biz, data: OwnerData | undefined, funnel: Funnel | undefined, reps: Sales | undefined): Summary {
  const m: MonthShows | undefined = data ? (biz === "hair" ? data.hairMonth : data.legalMonths.find((r) => r.month === data.today.slice(0, 7))) : undefined;
  const goal = data ? goalForBiz(biz, data.today.slice(0, 7), data.goals) : null;
  const pace = m && data ? goalPace(m, data.today, goal) : null;
  const rate = data ? showRate(data.showRates[biz].showed, data.showRates[biz].noShows) : null;
  const lines: Line[] = [];
  if (funnel) {
    const book = ratio(funnel.booked, funnel.leads);
    lines.push({ key: "book", label: "Leads booked", aim: "Aim 1 in 3", value: oneIn(funnel.booked, funnel.leads) ?? "—", tone: toneFor(book, LEAD_BOOKING_GOAL) });
  }
  if (reps) {
    const t = reps.month.reduce((a, r) => ({ c: a.c + r.convos, b: a.b + r.bookings }), { c: 0, b: 0 });
    const talk = ratio(t.b, t.c);
    lines.push({ key: "talk", label: "Spoken to, then booked", aim: "Aim 50%", value: pct(talk), tone: toneFor(talk, TALK_BOOKING_GOAL) });
  }
  if (funnel) {
    const c = adCheck(biz, funnel.spend, funnel.booked, rate);
    lines.push({ key: "show", label: "Ad cost per show", aim: `Budget ${dollars(COST_PER_SHOW_GOAL[biz])}`, value: dollars(c.costPerShow), tone: c.tone });
    lines.push({ key: "bookcost", label: "Ad cost per booking", aim: `Budget ${dollars(COST_PER_BOOKING_GOAL[biz])}`, value: dollars(c.costPerBooking), tone: toneFor(c.costPerBooking, COST_PER_BOOKING_GOAL[biz], true) });
  }
  if (data) lines.push({ key: "rate", label: "Show rate", aim: "Aim 75%", value: pct(rate), tone: rate === null ? "none" : rate >= ALLOWED_SHOW_RATE ? "good" : rate >= 0.65 ? "watch" : "behind" });
  const adsOff = !!funnel && funnel.leads === 0 && funnel.spend === 0;
  const status = adsOff ? "behind" : worst([...lines.map((l) => l.tone), pace?.tone ?? "none"]);
  return {
    biz, ready: !!data && !!funnel, month: m, goal, pace, funnel, reps, rate, lines, status,
    yesterday: data?.yesterday[biz], consultsToday: data ? data.consultsToday[biz] : null,
  };
}

// ---------- 1. header numbers ----------

function Kpis({ hair, legal, month }: { hair: Summary; legal: Summary; month: string }) {
  const both = <T,>(f: (s: Summary) => T | undefined | null) => [f(hair), f(legal)] as const;
  const [hs, ls] = both((s) => s.month?.shows);
  const [hb, lb] = both((s) => s.funnel?.booked);
  const [hl, ll] = both((s) => s.funnel?.leads);
  const [hd, ld] = both((s) => s.funnel?.spend);
  const [hc, lc] = both((s) => s.consultsToday);
  const goal = (hair.goal ?? 0) + (legal.goal ?? 0);
  const n = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : a + b);
  const shows = n(hs, ls);
  return (
    <div className="od-kpis">
      <Kpi label={`Shows in ${month}`} value={shows === null ? null : String(shows)}
        sub={goal ? `of ${goal} goal${hair.goal && legal.goal ? "" : hair.goal ? " (Hair only)" : " (Legal only)"}` : "No goal set yet"}
        bar={goal && shows !== null ? Math.min(1, shows / goal) : null} h={hs} l={ls} />
      <Kpi label="Bookings this month" value={n(hb, lb) === null ? null : String(n(hb, lb))}
        sub={n(hl, ll) ? `from ${n(hl, ll)} leads · ${oneIn(n(hb, lb)!, n(hl, ll)!)}` : ""} h={hb} l={lb} />
      <Kpi label="Ad spend this month" value={n(hd, ld) === null ? null : dollars(n(hd, ld))} sub={n(hb, lb) ? `${dollars(n(hd, ld)! / n(hb, lb)!)} a booking` : ""} h={hd} l={ld} money />
      <Kpi label="Consults today" value={n(hc, lc) === null ? null : String(n(hc, lc))} sub="In the diary" h={hc} l={lc} />
    </div>
  );
}

function Kpi({ label, value, sub, h, l, money, bar }: { label: string; value: string | null; sub: string; h: number | null | undefined; l: number | null | undefined; money?: boolean; bar?: number | null }) {
  const f = (v: number | null | undefined) => (v == null ? "—" : money ? dollars(v) : String(v));
  return (
    <div className="od-kpi">
      <div className="l">{label}</div>
      {value === null ? <div className="od-sk" style={{ height: 34, width: "55%", marginTop: 10 }} /> : <div className="v">{value}</div>}
      <div className="s">{sub}</div>
      {bar != null && <div className="od-kbar"><i style={{ width: `${bar * 100}%`, background: "#ffd23f" }} /></div>}
      <div className="split">
        <span><i style={{ background: "#ff8a5c" }} />Hair <b>{f(h)}</b></span>
        <span><i style={{ background: "#8ea2ff" }} />Legal <b>{f(l)}</b></span>
      </div>
    </div>
  );
}

// ---------- 2. needs your attention ----------

type Item = { biz: Biz | "both"; tone: Tone; title: string; detail: string };

function attention(hair: Summary, legal: Summary): Item[] {
  const out: Item[] = [];
  const noGoal = [hair, legal].filter((s) => !s.goal && s.month);
  for (const s of [hair, legal]) {
    const by = (k: string) => s.lines.find((l) => l.key === k);
    const dead = s.funnel && s.funnel.leads === 0 && s.funnel.spend === 0;
    if (dead) out.push({ biz: s.biz, tone: "behind", title: "No ad spend and no leads this month", detail: "The ads look switched off. Turn them back on if you want bookings." });
    else if (s.yesterday && s.yesterday.leads === 0) out.push({ biz: s.biz, tone: "behind", title: "No leads came in yesterday", detail: "Check the ads are running and the lead feed is working." });
    const show = by("show");
    if (show && show.tone !== "good" && show.tone !== "none") out.push({ biz: s.biz, tone: show.tone, title: `Ads cost ${show.value} a show`, detail: `${show.aim.replace("Budget", "Budget is")}. Cut weak ads or fix booking.` });
    if (s.funnel && s.funnel.spend > 0 && s.funnel.booked === 0) out.push({ biz: s.biz, tone: "behind", title: `${dollars(s.funnel.spend)} spent, no bookings yet`, detail: "Ads are running but nobody has booked this month." });
    const book = by("book");
    if (book && (book.tone === "behind" || book.tone === "watch")) out.push({ biz: s.biz, tone: book.tone, title: `Booking ${book.value} leads`, detail: "Aim is 1 in 3. Check how fast new leads are called." });
    const talk = by("talk");
    if (talk && (talk.tone === "behind" || talk.tone === "watch")) out.push({ biz: s.biz, tone: talk.tone, title: `Reps book ${talk.value} of people they speak to`, detail: "Aim is 50%. See which rep is low below." });
    if (s.pace && s.pace.tone !== "good") out.push({ biz: s.biz, tone: s.pace.tone, title: `Shows goal: ${s.pace.shows} of ${s.pace.goal}`, detail: s.pace.line });
    const rate = by("rate");
    if (rate && (rate.tone === "behind" || rate.tone === "watch")) out.push({ biz: s.biz, tone: rate.tone, title: `Show rate ${rate.value}`, detail: "Aim is 75%. More reminder calls before consults." });
  }
  if (noGoal.length) out.push({ biz: noGoal.length === 2 ? "both" : noGoal[0]!.biz, tone: "watch", title: `No ${monthName(hair.month?.month ?? legal.month!.month)} shows goal${noGoal.length === 2 ? " for either business" : ""}`, detail: "Set one on the cards below to see if you're on pace." });
  for (const s of [hair, legal]) {
    const show = s.lines.find((l) => l.key === "show");
    if (show?.tone === "good") out.push({ biz: s.biz, tone: "good", title: `Ads in budget at ${show.value} a show`, detail: show.aim });
    if (s.pace?.tone === "good") out.push({ biz: s.biz, tone: "good", title: "On pace for the shows goal", detail: s.pace.line });
  }
  const rank: Record<Tone, number> = { behind: 0, watch: 1, good: 2, none: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, 8);
}

function Attention({ items }: { items: Item[] | null }) {
  const issues = items?.filter((i) => i.tone !== "good").length ?? 0;
  return (
    <section className="od-card od-attn" aria-label="Needs your attention">
      <h2 className="od-sec-title">
        <span className="ic" style={{ background: issues ? "#fef3f2" : "#ecfdf3", color: issues ? "#c01f14" : "#067647" }}>
          {issues ? <AlertTriangle size={16} /> : <Sparkles size={16} />}
        </span>
        {items === null ? "Checking the numbers…" : issues ? "Needs your attention" : "All on track"}
      </h2>
      {items === null ? (
        <div className="od-attn-list">{[0, 1, 2, 3].map((i) => <div key={i} className="od-sk" style={{ height: 64, borderRadius: 12 }} />)}</div>
      ) : items.length === 0 ? (
        <div className="od-allgood"><CheckCircle2 size={18} /> Nothing needs you right now.</div>
      ) : (
        <div className="od-attn-list">
          {items.map((i, n) => (
            <div key={n} className="od-item">
              <span className="dot" style={{ background: i.tone === "good" ? "#ecfdf3" : i.tone === "watch" ? "#fffaeb" : "#fef3f2", color: INK[i.tone] }}>
                {i.tone === "good" ? <CheckCircle2 size={16} /> : <AlertTriangle size={15} />}
              </span>
              <div style={{ minWidth: 0 }}>
                <span className="od-tag" style={i.biz === "both" ? { background: "#eef0ff", color: BLUE } : { background: TINT[i.biz], color: COLOR[i.biz] }}>{i.biz === "both" ? "Both" : i.biz === "hair" ? "Hair" : "Legal"}</span>
                <b>{i.title}</b>
                <span className="why">{i.detail}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------- 3. one scorecard per business ----------

function BizCard({ s, data, last, error }: { s: Summary; data?: OwnerData; last?: Funnel; error?: string }) {
  const c = COLOR[s.biz];
  return (
    <section className="od-card od-bcard" aria-label={NAME[s.biz]}>
      <div className="od-bhead">
        <span className="stripe" style={{ background: c }} />
        <span className="mono" style={{ background: c }}>{s.biz === "hair" ? "H" : "L"}</span>
        <div>
          <h2>{NAME[s.biz]}</h2>
          <div className="sub">{s.funnel ? `${s.funnel.leads} leads · ${s.funnel.booked} booked · ${dollars(s.funnel.spend)} spent` : "Loading this month…"}</div>
        </div>
        {s.ready && <span className={`od-pill ${s.status}`} title={s.funnel && !s.funnel.leads && !s.funnel.spend ? "No ads running this month" : undefined}>{s.status === "good" ? "On track" : s.status === "watch" ? "Watch" : s.status === "behind" ? "Needs work" : "No data yet"}</span>}
      </div>
      {!s.ready ? (
        error ? <p className="od-err">Couldn't load this: {error}</p> : (
          <div style={{ padding: 20 }}>
            <div style={{ display: "flex", gap: 18, alignItems: "center" }}><div className="od-sk" style={{ width: 100, height: 100, borderRadius: 99 }} /><div style={{ flex: 1 }}><div className="od-sk" style={{ height: 14, width: "60%" }} /><div className="od-sk" style={{ height: 14, width: "85%", marginTop: 10 }} /></div></div>
            {[0, 1, 2, 3].map((i) => <div key={i} className="od-sk" style={{ height: 18, marginTop: 18 }} />)}
          </div>
        )
      ) : (
        <>
          {data && s.month && <Goal s={s} month={data.today.slice(0, 7)} legalOwed={s.biz === "legal" ? data.legalOwed : null} sold={s.biz === "legal" ? (data.legalMonths.find((r) => r.month === data.today.slice(0, 7))?.soldShows ?? 0) : null} />}
          <div className="od-score">
            {s.lines.map((l) => (
              <div className="od-srow" key={l.key}>
                <div className="k">{l.label}<span>{l.aim}{l.key === "book" && last ? ` · last month ${oneIn(last.booked, last.leads) ?? "—"}` : ""}</span></div>
                <div className="v" style={{ color: l.tone === "behind" ? INK.behind : l.tone === "good" ? INK.good : undefined }}>{l.value}</div>
                <div className="st"><span className={`od-pill ${l.tone}`}>{WORD[l.tone]}</span></div>
              </div>
            ))}
          </div>
          <div className="od-strip">
            <div><b style={{ color: s.yesterday?.leads === 0 ? INK.behind : undefined }}>{s.yesterday?.leads ?? "—"}</b><span>Leads yesterday</span></div>
            <div><b>{s.yesterday?.bookings ?? "—"}</b><span>Booked yesterday</span></div>
            <div><b>{s.consultsToday ?? "—"}</b><span>Consults today</span></div>
          </div>
          <Team s={s} />
        </>
      )}
    </section>
  );
}

function Ring({ value, goal, color, soft, booked, due }: { value: number; goal: number | null; color: string; soft: string; booked: number; due: number | null }) {
  const R = 46, C = 2 * Math.PI * R;
  const scale = Math.max(goal ?? 0, value + booked, 1);
  const a = Math.min(1, value / scale), b = Math.min(1, (value + booked) / scale);
  const dueAngle = due !== null && goal ? (Math.min(1, due / scale) * 360) : null;
  return (
    <div className="od-ring">
      <svg viewBox="0 0 112 112" width="100%" height="100%" aria-hidden>
        <circle cx="56" cy="56" r={R} fill="none" stroke="#eef0f4" strokeWidth="11" />
        {goal ? <circle cx="56" cy="56" r={R} fill="none" stroke={soft} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${b * C} ${C}`} /> : null}
        <circle cx="56" cy="56" r={R} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${a * C} ${C}`} />
        {dueAngle !== null && (
          <line x1="56" y1="3" x2="56" y2="17" stroke="#0f1222" strokeWidth="2.5" strokeLinecap="round" transform={`rotate(${dueAngle} 56 56)`} />
        )}
      </svg>
      <div className="c"><div><b>{value}</b><span>{goal ? `of ${goal} shows` : "shows"}</span></div></div>
    </div>
  );
}

function Goal({ s, month, legalOwed, sold }: { s: Summary; month: string; legalOwed: OwnerData["legalOwed"] | null; sold: number | null }) {
  const qc = useQueryClient();
  const save = useServerFn(saveOwnerGoal);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const m = s.month!;
  const booked = m.bookedIn + m.awaiting;
  const submit = async () => {
    const n = Math.round(Number(draft));
    if (!Number.isFinite(n) || n < 0) return setErr("Type a number.");
    setSaving(true); setErr(null);
    try {
      await save({ data: { business: s.biz, month, shows: n } });
      await qc.invalidateQueries({ queryKey: ["owner-overview"] });
      setEditing(false);
    } catch (e) { setErr((e as Error).message); } finally { setSaving(false); }
  };
  return (
    <div className="od-goal">
      <Ring value={m.shows} goal={s.goal} color={COLOR[s.biz]} soft={SOFT[s.biz]} booked={booked} due={s.pace?.started ? s.pace.dueByToday : null} />
      <div className="od-goal-txt">
        <div className="h">{monthName(month)} shows goal</div>
        <div className="line" style={{ color: s.pace ? INK[s.pace.tone] : "#475467" }}>
          {s.pace ? s.pace.line : `${m.shows} shows so far. Set a goal to track pace.`}
        </div>
        <div className="meta">
          <b>{booked}</b> still booked in{s.pace?.started ? <> · <b>{s.pace.dueByToday}</b> due by today (black tick)</> : null}
          {m.noShows > 0 && <> · <b>{m.noShows}</b> no-show{m.noShows === 1 ? "" : "s"}</>}
          {sold !== null && <> · <b>{sold}</b> bought this month</>}
          {legalOwed && legalOwed.remaining > 0 && <> · <b>{legalOwed.remaining}</b> owed to firms ({legalOwed.toBook} not booked)</>}
        </div>
        {editing ? (
          <form className="od-edit" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <input autoFocus type="number" min={0} inputMode="numeric" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`${NAME[s.biz]} shows goal for ${monthName(month)}`} />
            <button type="submit" className="od-btn pri" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            <button type="button" className="od-btn" onClick={() => setEditing(false)}>Cancel</button>
            {err && <span style={{ fontSize: 12.5, color: INK.behind, width: "100%" }}>{err}</span>}
          </form>
        ) : (
          <button type="button" className="od-link" onClick={() => { setDraft(s.goal ? String(s.goal) : ""); setEditing(true); }}>
            {s.goal ? "Change goal" : `Set ${monthName(month)} goal →`}
          </button>
        )}
      </div>
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

function Team({ s }: { s: Summary }) {
  if (!s.reps) return null;
  const onToday = new Set(s.reps.today.filter((r) => r.calls > 0).map((r) => r.id));
  const lastBy = new Map(s.reps.last.map((r) => [r.id, r]));
  const rows = s.reps.month.filter((r) => r.calls > 0 || onToday.has(r.id)).sort((a, b) => b.bookings - a.bookings || b.convos - a.convos);
  return (
    <div className="od-team">
      <div className="h"><Users size={13} /> Reps this month · booked ÷ spoken to</div>
      {rows.length === 0 && <div className="od-empty">No sales calls this month yet.</div>}
      {rows.map((r) => {
        const rate = ratio(r.bookings, r.convos);
        const tone = toneFor(rate, TALK_BOOKING_GOAL);
        const lr = lastBy.get(r.id), lastRate = lr ? ratio(lr.bookings, lr.convos) : null;
        return (
          <div className="od-rep" key={r.id}>
            <div className="od-who">
              <span className={`od-av${onToday.has(r.id) ? " on" : ""}`} style={{ background: TINT[s.biz], color: COLOR[s.biz] }} title={onToday.has(r.id) ? "Calling today" : undefined}>{initials(r.name)}</span>
              <div style={{ minWidth: 0 }}><b className="nm">{r.name}</b><span className="sub">{r.convos ? `${r.bookings} of ${r.convos}` : "No 2-min calls yet"} · last month {pct(lastRate)}</span></div>
            </div>
            <div className="od-rbar"><i style={{ width: `${Math.min(100, (rate ?? 0) * 100)}%`, background: INK[tone] }} /><em style={{ left: "calc(50% - 1px)" }} /></div>
            <div className="r" style={{ color: INK[tone] }}>{pct(rate)}</div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- 4. Legal year plan ----------

function LegalYear({ months, today, goals }: { months?: LegalMonth[]; today: string; goals?: SavedGoals }) {
  if (!months) return null;
  const ytd = yearToDate(months, today);
  const goalMonths = months.filter((r) => r.month.startsWith(String(LEGAL_GOAL_YEAR)));
  const g = (r: LegalMonth) => goalForBiz("legal", r.month, goals) ?? 0;
  const max = Math.max(1, ...goalMonths.map((r) => Math.max(g(r), r.shows + r.bookedIn + r.awaiting)));
  const current = today.slice(0, 7);
  const before = today.slice(0, 4) < String(LEGAL_GOAL_YEAR);
  return (
    <section className="od-card od-year" aria-label="Legal goals for the year">
      <div className="od-row">
        <h2 className="od-sec-title"><span className="ic" style={{ background: TINT.legal, color: COLOR.legal }}><Sparkles size={16} /></span>Legal {LEGAL_GOAL_YEAR} plan · {LEGAL_YEAR_GOAL.toLocaleString("en-AU")} shows</h2>
        <span className="od-pill none" style={{ marginLeft: 0 }}>{before ? "Starts 1 January" : `Year so far ${ytd.shows} of ${ytd.goal}`}</span>
      </div>
      <div className="od-months">
        {goalMonths.map((r) => {
          const goal = g(r), past = r.month < current, hit = r.shows >= goal, now = r.month === current;
          const pending = r.bookedIn + r.awaiting;
          return (
            <div key={r.month} className="od-mcol" title={`${monthName(r.month)}: ${r.shows} shows of ${goal}, ${pending} booked in`}>
              <div className="od-mbar">
                <div className="g" style={{ height: `${(goal / max) * 100}%`, borderColor: now ? BLUE : undefined }} />
                <div style={{ width: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", position: "relative" }}>
                  {pending > 0 && <div style={{ height: `${(pending / max) * 100}%`, background: SOFT.legal, borderRadius: r.shows ? "7px 7px 0 0" : "7px 7px 3px 3px" }} />}
                  {r.shows > 0 && <div style={{ height: `${(r.shows / max) * 100}%`, background: past && !hit ? INK.behind : COLOR.legal, borderRadius: pending ? "0 0 3px 3px" : "7px 7px 3px 3px" }} />}
                </div>
              </div>
              <div className={`od-mname${now ? " now" : ""}`}>{monthName(r.month).slice(0, 3)}</div>
              <div className="od-mval">{r.shows}/{goal}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
