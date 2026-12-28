import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Mic, MicOff, Phone, PhoneOff, Send } from "lucide-react";
import { toast } from "sonner";
import { BookingRescheduleDialog } from "@/components/BookingRescheduleDialog";
import type { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import type { CallResult, Client, Item } from "@/lib/attendance/actions.server";
import { beginCall, finishMove, getClient, getRecording, saveCallResult, saveHairRebook, textBooking } from "@/lib/attendance/desk.functions";
import { missedTexts, quickTexts } from "@/lib/attendance/messages";
import { SAID_LABEL } from "@/lib/attendance/model";
import { localInstant } from "@/legal/lib/appointment-reminders";
import { APP_TIMEZONE } from "@/lib/timezone";
import { BizChip, errorText, phoneWords, stamp, whenWords } from "./bits";
import { CancelDialog, LegalTimeDialog } from "./Dialogs";

type Device = ReturnType<typeof useTwilioDevice>;
const last9 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);

export function ClientCard({ row, desk, device, onNext, onChanged }: { row: DeskRow; desk: Desk; device: Device; onNext(): void; onChanged(): void }) {
  const load = useServerFn(getClient), begin = useServerFn(beginCall), save = useServerFn(saveCallResult), send = useServerFn(textBooking), moved = useServerFn(finishMove), rebook = useServerFn(saveHairRebook);
  const ref = { business: row.business, id: row.appointmentId };
  const client = useQuery({ queryKey: ["attendance", "client", row.business, row.appointmentId], queryFn: () => load({ data: ref }), refetchInterval: 30_000 });
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState("");
  const [missed, setMissed] = useState(false);
  const [later, setLater] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"move" | "cancel" | null>(null);
  const c = client.data;
  const about = { business: row.business, name: row.name, place: row.place, date: row.date, time: row.time };
  const noshow = c ? c.status === "noshow" : row.state === "noshow";
  const open = c ? c.status === "open" : row.state === "upcoming" || row.state === "unmarked";
  const upcoming = open && row.state === "upcoming";
  const texts = noshow ? missedTexts(about) : quickTexts(about);
  const live = (device.status === "connecting" || device.status === "in-call") && last9(device.activePhone) === last9(row.phone);
  const busyElsewhere = (device.status === "connecting" || device.status === "in-call") && !live;
  const noLine = !desk.me.line && !desk.me.admin;

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await work(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };
  const call = () => run(async () => {
    const { phone, leadId } = await begin({ data: ref });
    await device.call(phone, leadId ? { leadId } : {});
    onChanged();
  });
  const result = (value: CallResult, extra: { byText?: boolean; callbackAt?: string } = {}) => run(async () => {
    await save({ data: { ...ref, result: value, ...extra } });
    if (live) device.hangup();
    if (value === "no_answer" || value === "voicemail") { setMissed(true); onChanged(); return; }
    toast.success(value === "confirmed" ? `${row.name} is marked as coming.` : value === "callback" ? "Call back saved. They'll come up at that time." : "Saved.");
    onNext();
  });
  const text = (words: string, then?: () => void) => run(async () => {
    const sent = await send({ data: { ...ref, body: words } });
    if (!sent.ok) { toast.error(sent.message); return; }
    toast.success(sent.message);
    setBody("");
    onChanged();
    then?.();
  });
  const saveLater = () => {
    const [date, time] = (later ?? "").split("T");
    if (!date || !time) return;
    // The desk runs on Sydney time wherever this computer is.
    void result("callback", { callbackAt: localInstant(date, time, APP_TIMEZONE).toISOString() });
  };
  const done = () => { setDialog(null); onNext(); };

  return (
    <article className="at-card">
      <header className="at-head">
        <div>
          <h2>{row.name} <BizChip business={row.business} /></h2>
          <p className="at-when"><CalendarClock size={15} /> <b>{whenWords(row, desk.today)}</b> with {row.place}{c?.place.who ? ` (${c.place.who})` : ""}{c?.place.zoom ? ", on Zoom" : ""}</p>
          <p className="at-muted">{phoneWords(row.phone)}{row.rep ? ` · Booked by ${row.rep}` : ""}</p>
        </div>
        <span className={`at-said ${row.said === "yes_text" || row.said === "yes_phone" ? "yes" : ""}`}>{noshow ? "Didn't show" : c?.status === "cancelled" ? "Cancelled" : SAID_LABEL[row.said]}</span>
      </header>

      {live ? <LiveCall device={device} name={row.name} /> : (
        <div className="at-callbar">
          <button type="button" className="at-call" disabled={busy || !row.phone || noLine || busyElsewhere || device.status !== "ready"} onClick={() => void call()}><Phone size={17} /> Call {row.name.split(/\s+/)[0]}</button>
          <span className="at-muted">{noLine ? "Your phone number isn't set up yet. Ask Peter to add it." : busyElsewhere ? "You're on another call." : device.status === "ready" ? (desk.me.line ? `Calls from your number, ${phoneWords(desk.me.line)}` : "Calls from the shared number") : device.status === "ringing-incoming" ? "Someone is ringing you." : <>Phone is getting ready. <button type="button" className="at-link" onClick={() => device.retry()}>Try again</button></>}</span>
        </div>
      )}
      {row.textedYes && upcoming && <div className="at-reply">They texted: <q>{row.lastReply}</q> <button type="button" className="at-btn primary" disabled={busy} onClick={() => void result("confirmed", { byText: true })}>Yes, mark them as coming</button></div>}
      {!row.textedYes && row.call.reason === "replied" && row.lastReply && <div className="at-reply">They texted: <q>{row.lastReply}</q></div>}

      {missed ? (
        <section className="at-box">
          <h3>No answer. Send them a quick text?</h3>
          <p className="at-text">{texts[0]!.text}</p>
          <div className="at-actions">
            <button type="button" className="at-btn primary" disabled={busy || c?.noTexts} onClick={() => void text(texts[0]!.text, onNext)}><Send size={14} /> Send and go to next person</button>
            <button type="button" className="at-btn" disabled={busy} onClick={onNext}>Skip, next person</button>
          </div>
          {c?.noTexts && <p className="at-warn">They asked for no texts, so only call.</p>}
        </section>
      ) : (upcoming || noshow) && (
        <section className="at-box">
          <h3>How did it go?</h3>
          <div className="at-actions">
            {upcoming && <button type="button" className="at-btn primary" disabled={busy} onClick={() => void result("confirmed")}>They&apos;re coming</button>}
            {noshow && !c?.refunded && <button type="button" className="at-btn primary" disabled={busy || !c} onClick={() => setDialog("move")}>Book a new time</button>}
            <button type="button" className="at-btn" disabled={busy} onClick={() => void result("no_answer")}>No answer</button>
            <button type="button" className="at-btn" disabled={busy} onClick={() => void result("voicemail")}>Left a voicemail</button>
            <button type="button" className="at-btn" disabled={busy} aria-expanded={later !== null} onClick={() => setLater(later === null ? "" : null)}>Call back later</button>
            <button type="button" className="at-btn" disabled={busy} onClick={() => void result("wrong_number")}>Wrong number</button>
            {noshow && <button type="button" className="at-btn" disabled={busy} onClick={() => void result("declined")}>Doesn&apos;t want to rebook</button>}
          </div>
          {later !== null && <div className="at-later"><label>When? (Sydney time) <input type="datetime-local" value={later} onChange={(e) => setLater(e.target.value)} /></label><button type="button" className="at-btn primary" disabled={busy || !later} onClick={saveLater}>Save call back</button></div>}
          {upcoming && <div className="at-actions second"><button type="button" className="at-btn" disabled={busy || !c} onClick={() => setDialog("move")}>Move to a new time</button><button type="button" className="at-btn danger" disabled={busy || !c} onClick={() => setDialog("cancel")}>Cancel the appointment</button></div>}
          {noshow && c?.refunded && <p className="at-warn">Their deposit was refunded, so Peter needs to rebook them.</p>}
        </section>
      )}
      {row.state === "unmarked" && open && <section className="at-box"><h3>Did they show up?</h3><p>Only {row.business === "hair" ? "the clinic" : "the firm"} or Peter can mark this. Ring {row.business === "hair" ? "the clinic" : "the firm"} and ask them to mark it in their portal.</p><p><b>{c?.place.name ?? row.place}</b> · {c ? phoneWords(c.place.phone) : "Loading…"}</p></section>}
      {c?.status === "cancelled" && <section className="at-box"><p>This booking was cancelled and they&apos;ve been in touch since. If they want a new time, pass them to {row.rep ?? "the sales team"}.</p></section>}

      <section className="at-box">
        <h3>Text {row.name.split(/\s+/)[0]}</h3>
        {c?.noTexts ? <p className="at-warn">They asked for no texts, so only call.</p> : <>
          <div className="at-quick">{texts.map((t) => <button type="button" key={t.label} onClick={() => setBody(t.text)}>{t.label}</button>)}</div>
          <textarea rows={3} maxLength={800} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a text, or pick one above" aria-label="Text message" />
          <div className="at-actions"><button type="button" className="at-btn primary" disabled={busy || !body.trim() || noLine} onClick={() => void text(body.trim())}><Send size={14} /> Send text</button></div>
        </>}
      </section>

      {client.isError ? <div className="at-box" role="alert">{errorText(client.error)} <button type="button" className="at-link" onClick={() => void client.refetch()}>Try again</button></div>
        : !c ? <div className="at-box at-muted" role="status">Loading their history…</div> : <History client={c} />}

      {dialog === "move" && c && (row.business === "hair"
        ? <BookingRescheduleDialog appointmentId={row.appointmentId} onClose={() => setDialog(null)} rebook={noshow ? (input) => rebook({ data: input }) : undefined}
            onSaved={() => { if (noshow) return done(); void moved({ data: ref }).catch((e) => toast.warning(`Moved, but not marked as coming: ${errorText(e)}`)).finally(done); }} />
        : <LegalTimeDialog row={row} today={desk.today} rebook={noshow} onClose={() => setDialog(null)} onSaved={done} />)}
      {dialog === "cancel" && <CancelDialog row={row} today={desk.today} onClose={() => setDialog(null)} onSaved={done} />}
    </article>
  );
}

