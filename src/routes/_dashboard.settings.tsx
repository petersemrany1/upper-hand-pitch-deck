import { createFileRoute, Link, redirect, useLocation } from "@tanstack/react-router";
import {
  Building2,
  Users,
  GraduationCap,
  Eye,
  Phone,
  MapPin,
  MessageSquareText,
  Database,
  User as UserIcon,
  Bell,
  FileText,
  ChevronRight,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  folders,
  settingsFolder,
  type SettingsFolder,
} from "@/components/settings/settings-folders";
import { PhoneDirectory } from "@/components/settings/PhoneDirectory";
import { DirectNumbers } from "@/components/settings/DirectNumbers";
import { CrmCallAlerts } from "@/components/business/CrmCallAlerts";
import "@/components/settings/workspace.css";
import { useLegalMayOpen } from "@/legal/runtime/legal-menu";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { SectionShell } from "@/components/settings/SectionShell";
import { LeadRouting } from "@/components/settings/LeadRouting";
const TeamTraining = lazy(() =>
  import("@/components/settings/TeamTraining").then((m) => ({
    default: m.TeamTraining,
  })),
);
const TeamDirectory = lazy(() =>
  import("@/components/settings/TeamDirectory").then((m) => ({
    default: m.TeamDirectory,
  })),
);
import { TeamSection } from "@/components/settings/TeamSection";
import { AutoLeadTextsSection } from "@/components/settings/AutoLeadTextsSection";
import { PartnerViewSection } from "@/components/settings/PartnerViewSection";

// NOTE: These exports are consumed by the protected pitch deck route
// (src/routes/_dashboard.pitch-deck.tsx). They are NOT surfaced in the
// settings UI — they're kept here purely so the pitch deck import keeps
// resolving. Do not remove.
const PITCH_DECK_STORAGE_KEY = "pitch-deck-settings";

export type DeckSettings = {
  caseValue: number;
  pricePerShow: number;
  convertRate: string;
  includeDerisk: boolean;
};

export const DEFAULT_SETTINGS: DeckSettings = {
  caseValue: 12000,
  pricePerShow: 800,
  convertRate: "1 in 4",
  includeDerisk: false,
};

const CONVERT_RATES: Record<string, number> = {
  "1 in 1": 1,
  "3 in 4": 0.75,
  "1 in 2": 0.5,
  "1 in 3": 0.333,
  "1 in 4": 0.25,
  "1 in 5": 0.2,
  "1 in 6": 0.167,
  "1 in 7": 0.143,
  "1 in 8": 0.125,
  "1 in 9": 0.111,
  "1 in 10": 0.1,
};

