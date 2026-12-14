// Portal-owned (not from the Legal app). The firm's Google Meet: book one
// (creates the Google Calendar invite with a Meet link), see the reminder texts,
// move or cancel it.
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus, Check, ChevronDown, ChevronUp, Copy, ExternalLink, Pause, Phone, Play, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/legal/components/ui/dialog";
import type { FirmApplication } from "@/legal/lib/firm-applications";
import { CRM_ZONES, SYDNEY, crmInstant, dealTime, wallTime } from "@/legal/lib/firm-deal";
import { MEETING_LENGTHS, REMINDER_LABELS, defaultMeetingTitle, type FirmCallType } from "@/legal/lib/firm-meetings";
import {
  bookFirmMeeting,
  cancelFirmMeeting,
  getMeetingSetup,
  listFirmMeetings,
  rescheduleFirmMeeting,
  startGoogleConnect,
  setFirmMeetingOutcome,
  updateFirmMeeting,
} from "@/legal/lib/firm-meetings.functions";

type Meetings = Awaited<ReturnType<typeof listFirmMeetings>>;
export type MeetingWithReminders = Meetings[number];

const field =
  "w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function useMeetingSetup() {
  const fn = useServerFn(getMeetingSetup);
  return useQuery({ queryKey: ["firm-meeting-setup"], queryFn: () => fn(), staleTime: 60_000 });
}

export function useConnectGoogle() {
  const fn = useServerFn(startGoogleConnect);
  return useMutation({
    mutationFn: () => fn({ data: { returnTo: window.location.pathname + window.location.search } }),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (e: Error) => toast.error(e.message),
  });
}

