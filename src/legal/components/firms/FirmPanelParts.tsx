// Portal-owned. Pieces of the firm panel: the meeting box, the one "needs you"
// line, and the after-call outcome.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CalendarDays, CalendarPlus, ExternalLink, PhoneCall, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { addNote, type FirmApplication, type FirmNote } from "@/legal/lib/firm-applications";
import type { FirmCall } from "@/legal/lib/firm-calling";
import { isFirmWhatsApp, type FirmMessage } from "@/legal/lib/firm-conversations";
import { dealMeeting, dealTime } from "@/legal/lib/firm-deal";
import { fetchDealTasks, fetchDealTeam, saveDealNote, saveDealTask } from "@/legal/lib/firm-deal-store";
import { listFirmMeetings } from "@/legal/lib/firm-meetings.functions";
import {
  CALL_OUTCOMES,
  DUE_PRESETS,
  ago,
  forwardStage,
  friendlyDue,
  isOpenStage,
  overdueLabel,
  presetDue,
  waitingLabel,
  waitingOnUs,
  type CallOutcome,
  type DuePreset,
} from "@/legal/lib/firm-today";
import { crmInstant, SYDNEY, wallTime } from "@/legal/lib/firm-deal";
import {
  BookMeetingDialog,
  FirmGoogleMeeting,
  OutcomeButtons,
  useMeetingSetup,
  type MeetingWithReminders,
} from "./FirmGoogleMeeting";

export function useFirmMeetings(applicationId: string) {
  const list = useServerFn(listFirmMeetings);
  const query = useQuery({
    queryKey: ["firm-meetings", applicationId],
    queryFn: () => list({ data: { applicationId } }),
    refetchInterval: 60_000,
  });
  return useMemo(() => {
    const rows = query.data ?? [];
    const next =
      rows
        .filter((m) => m.status === "scheduled" && Date.parse(m.ends_at) > Date.now())
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null;
    const last =
      rows
        .filter((m) => m.status !== "cancelled" && Date.parse(m.starts_at) <= Date.now() && m.id !== next?.id)
        .sort((a, b) => b.starts_at.localeCompare(a.starts_at))[0] ?? null;
    return { next, last, loading: query.isLoading };
  }, [query.data, query.isLoading]);
}

/** Status-row box: the next meeting, the last one, or a Book button. */
export function MeetingBox({
  app,
  meetings,
  openBooking = false,
}: {
  app: FirmApplication;
  meetings: ReturnType<typeof useFirmMeetings>;
  /** Open the booking form straight away (from More → Book a meeting, or after a call). */
  openBooking?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [booking, setBooking] = useState(openBooking);
  const setup = useMeetingSetup();
  const { next, last } = meetings;
  const legacy = !next && !last ? dealMeeting(app) : null;
  let label = "Closer call";
  let value = "None booked";
  let sub: string | undefined;
  let tone = "";
  if (next) {
    label = "Next closer call";
    value = friendlyDue(next.starts_at);
    sub = next.confirmed_at ? "Confirmed" : next.needs_call ? "Not confirmed · call them" : "Waiting for YES";
    tone = next.needs_call ? "amber" : next.confirmed_at ? "green" : "";
  } else if (last) {
    label = "Last closer call";
    value = friendlyDue(last.starts_at);
    sub = last.outcome === "showed" ? "Showed up" : last.outcome === "no_show" ? "No-show" : "Did they show?";
    tone = last.outcome === "no_show" || !last.outcome ? "amber" : "";
  } else if (legacy) {
    const kind = legacy.source === "Calendly" ? "setter call" : "closer call";
    label = (Date.parse(legacy.at) > Date.now() ? "Next " : "Last ") + kind;
    value = dealTime(legacy.at, legacy.zone);
  }
  const empty = !next && !last && !legacy;
  return (
    <>
      <button type="button" className={"fd-cell " + tone} onClick={() => (empty ? setBooking(true) : setOpen(true))}>
        <small>
          <CalendarDays size={12} aria-hidden /> {label}
        </small>
        <strong>{empty ? <span className="fd-cell-add"><CalendarPlus size={14} /> Book closer call</span> : value}</strong>
        {sub && <span>{sub}</span>}
      </button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent className="legal-scope max-h-[90dvh] max-w-xl overflow-y-auto">
            <DialogTitle>Closer calls with {app.firm_name || app.first_name || "this firm"}</DialogTitle>
            <FirmGoogleMeeting app={app} />
          </DialogContent>
        </Dialog>
      )}
      {booking && (
        <BookMeetingDialog
          app={app}
          connected={!!setup.data?.connection}
          googleReady={setup.data?.googleReady ?? true}
          hostName={setup.data?.connection?.name ?? "Peter"}
          onClose={() => setBooking(false)}
        />
      )}
    </>
  );
}

