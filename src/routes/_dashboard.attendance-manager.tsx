import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getDesk } from "@/lib/attendance/desk.functions";
import { score, type Biz } from "@/lib/attendance/model";
import { reliableRead } from "@/lib/reliable-read";
import { CallsTab } from "@/components/attendance/CallsTab";
import { GoalBanner } from "@/components/attendance/GoalBanner";
import { ScriptTab } from "@/components/attendance/ScriptTab";
import { ResultsTab } from "@/components/attendance/ResultsTab";
import { errorText } from "@/components/attendance/bits";
import "@/components/attendance/attendance.css";

export const Route = createFileRoute("/_dashboard/attendance-manager")({
  component: AttendanceManager,
  head: () => ({
    meta: [
      { title: "BOLD · Attendance Manager" },
      { name: "application-name", content: "BOLD Attendance Manager" },
      { name: "apple-mobile-web-app-title", content: "BOLD Attendance" },
    ],
    links: [{ rel: "manifest", href: "/attendance.webmanifest" }],
  }),
});

const TABS = [["calendar", "Calendar"], ["calls", "Calls"], ["results", "Results"], ["script", "Call script"]] as const;
function AttendanceManager() {
  const load = useServerFn(getDesk);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("calendar");
  const [scriptBusiness, setScriptBusiness] = useState<Biz>("hair");
  // A read, so a dropped connection just tries again; the list keeps itself fresh.
  const desk = useQuery({ queryKey: ["attendance", "desk"], queryFn: () => reliableRead(() => load(), 30_000), refetchInterval: 45_000 });
  const urgent = desk.data?.rows.filter(r => r.urgent && r.call.callNow).length ?? 0;
  return (
    <div className="at">
      <header className="at-top">
        <h1 className="sr-only">Attendance Manager</h1>
        <nav className="at-tabs" aria-label="Attendance Manager">{TABS.map(([id, label]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}{id === "calls" && urgent > 0 && <span className="at-urgent-count" aria-label={urgent + " urgent"}>{urgent}</span>}</button>)}</nav>
      </header>
      {desk.data && <GoalBanner now={score(desk.data.month.both)} />}
      {desk.isError && <div className="at-notice" role="alert">{desk.data ? "The list couldn't refresh, so it may be out of date. " : `${errorText(desk.error)} `}<button type="button" className="at-link" onClick={() => void desk.refetch()}>Try again</button></div>}
      {!desk.data ? !desk.isError && <div className="at-notice at-muted" role="status">Getting your list ready…</div> : <>
        <CallsTab desk={desk.data} loadedAt={desk.dataUpdatedAt} hidden={tab === "results" || tab === "script"} calendar={tab === "calendar"} onBusiness={setScriptBusiness} onShow={() => setTab("calls")} />
        {tab === "script" && <ScriptTab initialBusiness={scriptBusiness} />}
        {tab === "results" && <ResultsTab today={desk.data.today} />}
      </>}
    </div>
  );
}
