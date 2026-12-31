// Ported from the Legal app (family-law-floater/src/routes/firm-portal.tsx). Re-run the port script to refresh.
import { useEffect, useState } from "react";
import { createServerFn, useServerFn } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { legalDataMode } from "@/legal/runtime/mode";
import { redirect, useNavigate } from "@/legal/runtime/router";
import { ArrowLeft, LayoutDashboard, Loader2, LogOut } from "lucide-react";

import { memberRollout } from "@/legal/components/firm-portal/availability";
import { MemberFirmWorkspace } from "@/legal/components/firm-portal/MemberFirmWorkspace";
import { StaffFirmPortal } from "@/legal/components/firm-portal/StaffFirmPortal";
import { BoldBrand } from "@/legal/components/firm-portal/BoldBrand";
import { FirmAdminList, FirmManagement } from "@/legal/components/firm-portal/FirmAdminList";
import { OwnerFirmWorkspace } from "@/legal/components/firm-portal/OwnerFirmWorkspace";
import { FirmPortalView } from "@/legal/components/firm-portal/FirmPortalView";
import { supabase } from "@/legal/integrations/supabase/client";
import { landingPathFor, parsePortalRole, roleMayOpen, resolveRole } from "@/legal/lib/roles";

// Rendered inside the Upper Hand portal when Legal is selected.
import { legalRoute } from "@/legal/bridge/route";
export { FirmPortalPage as LegalPage };
export const Route = legalRoute({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth", search: { redirect: "/firm-portal" } });
    const role = await resolveRole();
    if (!roleMayOpen(role, "/firm-portal")) {
      const home = landingPathFor(role);
      if (home) throw redirect({ to: home });
      await supabase.auth.signOut();
      throw redirect({ to: "/auth", search: { reason: "no-access" } });
    }
    return { role };
  },
  validateSearch: (search: Record<string, unknown>): { firmId?: string; viewFirm?: string } => ({
    firmId: typeof search.firmId === "string" ? search.firmId : undefined,
    viewFirm: typeof search.viewFirm === "string" ? search.viewFirm : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Firm Partner Portal — Bold" },
      {
        name: "description",
        content:
          "Partner firms manage their consultations, availability and pack credit with Bold.",
      },
      { property: "og:title", content: "Firm Partner Portal — Bold" },
      {
        property: "og:description",
        content: "Consultations, availability and pack credit for Bold partner firms.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FirmPortalPage,
});

type Resolved = { firmId: string; firmName: string; isAdmin: boolean; preview: boolean };

// Determine rollout separately from permission to open a workspace. Directory
// denial can mean expired access, so it must never trigger the original portal.
// Neither the query string nor the caller supplies a firm to this service.
const memberRoute = createServerFn({ method: "POST" })
  .middleware([attachSupabaseAuth, requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!memberRollout || !context.userId || context.claims?.sub !== context.userId) return null;
    const access = await context.supabase.rpc("current_portal_access");
    if (access.error) return null;
    const role = parsePortalRole(access.data);
    if (role.isStaff || role.isAdmin || role.salesOnly || !role.firmId || !roleMayOpen(role, "/firm-portal")) return null;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const service = supabaseAdmin as unknown as {
      rpc(fn: "flp_member_invite_enabled", args: { p_firm: string }): PromiseLike<{ data: unknown; error: unknown }>;
    };
    const release = await service.rpc("flp_member_invite_enabled", { p_firm: role.firmId });
    if (release.error || typeof release.data !== "boolean") return null;
    return { userId: context.userId, firmId: role.firmId, enabled: release.data };
  });

function FirmPortalPage() {
  const { role, user } = Route.useRouteContext();
  const search = Route.useSearch();
  if (!roleMayOpen(role, "/firm-portal")) return <p className="p-6">Firm portal access is required.</p>;
  const page = role.isStaff && !role.isAdmin ? (
    <StaffFirmPortal role={role} />
  ) : memberRollout && legalDataMode() === "portal" && !role.isAdmin && role.firmId ? (
    <FirmMemberRoute key={JSON.stringify([user.id, role.firmId])} firmId={role.firmId} userId={user.id} />
  ) : (
    <ManagedFirmPortalPage key={JSON.stringify([user?.id, search.firmId, search.viewFirm])} />
  );
  // A work account may be linked to a firm instead of a dashboard staff role.
  // Only the server's app owner grant can replace its normal page.
  if (role.isAdmin) return page;
  return <OwnerFirmWorkspace key={user?.id} directoryOnly>{tools => tools
    ? <FirmManagement owner={tools} onOpenPortal={tools.open} directoryOnly />
    : page}</OwnerFirmWorkspace>;
}

type MemberIdentity = { firmId: string; userId: string };

function FirmMemberRoute({ firmId, userId }: MemberIdentity) {
  const check = useServerFn(memberRoute);
  const [route, setRoute] = useState<"checking" | "member" | "original" | "failed">("checking");
  const [attempt, retry] = useState(0);
  const navigate = useNavigate();
  useEffect(() => {
    let current = true;
    const fail = () => { if (current) setRoute("failed"); };
    const timer = window.setTimeout(() => { fail(); current = false; }, 12000);
    void check().then((result) => {
      if (!current) return;
      if (result?.userId !== userId || result.firmId !== firmId || typeof result.enabled !== "boolean") return fail();
      setRoute(result.enabled ? "member" : "original");
    }).catch(fail).finally(() => window.clearTimeout(timer));
    return () => { current = false; window.clearTimeout(timer); };
  }, [check, userId, firmId, attempt]);

  if (route === "member") return <MemberFirmWorkspace firmId={firmId} userId={userId} />;
  if (route === "original") return <ManagedFirmPortalPage expected={{ firmId, userId }} />;
  if (route === "checking") return <p role="status" className="p-6">Opening your firm…</p>;
  return <main className="p-6" role="alert">
    We couldn’t confirm access to your firm.
    <button type="button" className="mx-4 underline" onClick={() => { setRoute("checking"); retry(n => n + 1); }}>Retry</button>
    <button type="button" className="underline" onClick={async () => {
      await supabase.auth.signOut();
      void navigate({ to: "/auth", replace: true });
    }}>Sign out</button>
  </main>;
}

function ManagedFirmPortalPage({ expected }: { expected?: MemberIdentity }) {
  const expectedFirm = expected?.firmId;
  const expectedUser = expected?.userId;
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [state, setState] = useState<Resolved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAdminList, setShowAdminList] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState(null);
    setError(null);
    setShowAdminList(false);
    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (cancelled) return;
        if (!auth.user) {
          void navigate({ to: "/auth", search: { redirect: "/firm-portal" }, replace: true });
          return;
        }
        const role = await resolveRole();
        if (cancelled) return;
        if (expectedFirm && (auth.user.id !== expectedUser || role.firmId !== expectedFirm ||
            role.isStaff || role.isAdmin || role.salesOnly || !roleMayOpen(role, "/firm-portal"))) {
          throw new Error("Your firm access changed. Sign in again.");
        }
        const preview = role.isAdmin && !!search.viewFirm;
        const firmId = role.isAdmin ? search.viewFirm || search.firmId || role.firmId : role.firmId;
        if (!firmId) {
          if (cancelled) return;
          if (role.isStaff) {
            setShowAdminList(true);
          } else {
            setError("This account isn't linked to a partner firm yet.");
          }
          return;
        }

        const { data: firm, error: firmError } = await supabase
          .from("firms")
          .select("firm_name,is_active")
          .eq("id", firmId)
          .maybeSingle();
        if (firmError) throw firmError;
        if (!firm || (expectedFirm && firm.is_active !== true))
          throw new Error("This firm could not be found or you do not have access.");
        if (cancelled) return;
        setState({
          firmId,
          firmName: firm?.firm_name ?? "Your firm",
          isAdmin: role.isAdmin && !preview,
          preview,
        });
      } catch (cause) {
        if (!cancelled)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load your portal. Please refresh and try again.",
          );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate, search.firmId, search.viewFirm, expectedFirm, expectedUser]);

  const signOut = async () => {
    await supabase.auth.signOut();
    void navigate({ to: "/auth", replace: true });
  };

  // Inside the portal's Partner Portal page (admins), the portal already has
  // its own menu and sign-out, so only the "All firms" button is kept.
  const embedded = typeof window !== "undefined" && window.location.pathname.startsWith("/partner-clinics");

  const portal = (
    <div className={`bold-portal firm-portal-ui ${embedded ? "" : "min-h-screen"} bg-background text-foreground`}>
      {state?.preview && <aside className="flex flex-wrap items-center justify-between gap-3 bg-slate-100 px-5 py-3 text-sm text-slate-900">
        <div><strong>Partner view · {state.firmName}</strong><p>Changes here are real.</p></div>
        <a href="/settings?folder=partners" className="font-semibold underline">Back to Settings</a>
      </aside>}
      {embedded ? (
        state?.isAdmin && (
          <div className="mx-auto flex max-w-6xl px-6 pt-4">
            <button
              type="button"
              onClick={() => void navigate({ to: "/firm-portal", search: {}, replace: true })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> All firms
            </button>
          </div>
        )
      ) : (
      <header className="portal-header">
        <div className="portal-header-inner">
          <BoldBrand />
          <div className="flex flex-wrap items-center gap-2">
            {state?.isAdmin && (
              <button
                type="button"
                onClick={() => void navigate({ to: "/firm-portal", search: {}, replace: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> All firms
              </button>
            )}
            {(state?.isAdmin || showAdminList) && (
              <button
                type="button"
                onClick={() => void navigate({ to: "/dashboard" })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
              >
                <LayoutDashboard className="h-3.5 w-3.5" /> Dashboard
              </button>
            )}
            {!state?.preview && <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>}
          </div>
        </div>
      </header>
      )}

      {showAdminList ? (
        <FirmAdminList
          onOpenPortal={(firmId: string) => {
            setShowAdminList(false);
            void navigate({ to: "/firm-portal", search: { firmId } });
          }}
        />
      ) : error ? (
        <div className="mx-auto mt-16 max-w-lg rounded-xl border border-border bg-card p-8">
          <p className="text-center text-[15px] font-semibold">Nothing to show yet</p>
          <p className="mt-2 text-center text-sm text-muted-foreground">{error}</p>
        </div>
      ) : !state ? (
        <div className="flex items-center justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <FirmPortalView
          key={state.firmId}
          firmId={state.firmId}
          firmName={state.firmName}
          isAdmin={state.isAdmin}
        />
      )}
    </div>
  );

  // Direct links used to skip the owner's workspace and read only ordinary
  // clinic records. Keep the existing view for accounts without an owner grant.
  if (!state || (!state.isAdmin && !state.preview)) return portal;
  const navigation = (
    <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2 text-sm font-semibold">
      <button type="button" className="inline-flex items-center gap-2 rounded-lg border px-4 py-3"
        onClick={() => void navigate({ to: "/firm-portal", search: {}, replace: true })}>
        <ArrowLeft className="size-4" /> All firms
      </button>
      {state.preview && <a href="/settings?folder=partners" className="underline">Back to Settings</a>}
    </div>
  );
  return (
    <OwnerFirmWorkspace direct={{ firmId: state.firmId, navigation, back: () => void navigate({ to: "/firm-portal", search: {}, replace: true }) }}>
      {() => portal}
    </OwnerFirmWorkspace>
  );
}
