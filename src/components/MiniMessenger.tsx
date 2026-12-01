import { mapChunks, readAllPages } from "@/lib/parallel-reads";
import { ConversationPicker, usePersonalEvents, useOpenConversation } from "@/components/ConversationPicker";
import { useQueryClient } from "@tanstack/react-query";
import { ConversationNotificationsButton } from "@/components/ConversationNotificationsButton";
import { PersonalPhoneLineBadge } from "@/components/PersonalPhoneLineBadge";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getLeadNameIndex } from "@/utils/lead-phone-cache";
import { sendSms, markThreadRead } from "@/utils/sms.functions";
import { useServerFn } from "@tanstack/react-start";
import { Send, Image as ImageIcon, Loader2, X, Search, MessageSquarePlus, ArrowLeft, Minus, Phone, UserSquare2 } from "lucide-react";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import { useCurrentRepId } from "@/hooks/useCurrentRepId";
import { useMessenger, closeMessenger, setMessengerThread } from "@/hooks/useMessenger";
import { useNavigate } from "@tanstack/react-router";
import { findLeadByPhone } from "@/utils/sales-call.functions";

type Thread = {
  id: string;
  phone: string;
  clinic_id: string | null;
  display_name: string | null;
  last_message_preview: string | null;
  last_message_at: string | null;
  last_direction: string | null;
  unread_count: number;
  clinic?: { clinic_name: string } | null;
};

type Message = {
  id: string;
  thread_id: string;
  direction: "inbound" | "outbound";
  body: string | null;
  media_urls: string[];
  status: string | null;
  created_at: string;
};

function fmtTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function MiniMessenger() {
  const { open, threadId } = useMessenger();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [rawMessages, setMessages] = useState<Message[]>([]);
  const [filter, setFilter] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeFiles, setComposeFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [showNewThread, setShowNewThread] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [newName, setNewName] = useState<string | null>(null);
  const [leadHits, setLeadHits] = useState<Array<{ id: string; name: string; phone: string }>>([]);
  const [searchingLeads, setSearchingLeads] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const sendSmsFn = useServerFn(sendSms);
  const markReadFn = useServerFn(markThreadRead);
  const { call: dialerCall, dialerStatus } = useTwilioDevice(open && (!!threadId || showNewThread));
  const myRepId = useCurrentRepId();
  const navigate = useNavigate();
  const lookupLead = useServerFn(findLeadByPhone);

  const [mine, setMine] = useState(true);
  const personal = usePersonalEvents("hair", open ? threadId : null, mine);
  const messages = useMemo(() => rawMessages.filter(m => m.thread_id === threadId && (!mine || personal.ids.has(m.id))), [rawMessages, threadId, mine, personal.ids]);
  const readThrough = mine ? messages.filter(m => m.direction === "inbound").at(-1)?.created_at : messages.at(-1)?.created_at;
  useEffect(() => {
    if (readThrough && threadId && open) void markReadFn({ data: { threadId: threadId, readThrough, personal: mine } });
  }, [mine, readThrough, threadId, markReadFn, open]);
  const openConversation = useOpenConversation();
  const inboxCache = useQueryClient();
  const selection = useRef(0);
  const loadThreads = useCallback(async () => {
    const version = ++selection.current;
    if (!threadId) {setThreads([]); return;}
    const {data,error}=await supabase.from("sms_threads")
      .select("id,phone,clinic_id,display_name,last_message_preview,last_message_at,last_direction,unread_count,clinic:clinics(clinic_name)")
      .eq("id",threadId).maybeSingle();
    if (version!==selection.current) return;
    if (error || !data) {setThreads([]);return;}
    const row=data as unknown as Thread;
    if (!row.clinic?.clinic_name) {
      const names=await getLeadNameIndex(); const digits=row.phone.replace(/\D/g,"");
      row.display_name=names.byDigits.get(digits) ?? names.byTail.get(digits.slice(-9)) ?? row.display_name;
    }
    if(version===selection.current) setThreads([row]);
  },[threadId]);

  const messageRequest = useRef(0);
  const loadMessages = useCallback(async (id: string) => {
    const request = ++messageRequest.current;
    try {
      const read = (ids?: string[]) => readAllPages((a,b) => {
        let q = supabase.from("sms_messages").select("id,thread_id,direction,body,media_urls,status,created_at,auto_text_kind")
          .eq("thread_id", id);
        if (ids) q = q.in("id", ids);
        return q.order("created_at").order("id").range(a,b);
      }, 500, 1);
      const rows = mine ? (await mapChunks([...personal.ids], 80, read)).flat().sort((a,b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)) : await read();
      if (request === messageRequest.current) setMessages(rows as Message[]);
    } catch (error) {
      console.error("Could not load thread messages", error);
    }
  }, [mine, personal.ids]);

  // Load threads when opened
  useEffect(() => {
    if (open) void loadThreads();
  }, [open, loadThreads]);

  // Realtime updates while open
  useEffect(() => {
    if (!open) return;
    const ch = supabase
      .channel("mini-messenger-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "sms_threads" }, () => {
        void inboxCache.invalidateQueries({queryKey:["personal-inbox"]});
        void loadThreads();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sms_messages" }, (payload) => {
        const m = payload.new as Message;
        if (threadId && m.thread_id === threadId) {
          if (!mine) setMessages((prev) => prev.some(row => row.id === m.id) ? prev : [...prev, m]);
          void inboxCache.invalidateQueries({queryKey:["personal-inbox", "events"]});
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [open, threadId, loadThreads, mine]);

  // Load messages + mark read when threadId changes
  useEffect(() => {
    if (!open) return;
    if (!threadId) { setMessages([]); return; }
    void loadMessages(threadId);

  }, [open, threadId, loadMessages, loadThreads, markReadFn]);

  // Auto-scroll messages
  useEffect(() => {
    const end = messagesEndRef.current;
    if (!end) return;
    const container = end.parentElement;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages]);

  // Also search everyone in the lead list, even people we've never texted.
  useEffect(() => {
    const q = filter.trim();
    if (q.length < 2) { setLeadHits([]); setSearchingLeads(false); return; }
    let cancelled = false;
    setSearchingLeads(true);
    const timer = setTimeout(async () => {
      const token = q.split(/\s+/)[0];
      const digits = q.replace(/\D/g, "");
      const like = `%${token}%`;
      const filters = [`first_name.ilike.${like}`, `last_name.ilike.${like}`];
      if (digits.length >= 3) filters.push(`phone.ilike.%${digits}%`);
      const { data } = await supabase
        .from("meta_leads")
        .select("id, first_name, last_name, phone, created_at")
        .not("phone", "is", null)
        .or(filters.join(","))
        .order("created_at", { ascending: false })
        .limit(60);
      if (cancelled) return;
      const lower = q.toLowerCase();
      const threadTails = new Set(
        threads.map((t) => t.phone.replace(/\D/g, "").slice(-9)).filter((d) => d.length >= 6),
      );
      const seen = new Set<string>();
      const hits: Array<{ id: string; name: string; phone: string }> = [];
      for (const l of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; phone: string | null }>) {
        const name = [l.first_name, l.last_name].filter(Boolean).join(" ").trim();
        const phone = l.phone ?? "";
        const pd = phone.replace(/\D/g, "");
        const tail = pd.slice(-9);
        if (!name || !pd) continue;
        const matches = name.toLowerCase().includes(lower) || (digits.length >= 3 && pd.includes(digits));
        if (!matches) continue;
        if (threadTails.has(tail) || seen.has(tail)) continue;
        seen.add(tail);
        hits.push({ id: l.id, name, phone });
        if (hits.length >= 15) break;
      }
      setLeadHits(hits);
      setSearchingLeads(false);
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [filter, threads]);


  const active = threads.find((t) => t.id === threadId) ?? null;
  const activePhone = active?.phone || (showNewThread ? newPhone : "");

  async function uploadAttachments(files: File[] = composeFiles): Promise<string[]> {
    if (files.length === 0) return [];
    const urls: string[] = [];
    for (const f of files) {
      const ext = f.name.split(".").pop() || "bin";
      const path = `outbound/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("mms-images").upload(path, f, { contentType: f.type, upsert: false });
      if (upErr) throw new Error(upErr.message);
      const { data } = supabase.storage.from("mms-images").getPublicUrl(path);
      urls.push(data.publicUrl);
    }
    return urls;
  }

  async function handleSend() {
    if (sendingRef.current) return;
    if (!activePhone) { setError("Enter a phone number."); return; }
    if (!composeBody.trim() && composeFiles.length === 0) return;
    sendingRef.current = true;
    setSending(true); setError(null);
    const bodyToSend = composeBody;
    const filesToSend = composeFiles;
    setComposeBody("");
    setComposeFiles([]);
    try {
      const mediaUrls = await uploadAttachments(filesToSend);
      const result = await sendSmsFn({ data: { to: activePhone, body: bodyToSend, mediaUrls, threadId: active?.id } });
      if (!result.success) {
        setComposeBody(bodyToSend);
        setComposeFiles(filesToSend);
        setError(result.error);
      } else {
        setShowNewThread(false);
        if (result.threadId) setMessengerThread(result.threadId);
        void inboxCache.invalidateQueries({queryKey:["personal-inbox"]});
        await loadThreads();
        if (result.threadId) await loadMessages(result.threadId);
      }
    } catch (e) {
      setComposeBody(bodyToSend);
      setComposeFiles(filesToSend);
      setError(e instanceof Error ? e.message : "Failed to send");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  if (!open) return null;

  const showConversation = !!active || showNewThread;

  return (
    <>
      <div
        className="mini-messenger fixed z-[96] bottom-4 right-4 left-4 sm:left-auto sm:w-[360px] rounded-[28px] shadow-2xl animate-fade-in flex flex-col overflow-hidden"
        style={{
          background: "#ffffff",
          border: "1px solid #ebebeb",
          height: "min(640px, calc(100vh - 32px))",
        }}
      >
        <PersonalPhoneLineBadge />
        {/* Phone-style header bar */}
        <div
          className="flex items-center gap-2 px-3 py-2.5"
          style={{ background: "#111111", color: "#ffffff" }}
        >
          {showConversation ? (
            <button
              type="button"
              onClick={() => { setMessengerThread(null); setShowNewThread(false); setNewPhone(""); setNewName(null); }}
              className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-white/10"
              title="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <div className="h-7 w-7 inline-flex items-center justify-center rounded-full" style={{ background: "#f4522d" }}>
              <Send className="h-3.5 w-3.5" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold truncate">
              {showConversation
                ? (active?.display_name || active?.clinic?.clinic_name || (showNewThread ? (newName || "New message") : "Conversation"))
                : "Messenger"}
            </div>
            {showConversation && active && (
              <div className="text-[10px] opacity-70 truncate">{active.phone}</div>
            )}
          </div>
          {threadId && <ConversationNotificationsButton key={threadId} threadId={threadId} compact />}
          {showConversation && activePhone && (
            <>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await lookupLead({ data: { phone: activePhone } });
                    const leadId = res?.success && res.lead ? res.lead.id : null;
                    if (leadId) {
                      navigate({ to: "/sales-call", search: { leadId } });
                    } else {
                      navigate({ to: "/sales-call", search: { phone: activePhone } });
                    }
                    closeMessenger();
                  } catch {
                    navigate({ to: "/sales-call", search: { phone: activePhone } });
                    closeMessenger();
                  }
                }}
                title="Open in Sales Call"
                className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-white/10"
                style={{ background: "#2563eb", color: "#fff" }}
              >
                <UserSquare2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => dialerCall(activePhone, myRepId ? { repId: myRepId } : undefined)}
                disabled={dialerStatus !== "ready"}
                title={dialerStatus === "ready" ? `Call ${activePhone}` : "Phone not ready"}
                className="h-7 w-7 inline-flex items-center justify-center rounded-full disabled:opacity-40"
                style={{ background: "#10b981", color: "#fff" }}
              >
                <Phone className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {!showConversation && (
            <button
              type="button"
              onClick={() => { setShowNewThread(true); setMessengerThread(null); setNewPhone(""); }}
              className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-white/10"
              title="New message"
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => closeMessenger()}
            className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-white/10"
            title="Minimize"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>

        {/* Thread list view */}
        {!showConversation && <ConversationPicker mine={mine} onChangeScope={setMine} onSelect={c=>{
          setComposeBody("");setComposeFiles([]);setMessages([]);setNewPhone("");
          if (c.source==="hair") {setMessengerThread(c.id);return;}
          closeMessenger();openConversation(c, mine);
        }} onPickLead={l=>{
          setComposeBody("");setComposeFiles([]);setMessages([]);
          setMessengerThread(null);setNewPhone(l.phone);setNewName(l.name);setShowNewThread(true);
        }}/>}

        {/* Conversation view */}
        {showConversation && (
          <>
            {showNewThread && <div className="max-h-40 overflow-y-auto p-2"><input aria-label="Find a Hair client" className="w-full rounded border p-2 text-base" placeholder="Find a Hair client" value={filter} onChange={e=>setFilter(e.target.value)}/>
              {leadHits.length > 0 && (
                <>
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide" style={{ background: "#fafafa", color: "#6b7280", borderBottom: "1px solid #f0f0f0" }}>
                    Matching clients
                  </div>
                  {leadHits.map((l) => (
                    <button
                      key={l.id}
                      onClick={() => { setMessengerThread(null); setNewPhone(l.phone); setNewName(l.name); setShowNewThread(true); }}
                      className="w-full text-left px-3 py-2.5 hover:bg-[#fafafa] transition-colors"
                      style={{ borderBottom: "1px solid #f5f5f5" }}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          className="h-9 w-9 rounded-full flex-shrink-0 inline-flex items-center justify-center text-[11px] font-semibold"
                          style={{ background: "#f4f4f5", color: "#6b7280" }}
                        >
                          {l.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[12px] font-semibold truncate" style={{ color: "#111" }}>{l.name}</div>
                          <div className="text-[11px] truncate" style={{ color: "#6b7280" }}>{l.phone}</div>
                        </div>
                      </div>
                    </button>
                  ))}
                </>
              )}
            </div>}
            {showNewThread && (
              <div className="px-3 py-2 flex items-center gap-2" style={{ borderBottom: "1px solid #f0f0f0", background: "#fafafa" }}>
                <span className="text-[11px]" style={{ color: "#6b7280" }}>To:</span>
                <input
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+61..."
                  className="flex-1 h-7 px-2 rounded text-[12px] outline-none"
                  style={{ background: "#ffffff", color: "#111", border: "1px solid #ebebeb" }}
                />
              </div>
            )}
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2" style={{ background: "#f7f7f5" }}>
              {personal.error && <p role="alert" className="p-3 text-sm">Couldn’t load your messages.</p>}
              {personal.pending && <p role="status" className="p-3 text-sm">Loading your messages…</p>}
              {active && !personal.error && !personal.pending && messages.length === 0 && (
                <div className="text-center text-[11px] py-6" style={{ color: "#6b7280" }}>No messages yet.</div>
              )}
              {messages.map((m) => {
                const out = m.direction === "outbound";
                return (
                  <div key={m.id} className={`flex ${out ? "justify-end" : "justify-start"}`}>
                    <div
                      className="max-w-[80%] rounded-2xl px-3 py-1.5"
                      style={{
                        background: out ? "#f4522d" : "#ffffff",
                        color: out ? "#ffffff" : "#111111",
                        border: out ? "none" : "1px solid #ebebeb",
                        borderBottomRightRadius: out ? 4 : 16,
                        borderBottomLeftRadius: out ? 16 : 4,
                      }}
                    >
                      {m.media_urls && m.media_urls.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-1">
                          {m.media_urls.map((u) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() => setLightboxUrl(u)}
                              className="block p-0 border-0 bg-transparent cursor-zoom-in"
                            >
                              <img src={u} alt="MMS" className="max-h-36 rounded-lg" />
                            </button>
                          ))}
                        </div>
                      )}
                      {m.body && <div className="text-[12px] whitespace-pre-wrap break-words">{m.body}</div>}
                      <div className="text-[9px] mt-0.5 opacity-60">{fmtTime(m.created_at)}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            <div className="px-2.5 py-2" style={{ borderTop: "1px solid #ebebeb", background: "#ffffff" }}>
              {error && <div className="text-[10px] text-red-500 mb-1">{error}</div>}
              {composeFiles.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {composeFiles.map((f, i) => (
                    <div key={i} className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded" style={{ background: "#f4f4f5", border: "1px solid #ebebeb" }}>
                      <ImageIcon className="h-2.5 w-2.5" />
                      <span className="max-w-[100px] truncate">{f.name}</span>
                      <button onClick={() => setComposeFiles((arr) => arr.filter((_, idx) => idx !== i))}>
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-end gap-1.5">
                <label className="h-8 w-8 inline-flex items-center justify-center rounded-full cursor-pointer hover:bg-[#f4f4f5] flex-shrink-0" title="Attach image">
                  <ImageIcon className="h-4 w-4" style={{ color: "#6b7280" }} />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const fs = Array.from(e.target.files ?? []);
                      setComposeFiles((prev) => [...prev, ...fs]);
                      e.target.value = "";
                    }}
                  />
                </label>
                <textarea
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder="iMessage"
                  rows={1}
                  className="flex-1 resize-none rounded-2xl px-3 py-1.5 text-[12px] outline-none"
                  style={{ background: "#f4f4f5", color: "#111", border: "1px solid #ebebeb", maxHeight: 100 }}
                />
                <button
                  onClick={() => void handleSend()}
                  disabled={sending || (!composeBody.trim() && composeFiles.length === 0)}
                  className="h-8 w-8 rounded-full inline-flex items-center justify-center flex-shrink-0 disabled:opacity-40"
                  style={{ background: "#f4522d", color: "#fff" }}
                  title="Send"
                >
                  {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Lightbox for photos — stays inside the React app, doesn't navigate */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[120] flex items-center justify-center p-6 cursor-zoom-out"
          style={{ background: "rgba(0,0,0,0.85)" }}
        >
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setLightboxUrl(null); }}
            className="absolute top-4 right-4 h-9 w-9 inline-flex items-center justify-center rounded-full"
            style={{ background: "rgba(255,255,255,0.15)", color: "#fff" }}
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Photo"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[90vw] rounded-lg shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
