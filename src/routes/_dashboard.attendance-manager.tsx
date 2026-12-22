import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { RefreshCw, LockKeyhole } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { canReview } from "@/lib/sales-director/evidence";
import { rememberedView, rememberView, type Business } from "@/lib/business";
import { getAttendance } from "@/lib/ad-doctor/doctor.functions";
import { reliableRead } from "@/lib/reliable-read";
import type { AttendanceReport } from "@/lib/attendance-manager/report.server";
import {
  reportRange,
  type Period,
  type DateRange,
} from "@/lib/attendance-manager/model";
import { sydneyTodayISO } from "@/lib/timezone";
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
  const today = sydneyTodayISO();
  const [draft, setDraft] = useState<DateRange>(() =>
    reportRange(today, "month"),
  );
  const [range, setRange] = useState<DateRange>();
  const [rangeError, setRangeError] = useState("");
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    report?: AttendanceReport;
  }>();
  const load = useServerFn(getAttendance);
  const key = [biz, period, range?.from, range?.through, attempt].join("/");
  const report = result?.key === key ? result.report : undefined;
  const loading = result?.key !== key;
  useEffect(() => {
    let active = true;
    reliableRead(
      () => load({ data: { business: biz, period, range } }),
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
  }, [load, biz, period, range, key]);
  const refresh = () => retry((n) => n + 1);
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
            aria-label="Appointment date range"
            value={period}
            onChange={(e) => {
              const next = e.target.value as Period;
              setRangeError("");
              if (next === "custom") {
                try {
                  setRange(reportRange(today, "custom", draft));
                } catch (error) {
                  setRange(reportRange(today, "month"));
                  setRangeError((error as Error).message);
                }
              } else setRange(undefined);
              setPeriod(next);
            }}
          >
            <option value="month">This month</option>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="last-month">Last month</option>
            <option value="week">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="60">Last 60 days</option>
            <option value="90">Last 90 days</option>
            <option value="custom">Custom dates</option>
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
      {period === "custom" && (
        <form
          className="am-dates"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              setRange(reportRange(today, "custom", draft));
              setRangeError("");
            } catch (error) {
              setRangeError((error as Error).message);
            }
          }}
        >
          <label>
            From
            <input
              type="date"
              aria-label="From appointment date"
              required
              max={today}
              value={draft.from}
              onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              aria-label="Through appointment date"
              required
              min={draft.from}
              max={today}
              value={draft.through}
              onChange={(e) => setDraft({ ...draft, through: e.target.value })}
            />
          </label>
          <button type="submit">Apply dates</button>
          {rangeError && <p role="alert">{rangeError}</p>}
        </form>
      )}
      {loading ? (
        <div role="status" className="am-empty">
          Counting appointments, text replies and Ruby calls…
        </div>
      ) : !report ? (
        <div role="alert" className="am-empty">
          Couldn’t load this private report.{" "}
          <button onClick={refresh}>Try again</button>
        </div>
      ) : (
        <AttendanceBoard key={key} report={report} />
      )}
    </div>
  );
}