type Need = {
  key: string;
  tone: "blue" | "amber" | "red" | "green" | "grey";
  text: string;
  quote?: string;
  action?: React.ReactNode;
};

/** The single most important thing about this firm right now, or nothing. */
export function NeedsYou({
  app,
  messages,
  calls,
  meetings,
  callsLoaded,
  onReply,
  onCall,
  onVideo,
  onNextStep,
  onTaskDone,
  onProposal,
  canCall,
}: {
  app: FirmApplication;
  messages: FirmMessage[];
  calls: FirmCall[];
  callsLoaded: boolean;
  meetings: ReturnType<typeof useFirmMeetings>;
  onReply: () => void;
  onCall: () => void;
  onVideo: () => void;
  onNextStep: () => void;
  onTaskDone: () => void;
  /** Opens the proposal (admins only); without it the banner still says what's needed. */
  onProposal?: () => void;
  canCall: boolean;
}) {
  const need = useMemo((): Need | null => {
    const waiting = waitingOnUs([
      ...messages
        .filter((m) => !(m.direction === "outbound" && ["failed", "undelivered", "rejected"].includes(m.status)))
        .map((m) => ({
          application_id: app.id,
          direction: m.direction,
          at: m.created_at,
          kind: isFirmWhatsApp(m) ? ("whatsapp" as const) : ("text" as const),
          preview: m.body,
          seen: !!m.reviewed_at,
        })),
      ...calls
        .filter((c) => !(c.direction !== "inbound" && ["failed", "canceled"].includes(c.status)))
        .map((c) => ({
          application_id: app.id,
          direction: c.direction === "inbound" ? ("inbound" as const) : ("outbound" as const),
          at: c.created_at,
          kind:
            c.direction !== "inbound"
              ? ("call" as const)
              : c.status === "voicemail"
                ? ("voicemail" as const)
                : ["missed", "no-answer", "declined", "busy"].includes(c.status)
                  ? ("missed" as const)
                  : ("call" as const),
          preview: c.status === "voicemail" ? "Voicemail" : "Call",
          seen: !!c.reviewed_at,
        })),
    ])[0];
    const who = app.first_name || "They";
    if (waiting)
      return {
        key: "reply",
        tone: "blue",
        text: `${who} ${waitingLabel(waiting).charAt(0).toLowerCase()}${waitingLabel(waiting).slice(1)} · ${ago(waiting.at)}`,
        quote: waiting.kind === "text" || waiting.kind === "whatsapp" ? waiting.preview : undefined,
        action:
          waiting.kind === "text" || waiting.kind === "whatsapp" ? (
            <button type="button" onClick={onReply}>Reply</button>
          ) : (
            <button type="button" onClick={onCall} disabled={!canCall}>Call back</button>
          ),
      };
    const next = meetings.next;
    if (next && Date.parse(next.starts_at) - Date.now() < 36 * 3_600_000)
      return {
        key: "meeting",
        tone: next.needs_call ? "amber" : "green",
        text: `Closer call ${friendlyDue(next.starts_at)} · ${next.confirmed_at ? "confirmed" : next.needs_call ? "not confirmed, give them a call" : "waiting for their YES"}`,
        action: next.meet_url ? (
          <a href={next.meet_url} target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Join
          </a>
        ) : undefined,
      };
    const last = meetings.last;
    if (!next && last && !last.outcome && Date.now() - Date.parse(last.starts_at) < 14 * 86_400_000 && isOpenStage(app.stage))
      return {
        key: "showed",
        tone: "amber",
        text: `Did ${app.first_name || "they"} show up on ${friendlyDue(last.starts_at)}?`,
        action: <OutcomeButtons meeting={last as MeetingWithReminders} />,
      };
    if (app.crm_countersign)
      return {
        key: "countersign",
        tone: "amber",
        text: `${app.first_name || "They"} signed the contract · your turn to countersign`,
        action: onProposal ? <button type="button" onClick={onProposal}>Open contract</button> : undefined,
      };
    if (app.crm_money && app.crm_money !== "payment_processing")
      return {
        key: "money",
        tone: app.crm_money === "payment_failed" ? "red" : app.crm_money === "bank_connected" ? "green" : "amber",
        text:
          app.crm_money === "payment_failed"
            ? "Their payment failed · give them a call"
            : app.crm_money === "bank_connected"
              ? "GoCardless is set up · charge them in GoCardless when you're ready"
              : app.crm_money === "payment_link_opened"
              ? `${app.first_name || "They"} opened the payment link but didn't finish · worth a call`
              : app.crm_money === "payment_link_sent"
                ? "Payment link sent · reminders go out automatically on days 2, 4 and 7"
                : "Signed · collect money",
        action: onProposal ? <button type="button" onClick={onProposal}>Open contract</button> : undefined,
      };
    if (app.crm_video_next === "WhatsApp waiting for a check" || app.crm_video_next === "Ready for Peter’s approval")
      return {
        key: "video",
        tone: "amber",
        text:
          app.crm_video_next === "Ready for Peter’s approval"
            ? "Their automatic video is ready for approval"
            : "Their automatic video is waiting on you (pick their state)",
        action: <button type="button" onClick={onVideo}>Open</button>,
      };
    if (app.crm_task_due && isOpenStage(app.stage)) {
      const late = overdueLabel(app.crm_task_due);
      if (late)
        return {
          key: "overdue",
          tone: "red",
          text: `${app.crm_task_title || "Next step"} · ${late}`,
          action: (
            <>
              <button type="button" onClick={onTaskDone}>Done</button>
              <button type="button" className="ghost" onClick={onNextStep}>Change</button>
            </>
          ),
        };
    }
    if (app.stage === "new" && callsLoaded && !calls.length)
      return {
        key: "new",
        tone: "grey",
        text: `Not called yet · applied ${ago(app.created_at)}`,
        action: (
          <button type="button" onClick={onCall} disabled={!canCall}>
            <PhoneCall size={13} /> Call now
          </button>
        ),
      };
    return null;
  }, [app, messages, calls, callsLoaded, meetings, canCall, onReply, onCall, onVideo, onNextStep, onTaskDone, onProposal]);
  if (!need) return null;
  return (
    <div className={"fd-need " + need.tone} role="status">
      <div className="fd-need-text">
        <strong>{need.text}</strong>
        {need.quote && <q>{need.quote.length > 160 ? need.quote.slice(0, 157) + "…" : need.quote}</q>}
      </div>
      {need.action && <div className="fd-need-actions">{need.action}</div>}
    </div>
  );
}