// compact: one line (time + Join) so the Messages tab keeps room for the texts.
export function FirmGoogleMeeting({ app, compact = false }: { app: FirmApplication; compact?: boolean }) {
  const list = useServerFn(listFirmMeetings);
  const meetings = useQuery({
    queryKey: ["firm-meetings", app.id],
    queryFn: () => list({ data: { applicationId: app.id } }),
    refetchInterval: 60_000,
  });
  const setup = useMeetingSetup();
  const [booking, setBooking] = useState(false);
  const [moving, setMoving] = useState<MeetingWithReminders | null>(null);
  const [expanded, setExpanded] = useState(false);
  const collapsed = compact && !expanded;
  const next = useMemo(
    () =>
      (meetings.data ?? [])
        .filter((m) => m.status === "scheduled" && Date.parse(m.ends_at) > Date.now())
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null,
    [meetings.data],
  );
  const past = (meetings.data ?? [])
    .filter((m) => m.status !== "cancelled" && Date.parse(m.starts_at) <= Date.now() && m.id !== next?.id)
    .slice(0, 6);
  return (
    <div className={`${collapsed ? "my-1 px-3 py-2" : "my-2 p-3"} rounded-lg border border-border bg-card text-sm`}>
      <div className="flex items-center gap-2">
        {next?.call_type === "phone" ? (
          <Phone className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        ) : (
          <Video className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        )}
        <strong className="shrink-0 font-semibold">{next?.call_type === "phone" ? "Phone call" : next ? "Google Meet" : "Meeting"}</strong>
        {collapsed && next && (
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {dealTime(next.starts_at, next.zone)}
          </span>
        )}
        {collapsed && next?.meet_url && (
          <a
            href={next.meet_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-semibold text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Join
          </a>
        )}
        {compact && (next || past.length > 0) && (
          <button
            type="button"
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-xs"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {expanded ? "Less" : "Meeting details"}
          </button>
        )}
        {!next && (
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground"
            onClick={() => setBooking(true)}
          >
            <CalendarPlus className="h-3.5 w-3.5" /> Book a call
          </button>
        )}
      </div>
      {meetings.isLoading && <p className="mt-2 text-xs text-muted-foreground">Loading…</p>}
      {meetings.error && <p className="mt-2 text-xs text-destructive">{(meetings.error as Error).message}</p>}
      {collapsed ? null : next ? (
        <MeetingDetails meeting={next} app={app} onMove={() => setMoving(next)} />
      ) : (
        !meetings.isLoading && (
          <p className="mt-1 text-xs text-muted-foreground">
            No call booked. Book a Google Meet or a phone call: either way they get a calendar invite, a confirmation email and reminder texts.
          </p>
        )
      )}
      {!collapsed && <PastMeetings meetings={past} />}
      {booking && (
        <BookMeetingDialog
          app={app}
          connected={!!setup.data?.connection}
          googleReady={setup.data?.googleReady ?? true}
          hostName={setup.data?.connection?.name ?? "Peter"}
          onClose={() => setBooking(false)}
        />
      )}
      {moving && <MoveMeetingDialog meeting={moving} onClose={() => setMoving(null)} />}
    </div>
  );
}

export function ReminderTimeline({ meeting }: { meeting: MeetingWithReminders }) {
  if (!meeting.application_id)
    return <p className="mt-2 text-xs text-amber-600">Link this meeting to a firm so the reminder texts can go out.</p>;
  if (!meeting.reminders.length)
    return <p className="mt-2 text-xs text-muted-foreground">No reminder texts planned (booked too close to the start).</p>;
  return (
    <ol className="mt-2 space-y-1">
      {meeting.reminders.map((r) => (
        <li key={r.id} className="flex items-center gap-2 text-xs">
          <span
            className={
              r.state === "sent"
                ? "h-2 w-2 rounded-full bg-emerald-500"
                : r.state === "pending" || r.state === "sending"
                  ? "h-2 w-2 rounded-full border border-muted-foreground"
                  : r.state === "failed"
                    ? "h-2 w-2 rounded-full bg-destructive"
                    : "h-2 w-2 rounded-full bg-muted-foreground/40"
            }
          />
          <span className="w-36 shrink-0">{REMINDER_LABELS[r.kind]}</span>
          <span className="text-muted-foreground" title={r.body ?? undefined}>
            {r.state === "sent"
              ? `Sent ${dealTime(r.sent_at ?? r.due_at, meeting.zone)}`
              : r.state === "pending" || r.state === "sending"
                ? (meeting.reminders_paused ? "Paused · " : "") + dealTime(r.due_at, meeting.zone)
                : `${r.state === "failed" ? "Failed" : "Not sent"}${r.error ? ` — ${r.error}` : ""}`}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** "Showed up" / "No-show" once a meeting has started; shows the answer after. */
export function OutcomeButtons({ meeting }: { meeting: MeetingWithReminders }) {
  const client = useQueryClient();
  const save = useServerFn(setFirmMeetingOutcome);
  const mark = useMutation({
    mutationFn: (outcome: "showed" | "no_show" | null) => save({ data: { meetingId: meeting.id, outcome } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["firm-meetings"] });
      void client.invalidateQueries({ queryKey: ["firm-meetings-upcoming"] });
      void client.invalidateQueries({ queryKey: ["firm-applications"] });
      window.dispatchEvent(new Event("firm-meeting-outcome"));
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (meeting.status === "cancelled" || Date.parse(meeting.starts_at) > Date.now() + 10 * 60_000) return null;
  if (meeting.outcome)
    return (
      <span className="inline-flex items-center gap-1.5 text-xs">
        <span
          className={
            "rounded px-1.5 py-0.5 font-semibold " +
            (meeting.outcome === "showed" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-destructive/15 text-destructive")
          }
        >
          {meeting.outcome === "showed" ? "✓ Showed up" : "✗ No-show"}
        </span>
        <button type="button" className="text-muted-foreground underline" disabled={mark.isPending} onClick={() => mark.mutate(null)}>
          change
        </button>
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <button
        type="button"
        disabled={mark.isPending}
        className="rounded-md bg-emerald-600 px-2 py-1 font-semibold text-white disabled:opacity-50"
        onClick={() => mark.mutate("showed")}
      >
        Showed up
      </button>
      <button
        type="button"
        disabled={mark.isPending}
        className="rounded-md border border-destructive/50 px-2 py-1 font-semibold text-destructive disabled:opacity-50"
        onClick={() => mark.mutate("no_show")}
      >
        No-show
      </button>
    </span>
  );
}

export function PastMeetings({ meetings }: { meetings: MeetingWithReminders[] }) {
  if (!meetings.length) return null;
  return (
    <div className="mt-2 space-y-1.5 border-t border-border pt-2">
      <p className="text-xs font-semibold text-muted-foreground">Past meetings</p>
      {meetings.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="min-w-36">{dealTime(m.starts_at, m.zone)}</span>
          <OutcomeButtons meeting={m} />
        </div>
      ))}
    </div>
  );
}

export function AttendanceLine({
  meeting,
  onSet,
  busy,
}: {
  meeting: MeetingWithReminders;
  onSet: (patch: { needsCall?: boolean; confirmed?: boolean }) => void;
  busy: boolean;
}) {
  return (
    <div
      className={
        "mt-2 rounded-md px-2.5 py-2 text-xs " +
        (meeting.needs_call
          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
          : meeting.confirmed_at
            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "bg-muted text-muted-foreground")
      }
    >
      <p className="font-semibold">
        {meeting.needs_call
          ? meeting.latest_reply && !meeting.confirmed_at
            ? "They replied — read it and call them"
            : meeting.confirmed_at
              ? "Confirmed, but they sent another message — check it"
              : "No YES yet — give them a call"
          : meeting.confirmed_at
            ? "Confirmed — they replied YES"
            : "Not confirmed yet"}
      </p>
      {meeting.latest_reply && <p className="mt-0.5 italic">“{meeting.latest_reply}”</p>}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {!meeting.confirmed_at && (
          <button type="button" disabled={busy} className="rounded border border-current/30 px-2 py-0.5" onClick={() => onSet({ confirmed: true })}>
            Mark confirmed
          </button>
        )}
        {meeting.needs_call && (
          <button type="button" disabled={busy} className="rounded border border-current/30 px-2 py-0.5" onClick={() => onSet({ needsCall: false })}>
            Called — clear flag
          </button>
        )}
      </div>
    </div>
  );
}

export function MeetingDetails({
  meeting,
  app,
  onMove,
}: {
  meeting: MeetingWithReminders;
  app?: FirmApplication | null;
  onMove: () => void;
}) {
  const client = useQueryClient();
  const update = useServerFn(updateFirmMeeting);
  const cancel = useServerFn(cancelFirmMeeting);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["firm-meetings"] });
    void client.invalidateQueries({ queryKey: ["firm-meetings-upcoming"] });
    void client.invalidateQueries({ queryKey: ["firm-applications"] });
  };
  const pause = useMutation({
    mutationFn: () => update({ data: { meetingId: meeting.id, paused: !meeting.reminders_paused } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const cancelling = useMutation({
    mutationFn: () => cancel({ data: { meetingId: meeting.id, notifyGoogle: true } }),
    onSuccess: () => {
      toast.success("Meeting cancelled. Google has emailed the guests.");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const setAttendance = useMutation({
    mutationFn: (patch: { needsCall?: boolean; confirmed?: boolean }) => update({ data: { meetingId: meeting.id, ...patch } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Couldn't copy"));
  return (
    <div className="mt-2">
      <p className="text-base font-semibold">{dealTime(meeting.starts_at, meeting.zone)}</p>
      {meeting.zone !== SYDNEY && <p className="text-xs text-muted-foreground">{dealTime(meeting.starts_at, SYDNEY, false)}</p>}
      <p className="mt-0.5 truncate text-xs text-muted-foreground" title={meeting.title}>
        {meeting.title}
        {meeting.call_type === "phone" ? ` · you call ${meeting.call_phone ?? "their mobile"}` : ""}
        {meeting.contact_email ? ` · ${meeting.contact_email}` : ""}
        {meeting.source === "google" ? " · from Google Calendar" : ""}
      </p>
      {meeting.emails?.map((email) => (
        <p key={email.recipient} className={`mt-1 break-words text-xs ${email.state === "review" ? "text-amber-700" : "text-muted-foreground"}`}>
          {email.state === "sent" ? "Confirmation email sent" : email.state === "review" ? "Email needs review" :
            email.state === "cancelled" ? "Email cancelled" : "Confirmation email pending"} · {email.recipient}
        </p>
      ))}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {meeting.meet_url && (
          <a
            href={meeting.meet_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Join
          </a>
        )}
        {meeting.meet_url && (
          <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1.5 text-xs" onClick={() => copy(meeting.meet_url!)}>
            <Copy className="h-3.5 w-3.5" /> Meet link
          </button>
        )}
        <a
          href={meeting.page_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1.5 text-xs"
        >
          <Video className="h-3.5 w-3.5" /> Firm's page
        </a>
        <button type="button" className="rounded-md border border-border px-2 py-1.5 text-xs" onClick={onMove}>
          Move
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1.5 text-xs"
          disabled={pause.isPending}
          onClick={() => pause.mutate()}
        >
          {meeting.reminders_paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {meeting.reminders_paused ? "Resume texts" : "Pause texts"}
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md border border-destructive/40 px-2 py-1.5 text-xs text-destructive"
          disabled={cancelling.isPending}
          onClick={() => {
            if (window.confirm("Cancel this call? Google will email the guests and the reminder texts stop.")) cancelling.mutate();
          }}
        >
          <X className="h-3.5 w-3.5" /> Cancel
        </button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {meeting.page_views > 0
          ? `Opened their page ${meeting.page_views}× · video played ${meeting.video_plays}×`
          : "They haven't opened their page yet"}
      </p>
      {Date.parse(meeting.starts_at) <= Date.now() + 10 * 60_000 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold">Did they show up?</span>
          <OutcomeButtons meeting={meeting} />
        </div>
      )}
      <AttendanceLine meeting={meeting} onSet={(patch) => setAttendance.mutate(patch)} busy={setAttendance.isPending} />
      <ReminderTimeline meeting={meeting} />
      {app && !app.phone && <p className="mt-2 text-xs text-amber-600">Add a mobile number for this firm so the texts can go out.</p>}
    </div>
  );
}

/** "That's 11:30am Sydney for you" — so a time said for the firm's state is booked right. */
function YourTime({ local, zone }: { local: string; zone: string }) {
  if (!zone) return <p className="text-xs font-medium text-amber-600">Pick the firm's time zone: the time you type is their time.</p>;
  let at: string;
  try {
    at = crmInstant(local, zone);
  } catch {
    return null;
  }
  const theirs = dealTime(at, zone);
  if (zone === SYDNEY) return <p className="text-xs text-muted-foreground">Their time and yours: {theirs}.</p>;
  return (
    <p className="text-xs text-muted-foreground">
      Their time: {theirs}. <span className="font-semibold text-foreground">Yours: {dealTime(at, SYDNEY, false)}.</span>
    </p>
  );
}

function roundedNext(zone: string) {
  const at = new Date(Date.now() + 24 * 3_600_000);
  const local = wallTime(at.toISOString(), zone || SYDNEY);
  return `${local.slice(0, 11)}10:00`;
}

export function BookMeetingDialog({
  app,
  connected,
  googleReady,
  hostName,
  onClose,
}: {
  app: FirmApplication;
  connected: boolean;
  googleReady: boolean;
  hostName: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const book = useServerFn(bookFirmMeeting);
  const connect = useConnectGoogle();
  const [zone, setZone] = useState(app.crm_meeting_zone && CRM_ZONES[app.crm_meeting_zone] ? app.crm_meeting_zone : "");
  const [callType, setCallType] = useState<FirmCallType>("meet");
  const [title, setTitle] = useState(defaultMeetingTitle(app.firm_name, hostName));
  const [titleEdited, setTitleEdited] = useState(false);
  const pickType = (type: FirmCallType) => {
    setCallType(type);
    if (!titleEdited) setTitle(defaultMeetingTitle(app.firm_name, hostName, type));
  };
  const [local, setLocal] = useState(roundedNext(zone));
  const [minutes, setMinutes] = useState(30);
  const [requestId] = useState(() => crypto.randomUUID());
  const [email, setEmail] = useState(app.email ?? "");
  const [extra, setExtra] = useState("");
  const [agenda, setAgenda] = useState(
    "Quick intro call: how pay-per-show works, what cases you want, and how many consults a month suit you.",
  );
  const save = useMutation({
    mutationFn: () =>
      book({
        data: {
          requestId,
          applicationId: app.id,
          title: title.trim(),
          startsAt: crmInstant(local, zone),
          minutes,
          zone,
          email: email.trim(),
          extraEmails: extra
            .split(/[\s,;]+/)
            .map((e) => e.trim())
            .filter(Boolean),
          agenda,
          callType,
        },
      }),
    onSuccess: (m) => {
      if (m.emails.length && m.emails.every((e) => e.state === "sent")) toast.success("Meeting booked and confirmation emailed.");
      else if (m.emails.some((e) => e.state === "review")) toast.warning("Meeting booked. Check the confirmation email status.");
      else toast.success("Meeting booked. Confirmation email queued.");
      void client.invalidateQueries({ queryKey: ["firm-meetings"] });
      void client.invalidateQueries({ queryKey: ["firm-meetings-upcoming"] });
      void client.invalidateQueries({ queryKey: ["firm-applications"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="legal-scope max-w-lg">
        <DialogHeader>
          <DialogTitle>Book a call</DialogTitle>
        </DialogHeader>
        {!connected ? (
          <div className="space-y-3 text-sm">
            <p>Connect your Google Calendar once, so the portal can create the invite with a Meet link and send reminders.</p>
            {!googleReady && (
              <p className="text-amber-600">Google sign-in still needs its two keys added (GOOGLE_OAUTH_CLIENT_ID / SECRET).</p>
            )}
            <button
              type="button"
              disabled={!googleReady || connect.isPending}
              className="rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50"
              onClick={() => connect.mutate()}
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <form className="space-y-3 text-sm" onSubmit={submit}>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border p-1" role="radiogroup" aria-label="How you'll talk">
              {([
                ["meet", "Google Meet", Video],
                ["phone", "Phone call", Phone],
              ] as const).map(([type, label, Icon]) => (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={callType === type}
                  onClick={() => pickType(type)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-semibold ${
                    callType === type ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
            {callType === "phone" && (
              <p className={`text-xs ${app.phone ? "text-muted-foreground" : "text-amber-600"}`}>
                {app.phone
                  ? `You call them on ${app.phone}. The invite and texts say you'll call that number. No Meet link.`
                  : "Add their mobile number to the firm first: that's the number you'll call and where the texts go."}
              </p>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Meeting name (what they see in their calendar)</span>
              <input
                className={field}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleEdited(true);
                }}
                maxLength={200}
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="col-span-2 block space-y-1 sm:col-span-1">
                <span className="text-xs font-medium text-muted-foreground">Date and time</span>
                <input className={field} type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} required />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Their time zone</span>
                <select className={field} value={zone} onChange={(e) => setZone(e.target.value)} required>
                  <option value="" disabled>
                    Pick…
                  </option>
                  {Object.entries(CRM_ZONES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Length</span>
                <select className={field} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                  {MEETING_LENGTHS.map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <YourTime local={local} zone={zone} />
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Their email for the invite and confirmation</span>
              <input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@firm.com.au" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Also invite (optional, comma separated)</span>
              <input className={field} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="partner@firm.com.au" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">What it's about (goes in the invite)</span>
              <textarea className={field} rows={3} value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={2000} />
            </label>
            <p className="text-xs text-muted-foreground">
              Texts go to {app.phone || "their mobile (none saved yet)"}: right away with your video, the working day before,
              the morning of, 1 hour before and 10 minutes before.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-md border border-border px-3 py-2" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" disabled={save.isPending || (callType === "phone" && !app.phone)} className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">
                <Check className="h-4 w-4" /> {save.isPending ? "Booking…" : "Book and send invite"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function MoveMeetingDialog({ meeting, onClose }: { meeting: MeetingWithReminders; onClose: () => void }) {
  const client = useQueryClient();
  const move = useServerFn(rescheduleFirmMeeting);
  const [zone, setZone] = useState(meeting.zone);
  const [local, setLocal] = useState(wallTime(meeting.starts_at, meeting.zone));
  const [minutes, setMinutes] = useState(Math.round((Date.parse(meeting.ends_at) - Date.parse(meeting.starts_at)) / 60_000));
  const save = useMutation({
    mutationFn: () => move({ data: { meetingId: meeting.id, startsAt: crmInstant(local, zone), minutes, zone } }),
    onSuccess: () => {
      toast.success("Moved. Google has emailed the new time and the reminders restart.");
      void client.invalidateQueries({ queryKey: ["firm-meetings"] });
      void client.invalidateQueries({ queryKey: ["firm-meetings-upcoming"] });
      void client.invalidateQueries({ queryKey: ["firm-applications"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="legal-scope max-w-md">
        <DialogHeader>
          <DialogTitle>Move the call</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <input className={field} type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} required />
          <div className="grid grid-cols-2 gap-2">
            <select className={field} value={zone} onChange={(e) => setZone(e.target.value)}>
              {Object.entries(CRM_ZONES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className={field} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {[...new Set([...MEETING_LENGTHS, minutes])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </div>
          <YourTime local={local} zone={zone} />
          <p className="text-xs text-muted-foreground">They get a "locked in for the new time" text, then the usual reminders.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-md border border-border px-3 py-2" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" disabled={save.isPending} className="rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">
              {save.isPending ? "Moving…" : "Move meeting"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
