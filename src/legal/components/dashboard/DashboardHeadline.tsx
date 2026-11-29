import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getNumbersReport } from "@/legal/lib/numbers.functions";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import { HEADLINE_LOADING, buildHeadline, periodLabel } from "@/lib/headline-strip";
import { HeadlineStrip } from "@/legal/components/numbers/HeadlineStrip";
import { legalHeadlineInput, legalNumbersKey } from "@/legal/components/numbers/headline-input";
import { resolveRange, type RangeKey } from "@/legal/components/numbers/format";

// The Numbers page's four headline figures, at the top of the Legal
// dashboard. Same report, same arguments and same cache entry as the Numbers
// page, so the two always agree (and opening Numbers afterwards is instant).
// Admins only: the dashboard renders this for admins, and if the report is
// refused anyway the strip is simply left out.

export function DashboardHeadline() {
  const load = useServerFn(getNumbersReport);
  const [rangeKey, setRangeKey] = useState<RangeKey>("month");
  const [from, setFrom] = useState(() => resolveRange("month", "", "").from!);
  const [to, setTo] = useState(() => sydneyTodayISO());
  const range = resolveRange(rangeKey, from, to);
  const valid = rangeKey !== "custom" || (!!from && !!to && from <= to && to <= sydneyTodayISO());
  const report = useQuery({
    queryKey: legalNumbersKey(range.from, range.to, true),
    queryFn: () => load({ data: { ...range, excludePeter: false } }),
    staleTime: 60_000,
    enabled: valid,
    retry: (count, error) => !/admins only/i.test(error.message) && count < 2,
  });
  if (report.error && /admins only/i.test(report.error.message)) return null;

  const data = valid ? report.data : undefined;
  const tiles = data
    ? buildHeadline(legalHeadlineInput(data))
    : report.error
      ? HEADLINE_LOADING.map((t) => ({ ...t, sub: "could not load" }))
      : HEADLINE_LOADING;
  return (
    <HeadlineStrip
      className="dashboard-overview-card"
      period={valid ? periodLabel(range.from, range.to, sydneyTodayISO()) : "Choose dates"}
      tiles={tiles}
      controls={
        <div className="dashboard-filters">
          <select aria-label="Headline period" value={rangeKey} onChange={(e) => setRangeKey(e.target.value as RangeKey)}>
            <option value="month">This month</option>
            <option value="lastmonth">Last month</option>
            <option value="30d">Last 30 days</option>
            <option value="60d">Last 60 days</option>
            <option value="90d">Last 90 days</option>
            <option value="all">All time</option>
            <option value="custom">Custom dates</option>
          </select>
          {rangeKey === "custom" && (
            <>
              <input type="date" aria-label="From" value={from} max={to || sydneyTodayISO()} onChange={(e) => setFrom(e.target.value)} />
              <input type="date" aria-label="To" value={to} min={from} max={sydneyTodayISO()} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
        </div>
      }
    />
  );
}