/** Marks the firm's open next step(s) done. */
export async function completeOpenTasks(applicationId: string) {
  const tasks = await fetchDealTasks(applicationId);
  const now = new Date().toISOString();
  for (const t of tasks.filter((t) => !t.completed_at)) await saveDealTask({ ...t, completed_at: now }, t);
}

/** After a call: one choice moves the stage and sets the next step. */
export function CallOutcomePanel({
  app,
  userId,
  onMove,
  onBookMeeting,
  onClose,
}: {
  app: FirmApplication;
  userId: string;
  onMove: (stage: string) => void;
  onBookMeeting: () => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [preset, setPreset] = useState<DuePreset | "pick">("tomorrow");
  const [picked, setPicked] = useState(() => wallTime(new Date(Date.now() + 86_400_000).toISOString(), SYDNEY).slice(0, 11) + "09:30");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const team = useQuery({ queryKey: ["firm-deal-team"], queryFn: fetchDealTeam, enabled: !!app.crm_ready });
  const def = CALL_OUTCOMES.find((o) => o.key === outcome);
  const choose = (key: CallOutcome) => {
    const d = CALL_OUTCOMES.find((o) => o.key === key)!;
    setOutcome(key);
    setTitle(d.next ?? "");
    if (d.due) setPreset(d.due);
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!def) return;
      let due: string | null = null;
      if (def.next) due = preset === "pick" ? crmInstant(picked, SYDNEY) : presetDue(preset);
      const stage = outcome === "meeting" ? null : forwardStage(app.stage, def.stage);
      if (stage) onMove(stage);
      if (app.crm_ready) {
        await completeOpenTasks(app.id);
        if (def.next && due) {
          const mine = team.data?.find((t) => t.id === userId)?.id;
          await saveDealTask({
            id: crypto.randomUUID(),
            application_id: app.id,
            title: title.trim() || def.next,
            due_at: due,
            assignee_id: mine ?? app.crm_owner_id ?? null,
            completed_at: null,
          });
        }
      }
      await addNote(
        app.id,
        (outcome === "meeting" ? "Call: Opened closer booking form" : `Call: ${def.label}`) + (def.next && due ? ` · next: ${title.trim() || def.next}, ${friendlyDue(due)}` : ""),
        "system",
      ).catch(() => undefined);
      if (note.trim()) await saveDealNote(app, crypto.randomUUID(), note.trim(), false);
      await Promise.all(
        [["firm-applications"], ["firm-application-notes", app.id], ["firm-note-summaries"], ["firm-deal-tasks", app.id]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      );
    },
    onSuccess: () => {
      toast.success("Saved");
      const meeting = outcome === "meeting";
      onClose();
      if (meeting) onBookMeeting();
    },
    onError: (e: Error) => toast.error("Could not save", { description: e.message }),
  });
  return (
    <section className="fd-outcome" aria-label="How did the call go?">
      <header>
        <strong>How did the call go?</strong>
        <button type="button" aria-label="Skip" className="fd-icon" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="fd-chips" role="radiogroup" aria-label="Call outcome">
        {CALL_OUTCOMES.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={outcome === o.key} onClick={() => choose(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
      {def && (
        <div className="fd-outcome-next">
          {def.next ? (
            <>
              <label className="fd-inline">
                <span>Next step</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
              </label>
              <div className="fd-chips small" role="radiogroup" aria-label="When">
                {DUE_PRESETS.map((p) => (
                  <button key={p.key} type="button" role="radio" aria-checked={preset === p.key} onClick={() => setPreset(p.key)}>
                    {p.label}
                  </button>
                ))}
                <button type="button" role="radio" aria-checked={preset === "pick"} onClick={() => setPreset("pick")}>
                  Pick a time
                </button>
              </div>
              {preset === "pick" && (
                <input type="datetime-local" className="fd-input" value={picked} onChange={(e) => setPicked(e.target.value)} aria-label="Due (Sydney time)" />
              )}
              {preset !== "pick" && <p className="fd-hint">Due {friendlyDue(presetDue(preset))} (Sydney time)</p>}
            </>
          ) : (
            <p className="fd-hint">
              {outcome === "meeting"
                ? "Opens the booking form. Saving the meeting moves the firm to Closer call booked."
                : "Moves them to Lost and clears their next step."}
            </p>
          )}
          <input className="fd-input" placeholder="Add a quick note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          <div className="fd-outcome-actions">
            <button type="button" className="fd-primary" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