export function loadDeckSettings(): DeckSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(PITCH_DECK_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      caseValue: Number(parsed.caseValue) || DEFAULT_SETTINGS.caseValue,
      pricePerShow:
        Number(parsed.pricePerShow) || DEFAULT_SETTINGS.pricePerShow,
      convertRate:
        typeof parsed.convertRate === "string" &&
        parsed.convertRate in CONVERT_RATES
          ? parsed.convertRate
          : DEFAULT_SETTINGS.convertRate,
      includeDerisk: parsed.includeDerisk === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const Route = createFileRoute("/_dashboard/settings")({
  beforeLoad: ({ search }) => {
    const old = search.folder;
    if (old === "prices") throw redirect({ to: "/partner-clinics", search: { biz: "hair" } as never, replace: true });
    if (old === "recordings") throw redirect({ to: "/my-recordings", replace: true });
  },
  validateSearch: (
    s: Record<string, unknown>,
  ): { folder?: SettingsFolder | "prices" | "recordings"; section?: "legal" } => ({
    folder: s.folder === "prices" || s.folder === "recordings" ? s.folder : s.folder ? settingsFolder(s.folder) : undefined,
  }),
  component: SettingsPage,
  head: () => ({
    meta: [{ title: "Settings" }],
  }),
});

const sleep = (ms: number) =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

const LegalSettingsView = lazy(() =>
  import("@/legal/LegalView").then((m) => ({
    default: () => <m.LegalView path="/legal/settings" />,
  })),
);

const folderIcons = {
  general: Building2,
  team: Users,
  training: GraduationCap,
  partners: Eye,
  phones: Phone,
  messages: MessageSquareText,
  notifications: Bell,
  routing: MapPin,
  tools: Database,
};

function SettingsPage() {
  const { user } = useAuth();
  return <SettingsWorkspace key={user?.id} />;
}

function SettingsWorkspace() {
  const { role, user } = useAuth();
  const hair = role === "admin";
  const legal = useLegalMayOpen("/settings");
  const admin = hair || legal === true;
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  );
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const hash = useLocation().hash;
  const requested =
    search.folder ?? (hash === "partner-view" ? "partners" : "general");
  const available = folders.filter(f => f.id === "messages" ? hair : admin || f.id === "general" || f.id === "notifications");
  const folder = available.some((f) => f.id === requested)
    ? requested
    : "general";
  const title = folders.find((f) => f.id === folder)!.name;
  const byBusiness = (label: string, content: React.ReactNode) => (
    <section className="settings-business">
      <h3 className="settings-business-label">{label}</h3>
      {content}
    </section>
  );
  const legalPanel = legal && byBusiness("Legal", <LegalSettingsView />);
  const accounts = (
    <>
      {hair && byBusiness("Hair Transplants", <TeamSection />)}
      {legalPanel}
    </>
  );
  return (
    <QueryClientProvider client={client}>
      <div className="settings-workspace">
        <header>
          <h1>Settings</h1>
        </header>
        <div className="settings-columns">
          <nav aria-label="Settings folders">
            {available.map((f) => {
              const Icon = folderIcons[f.id];
              return (
                <Link
                  key={f.id}
                  to="/settings"
                  search={{ folder: f.id }}
                  aria-current={folder === f.id ? "page" : undefined}
                >
                  <Icon size={17} aria-hidden />
                  {f.name}
                </Link>
              );
            })}
          </nav>
          <label className="settings-mobile-menu">
            Settings folder
            <select
              value={folder}
              onChange={(e) =>
                navigate({
                  to: "/settings",
                  search: { folder: settingsFolder(e.target.value) },
                })
              }
            >
              {available.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <main className="settings-content" aria-label={title}>
            <h2>{title}</h2>
            <Suspense fallback={<p role="status">Loading settings…</p>}>
              {folder === "general" && (
                <>
                  <AccountSection user={user} />
                  {legalPanel}
                </>
              )}
              {folder === "team" && admin && (
                <TeamDirectory hair={hair} legal={legal === true}>
                  {accounts}
                </TeamDirectory>
              )}
              {folder === "training" && admin && <TeamTraining hair={hair} legal={legal === true} />}
              {folder === "partners" && admin && <PartnerViewSection hair={hair} legal={legal === true} />}
              {folder === "phones" && admin && <PhoneDirectory hair={hair} legal={legal === true} />}
              {folder === "phones" && admin && <DirectNumbers />}
              {folder === "messages" && hair && byBusiness("Hair Transplants", <AutoLeadTextsSection />)}
              {folder === "messages" && hair && byBusiness("Legal", <AutoLeadTextsSection business="legal" />)}
              {folder === "notifications" && (
                <>
                  <CrmCallAlerts />
                  {hair &&
                    byBusiness(
                      "Hair Transplants",
                      <NotificationsSection defaultEmail={user?.email} />,
                    )}
                </>
              )}
              {folder === "routing" && admin && <LeadRouting hair={hair} legal={legal === true} />}
              {folder === "tools" && (
                <>
                  {hair &&
                    byBusiness(
                      "Hair Transplants",
                      <>
                        <LogsSection />
                        <BackfillSection />
                      </>,
                    )}
                  {legalPanel}
                </>
              )}
            </Suspense>
          </main>
        </div>
      </div>
    </QueryClientProvider>
  );
}

function AccountSection({ user }: { user: ReturnType<typeof useAuth>["user"] }) {
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const initialFirst =
    (meta.first_name as string | undefined) ||
    ((meta.full_name as string | undefined)?.split(" ")[0] ?? "") ||
    "";
  const initialLast =
    (meta.last_name as string | undefined) ||
    ((meta.full_name as string | undefined)?.split(" ").slice(1).join(" ") ?? "") ||
    "";

  const [firstName, setFirstName] = useState(initialFirst);
  const [lastName, setLastName] = useState(initialLast);
  const [savedTag, setSavedTag] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [repId, setRepId] = useState<string | null>(null);
  const baselineRef = (typeof window !== "undefined") ? null : null;

  // On mount, look up sales_reps row by email and prefill any missing fields.
  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("sales_reps")
        .select("id, first_name, last_name")
        .eq("email", user.email!)
        .maybeSingle();
      if (cancelled || !data) return;
      setRepId(data.id);
      setFirstName((cur) => cur || data.first_name || "");
      setLastName((cur) => cur || data.last_name || "");
    })();
    return () => { cancelled = true; };
  }, [user?.email]);

  const saveName = async (nextFirst: string, nextLast: string) => {
    if (!user) return;
    const full = `${nextFirst} ${nextLast}`.trim();
    const { error } = await supabase.auth.updateUser({
      data: { first_name: nextFirst, last_name: nextLast, full_name: full },
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    if (repId) {
      await supabase
        .from("sales_reps")
        .update({ first_name: nextFirst, last_name: nextLast, name: full || nextFirst || nextLast })
        .eq("id", repId);
    } else if (user.email) {
      // Try matching by email if we didn't load a row yet
      await supabase
        .from("sales_reps")
        .update({ first_name: nextFirst, last_name: nextLast, name: full || nextFirst || nextLast })
        .eq("email", user.email);
    }
    setSavedTag(true);
    setTimeout(() => setSavedTag(false), 1500);
  };

  const onChangePassword = async () => {
    if (!user?.email) {
      toast.error("No email on file");
      return;
    }
    setSendingReset(true);
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSendingReset(false);
    if (error) toast.error(error.message);
    else toast.success("Password reset email sent");
  };

  void baselineRef;

  return (
    <SectionShell
      icon={<UserIcon className="w-5 h-5" />}
      title="My account"
      subtitle="Your personal details."
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="First name"
            value={firstName}
            onChange={setFirstName}
            onBlur={() => void saveName(firstName, lastName)}
          />
          <Field
            label="Last name"
            value={lastName}
            onChange={setLastName}
            onBlur={() => void saveName(firstName, lastName)}
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Email
          </label>
          <div className="px-3 py-2 rounded-md bg-muted/40 text-sm text-muted-foreground border border-border">
            {user?.email ?? "—"}
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Password
          </label>
          <div className="px-3 py-2 rounded-md bg-muted/40 text-sm text-muted-foreground border border-border tracking-widest">
            ••••••••
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between mt-6 pt-5" style={{ borderTop: "0.5px solid #f0f0ee" }}>
        <div className="text-xs text-muted-foreground">
          {savedTag ? <span className="text-emerald-600 font-medium">Saved</span> : "Changes save on blur."}
        </div>
        <button
          onClick={() => void onChangePassword()}
          disabled={sendingReset}
          className="px-4 py-2 rounded-md text-sm font-bold transition-opacity disabled:opacity-60"
          style={{ background: "#f4522d", color: "#fff" }}
        >
          {sendingReset ? "Sending…" : "Change password"}
        </button>
      </div>
    </SectionShell>
  );
}
function NotificationsSection({ defaultEmail }: { defaultEmail?: string | null }) {
  const [handoverEmail, setHandoverEmail] = useState("");
  const [alertsOn, setAlertsOn] = useState(false);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem("fallback_handover_email");
    setHandoverEmail(stored && stored.length > 0 ? stored : (defaultEmail ?? ""));
    setAlertsOn(localStorage.getItem("new_lead_alerts_enabled") === "true");
  }, [defaultEmail]);

  const flashSaved = (key: string) => {
    setSavedKey(key);
    setTimeout(() => setSavedKey((k) => (k === key ? null : k)), 1500);
  };

  // Debounced save for the email input
  useEffect(() => {
    const initial = localStorage.getItem("fallback_handover_email") ?? "";
    if (handoverEmail === initial) return;
    const t = setTimeout(() => {
      localStorage.setItem("fallback_handover_email", handoverEmail);
      flashSaved("handover");
    }, 400);
    return () => clearTimeout(t);
  }, [handoverEmail]);

  const onToggleAlerts = (next: boolean) => {
    setAlertsOn(next);
    localStorage.setItem("new_lead_alerts_enabled", String(next));
    flashSaved("alerts");
  };

  return (
    <SectionShell
      icon={<Bell className="w-5 h-5" />}
      title="Saved email preferences"
      subtitle="These preferences are stored in this browser. Email delivery is managed separately."
    >
      <div className="space-y-5">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Handover email fallback
            </label>
            {savedKey === "handover" && (
              <span className="text-[11px] text-emerald-600 font-medium">Saved</span>
            )}
          </div>
          <input
            type="email"
            value={handoverEmail}
            onChange={(e) => setHandoverEmail(e.target.value)}
            placeholder="ops@yourcompany.com"
            className="w-full px-3 py-2 rounded-md text-sm bg-background border border-border focus:outline-none focus:border-primary transition-colors"
          />
          <p className="text-xs text-muted-foreground mt-1.5">
            Fallback email saved on this device.
          </p>
        </div>

        <div className="flex items-start justify-between gap-4 pt-5" style={{ borderTop: "0.5px solid #f0f0ee" }}>
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">New lead email alerts</span>
              {savedKey === "alerts" && (
                <span className="text-[11px] text-emerald-600 font-medium">Saved</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Save your preference for new lead emails on this device.
            </p>
          </div>
          <Toggle checked={alertsOn} onChange={onToggleAlerts} />
        </div>
      </div>
    </SectionShell>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors"
      style={{ background: checked ? "#f4522d" : "#e5e5e3" }}
    >
      <span
        className="inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform"
        style={{ transform: checked ? "translateX(22px)" : "translateX(2px)" }}
      />
    </button>
  );
}

function LogsSection() {
  return (
    <SectionShell
      icon={<FileText className="w-5 h-5" />}
      title="Logs"
      subtitle="System activity and diagnostics."
    >
      <Link
        to="/logs"
        className="flex items-center justify-between rounded-md border border-border px-4 py-3 hover:border-primary transition-colors"
      >
        <span className="text-sm font-medium text-foreground">View system logs</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </Link>
    </SectionShell>
  );
}



function Field({
  label, value, onChange, onBlur, placeholder, type = "text",
}: { label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; placeholder?: string; type?: string }) {
  return (
    <div>
      <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        className="w-full px-3 py-2 rounded-md text-sm bg-background border border-border focus:outline-none focus:border-primary transition-colors"
      />
    </div>
  );
}

function BackfillSection() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    let totalProcessed = 0;
    let totalFailed = 0;
    let totalCandidates = 0;
    let lastError = "";
    try {
      for (let chunk = 0; chunk < 80; chunk++) {
        setResult(`Working… processed ${totalProcessed}, failed ${totalFailed} so far.`);
        const { data, error } = await supabase.functions.invoke("backfill-patient-analysis", {
          body: { max: 3, force: true },
        });
        if (error) throw error;
        const r = data as {
          processed?: number;
          failed?: number;
          total_remaining_before?: number;
          total_remaining_after?: number;
          done?: boolean;
          errors?: Array<{ id: string; error: string }>;
        };
        if (chunk === 0) totalCandidates = r.total_remaining_before ?? 0;
        totalProcessed += r.processed ?? 0;
        totalFailed += r.failed ?? 0;
        if (r.errors?.[0]?.error) lastError = r.errors[0].error;
        console.log("[backfill] chunk result", r);
        if (r.done || (r.processed ?? 0) + (r.failed ?? 0) === 0) break;
        await sleep(12000);
      }
      const skipped = Math.max(0, totalCandidates - totalProcessed - totalFailed);
      const tail = lastError ? ` Last error: ${lastError}` : "";
      setResult(
        `Done. Candidates: ${totalCandidates}. Processed: ${totalProcessed}. Failed: ${totalFailed}. Skipped: ${skipped}.${tail}`,
      );
      toast.success("Backfill complete");
    } catch (e) {
      const msg = (e as Error).message;
      setResult(`Failed after processing ${totalProcessed}: ${msg}`);
      toast.error(msg);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="bg-card border border-border rounded-2xl p-6 md:p-8 mt-8">
      <div className="flex items-center gap-3 mb-3">
        <FileText className="w-5 h-5 text-primary" />
        <div>
          <h2 className="text-lg font-bold text-foreground">Patient Call Analysis Backfill</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Re-runs the two-pass Claude analysis on every existing patient call transcript.
          </p>
        </div>
      </div>
      <button
        onClick={() => void run()}
        disabled={running}
        className="px-4 py-2 rounded-md text-sm font-bold disabled:opacity-50"
        style={{ background: "#f4522d", color: "#fff" }}
      >
        {running ? "Running…" : "Backfill patient call analysis"}
      </button>
      {result && (
        <div className="mt-3 text-sm text-muted-foreground">{result}</div>
      )}
    </section>
  );
}
