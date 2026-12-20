import { useLocation, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { useBusinessView } from "../business/BusinessSection";
import { sectionForPath, type Business } from "@/lib/business";
import { readView, type View } from "@/lib/ad-doctor/workspace";
import { AdDoctor } from "../ad-doctor/AdDoctor";
import { lazy, Suspense } from "react";
import { sydneyTodayISO } from "@/legal/lib/timezone";
const ReportTools = lazy(() => import("./ReportTools"));

export function Numbers({ business }: { business: Business }) {
  const location = useLocation(),
    navigate = useNavigate();
  const { user, role } = useAuth();
  const [selection] = useBusinessView(sectionForPath("/numbers"));
  const params = new URLSearchParams(location.searchStr);
  const partner = params.get("numbers") === "partners";
  const paired = selection === "both" && !partner;
  const account = partner ? "partners" : business;
  const state = readView({
    ...Object.fromEntries(params),
    account,
    range: params.has("range") ? Number(params.get("range")) : undefined,
  });
  if (!user) return null;
  if (role !== "admin") {
    if (business === "legal")
      return (
        <Suspense fallback={<p>Loading reporting tools…</p>}>
          <ReportTools
            range={{ from: null, to: sydneyTodayISO() }}
            business="legal"
            refresh={() => {}}
          />
        </Suspense>
      );
    return <p className="p-6">Numbers is available to administrators.</p>;
  }
  const go = (next: View, replace?: boolean) => {
    const search = new URLSearchParams();
    const compare = paired && !next.view;
    search.set("biz", compare ? "both" : business);
    if (partner) search.set("numbers", "partners");
    for (const [key, value] of Object.entries(next))
      if (value !== undefined && key !== "account")
        search.set(key, String(value));
    void navigate({ href: "/numbers?" + search, replace, resetScroll: false });
  };
  return (
    <AdDoctor
      owner={user.id}
      key={user.id + account}
      state={{ ...state, view: paired ? undefined : state.view }}
      navigate={go}
      paired={paired}
    />
  );
}
