import { useLegalRole } from "@/legal/runtime/legal-menu";
import { roleMayOpen } from "@/legal/lib/roles";
import { createFileRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { useCompactCrm } from "@/hooks/use-compact-crm";
import { usePhoneViewport } from "@/hooks/use-phone-viewport";
import { AppSidebar } from "@/components/AppSidebar";
import { useIncomingBannerActive, INCOMING_BANNER_HEIGHT } from "@/components/incoming-call-status";
import { SmsNotifier } from "@/components/SmsNotifier";
import { NotificationBell } from "@/components/NotificationBell";

import { NotificationsProvider } from "@/hooks/useNotifications";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { TAB_TO_URL, isAttendanceOnly, tabForPath } from "@/lib/tab-access";
import { portalHead } from "@/lib/legal-host";
import { sectionForPath } from "@/lib/business";
import { BusinessSection } from "@/components/business/BusinessSection";

const MiniMessenger = lazy(() =>
  import("@/components/MiniMessenger").then((module) => ({ default: module.MiniMessenger })),
);

export const Route = createFileRoute("/_dashboard")({
  head: portalHead,
  component: DashboardLayout,
});

function DashboardLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { session, ready, role, userType, allowedTabs, checkingAccess, accessError, retryAccess } = useAuth();
  const isFullscreen = location.pathname === "/pitch-deck";
  const crm = location.pathname === "/crm";
  const pageOwnsNotificationBell = crm || ["/sales-call", "/leaderboard", "/training/practice-call"].includes(location.pathname) || location.pathname.startsWith("/partner-clinics");
  const isTrainingRoute = location.pathname.startsWith("/training");
  const businessSection = sectionForPath(location.pathname);
  const isClinicSetter = role === "caller";

  const legalRole = useLegalRole();
  const tab = tabForPath(location.pathname);
  const attendanceOnly = isAttendanceOnly(role, allowedTabs);
  const hairAllowed = userType !== "unknown" && (!attendanceOnly || tab === "attendance_manager") && (role === "admin" || !tab || allowedTabs.includes(tab));
  const legalPath = businessSection?.legalPath ?? (crm ? "/firms" : location.pathname.startsWith("/legal/") ? location.pathname.slice(6) : null);
  const legalAllowed = Boolean(!attendanceOnly && legalRole && ((legalPath && roleMayOpen(legalRole, legalPath)) || location.pathname === "/settings"));
  const blocked = !hairAllowed && !legalAllowed;

  // Redirect unauthenticated users once the session check has resolved.
  // Only once, and never from /login itself: while the login page loads this
  // layout is still mounted and sees the new /login address, and redirecting
  // again nested "?redirect=/login?redirect=…" until the tab ran out of memory.
  const sentToLogin = useRef(false);
  useEffect(() => {
    if (session) sentToLogin.current = false;
    if (ready && !session && !sentToLogin.current && location.pathname !== "/login") {
      sentToLogin.current = true;
      navigate({
        to: "/login",
        search: { redirect: location.pathname+location.searchStr } as never,
        replace: true,
      });
    }
  }, [ready, session, navigate, location.pathname, location.searchStr]);

  // Clinic-portal users have no business in the admin dashboard.
  useEffect(() => {
    if (!ready || !session) return;
    if (userType === "clinic") {
      navigate({ to: "/clinic-portal", replace: true });
    }
  }, [ready, session, userType, navigate]);

  // Law firm logins (Legal Group's partner firms) have no portal role: once
  // the Legal move is switched over, send them to their firm portal.
  useEffect(() => {
    if (!ready || !session || userType !== "unknown") return;
    let alive = true;
    const timer = setTimeout(async () => {
      const { loadLegalLive } = await import("@/legal/runtime/trial");
      if (!(await loadLegalLive()) || !alive) return;
      const { data } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown }>)(
        "legal_current_portal_access",
      );
      const access = data as { isStaff?: boolean; firmId?: string | null } | null;
      if (alive && access && !access.isStaff && access.firmId) navigate({ to: "/firm-portal" as never, replace: true });
    }, 1500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ready, session, userType, navigate]);

  // Per-user tab access enforcement. Admins bypass (allowedTabs covers all).
  useEffect(() => {
    if (!ready || !session) return;
    // Wait until the role lookup finishes — otherwise userType is briefly
    // "unknown" with allowedTabs=[] and we'd wrongly redirect off the page.
    if (userType === "unknown") return;
    if (userType === "clinic" || !blocked || legalRole === undefined) return;
    const fallback = allowedTabs[0] ? TAB_TO_URL[allowedTabs[0]] : "/settings";
    navigate({ to: fallback, replace: true });
  }, [ready, session, blocked, legalRole, userType, allowedTabs, location.pathname, navigate]);

  // While the session restores from localStorage, render the dashboard chrome
  // immediately with skeleton placeholders instead of a blank spinner.
  if (accessError) return <main className="p-8 text-sm" role="alert">
    We couldn’t check your portal access. <button className="underline" onClick={retryAccess}>Try again</button>
  </main>;
  if (!ready || checkingAccess || (session && userType === "unknown" && blocked && legalRole === undefined)) {
    return (
      <SidebarProvider defaultOpen={false}>
        <div className="h-screen flex w-full overflow-hidden" style={{ background: "#f7f7f5" }}>
          <AppSidebar />
          <div className="flex-1 flex flex-col overflow-hidden">
            <main className="flex-1 overflow-y-auto p-4 space-y-3">
              <Skeleton className="h-12 w-full" style={{ background: "#ececec" }} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Skeleton className="h-24 w-full" style={{ background: "#ececec" }} />
                <Skeleton className="h-24 w-full" style={{ background: "#ececec" }} />
                <Skeleton className="h-24 w-full" style={{ background: "#ececec" }} />
              </div>
              <Skeleton className="h-64 w-full" style={{ background: "#ececec" }} />
            </main>
          </div>
        </div>
      </SidebarProvider>
    );
  }

  // Auth resolved but no session — redirect effect will fire; render empty
  // shell to avoid a flash of protected content.
  if (!session) {
    return <div className="min-h-screen" style={{ background: "#f7f7f5" }} />;
  }

  if (blocked && userType === "unknown") return <main className="p-8 text-sm" role="status">
    Checking your workspace… <button className="underline" onClick={retryAccess}>Check again</button>
  </main>;
  if (userType === "clinic" || blocked) {
    return <div className="min-h-screen" style={{ background: "#f7f7f5" }} />;
  }

  if (isClinicSetter && location.pathname !== "/clinics") {
    if (!allowedTabs.includes("clinics")) return <main className="p-6">Your account has no clinic pages assigned. Contact your administrator.</main>;
    return <div className="min-h-screen" style={{ background: "#f7f7f5" }} />;
  }

  if (isFullscreen) {
    return (
      <NotificationsProvider>
        {/* PROTECTED — pitch-deck-root scope restores original dark theme tokens */}
        <div className="pitch-deck-root">
          <BusinessSection section={sectionForPath(location.pathname)!} hairAllowed={hairAllowed} floating>
            <Outlet />
          </BusinessSection>
        </div>
        <SmsNotifier />
      </NotificationsProvider>
    );
  }

  return (
    <NotificationsProvider>
      <DashboardFrame key={session.user.id} fitPhone={crm || location.pathname === "/clinics"}>
        <DashboardShell suppressBanner={isTrainingRoute}>
          <AppSidebar />
          <div className="flex-1 flex flex-col overflow-hidden">
            {!crm && (
              <SidebarTrigger
                className="dashboard-corner-control md:hidden fixed top-3 left-3 z-50 h-9 w-9 rounded-md"
                style={{ background: "#ffffff", border: "0.5px solid #ebebeb", color: "#111" }}
                aria-label="Open navigation"
              />
            )}
            {!isClinicSetter && !attendanceOnly && !pageOwnsNotificationBell && !isTrainingRoute && (
              <div className="dashboard-corner-control fixed top-3 right-3 z-50">
                <NotificationBell />
              </div>
            )}
            <main className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${crm ? "" : "pt-14 md:pt-0"}`}>
              {businessSection ? (
                <BusinessSection section={businessSection} hairAllowed={hairAllowed}>
                  <Outlet />
                </BusinessSection>
              ) : (
                <Outlet />
              )}
            </main>
          </div>
        </DashboardShell>
        {!isTrainingRoute && !attendanceOnly && <SmsNotifier />}
        
        {!attendanceOnly && <Suspense fallback={null}>
          <MiniMessenger />
        </Suspense>}
      </DashboardFrame>
    </NotificationsProvider>
  );
}

function DashboardFrame({ fitPhone, children }: { fitPhone: boolean; children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({defaultOptions:{queries:{retry:1}}}));
  const ref = useRef<HTMLDivElement>(null);
  const compact = useCompactCrm();
  usePhoneViewport(ref, fitPhone && compact);
  return (
    <QueryClientProvider client={queryClient}>
    <SidebarProvider ref={ref} className={fitPhone ? "crm-viewport" : undefined} defaultOpen={false}>
      {children}
    </SidebarProvider>
    </QueryClientProvider>
  );
}

// Wraps the dashboard chrome and reserves space at the top whenever the
// incoming-call banner is visible, so the banner pushes content down
// instead of overlaying it.
function DashboardShell({ children, suppressBanner }: { children: React.ReactNode; suppressBanner?: boolean }) {
  const bannerActive = useIncomingBannerActive() && !suppressBanner;
  return (
    <div
      className="dashboard-shell h-screen flex w-full overflow-hidden"
      style={{
        background: "#f7f7f5",
        paddingTop: bannerActive ? INCOMING_BANNER_HEIGHT : 0,
        transition: "padding-top 200ms ease-out",
      }}
    >
      {children}
    </div>
  );
}