function LiveCall({ device, name }: { device: Device; name: string }) {
  const [, tick] = useState(0);
  const [muted, setMuted] = useState(false);
  const [keys, setKeys] = useState(false);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(t); }, []);
  const s = device.activeCallStartedAt ? Math.max(0, Math.floor((Date.now() - device.activeCallStartedAt) / 1000)) : 0;
  return (
    <div className="at-live" role="status">
      <span className="at-live-text"><b>{device.status === "connecting" ? `Ringing ${name}…` : `On the phone with ${name}`}</b> {device.status === "in-call" && `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>
      <button type="button" className="at-btn" onClick={() => { device.mute(!muted); setMuted(!muted); }}>{muted ? <MicOff size={14} /> : <Mic size={14} />} {muted ? "Unmute" : "Mute"}</button>
      <button type="button" className="at-btn" aria-expanded={keys} onClick={() => setKeys(!keys)}>Keypad</button>
      <button type="button" className="at-btn hang" onClick={() => device.hangup()}><PhoneOff size={14} /> Hang up</button>
      {keys && <div className="at-keys">{"123456789*0#".split("").map((k) => <button type="button" key={k} onClick={() => device.sendDtmf(k)}>{k}</button>)}</div>}
    </div>
  );
}

function History({ client: c }: { client: Client }) {
  const [all, setAll] = useState(false);
  const shown = all ? c.items : c.items.slice(0, 12);
  return (
    <>
      {c.notes.length > 0 && <section className="at-box"><h3>What we know</h3>{c.notes.map((n) => <details key={n.label}><summary>{n.label}</summary><p className="at-pre">{n.text}</p></details>)}{c.place.address && <p className="at-muted">Address: {c.place.address}</p>}</section>}
      <section className="at-box">
        <h3>Texts, calls and Ruby</h3>
        {!c.items.length && <p className="at-muted">Nothing yet.</p>}
        <ol className="at-items">{shown.map((i) => <HistoryItem key={`${i.type}:${i.id}`} item={i} client={c} />)}</ol>
        {c.items.length > shown.length && <button type="button" className="at-link" onClick={() => setAll(true)}>Show all {c.items.length}</button>}
      </section>
    </>
  );
}
function HistoryItem({ item: i, client: c }: { item: Item; client: Client }) {
  const long = (i.type === "call" || i.type === "ruby") && !!i.body;
  return (
    <li className={`at-item ${i.type} ${i.out ? "" : "in"}`}>
      <span className="at-item-top"><b>{i.title}</b>{i.seconds ? ` · ${Math.floor(i.seconds / 60)}m ${i.seconds % 60}s` : ""}<time dateTime={i.at}>{stamp(i.at)}</time></span>
      {i.body && (long ? <details><summary>Read what was said</summary><p className="at-pre">{i.body}</p></details> : <p className="at-pre">{i.body}</p>)}
      {i.recording && <Recording item={i} client={c} />}
    </li>
  );
}
function Recording({ item, client }: { item: Item; client: Client }) {
  const get = useServerFn(getRecording);
  const direct = item.recording?.startsWith("https://") ? item.recording : null;
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  useEffect(() => () => { if (src?.startsWith("blob:")) URL.revokeObjectURL(src); }, [src]);
  if (src) return <audio controls autoPlay src={src} aria-label="Call recording" />;
  const play = async () => {
    if (direct) { setSrc(direct); return; }
    setState("loading");
    try {
      const response = (await get({ data: { business: client.business, id: client.id, source: item.recording as "hair" | "legal", callId: item.id } })) as unknown as Response;
      const blob = await response.blob();
      if (!response.ok || !blob.size) throw new Error("empty");
      setSrc(URL.createObjectURL(blob));
    } catch { setState("error"); }
  };
  return <button type="button" className="at-link" disabled={state === "loading"} onClick={() => void play()}>{state === "loading" ? "Loading recording…" : state === "error" ? "Couldn't load it. Try again" : "Play recording"}</button>;
}
