// Ported from the Legal app (family-law-floater/src/components/firms/FirmConversation.tsx). Re-run the port script to refresh.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
// Chat bubble styles: needed wherever a firm conversation shows (Inbox too).
import "./firm-crm.css";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageSquare, PhoneIncoming, PhoneOutgoing, Send, CheckCheck, StickyNote, FileSignature, BellRing, Banknote, CalendarCheck, PlayCircle, Clock } from "lucide-react";
import { getFirmTimeline } from "@/legal/lib/firm-timeline.functions";
import type { TimelineItem } from "@/legal/lib/firm-timeline";
import type { FirmNote } from "@/legal/lib/firm-applications";
import { saveDealNote } from "@/legal/lib/firm-deal-store";
import { toast } from "sonner";
import { useFirmTextDraft } from "@/legal/hooks/use-firm-text-draft";
import { FirmCallRecording } from "./FirmCallRecording";
import { SmsVideoPicker } from "./FirmVideoPicker";
import { firmWhatsAppReplyOpen, isFirmWhatsApp } from "@/legal/lib/firm-conversations";
import {
  callbackText,
  firmEventWasRead,
  latestFirmIncomingAt,
  type FirmMessage,
} from "@/legal/lib/firm-conversations";
import type { FirmApplication } from "@/legal/lib/firm-applications";
import { formatDateTime } from "@/legal/lib/firm-applications";
import type { FirmCall } from "@/legal/lib/firm-calling";
import type { getFirmCallWorkspace } from "@/legal/lib/firm-calling.functions";
import {
  getFirmConversation,
  reconnectFirmNumber,
  readFirmConversation,
  reviewFirmConversation,
  sendFirmMessage,
} from "@/legal/lib/firm-conversations.functions";

export function useFirmConversationHistory(applicationId: string) {
  const get = useServerFn(getFirmConversation);
  const [older, setOlder] = useState<FirmMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [more, setMore] = useState(true);
  const query = useQuery({
    queryKey: ["firm-conversation", applicationId],
    queryFn: () => get({ data: { applicationId } }),
    refetchInterval: 5000,
  });
  const messages = [
    ...new Map([...older, ...(query.data?.messages ?? [])].map((m) => [m.id, m])).values(),
  ];
  const loadOlder = async () => {
    const before = messages.map((m) => m.created_at).sort()[0];
    if (!before) return;
    setLoadingOlder(true);
    try {
      const result = await get({ data: { applicationId, before } });
      setOlder((v) => [...v, ...result.messages]);
      setMore(result.hasMore);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load older texts");
    } finally {
      setLoadingOlder(false);
    }
  };
  return { query, messages, setOlder, more, loadingOlder, loadOlder };
}

