import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import {
  Building2,
  Users,
  GraduationCap,
  Eye,
  Phone,
  MapPin,
  Mic2,
  Database,
  DollarSign,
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
import { FirmPartnerPicker } from "@/components/settings/FirmPartnerPicker";
import { CrmCallAlerts } from "@/components/business/CrmCallAlerts";
import "@/components/settings/workspace.css";
import { useLegalMayOpen } from "@/legal/runtime/legal-menu";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { listPracticeCallRecordings } from "@/lib/practice-recordings.functions";
import {
  listRepBookingsWithRecordings,
  type RepBookingRow,
} from "@/lib/rep-bookings.functions";
import { Mic, CalendarCheck, Play, Pause, ArrowUp } from "lucide-react";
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
import { PhoneNumbersSection } from "@/components/settings/PhoneNumbersSection";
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
  validateSearch: (
    s: Record<string, unknown>,
  ): { folder?: SettingsFolder; section?: "legal" } => ({
    folder: s.folder ? settingsFolder(s.folder) : undefined,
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
  notifications: Bell,
  routing: MapPin,
  prices: DollarSign,
  recordings: Mic2,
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
  const available = folders.filter(
    (f) =>
      ["general", "notifications", "recordings"].includes(f.id) ||
      (f.id === "prices" ? hair : admin),
  );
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
              {folder === "training" && admin && (
                <>
                  <TeamTraining hair={hair} legal={legal === true} />
                  {legalPanel}
                </>
              )}
              {folder === "partners" && (
                <>
                  {hair &&
                    byBusiness("Hair Transplants", <PartnerViewSection />)}
                  {legal && byBusiness("Legal", <FirmPartnerPicker />)}
                </>
              )}
              {folder === "phones" && admin && (
                <PhoneDirectory
                  hair={hair}
                  legal={legal === true}
                  hairControls={byBusiness(
                    "Hair Transplants",
                    <>
                      <PhoneNumbersSection />
                      <AutoLeadTextsSection />
                    </>,
                  )}
                  legalControls={legalPanel}
                />
              )}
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
              {folder === "routing" && (
                <>
                  {hair &&
                    byBusiness(
                      "Hair Transplants",
                      <>
                        <PriorityLocationSection />
                        <PausedLocationsSection />
                      </>,
                    )}
                  {legalPanel}
                </>
              )}
              {folder === "prices" &&
                hair &&
                byBusiness("Hair Transplants", <BookingPricesSection />)}
              {folder === "recordings" && (
                <>
                  {byBusiness(
                    "Hair Transplants",
                    <>
                      {hair && <RepBookingsSection />}
                      <PracticeRecordingsSection />
                    </>,
                  )}
                  {legalPanel}
                </>
              )}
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

function PracticeRecordingsSection() {
  type Rec = {
    id: string;
    conversation_id: string;
    duration_seconds: number | null;
    created_at: string;
    rep_name: string | null;
    audio_url: string | null;
  };
  const [recs, setRecs] = useState<Rec[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listPracticeCallRecordings();
      setRecs(res.recordings as Rec[]);
      setIsAdmin(res.isAdmin);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const fmtDuration = (s: number | null) => {
    if (!s && s !== 0) return "—";
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${String(sec).padStart(2, "0")}`;
  };
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });

  return (
    <SectionShell
      icon={<Mic className="w-5 h-5" />}
      title="Practice call recordings"
      subtitle={isAdmin ? "All reps' practice calls with Dave AI." : "Your practice calls with Dave AI."}
    >
      {loading ? (
        <div className="text-sm text-muted-foreground py-6 text-center">Loading…</div>
      ) : error ? (
        <div className="text-sm py-6 text-center border border-dashed border-destructive/40 rounded-lg text-destructive">
          {error}
        </div>
      ) : recs.length === 0 ? (
        <div className="text-sm text-muted-foreground py-6 text-center border border-dashed border-border rounded-lg">
          No practice call recordings yet. Run a practice call from the training module to save one here.
        </div>
      ) : (
        <div className="max-h-[400px] overflow-y-auto rounded-lg border border-border">
          <ul className="divide-y divide-border">
            {recs.map((r) => (
              <li key={r.id} className="px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">{fmtDate(r.created_at)}</div>
                  <div className="text-xs text-muted-foreground">
                    {isAdmin && r.rep_name ? `${r.rep_name} · ` : ""}
                    {fmtDuration(r.duration_seconds)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {r.audio_url ? (
                    <>
                      <audio controls src={r.audio_url} className="h-8" preload="none" />
                      <a
                        href={r.audio_url}
                        download={`practice-${r.conversation_id}.mp3`}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Download
                      </a>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">Audio unavailable</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SectionShell>
  );
}

function RepBookingsSection() {
  const [reps, setReps] = useState<Array<{ id: string; name: string }>>([]);
  const [repId, setRepId] = useState<string>("");
  const [bookings, setBookings] = useState<RepBookingRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [token, setToken] = useState<string>("");

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setToken(data.session?.access_token ?? "");
    });
  }, []);

  const supabaseBase = import.meta.env.VITE_SUPABASE_URL as string;
  const proxy = (url: string, download = false) =>
    `${supabaseBase}/functions/v1/twilio-recording?url=${encodeURIComponent(url)}${download ? "&download=1" : ""}${token ? `&token=${encodeURIComponent(token)}` : ""}`;


  const load = async (selected?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await listRepBookingsWithRecordings({ data: { repId: selected || undefined } });
      setReps(res.reps);
      setBookings(res.bookings);
      // Default to Aaron if no selection yet
      if (!selected && !repId) {
        const aaron = res.reps.find((r) => r.name.toLowerCase().startsWith("aaron"));
        if (aaron) {
          setRepId(aaron.id);
          const r2 = await listRepBookingsWithRecordings({ data: { repId: aaron.id } });
          setBookings(r2.bookings);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";
  const fmtDur = (s: number | null) => {
    if (!s && s !== 0) return "—";
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  };
  const fmtMoney = (n: number | null) =>
    n == null ? "" : `$${Number(n).toLocaleString()}`;

  return (
    <SectionShell
      icon={<CalendarCheck className="w-5 h-5" />}
      title="Rep bookings & call recordings"
      subtitle="Pick a rep to see every booking they made, with the call recordings attached."
    >
      <div className="flex items-center gap-3 mb-4">
        <label className="text-sm text-muted-foreground">Rep:</label>
        <select
          value={repId}
          onChange={(e) => { setRepId(e.target.value); void load(e.target.value); }}
          className="px-3 py-2 rounded-md border border-border bg-white text-sm"
        >
          <option value="">— Select rep —</option>
          {reps.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
        {loading && <span className="text-xs text-muted-foreground">Loading…</span>}
      </div>

      {error ? (
        <div className="text-sm py-6 text-center border border-dashed border-destructive/40 rounded-lg text-destructive">{error}</div>
      ) : !repId ? (
        <div className="text-sm text-muted-foreground py-6 text-center border border-dashed border-border rounded-lg">
          Select a rep to view their bookings.
        </div>
      ) : bookings.length === 0 ? (
        <div className="text-sm text-muted-foreground py-6 text-center border border-dashed border-border rounded-lg">
          No bookings found for this rep.
        </div>
      ) : (
        <div className="max-h-[480px] overflow-y-auto pr-1">
          <ul className="space-y-3">
            {bookings.map((b) => (
              <li key={b.appointment_id} className="rounded-lg border border-border p-4 bg-white">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                  <div>
                    <div className="text-sm font-semibold text-foreground">{b.patient_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtDate(b.appointment_date)}{b.appointment_time ? ` · ${b.appointment_time}` : ""}
                      {b.patient_phone ? ` · ${b.patient_phone}` : ""}
                      {b.deposit_amount ? ` · ${fmtMoney(b.deposit_amount)} deposit` : ""}
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground">Booked {fmtDate(b.booked_at)}</div>
                </div>

                {b.recordings.length === 0 ? (
                  <div className="text-xs text-muted-foreground italic">No call recordings linked to this lead.</div>
                ) : (
                  <ul className="divide-y divide-border border border-border rounded-md overflow-hidden">
                    {b.recordings.map((rec) => {
                      const url = proxy(rec.recording_url);
                      const isPlaying = playingUrl === url;
                      return (
                        <li key={rec.id} className="px-3 py-2 flex flex-wrap items-center gap-3">
                          <button
                            onClick={() => setPlayingUrl(isPlaying ? null : url)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                          >
                            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {isPlaying ? "Stop" : "Play"}
                          </button>
                          <span className="text-xs text-muted-foreground">
                            {rec.called_at ? new Date(rec.called_at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "—"}
                            {" · "}{fmtDur(rec.duration)}
                          </span>
                          <a
                            href={proxy(rec.recording_url, true)}
                            className="ml-auto text-xs font-semibold text-primary hover:underline"
                          >
                            Download
                          </a>
                          {isPlaying && (
                            <audio src={url} controls autoPlay className="w-full mt-2" onEnded={() => setPlayingUrl(null)} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </SectionShell>
  );
}



function SectionShell({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="bg-white"
      style={{ borderRadius: 14, border: "0.5px solid #e8e8e6", padding: 28 }}
    >
      <div className="flex items-center gap-3 mb-5">
        <div className="text-primary">{icon}</div>
        <div>
          <h2 className="text-lg font-bold text-foreground">{title}</h2>
          {subtitle && (
            <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
          )}
        </div>
      </div>
      {children}
    </section>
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

type ClinicPrice = {
  id: string;
  clinic_name: string;
  price_per_booking: number | null;
};

function BookingPricesSection() {
  const [clinics, setClinics] = useState<ClinicPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("partner_clinics")
      .select("id, clinic_name, price_per_booking")
      .order("clinic_name");
    setClinics((data ?? []) as ClinicPrice[]);
    setLoading(false);
  };
  useEffect(() => { void load(); }, []);

  const saveClinic = async (id: string) => {
    const raw = edits[id];
    const n = Number(raw);
    if (!n || n <= 0) { toast.error("Enter a valid price"); return; }
    setSavingId(id);
    const { error } = await supabase
      .from("partner_clinics")
      .update({ price_per_booking: n })
      .eq("id", id);
    setSavingId(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Saved");
    setClinics((cs) => cs.map((c) => c.id === id ? { ...c, price_per_booking: n } : c));
    setEdits((e) => { const next = { ...e }; delete next[id]; return next; });
  };

  return (
    <section className="bg-card border border-border rounded-2xl p-6 md:p-8 mt-8">
      <div className="flex items-center gap-3 mb-5">
        <DollarSign className="w-5 h-5 text-primary" />
        <div>
          <h2 className="text-lg font-bold text-foreground">Booking Prices</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Revenue per booking, per clinic. New partner clinics appear here automatically.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-6 text-center">Loading…</div>
      ) : clinics.length === 0 ? (
        <div className="text-sm text-muted-foreground py-6 text-center border border-dashed border-border rounded-lg">
          No partner clinics yet. Add one in Partner Clinics to set its price.
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr className="text-left">
                <th className="px-4 py-2.5 font-medium text-muted-foreground">Clinic</th>
                <th className="px-4 py-2.5 font-medium text-muted-foreground w-48">Price per booking</th>
                <th className="px-4 py-2.5 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {clinics.map((c) => {
                const editing = edits[c.id] !== undefined;
                const value = editing ? edits[c.id] : String(c.price_per_booking ?? "");
                return (
                  <tr key={c.id} className="border-t border-border">
                    <td className="px-4 py-2.5 font-medium text-foreground">{c.clinic_name}</td>
                    <td className="px-4 py-2">
                      <div className="relative max-w-[10rem]">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                        <input
                          type="number"
                          value={value}
                          onChange={(e) => setEdits((prev) => ({ ...prev, [c.id]: e.target.value }))}
                          className="w-full pl-7 pr-2 py-1.5 rounded-md text-sm bg-background border border-border focus:outline-none focus:border-primary"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {editing && (
                        <button
                          onClick={() => void saveClinic(c.id)}
                          disabled={savingId === c.id}
                          className="px-3 py-1.5 rounded-md text-xs font-bold disabled:opacity-50"
                          style={{ background: "#f4522d", color: "#fff" }}
                        >
                          {savingId === c.id ? "Saving…" : "Save"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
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


const LOCATION_OPTIONS = [
  "Sydney",
  "Melbourne",
  "Byron",
  "Perth",
  "Brisbane",
  "Adelaide",
  "Gold Coast",
] as const;

function PausedLocationsSection() {
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "paused_lead_locations")
        .maybeSingle();
      const raw = (data?.value ?? []) as unknown;
      const arr = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
      setSelected(arr.map((s) => s.toLowerCase()));
      setLoading(false);
    })();
  }, []);

  const toggle = (loc: string) => {
    const key = loc.toLowerCase();
    setSelected((prev) => prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]);
  };

  const save = async () => {
    setSaving(true);
    const { error } = await supabase
      .from("app_settings")
      .upsert({ key: "paused_lead_locations", value: selected }, { onConflict: "key" });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(selected.length === 0 ? "All locations active" : `Paused: ${selected.join(", ")}`);
  };

  return (
    <section className="bg-card border border-border rounded-2xl p-6 md:p-8 mt-8">
      <div className="flex items-center gap-3 mb-5">
        <Pause className="w-5 h-5 text-primary" />
        <div>
          <h2 className="text-lg font-bold text-foreground">Paused lead locations</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Hide leads from these cities in the Sales Call queue while a clinic is on a break. Untick to resume.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-6 text-center">Loading…</div>
      ) : (
        <div className="space-y-3">
          {LOCATION_OPTIONS.map((loc) => {
            const key = loc.toLowerCase();
            const on = selected.includes(key);
            return (
              <label key={loc} className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(loc)}
                  className="w-4 h-4"
                />
                <span className="text-sm font-medium text-foreground">
                  Pause {loc} leads
                </span>
                {on && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                    Hidden from Sales Call
                  </span>
                )}
              </label>
            );
          })}
          <div className="pt-2">
            <button
              onClick={() => void save()}
              disabled={saving}
              className="px-4 py-2 rounded-md text-sm font-bold disabled:opacity-50"
              style={{ background: "#f4522d", color: "#fff" }}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// Picks a single city whose leads float to the top of every column in the
// Sales Call sheet and to the front of the call-session queue. Nothing is
// hidden — other cities simply sit underneath. Stored in app_settings key
// "priority_lead_location" as a lowercase string ("" = no priority).
function PriorityLocationSection() {
  const [value, setValue] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "priority_lead_location")
        .maybeSingle();
      const raw = data?.value as unknown;
      setValue(typeof raw === "string" ? raw.toLowerCase() : "");
      setLoading(false);
    })();
  }, []);

  const save = async (next: string) => {
    setSaving(true);
    setValue(next);
    const { error } = await supabase
      .from("app_settings")
      .upsert({ key: "priority_lead_location", value: next }, { onConflict: "key" });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(next ? `Priority city: ${next}` : "No priority city — normal order");
  };

  return (
    <section className="bg-card border border-border rounded-2xl p-6 md:p-8 mt-8">
      <div className="flex items-center gap-3 mb-5">
        <ArrowUp className="w-5 h-5 text-primary" />
        <div>
          <h2 className="text-lg font-bold text-foreground">Priority lead city</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Leads from this city sort to the top of every column in the Sales Call sheet and go
            first in the call session queue. Other cities stay visible underneath.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-6 text-center">Loading…</div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void save("")}
            disabled={saving}
            className="px-3 py-2 rounded-md text-sm font-semibold border disabled:opacity-50"
            style={value === "" ? { background: "#111", color: "#fff", borderColor: "#111" } : undefined}
          >
            No priority
          </button>
          {LOCATION_OPTIONS.map((loc) => {
            const key = loc.toLowerCase();
            const on = value === key;
            return (
              <button
                key={loc}
                onClick={() => void save(key)}
                disabled={saving}
                className="px-3 py-2 rounded-md text-sm font-semibold border disabled:opacity-50"
                style={on ? { background: "#f4522d", color: "#fff", borderColor: "#f4522d" } : undefined}
              >
                {loc} first
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
