import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getDesk } from "@/lib/attendance/desk.functions";
import { GOAL, score, type Biz } from "@/lib/attendance/model";
import { reliableRead } from "@/lib/reliable-read";
import { CallsTab } from "@/components/attendance/CallsTab";
import { percent, ResultsTab, roomWords } from "@/components/attendance/ResultsTab";
import { errorText } from "@/components/attendance/bits";
import "@/components/attendance/attendance.css";

export const Route = createFileRoute("/_dashboard/attendance-manager")({ component: AttendanceManager });

function AttendanceManager() {
  const load = useServerFn(getDesk);
  const [tab, setTab] = useState<"calls" | "results">("calls");
  const [business, setBusiness] = useState<Biz | "both">("both");
  // A read, so a dropped connection just tries again; the list keeps itself fresh.
  const desk = useQuery({ queryKey: ["attendance", "desk"], queryFn: () => reliableRead(() => load(), 30_000), refetchInterval: 45_000 });
  const month = desk.data?.month[business], now = month ? score(month) : null;
  return (
    <div className="at">
      <header className="at-top">
        <div><h1>Attendance Manager</h1><p className="at-muted">Make sure everyone who is booked turns up.</p></div>
        {month && <button type="button" className="at-goal" onClick={() => setTab("results")}><b className={now === null ? "" : now >= GOAL ? "good" : "bad"}>{percent(now)}</b><span>showed this month<br />Goal {GOAL}%</span><em>{roomWords(month)}</em></button>}
      </header>
      <nav className="at-tabs" aria-label="Attendance Manager">
        <div role="group" aria-label="Page">{(["calls", "results"] as const).map((t) => <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === "calls" ? "Calls" : "Results"}</button>)}</div>
        <div role="group" aria-label="Business">{(["both", "hair", "legal"] as const).map((b) => <button type="button" key={b} aria-pressed={business === b} onClick={() => setBusiness(b)}>{b === "both" ? "Both" : b === "hair" ? "Hair" : "Legal"}</button>)}</div>
      </nav>
      {desk.isError && <div className="at-box" role="alert">{desk.data ? "The list couldn't refresh, so it may be out of date. " : `${errorText(desk.error)} `}<button type="button" className="at-link" onClick={() => void desk.refetch()}>Try again</button></div>}
      {!desk.data ? !desk.isError && <div className="at-box at-muted" role="status">Loading your list…</div>
        : tab === "calls" ? <CallsTab desk={desk.data} business={business} /> : <ResultsTab business={business} today={desk.data.today} />}
    </div>
  );
}
