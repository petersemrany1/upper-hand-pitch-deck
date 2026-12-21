import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getOwnerOverview, saveOwnerGoal, saveOwnerCosts } from "@/lib/owner-dashboard.functions";
import { sydneyTodayISO } from "@/lib/timezone";
import type { Biz, OwnerReport } from "@/lib/owner-dashboard";
import { OwnerView } from "./OwnerView";

function useReport(business: Biz, today: string) {
  const fetch = useServerFn(getOwnerOverview);
  return useQuery({
    queryKey: ["owner-month", today, business],
    queryFn: () => fetch({ data: { business } }),
    staleTime: 60_000,
    refetchInterval: 300_000,
  });
}

export function OwnerDashboard() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const today = sydneyTodayISO(now);
  const hair = useReport("hair", today),
    legal = useReport("legal", today);
  const qc = useQueryClient();
  const save = useServerFn(saveOwnerGoal);
  const updateCosts = useServerFn(saveOwnerCosts);
  const saveCosts = async (data: { month: string; hair: number; legal: number }) => {
    const saved = await updateCosts({ data });
    await qc.cancelQueries({ queryKey: ["owner-month", today] });
    for (const biz of ["hair", "legal"] as const)
      qc.setQueryData<OwnerReport>(
        ["owner-month", today, biz],
        (old) =>
          old && {
            ...old,
            finance: { ...old.finance, extra: saved[biz] },
          },
      );
  };
  const queries = [hair, legal];
  const saveGoal = async (business: Biz, month: string, shows: number) => {
    const { goals } = await save({ data: { business, month, shows } });
    await qc.cancelQueries({ queryKey: ["owner-month", today] });
    qc.setQueriesData<OwnerReport>({ queryKey: ["owner-month", today] }, (old) => old && { ...old, goals });
  };
  return (
    <OwnerView
      key={today}
      now={now}
      hair={hair.data?.today === today ? hair.data : undefined}
      legal={legal.data?.today === today ? legal.data : undefined}
      errors={{ hair: hair.isError, legal: legal.isError }}
      fetching={queries.some((q) => q.isFetching)}
      updated={Math.min(...queries.map((q) => q.dataUpdatedAt))}
      refresh={() => {
        for (const q of queries) void q.refetch();
      }}
      saveGoal={saveGoal}
      saveCosts={saveCosts}
    />
  );
}
