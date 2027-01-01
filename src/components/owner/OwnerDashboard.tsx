import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getOwnerOverview, saveOwnerGoal } from "@/lib/owner-dashboard.functions";
import { sydneyTodayISO } from "@/lib/timezone";
import type { Biz, OwnerReport } from "@/lib/owner-dashboard";
import { useAuth } from "@/hooks/useAuth";
import { canReview } from "@/lib/sales-director/evidence";
import { dashboardCallRates } from "@/lib/sales-director/director.functions";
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
  const { user, role, ready } = useAuth();
  const owner = ready && canReview(user?.id, role);
  const getRates = useServerFn(dashboardCallRates);
  // The monthly results still load independently if call data is delayed.
  const rates = useQuery({
    queryKey: ["owner-call-rates", user?.id, today],
    queryFn: () => getRates(),
    enabled: owner,
    gcTime: 0,
    staleTime: 60_000,
    refetchInterval: 300_000,
    retry: 1,
  });
  const queries = [hair, legal];
  const saveGoal = async (business: Biz, month: string, shows: number) => {
    const { goals } = await save({ data: { business, month, shows } });
    await qc.cancelQueries({ queryKey: ["owner-month", today] });
    qc.setQueriesData<OwnerReport>({ queryKey: ["owner-month", today] }, (old) => old && { ...old, goals });
  };
  return (
    <OwnerView
      key={today}
      rates={owner ? rates.data : undefined}
      rateError={owner && rates.isError}
      ratesLoading={owner && rates.isPending}
      now={now}
      hair={hair.data?.today === today ? hair.data : undefined}
      legal={legal.data?.today === today ? legal.data : undefined}
      errors={{ hair: hair.isError, legal: legal.isError }}
      fetching={queries.some((q) => q.isFetching)}
      updated={Math.min(...queries.map((q) => q.dataUpdatedAt))}
      refresh={() => {
        for (const q of queries) void q.refetch();
        if (owner) void rates.refetch();
      }}
      saveGoal={saveGoal}
    />
  );
}
