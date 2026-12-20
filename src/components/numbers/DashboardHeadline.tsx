import { reliableRead } from "@/lib/reliable-read";
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getHeadlineNumbers } from "@/lib/ad-spend.functions";
import { HEADLINE_LOADING, buildHeadline, periodLabel, type HeadlineTile } from "@/lib/headline-strip";
import { HeadlineStrip } from "./HeadlineStrip";
import { type RangeKey, resolveRange, todaySydney } from "./format";
import { hairHeadlineInput, wholeAccount } from "./headline-input";

// The Numbers page's four headline figures, at the top of the Hair dashboard.
// Same maths as the Numbers page (hairHeadlineInput), fed by a light server
// call instead of the full report so the home page opens quickly. Bookings
// are bookings made in the period (as the old "This month" card counted);
// Shows are appointments in the period. Admins
// only: anyone else simply gets no strip.

const RANGES: [RangeKey, string][] = [
  ["month", "This month"],
  ["lastmonth", "Last month"],
  ["30d", "Last 30 days"],
  ["60d", "Last 60 days"],
  ["90d", "Last 90 days"],
  ["all", "All time"],
  ["custom", "Custom dates"],
];

export function DashboardHeadline() {
  const fetchHeadline = useServerFn(getHeadlineNumbers);
  const [rangeKey, setRangeKey] = useState<RangeKey>("month");
  const [customFrom, setCustomFrom] = useState(() => `${todaySydney().slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(() => todaySydney());
  const [tiles, setTiles] = useState<HeadlineTile[]>(HEADLINE_LOADING);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const range = resolveRange(rangeKey, customFrom, customTo);
  const valid = rangeKey !== "custom" || (!!range.from && !!range.to && range.from <= range.to);

  // Quietly refresh when the tab comes back into view, like the rest of the dashboard.
  useEffect(() => {
    const update = () => { if (document.visibilityState === "visible") setRefresh((n) => n + 1); };
    const timer = setInterval(update, 5 * 60_000);
    window.addEventListener("focus", update);
    return () => { clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);

  const latest = useRef(0);
  const shown = useRef("");
  const load = useCallback(async (from: string | null, to: string | null) => {
    const request = ++latest.current;
    const key = `${from}|${to}`;
    // A new period blanks the tiles; a background refresh keeps them.
    if (shown.current !== key) setTiles(HEADLINE_LOADING);
    try {
      const res = await reliableRead(()=>fetchHeadline({ data: { from, to } }),20000,()=>request===latest.current);
      if (request !== latest.current) return;
      setTiles(buildHeadline(hairHeadlineInput({
        range: { from, to },
        all: wholeAccount(res.locations),
        firstLeadDate: res.firstLeadDate,
        spendCoverage: res.spendCoverage,
        syncState: res.syncState,
        counts: res.headlineCounts,
      })));
      shown.current = key;
      setFailed(false);
    } catch (e) {
      if (request !== latest.current) return;
      console.warn("Dashboard headline could not load", e);
      // Not an admin after all: no strip. Anything else: keep the figures
      // already showing, or say they could not load.
      if (/forbidden/i.test((e as Error)?.message ?? "")) setFailed(true);
      else if (shown.current !== key) setTiles(HEADLINE_LOADING.map((t) => ({ ...t, sub: "could not load" })));
    }
  }, [fetchHeadline]);

  useEffect(() => {
    if (valid) void load(range.from, range.to);
  }, [valid, range.from, range.to, refresh, load]);

  if (failed) return null;

  return (
    <HeadlineStrip
      period={valid ? periodLabel(range.from, range.to, todaySydney()) : "Choose dates"}
      tiles={valid ? tiles : HEADLINE_LOADING}
      style={{ border: "1px solid #e9eaee", borderRadius: 16, boxShadow: "0 2px 6px #18233402", padding: "20px 25px 22px" }}
      controls={
        <div className="dashboard-filters">
          <select aria-label="Headline period" value={rangeKey} onChange={(e) => setRangeKey(e.target.value as RangeKey)}>
            {RANGES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          {rangeKey === "custom" && (
            <>
              <input type="date" aria-label="From" value={customFrom} max={customTo || todaySydney()} onChange={(e) => setCustomFrom(e.target.value)} />
              <input type="date" aria-label="To" value={customTo} min={customFrom} max={todaySydney()} onChange={(e) => setCustomTo(e.target.value)} />
            </>
          )}
        </div>
      }
    />
  );
}
