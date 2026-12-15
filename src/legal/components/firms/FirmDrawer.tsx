// Portal-owned since Dec 2026 (originally ported from the Legal app).
// The firm panel, top to bottom: who they are + Call/Text/Note, a three-box
// status row (stage · next step · meeting), the one thing that needs you, then
// Activity (one timeline) · Call guide · Details. Same width on every tab.
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  Globe,
  Mail,
  MessageSquare,
  MoreHorizontal,
  Phone,
  StickyNote,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/legal/components/ui/dropdown-menu";
import {
  STAGES,
  type FirmApplication,
  type FirmNote,
  type StageValue,
  displayName,
  formatDateTime,
  personName,
  fetchFirmDuplicateHistory,
} from "@/legal/lib/firm-applications";
import { getFirmCallWorkspace } from "@/legal/lib/firm-calling.functions";
import { usePhoneViewport } from "@/hooks/use-phone-viewport";
import type { DiallerState } from "@/legal/hooks/use-dialler";
import type { FirmDuplicateMatch } from "@/legal/lib/firm-duplicates";
import { ago, friendlyDue, isOpenStage, overdueLabel, websiteFromEmail } from "@/legal/lib/firm-today";
import { FirmContactEditor } from "./FirmContactEditor";
import { FirmWhatsApp } from "./FirmWhatsApp";
import { FirmFinalVideo } from "./FirmFinalVideo";
import { FirmVideoReview } from "./FirmVideoReview";
import { FirmPersonalVideo } from "./FirmPersonalVideo";
import { FirmWalkthroughActivity } from "./FirmWalkthroughActivity";
import { SendVideoChooser } from "./FirmVideoPicker";
import { FirmConversation, useFirmConversationHistory } from "./FirmConversation";
import { FirmCallSheet } from "./FirmCallSheet";
import { FirmCallControls } from "./FirmCallControls";
import { StageDot } from "./firm-ui";
import { FirmCalendlyBooking } from "./FirmCalendlyBooking";
import { FirmSetterTexts } from "./FirmSetterTexts";
import { FirmGoogleMeeting } from "./FirmGoogleMeeting";
import { FirmDuplicateNotice } from "./FirmDuplicateNotice";
import { FirmPortalSetupButton } from "./FirmPortalSetupButton";
import { DealEditor } from "./FirmDealOverview";
import { FirmOfferPanel } from "../firm-offers/FirmOfferPanel";
import { FirmProposalStatus } from "../firm-offers/FirmProposalStatus";
import { CallOutcomePanel, MeetingBox, NeedsYou, completeOpenTasks, useFirmMeetings } from "./FirmPanelParts";
import "./firm-crm.css";
import "./firm-drawer.css";

type Tab = "activity" | "guide" | "details";

