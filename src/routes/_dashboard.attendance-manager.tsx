import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getDesk } from "@/lib/attendance/desk.functions";
import { GOAL, score, type Biz } from "@/lib/attendance/model";
import { reliableRead } from "@/lib/reliable-read";
import { CallsTab } from "@/components/attendance/CallsTab";
import { percent, ResultsTab } from "@/components/attendance/ResultsTab";
import { errorText } from "@/components/attendance/bits";
import "@/components/attendance/attendance.css";

export const Route = createFileRoute("/_dashboard/attendance-manager")({ component: AttendanceManager });

const TABS = [["calls", "Calls"], ["results", "Results"]] as const;
function AttendanceManager() {
  const load = useServerFn(getDesk);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("calls");
  const [business, setBusiness] = useState<Biz | "both">("both");
  // A read, so a dropped connection just tries again; the list keeps itself fresh.
  const desk = useQuery({ queryKey: ["attendance", "desk"], queryFn: () => reliableRead(() => load(), 30_000), refetchInterval: 45_000 });
  const now = desk.data ? score(desk.data.month.both) : null;
  return (
    <div className="at">
      <header className="at-top">
        <h1 className="sr-only">Attendance Manager</h1>
        <nav className="at-tabs" aria-label="Attendance Manager">{TABS.map(([id, label]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</nav>
        {desk.data && <p className="at-goal"><b className={now === null ? "" : now >= GOAL ? "good" : "bad"}>{percent(now)}</b> showed up this month. Goal {GOAL}%</p>}
      </header>
      {desk.isError && <div className="at-notice" role="alert">{desk.data ? "The list couldn't refresh, so it may be out of date. " : `${errorText(desk.error)} `}<button type="button" className="at-link" onClick={() => void desk.refetch()}>Try again</button></div>}
      {!desk.data ? !desk.isError && <div className="at-notice at-muted" role="status">Getting your list ready…</div> : <>
        <CallsTab desk={desk.data} loadedAt={desk.dataUpdatedAt} hidden={tab !== "calls"} onShow={() => setTab("calls")} />
        {tab === "results" && <>
          <div className="at-tabs small" role="group" aria-label="Business">{(["both", "hair", "legal"] as const).map((b) => <button type="button" key={b} aria-pressed={business === b} onClick={() => setBusiness(b)}>{b === "both" ? "Both" : b === "hair" ? "Hair" : "Legal"}</button>)}</div>
          <ResultsTab business={business} today={desk.data.today} />
        </>}
      </>}
    </div>
  );
}
