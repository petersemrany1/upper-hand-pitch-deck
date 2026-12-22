import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { RefreshCw, LockKeyhole } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { canReview } from "@/lib/sales-director/evidence";
import { rememberedView, rememberView, type Business } from "@/lib/business";
import {
  getAttendance,
  reviewDoctorCall,
  reviewMissedVisits,
} from "@/lib/ad-doctor/doctor.functions";
import { reliableRead } from "@/lib/reliable-read";
import type {
  AttendanceReport,
  Case,
} from "@/lib/attendance-manager/report.server";
import type { Period } from "@/lib/attendance-manager/model";
import { AttendanceBoard } from "@/components/AttendanceBoard";
import "@/components/attendance-manager.css";

export const Route = createFileRoute("/_dashboard/attendance-manager")({
  component: PrivatePage,
});
function PrivatePage() {
  const { user, role, ready } = useAuth();
  if (!ready) return null;
  return canReview(user?.id, role) ? (
    <AttendanceManager />
  ) : (
    <div className="p-6">Private page</div>
  );
}
function AttendanceManager() {
  const [biz, setBiz] = useState<Business>(() =>
    rememberedView(false) === "legal" ? "legal" : "hair",
  );
  const [period, setPeriod] = useState<Period>("month");
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    report?: AttendanceReport;
  }>();
  const load = useServerFn(getAttendance),
    ask = useServerFn(reviewMissedVisits),
    audio = useServerFn(reviewDoctorCall);
  const key = [biz, period, attempt].join("/");
  const report = result?.key === key ? result.report : undefined;
  const loading = result?.key !== key;
  useEffect(() => {
    let active = true;
    reliableRead(
      () => load({ data: { business: biz, period } }),
      30000,
      () => active,
    )
      .then((report) => {
        if (active) setResult({ key, report });
      })
      .catch(() => {
        if (active) setResult({ key });
      });
    return () => {
      active = false;
    };
  }, [load, biz, period, key]);
  const refresh = () => retry((n) => n + 1);
  async function question(row: Case) {
    if (!report) return;
    const advice = await ask({
      data: {
        business: biz,
        days: report.days,
        through: report.today,
        ids: [row.id],
      },
    });
    return advice.find((x) => x.id === row.id)?.check;
  }
  async function listen(lead: string, id: string) {
    const res = await audio({
      data: { business: biz, lead, id, analyse: false },
    });
    return res.audio;
  }
  return (
    <div className="am">
      <header className="am-header">
        <div>
          <span className="am-eyebrow">
            <LockKeyhole size={12} /> Sales team · Private
          </span>
          <h1>Attendance Manager</h1>
        </div>
        <div className="am-tools">
          <div className="am-switch">
            {(["hair", "legal"] as const).map((b) => (
              <button
                key={b}
                aria-pressed={biz === b}
                onClick={() => {
                  rememberView(b);
                  setBiz(b);
                }}
              >
                {b === "hair" ? "Hair Transplants" : "Legal"}
              </button>
            ))}
          </div>
          <select
            aria-label="Show rate period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as Period)}
          >
            <option value="month">This month</option>
            <option value="week">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="60">Last 60 days</option>
          </select>
          <button
            className="am-icon"
            disabled={loading}
            onClick={refresh}
            aria-label="Refresh attendance"
            title="Refresh attendance"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </header>
      {loading ? (
        <div role="status" className="am-empty">
          Checking appointments, reminders and replies…
        </div>
      ) : !report ? (
        <div role="alert" className="am-empty">
          Couldn’t load this private report.{" "}
          <button onClick={refresh}>Try again</button>
        </div>
      ) : (
        <AttendanceBoard
          key={key}
          report={report}
          question={question}
          listen={listen}
        />
      )}
    </div>
  );
}