export function FirmDrawer({
  app,
  notes,
  notesLoading,
  notesError,
  onRetryNotes,
  initialPanel = "overview",
  reviewVersion,
  onClose,
  onMove,
  userId,
  canManageOffers = false,
  canSetUpPortal = false,
  repName,
  dialler,
  callBusy,
  activeName,
  onCall,
  onDirtyChange,
  duplicates = [],
  onOpenApplication,
  askOutcome = false,
  onOutcomeDone,
}: {
  app: FirmApplication;
  notes: FirmNote[];
  notesLoading: boolean;
  notesError?: string;
  onRetryNotes: () => void;
  reviewVersion?: string;
  initialPanel?: "overview" | "messages" | "videos";
  onClose: () => void;
  onMove: (stage: StageValue) => void;
  userId: string;
  canManageOffers?: boolean;
  canSetUpPortal?: boolean;
  repName: string;
  dialler: DiallerState;
  callBusy: boolean;
  activeName: string | null;
  onCall: () => void;
  onDirtyChange: (dirty: boolean) => void;
  duplicates?: FirmDuplicateMatch[];
  onOpenApplication?: (id: string) => void;
  /** Show "How did the call go?" (a call with this firm just ended). */
  askOutcome?: boolean;
  onOutcomeDone?: () => void;
}) {
  const drawer = useRef<HTMLElement>(null);
  usePhoneViewport(drawer);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("activity");
  const [videoOpen, setVideoOpen] = useState(initialPanel === "videos");
  const [videoMode, setVideoMode] = useState<"personal" | "library">("personal");
  const [offerOpen, setOfferOpen] = useState(false);
  const [editor, setEditor] = useState<"tasks" | "owner" | null>(null);
  const [compose, setCompose] = useState<{ mode: "text" | "note"; n: number }>({ mode: "text", n: 0 });
  const [textVideoSignal, setTextVideoSignal] = useState(0);
  const [booking, setBooking] = useState(0);
  const conversation = useFirmConversationHistory(app.id);
  const meetings = useFirmMeetings(app.id);

  const [contactEditors, setContactEditors] = useState<Record<string, boolean>>({});
  const [syncingContacts, setSyncingContacts] = useState<Record<string, boolean>>({});
  const setContactSyncing = useCallback(
    (key: string, syncing: boolean) => setSyncingContacts((c) => ({ ...c, [key]: syncing })),
    [],
  );
  const setContactEditing = useCallback(
    (key: string, editing: boolean) => setContactEditors((c) => ({ ...c, [key]: editing })),
    [],
  );
  const [messageDirty, setMessageDirty] = useState(false);
  const [sheetDirty, setSheetDirty] = useState(false);
  const contactDirty = Object.values(contactEditors).some(Boolean);
  useEffect(() => {
    onDirtyChange(contactDirty || sheetDirty || messageDirty);
  }, [contactDirty, sheetDirty, messageDirty, onDirtyChange]);

  const duplicateIds = duplicates.map(({ application }) => application.id).sort();
  const duplicateHistory = useQuery({
    queryKey: ["firm-duplicate-history", duplicateIds, true],
    queryFn: () => fetchFirmDuplicateHistory(duplicateIds),
    enabled: duplicateIds.length > 0,
    refetchInterval: 15_000,
  });
  const getWorkspace = useServerFn(getFirmCallWorkspace);
  const workspace = useQuery({
    queryKey: ["firm-call-workspace", app.id],
    queryFn: () => getWorkspace({ data: { applicationId: app.id } }),
    refetchInterval: 5000,
  });
  const completedCalls = workspace.data?.calls.filter((call) => call.analysis_status === "complete").length;
  useEffect(() => {
    // A background call summary arrived: refresh the activity.
    void queryClient.invalidateQueries({ queryKey: ["firm-application-notes", app.id] });
    void queryClient.invalidateQueries({ queryKey: ["firm-note-summaries"] });
  }, [completedCalls, app.id, queryClient]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !(event.target instanceof Element && event.target.closest('[role="dialog"],[role="menu"]'))
      )
        onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  const taskDone = useMutation({
    mutationFn: () => completeOpenTasks(app.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["firm-applications"] });
      void queryClient.invalidateQueries({ queryKey: ["firm-deal-tasks", app.id] });
      toast.success("Marked done", { description: "Set the next step so they don't slip.", action: { label: "Set next step", onClick: () => setEditor("tasks") } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [reviewOpen, setReviewOpen] = useState(Boolean(reviewVersion));
  const callActive = callBusy || dialler.status !== "idle";
  const canCall =
    !!app.phone && !workspace.error && !workspace.isLoading && (!duplicates.length || duplicateHistory.isSuccess);
  const write = (mode: "text" | "note") => {
    setTab("activity");
    setCompose((c) => ({ mode, n: c.n + 1 }));
  };

  if (reviewOpen && reviewVersion) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="max-h-[96dvh] w-[min(100%,52rem)] max-w-none overflow-y-auto p-4 sm:p-6">
          <DialogTitle className="pr-10 text-2xl">Video for {personName(app) || displayName(app)}</DialogTitle>
          <DialogDescription>Listen for the applicant’s name in the opening.</DialogDescription>
          <FirmFinalVideo id={app.id} expectedName={app.first_name ?? ""} next={app.crm_video_next ?? ""} linked={reviewVersion} />
          <button className="justify-self-start py-2 text-sm underline" onClick={() => setReviewOpen(false)}>View applicant’s deal</button>
        </DialogContent>
      </Dialog>
    );
  }

  const website = websiteFromEmail(app.email);
  const late = app.crm_task_due ? overdueLabel(app.crm_task_due) : null;
  const person = personName(app);

  return (
    <>
      <button type="button" aria-label="Close firm details" onClick={onClose} className="crm-backdrop" />
      <aside ref={drawer} aria-label={`${displayName(app)} details`} className="firm-crm fd">
        {videoOpen ? (
          <div className="fd-sub">
            <header className="fd-sub-head">
              <button type="button" onClick={() => setVideoOpen(false)}>
                <ArrowLeft size={16} /> Back
              </button>
              <strong>Send {app.first_name || "them"} a video</strong>
            </header>
            <div className="fd-sub-body">
              <FirmPersonalVideo key={app.id} app={app.id} contact={app.first_name || ""} phone={app.phone} mode={videoMode} onMode={setVideoMode} />
              <FirmWhatsApp app={app.id} />
              <details className="m-4 rounded-lg border">
                <summary className="cursor-pointer p-3 font-semibold">Automatic follow-up and video history</summary>
                <FirmFinalVideo id={app.id} expectedName={app.first_name ?? ""} next={app.crm_video_next ?? ""} />
                <FirmVideoReview id={app.id} admin={canManageOffers} />
              </details>
            </div>
          </div>
        ) : (
          <>
            <header className="fd-head">
              <div className="fd-title">
                <FirmContactEditor
                  app={app}
                  userId={userId}
                  label="Firm name"
                  fields={[{ key: "firm_name", label: "Firm name" }]}
                  onEditingChange={setContactEditing}
                  onSyncingChange={setContactSyncing}
                >
                  <h2>{displayName(app)}</h2>
                </FirmContactEditor>
                <button type="button" onClick={onClose} aria-label="Close firm details" className="fd-icon">
                  <X size={19} />
                </button>
              </div>
              <div className="fd-sub-line">
                <FirmContactEditor
                  app={app}
                  userId={userId}
                  label="Contact name"
                  fields={[
                    { key: "first_name", label: "First name" },
                    { key: "last_name", label: "Last name" },
                  ]}
                  onEditingChange={setContactEditing}
                  onSyncingChange={setContactSyncing}
                >
                  {person === "—" ? "Add contact name" : person}
                </FirmContactEditor>
                {app.city && <span>· {app.city}</span>}
                <span>· applied {ago(app.created_at)}</span>
              </div>
              <div className="fd-contacts">
                <FirmContactEditor
                  app={app}
                  userId={userId}
                  label="Phone number"
                  fields={[{ key: "phone", label: "Phone number", type: "tel" }]}
                  onEditingChange={setContactEditing}
                  onSyncingChange={setContactSyncing}
                >
                  <Phone size={13} />
                  {app.phone || "Add phone"}
                </FirmContactEditor>
                <FirmContactEditor
                  app={app}
                  userId={userId}
                  label="Email"
                  fields={[{ key: "email", label: "Email", type: "email" }]}
                  onEditingChange={setContactEditing}
                  onSyncingChange={setContactSyncing}
                >
                  <Mail size={13} />
                  {app.email ? (
                    <a href={`mailto:${app.email}`}>
                      <span>{app.email}</span>
                    </a>
                  ) : (
                    "Add email"
                  )}
                </FirmContactEditor>
                {website && (
                  <a className="fd-web" href={`https://${website}`} target="_blank" rel="noreferrer">
                    <Globe size={13} /> {website} <ArrowUpRight size={12} />
                  </a>
                )}
              </div>
              <div className="fd-actions">
                <button type="button" className="fd-primary" disabled={!canCall || callActive} onClick={onCall}>
                  <Phone size={15} /> {callActive ? "On a call" : "Call"}
                </button>
                <button type="button" onClick={() => write("text")}>
                  <MessageSquare size={15} /> Text
                </button>
                <button type="button" onClick={() => write("note")}>
                  <StickyNote size={15} /> Note
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger className="fd-more" aria-label="More actions">
                    <MoreHorizontal size={16} /> More <ChevronDown size={13} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="legal-scope min-w-52">
                    <DropdownMenuItem onSelect={() => setBooking((n) => n + 1)}>Book closer call</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { setVideoMode("personal"); setVideoOpen(true); }}>Send a video</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { write("text"); setTextVideoSignal((n) => n + 1); }}>Text a video link</DropdownMenuItem>
                    {canManageOffers && <DropdownMenuItem onSelect={() => setOfferOpen(true)}>Proposal</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    {app.crm_ready && <DropdownMenuItem onSelect={() => setEditor("owner")}>{app.crm_owner_name ? "Change owner" : "Assign an owner"}</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => setTab("details")}>All details</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </header>

            <div className="fd-status">
              <label className="fd-cell">
                <small>
                  <StageDot stage={app.stage} /> Stage
                </small>
                <select aria-label="Pipeline stage" value={app.stage} onChange={(e) => onMove(e.target.value as StageValue)}>
                  {STAGES.map((stage) => (
                    <option key={stage.value} value={stage.value}>
                      {stage.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={"fd-cell " + (late ? "red" : !app.crm_task_due && isOpenStage(app.stage) ? "muted" : "")}
                onClick={() => setEditor("tasks")}
                disabled={!app.crm_ready}
              >
                <small>Next step</small>
                <strong>{app.crm_task_title || (isOpenStage(app.stage) ? "Set a next step" : "None")}</strong>
                {app.crm_task_due && <span>{late && late !== "overdue" ? late : friendlyDue(app.crm_task_due)}</span>}
              </button>
              <MeetingBox key={booking} app={app} meetings={meetings} openBooking={booking > 0} />
            </div>

            <NeedsYou
              app={app}
              messages={conversation.messages}
              calls={workspace.data?.calls ?? []}
              callsLoaded={workspace.isSuccess}
              meetings={meetings}
              canCall={canCall && !callActive}
              onReply={() => write("text")}
              onCall={onCall}
              onVideo={() => { setVideoMode("library"); setVideoOpen(true); }}
              onNextStep={() => setEditor("tasks")}
              onTaskDone={() => taskDone.mutate()}
              onProposal={canManageOffers ? () => setOfferOpen(true) : undefined}
            />
            <FirmDuplicateNotice
              matches={duplicates}
              history={duplicateHistory.data}
              loading={duplicateHistory.isLoading}
              error={duplicateHistory.isError}
              onRetry={() => void duplicateHistory.refetch()}
              onOpen={(id) => onOpenApplication?.(id)}
            />

            <nav className="fd-tabs" role="tablist" aria-label="Firm workspace">
              {(
                [
                  ["activity", "Activity"],
                  ["guide", "Call guide"],
                  ["details", "Details"],
                ] as const
              ).map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
                  {label}
                </button>
              ))}
            </nav>

            <div className="fd-body">
              <div className="fd-pane fd-activity-pane" hidden={tab !== "activity"}>
                <FirmConversation
                  app={app}
                  userId={userId}
                  history={conversation}
                  calls={workspace.data?.calls ?? []}
                  callsError={workspace.error?.message}
                  onDirtyChange={setMessageDirty}
                  openVideoPicker={textVideoSignal}
                  notes={notes}
                  noteApp={app}
                  compose={compose}
                  bare
                />
                {notesError && (
                  <p role="alert" className="fd-hint px-5">
                    Could not load notes. <button className="underline" onClick={onRetryNotes}>Retry</button>
                  </p>
                )}
                {notesLoading && <p className="fd-hint px-5">Loading notes…</p>}
              </div>
              <div className="fd-pane fd-guide-pane" hidden={tab !== "guide"}>
                {workspace.isLoading || (!workspace.isFetchedAfterMount && !workspace.error) ? (
                  <p className="p-5 text-sm text-muted-foreground">Loading call guide…</p>
                ) : workspace.error && !workspace.data ? (
                  <div className="p-5 text-sm text-destructive">
                    <p>Could not load the call guide. {workspace.error.message}</p>
                    <button className="mt-2 underline" onClick={() => void workspace.refetch()}>Retry</button>
                  </div>
                ) : (
                  workspace.data && (
                    <FirmCallSheet
                      applicationId={app.id}
                      userId={userId}
                      contactName={app.first_name || ""}
                      repName={repName}
                      initialAnswers={workspace.data.answers}
                      onSavingChange={setSheetDirty}
                    />
                  )
                )}
              </div>
              {tab === "details" && (
                <div className="fd-pane fd-details">
                  {canManageOffers && (
                    <section>
                      <h3>Proposal</h3>
                      <FirmProposalStatus applicationId={app.id} onOpen={() => setOfferOpen(true)} />
                    </section>
                  )}
                  <section>
                    <h3>Closer calls</h3>
                    <FirmCalendlyBooking app={app} />
                    <FirmSetterTexts applicationId={app.id} />
                    <FirmGoogleMeeting app={app} />
                  </section>
                  <section>
                    <h3>Videos</h3>
                    <div className="px-1">
                      <SendVideoChooser
                        firstName={app.first_name}
                        onText={() => { write("text"); setTextVideoSignal((n) => n + 1); }}
                        onWhatsApp={() => { setVideoMode("library"); setVideoOpen(true); }}
                        onPersonal={() => { setVideoMode("personal"); setVideoOpen(true); }}
                      />
                    </div>
                    <FirmWalkthroughActivity key={app.id} app={app.id} />
                  </section>
                  <section>
                    <h3>Deal</h3>
                    <dl className="fd-facts">
                      <div>
                        <dt>Owner</dt>
                        <dd>
                          {app.crm_owner_name || "Nobody yet"}{" "}
                          {app.crm_ready && (
                            <button type="button" className="fd-link" onClick={() => setEditor("owner")}>
                              Change
                            </button>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Next step</dt>
                        <dd>
                          {app.crm_task_title ? `${app.crm_task_title} · ${friendlyDue(app.crm_task_due!)}` : "None"}{" "}
                          {app.crm_ready && (
                            <button type="button" className="fd-link" onClick={() => setEditor("tasks")}>
                              All tasks
                            </button>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </section>
                  <section>
                    <h3>Where they came from</h3>
                    <dl className="fd-facts">
                      {[
                        ["Applied", formatDateTime(app.created_at)],
                        ["Campaign", app.campaign_name],
                        ["Ad set", app.adset_name],
                        ["Ad", app.ad_name],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value || "—"}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                  {canSetUpPortal && (
                    <section>
                      <h3>Firm portal</h3>
                      <FirmPortalSetupButton applicationId={app.id} contactSaving={Object.values(syncingContacts).some(Boolean)} />
                    </section>
                  )}
                </div>
              )}
            </div>

            {askOutcome && !callActive ? (
              <CallOutcomePanel
                app={app}
                userId={userId}
                onMove={(stage) => onMove(stage as StageValue)}
                onBookMeeting={() => setBooking((n) => n + 1)}
                onClose={() => onOutcomeDone?.()}
              />
            ) : (
              callActive && <FirmCallControls dialler={dialler} busy={callBusy} activeName={activeName} canCall={canCall} onCall={onCall} />
            )}
          </>
        )}
      </aside>
      {editor && (
        <DealEditor key={editor} panel={editor} app={app} notes={notes} editable onClose={() => setEditor(null)} />
      )}
      {canManageOffers && offerOpen && <FirmOfferPanel app={app} onClose={() => setOfferOpen(false)} />}
    </>
  );
}

export function StageLegendDot({ stage }: { stage: string }) {
  return <StageDot stage={stage} />;
}