export function FirmConversation({
  app,
  calls,
  onDirtyChange,
  openVideoPicker = 0,
  callsError,
  userId,
  history, personal = false,
  notes,
  noteApp,
  compose,
  bare = false,
}: {
  personal?: boolean;
  /** Team notes and activity, shown in the same timeline. */
  notes?: FirmNote[];
  /** Enables the Note tab in the composer. */
  noteApp?: FirmApplication;
  /** Bumped by the panel's Text / Note buttons to focus that box. */
  compose?: { mode: "text" | "note"; n: number };
  /** Inside the firm panel: no heading, the panel already names the firm. */
  bare?: boolean;
  history: ReturnType<typeof useFirmConversationHistory>;
  app: Pick<FirmApplication,"id"|"first_name"|"firm_name"|"phone">;
  calls: FirmCall[];
  onDirtyChange?: (dirty: boolean) => void;
  openVideoPicker?: number;
  callsError?: string | undefined;
  userId?: string;
}) {
  const { query, messages, setOlder, more, loadingOlder, loadOlder } = history;
  const send = useServerFn(sendFirmMessage);
  const reconnect = useServerFn(reconnectFirmNumber);
  const reviewExact = useServerFn(reviewFirmConversation);
  const review = useServerFn(readFirmConversation);
  const client = useQueryClient();
  const { draft, setDraft, attempt, setAttempt, protectedDraft } = useFirmTextDraft(
    userId ? `firm-text-draft:v1:${userId}:${app.id}` : null,
  );
  const sendLock = useRef(false);
  const whatsAppOpen = firmWhatsAppReplyOpen(messages);
  const lastInbound = [...messages]
    .filter((m) => m.direction === "inbound")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const [channelChoice, setChannel] = useState<"sms" | "whatsapp" | "setter" | null>(null);
  // The setter line (automatic setter-call texts). A thread that has used it can
  // answer from it; a reply that came in on it is answered from it by default.
  const setterLine = query.data?.setterLine ?? null;
  const onSetterLine = (m: { local_number: string | null }) => !!setterLine && m.local_number === setterLine.number;
  const setterOpen = !!setterLine && messages.some(onSetterLine);
  const defaultChannel: "sms" | "whatsapp" | "setter" =
    lastInbound && isFirmWhatsApp(lastInbound) && whatsAppOpen
      ? "whatsapp"
      : lastInbound && onSetterLine(lastInbound) && setterOpen
        ? "setter"
        : "sms";
  const chosen = channelChoice ?? defaultChannel;
  const channel: "sms" | "whatsapp" | "setter" =
    (chosen === "whatsapp" && !whatsAppOpen) || (chosen === "setter" && !setterOpen) ? "sms" : chosen;
  const fromLabel =
    channel === "setter" && setterLine
      ? `Sending from ${setterLine.name}'s setter line ${setterLine.number}`
      : channel === "whatsapp"
        ? "Sending by WhatsApp"
        : query.data?.sender
          ? `Sending from your Bold number ${query.data.sender}`
          : null;
  const feedRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [readCheck, setReadCheck] = useState(0);
  const lastReadAttempt = useRef("");
  const receipt = useRef<{
    messageThrough: string | null;
    callThrough: string | null;
    reviewedAt: string;
  } | null>(null);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["firm-conversation", app.id] });
    void client.invalidateQueries({ queryKey: ["firm-conversation-inbox"] });
    void client.invalidateQueries({ queryKey: ["personal-inbox"] });
    void client.invalidateQueries({ queryKey: ["firm-call-workspace", app.id] });
    void client.invalidateQueries({ queryKey: ["firm-waiting-on-us"] });
  };
  const mutation = useMutation({ mutationFn: send });
  const connection = useMutation({
    mutationFn: () => reconnect(),
    onSuccess: () => {
      toast.success("Bold number reconnected");
      void client.invalidateQueries({ queryKey: ["firm-conversation"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const fetchTimeline = useServerFn(getFirmTimeline);
  // Contract steps, reminders, WhatsApp videos and the rest: only in the firm panel.
  const timeline = useQuery({
    queryKey: ["firm-timeline", app.id],
    queryFn: () => fetchTimeline({ data: { applicationId: app.id } }),
    enabled: !!noteApp,
    refetchInterval: 60_000,
  });
  const events: { id: string; date: string; message: FirmMessage | null; call: FirmCall | null; note?: FirmNote; item?: TimelineItem }[] = [
    ...messages.map((m) => ({ id: m.id, date: m.created_at, message: m, call: null })),
    ...calls.map((c) => ({ id: c.id, date: c.created_at, message: null, call: c })),
    // Call notes already show on their call, so only team notes and activity join in.
    ...(notes ?? [])
      .filter((n) => !n.firm_call_id)
      .map((n) => ({ id: "note-" + n.id, date: n.created_at, message: null, call: null, note: n })),
    ...(timeline.data ?? []).map((item) => ({ id: item.id, date: item.at, message: null, call: null, item })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const [mode, setMode] = useState<"text" | "note">("text");
  const textBox = useRef<HTMLTextAreaElement>(null);
  const noteBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!compose?.n) return;
    setMode(noteApp ? compose.mode : "text");
    requestAnimationFrame(() => (compose.mode === "note" && noteApp ? noteBox : textBox).current?.focus());
  }, [compose?.n, compose?.mode, noteApp]);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const noteAttempt = useRef<{ id: string; body: string } | null>(null);
  useEffect(() => {
    onDirtyChange?.((!protectedDraft && (!!draft.trim() || !!attempt)) || mutation.isPending || !!noteDraft.trim() || noteSaving);
  }, [draft, mutation.isPending, attempt, protectedDraft, onDirtyChange, noteDraft, noteSaving]);
  const saveNote = async () => {
    const body = noteDraft.trim();
    if (!noteApp || !body || noteSaving) return;
    if (noteAttempt.current?.body !== body) noteAttempt.current = { id: crypto.randomUUID(), body };
    setNoteSaving(true);
    try {
      await saveDealNote(noteApp, noteAttempt.current.id, body, false);
      noteAttempt.current = null;
      setNoteDraft("");
      pinned.current = true;
      await Promise.all(
        [["firm-application-notes", app.id], ["firm-note-summaries"], ["firm-applications"]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      );
      toast.success("Note added");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save. Your note is still here.");
    } finally {
      setNoteSaving(false);
    }
  };
  const latestEvent = events.at(-1)?.id;
  useEffect(() => {
    const check = () => {
      const el = feedRef.current;
      if (el && pinned.current) el.scrollTop = el.scrollHeight;
      setReadCheck((n) => n + 1);
    };
    const observer = new IntersectionObserver(check);
    if (feedRef.current) observer.observe(feedRef.current);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      observer.disconnect();
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  // Calls and messages load independently: older texts can increase the feed
  // height without changing its newest event. Pin before scroll events fire.
  useLayoutEffect(() => {
    if (pinned.current && feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [latestEvent, events.length]);
  const unreadMessages = messages
    .filter(
      (m) =>
        m.direction === "inbound" &&
        !m.reviewed_at &&
        !firmEventWasRead(m, receipt.current?.messageThrough ?? null),
    )
    .map((m) => m.id);
  const unreadCalls = calls
    .filter(
      (c) =>
        c.direction === "inbound" &&
        !c.reviewed_at &&
        !firmEventWasRead(c, receipt.current?.callThrough ?? null),
    )
    .map((c) => c.id);
  const acknowledge = useMutation({
    mutationFn: review,
    onSuccess: ({ reviewedAt }, { data }) => {
      receipt.current = {
        messageThrough: data.messageThrough,
        callThrough: data.callThrough,
        reviewedAt,
      };
      const read = <
        T extends { direction?: string; created_at: string; reviewed_at?: string | null },
      >(
        row: T,
        through: string | null,
      ): T =>
        firmEventWasRead(row, through)
          ? { ...row, reviewed_at: row.reviewed_at ?? reviewedAt }
          : row;
      setOlder((rows) => rows.map((row) => read(row, data.messageThrough)));
      client.setQueryData<typeof query.data>(["firm-conversation", data.applicationId], (cached) =>
        cached
          ? { ...cached, messages: cached.messages.map((row) => read(row, data.messageThrough)) }
          : cached,
      );
      client.setQueryData<Awaited<ReturnType<typeof getFirmCallWorkspace>>>(
        ["firm-call-workspace", data.applicationId],
        (cached) =>
          cached
            ? { ...cached, calls: cached.calls.map((row) => read(row, data.callThrough)) }
            : cached,
      );
      refresh();
    },
  });
  const exact = useMutation({ mutationFn: reviewExact, onSuccess: refresh });
  const acknowledgeVisible = () => {
    if (personal) {
      if (!exact.isPending) exact.mutate({ data: { applicationId: app.id, messageIds: unreadMessages.slice(0, 100), callIds: unreadCalls.slice(0, 50) } });
      return;
    }
    acknowledge.mutate({
      data: {
        applicationId: app.id,
        messageThrough: latestFirmIncomingAt(messages),
        callThrough: latestFirmIncomingAt(calls),
      },
    });
  };
  const unreadKey = [...unreadMessages, ...unreadCalls].sort().join(",");
  // Recheck after render as well as focus/scroll changes: CSS can hide the feed
  // when switching workspace tabs. Each loaded snapshot is attempted only once.
  useEffect(() => {
    const el = feedRef.current;
    if (!unreadKey || acknowledge.isPending || !query.data || query.isError || !el) return;
    if (
      document.visibilityState !== "visible" ||
      !document.hasFocus() ||
      !el.getClientRects().length
    )
      return;
    const rect = el.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
    if (!pinned.current || el.scrollHeight - el.scrollTop - el.clientHeight >= 80) return;
    const attemptKey = `${app.id}:${unreadKey}:${query.dataUpdatedAt}:${readCheck}`;
    if (lastReadAttempt.current === attemptKey) return;
    lastReadAttempt.current = attemptKey;
    acknowledgeVisible();
  });
  const submit = async () => {
    if (sendLock.current || (!draft.trim() && !attempt)) return;
    sendLock.current = true;
    const request = attempt ?? { id: crypto.randomUUID(), body: draft.trim() };
    setAttempt(request);
    try {
      const result = await mutation.mutateAsync({
        data: { applicationId: app.id, ...request, channel },
      });
      setAttempt(null);
      if (result.status === "rejected") {
        toast.error(result.rejectionReason || "Could not prepare this message.");
        refresh();
        return;
      }
      if (result.status === "failed" || result.status === "undelivered")
        toast.error("Text was not delivered. Check its status below before trying again.");
      else {
        setDraft("");
        if (result.status === "unknown" || result.status === "sending")
          toast.info(
            "Send submitted; delivery is not confirmed. Check the conversation before sending again.",
          );
      }
      refresh();
    } catch (e) {
      toast.error("Could not confirm the send", {
        description:
          e instanceof Error ? e.message : "Try Check send to safely check the same request.",
      });
    } finally {
      sendLock.current = false;
    }
  };
  return (
    <section className={"firm-conversation" + (bare ? " is-bare" : "")} aria-label="Messages and calls">
      {bare ? (
        unreadMessages.length + unreadCalls.length > 0 && (
          <button type="button" className="fd-mark-read" onClick={acknowledgeVisible} disabled={acknowledge.isPending}>
            <CheckCheck size={14} /> Mark replies as seen
          </button>
        )
      ) : <div className="firm-conversation-heading">
        <div>
          <h3>Messages & calls</h3>
          <p>
            {query.data?.sender
              ? `Your Bold number ${query.data.sender}`
              : "Connecting your Bold number…"}
          </p>
        </div>
        {unreadMessages.length + unreadCalls.length > 0 && (
          <button
            type="button"
            onClick={acknowledgeVisible}
            disabled={acknowledge.isPending}
            title="Mark visible replies and callbacks reviewed"
          >
            <CheckCheck size={15} /> Mark reviewed
          </button>
        )}
      </div>}
      {acknowledge.error && (
        <p role="alert">Couldn’t mark this conversation read. We’ll retry automatically.</p>
      )}
      <div
        className="firm-conversation-feed"
        ref={feedRef}
        onScroll={() => {
          const el = feedRef.current;
          if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          setReadCheck((n) => n + 1);
        }}
      >
        {query.isLoading && <p>Loading conversation…</p>}
        {query.error && (
          <p role="alert">
            Could not load messages. {query.error.message}{" "}
            <button onClick={() => void query.refetch()}>Retry</button>
          </p>
        )}
        {callsError && <p role="alert">Call history unavailable: {callsError}</p>}
        {query.data?.hasMore && more && (
          <button className="firm-older" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? "Loading…" : "Load older texts"}
          </button>
        )}
        {!query.isLoading && !query.error && !events.length && (
          <div className="firm-conversation-empty">
            <MessageSquare size={30} />
            <h4>{noteApp ? "Nothing here yet" : "Start the conversation"}</h4>
            <p>
              {noteApp
                ? "Calls, texts, WhatsApps and notes for this firm show here, newest at the bottom."
                : "Send a text after your call. Replies and callbacks will appear here."}
            </p>
          </div>
        )}
        {events.map(({ id, date, message, call, note, item }) =>
          item ? (
            <TimelineEvent key={id} item={item} />
          ) : note ? (
            note.kind === "user" ? (
              <article key={id} className="fd-note">
                <StickyNote size={14} aria-hidden />
                <div>
                  <p>{note.body}</p>
                  <div className="firm-event-meta">
                    <span>Note{note.author_name ? " · " + note.author_name : ""}</span>
                    <span>{formatDateTime(date)}</span>
                  </div>
                </div>
              </article>
            ) : (
              <p key={id} className="fd-activity">
                {note.body} · {formatDateTime(date)}
              </p>
            )
          ) : message ? (
            <article
              key={id}
              className={`firm-message ${message.direction}${isFirmWhatsApp(message) ? " whatsapp" : ""}`}
            >
              <p>{message.body}</p>
              <div className="firm-event-meta">
                {isFirmWhatsApp(message) && <span className="firm-channel-tag">WhatsApp</span>}
                {onSetterLine(message) && setterLine && (
                  <span className="firm-channel-tag setter">
                    {message.direction === "inbound" ? `To ${setterLine.name}'s line` : `${setterLine.name}'s line`}
                  </span>
                )}
                <span>{formatDateTime(date)}</span>
                <span>
                  {message.direction === "inbound"
                    ? message.reviewed_at ||
                      firmEventWasRead(message, receipt.current?.messageThrough ?? null)
                      ? "Received"
                      : "New reply"
                    : message.status === "unknown"
                      ? "Delivery uncertain — check before resending"
                      : message.status === "sending"
                        ? "Awaiting send confirmation"
                        : message.status}
                  {message.error_code ? ` (${message.error_code})` : ""}
                </span>
              </div>
            </article>
          ) : (
            call && (
              <article key={id} className="firm-call-event">
                {call.direction === "inbound" ? (
                  <PhoneIncoming size={17} />
                ) : (
                  <PhoneOutgoing size={17} />
                )}
                <div>
                  <strong>
                    {call.direction === "inbound"
                      ? call.status === "voicemail"
                        ? "Voicemail received"
                        : "Callback received"
                      : "Outgoing call"}{" "}
                    · {call.status.replaceAll("-", " ")}
                  </strong>
                  <p className="firm-event-meta">
                    {formatDateTime(date)}
                    {call.duration_seconds != null ? ` · ${call.duration_seconds}s` : ""}
                    {call.direction === "inbound" &&
                    !call.reviewed_at &&
                    !firmEventWasRead(call, receipt.current?.callThrough ?? null)
                      ? " · Needs attention"
                      : ""}
                  </p>
                  {call.has_recording && (
                    <FirmCallRecording
                      applicationId={app.id}
                      callId={call.id}
                      filename={`${(app.firm_name || app.first_name || "firm").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${call.id}.mp3`}
                    />
                  )}
                  {call.summary && (
                    <details>
                      <summary>Call notes</summary>
                      <p className="whitespace-pre-wrap">{call.summary}</p>
                    </details>
                  )}
                  {call.transcript && (
                    <details>
                      <summary>
                        {call.status === "voicemail" ? "Voicemail transcript" : "Transcript"}
                      </summary>
                      <p className="whitespace-pre-wrap">{call.transcript}</p>
                    </details>
                  )}
                  {call.direction === "inbound" && call.has_recording && !call.transcript && (
                    <p>
                      {call.status === "voicemail" ? "Voicemail transcript" : "Call transcript"}{" "}
                      {call.analysis_status === "failed"
                        ? "needs a retry in Deal overview under Calls."
                        : "is being prepared."}
                    </p>
                  )}
                </div>
              </article>
            )
          ),
        )}
      </div>
      {noteApp && (
        <div className="fd-compose-switch" role="tablist" aria-label="Write a">
          <button type="button" role="tab" aria-selected={mode === "text"} onClick={() => setMode("text")}>
            {channel === "whatsapp" ? "WhatsApp" : "Text"}
          </button>
          <button type="button" role="tab" aria-selected={mode === "note"} onClick={() => setMode("note")}>
            Note
          </button>
        </div>
      )}
      {noteApp && mode === "note" && (
        <div className="firm-text-composer fd-note-composer">
          <textarea
            ref={noteBox}
            aria-label="Team note"
            rows={3}
            maxLength={12000}
            value={noteDraft}
            readOnly={noteSaving}
            placeholder="Team note — only your team sees this"
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void saveNote();
              }
            }}
          />
          <div className="firm-text-actions">
            <span>Only your team sees notes</span>
            <button type="button" disabled={noteSaving || !noteDraft.trim()} onClick={() => void saveNote()}>
              <StickyNote size={14} /> {noteSaving ? "Adding…" : "Add note"}
            </button>
          </div>
        </div>
      )}
      <div className="firm-text-composer" hidden={!!noteApp && mode === "note"}>
        {query.data?.configurationError && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p role="alert">{query.data.configurationError}</p>
            {query.data.canReconnect && (
              <button
                type="button"
                className="mt-2 font-semibold underline"
                disabled={connection.isPending}
                onClick={() => connection.mutate()}
              >
                {connection.isPending ? "Reconnecting…" : "Reconnect number"}
              </button>
            )}
          </div>
        )}
        {query.data?.optedOut && (
          <p role="alert" className="text-destructive">
            This contact has opted out of texts.
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`firm-sms-${app.id}`}>
            {channel === "whatsapp" ? "WhatsApp" : "Text"} {app.first_name || "this firm"}
          </label>
          <button
            type="button"
            disabled={!query.data?.sender || !!attempt || !!draft}
            onClick={() => setDraft(callbackText(app.first_name, query.data!.sender!))}
          >
            Use callback introduction
          </button>
        </div>
        {(whatsAppOpen || setterOpen) && (
          <div className="firm-channel-switch" role="radiogroup" aria-label="Reply from">
            <span>Reply from</span>
            <button
              type="button"
              role="radio"
              aria-checked={channel === "sms"}
              onClick={() => setChannel("sms")}
            >
              My number
            </button>
            {setterOpen && setterLine && (
              <button
                type="button"
                role="radio"
                aria-checked={channel === "setter"}
                onClick={() => setChannel("setter")}
              >
                {setterLine.name}'s line
              </button>
            )}
            {whatsAppOpen && (
              <button
                type="button"
                role="radio"
                aria-checked={channel === "whatsapp"}
                className="wa"
                onClick={() => setChannel("whatsapp")}
              >
                WhatsApp
              </button>
            )}
          </div>
        )}
        {fromLabel && (
          <p className={channel === "setter" ? "firm-from-line setter" : "firm-from-line"} role="status">
            {fromLabel}
            {channel === "setter" && setterLine ? ` — sign it as ${setterLine.name}, not Peter` : ""}
          </p>
        )}
        <SmsVideoPicker
          applicationId={app.id}
          firstName={app.first_name}
          disabled={mutation.isPending || !!attempt}
          openSignal={openVideoPicker}
          onPick={(text) => setDraft(draft.trim() ? `${draft.trim()}\n\n${text}` : text)}
        />
        <textarea
          ref={textBox}
          id={`firm-sms-${app.id}`}
          rows={4}
          maxLength={1600}
          value={draft}
          disabled={mutation.isPending || !!attempt}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write your message…"
        />
        {draft && protectedDraft && (
          <p className="crm-coach-note">Draft saved on this device · not sent</p>
        )}
        <div className="firm-text-actions">
          <span>
            {draft.length}/1600 · To {app.phone || "no mobile added"}
          </span>
          <button
            type="button"
            className={channel === "whatsapp" ? "wa" : undefined}
            disabled={
              mutation.isPending ||
              (!draft.trim() && !attempt) ||
              !query.data ||
              !!query.error ||
              (!attempt && (!!query.data.configurationError || query.data.optedOut)) ||
              !app.phone
            }
            onClick={() => void submit()}
          >
            <Send size={14} />
            {mutation.isPending
              ? "Sending…"
              : attempt
                ? "Check send"
                : channel === "whatsapp"
                  ? "Send WhatsApp"
                  : channel === "setter" && setterLine
                    ? `Send as ${setterLine.name}`
                    : "Send text"}
          </button>
        </div>
        {!attempt && draft && (
          <button type="button" className="firm-discard-text" onClick={() => setDraft("")}>
            Discard draft
          </button>
        )}
        {attempt && !mutation.isPending && (
          <p>
            Send status is unconfirmed. “Check send” uses the same reference to avoid a duplicate.
          </p>
        )}
      </div>
    </section>
  );
}

const TIMELINE_ICON = {
  contract: FileSignature,
  reminder: BellRing,
  payment: Banknote,
  meeting: CalendarCheck,
  video: PlayCircle,
  scheduled: Clock,
} as const;

/** Things that happened to the firm that aren't a text, call or note. */
function TimelineEvent({ item }: { item: TimelineItem }) {
  if (item.kind === "whatsapp")
    return (
      <article className="firm-message outbound whatsapp">
        {item.body ? <p>{item.body}</p> : <p>{item.title}</p>}
        <div className="firm-event-meta">
          <span className="firm-channel-tag">WhatsApp</span>
          <span>{formatDateTime(item.at)}</span>
          {item.status && <span className={item.tone === "bad" ? "text-red-700" : undefined}>{item.status}</span>}
        </div>
      </article>
    );
  const Icon = TIMELINE_ICON[item.kind];
  const future = Date.parse(item.at) > Date.now();
  return (
    <div className={"fd-event" + (item.tone ? " " + item.tone : "") + (item.kind === "scheduled" ? " scheduled" : "")}>
      <Icon size={14} aria-hidden />
      <span>{item.title}</span>
      <time>{item.kind === "scheduled" && future ? "for " : ""}{formatDateTime(item.at)}</time>
    </div>
  );
}
