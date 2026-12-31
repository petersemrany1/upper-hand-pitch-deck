import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Check, Clock, Mic, MicOff, Phone, PhoneMissed, PhoneOff, X } from "lucide-react";
import { toast } from "sonner";
import { BookingRescheduleDialog } from "@/components/BookingRescheduleDialog";
import type { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { CallResult, Notice } from "@/lib/attendance/actions.server";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { beginCall, finishMove, getClient, saveCallResult, saveHairRebook, textBooking } from "@/lib/attendance/desk.functions";
import { answers, brief, callbackChoices, firstName, script, type AnswerId } from "@/lib/attendance/flow";
import { dayWords, missedTexts, quickTexts, timeWords } from "@/lib/attendance/messages";
import { localInstant } from "@/legal/lib/appointment-reminders";
import { APP_TIMEZONE } from "@/lib/timezone";
import { BizChip, errorText, last9, phoneWords, whenWords } from "./bits";
import { CancelDialog, LegalTimeDialog } from "./Dialogs";
import { PhoneMark } from "./Calendar";
import { CallGuide } from "./CallGuide";
import { Chat } from "./Chat";

export type Device = ReturnType<typeof useTwilioDevice>;
export const onCall = (d: Pick<Device, "status">) => d.status === "connecting" || d.status === "in-call";
type Step = { at: "main" } | { at: "later" } | { at: "text" } | { at: "done"; title: string; note: string };
const ICON: Record<AnswerId, typeof Check> = { confirmed: Check, again: Check, move: CalendarClock, cancel: X, declined: X, callback: Clock, no_answer: PhoneMissed };

/** Who they are, a call button and one tap for what they said, beside every text and call so far. */
export function Person({ row, desk, device, onNext, onChanged }: { row: DeskRow; desk: Desk; device: Device; onNext(): void; onChanged(): void }) {
  const load = useServerFn(getClient), begin = useServerFn(beginCall), save = useServerFn(saveCallResult), send = useServerFn(textBooking), moved = useServerFn(finishMove), rebook = useServerFn(saveHairRebook);
  const ref = { business: row.business, id: row.appointmentId };
  const client = useQuery({ queryKey: ["attendance", "client", row.business, row.appointmentId], queryFn: () => load({ data: ref }), refetchInterval: 30_000 });
  const [step, setStep] = useState<Step>({ at: "main" });
  const [busy, setBusy] = useState(false);
  const [rang, setRang] = useState(false);
  const [dialog, setDialog] = useState<"move" | "cancel" | null>(null);
  const [own, setOwn] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const c = client.data, f = firstName(row.name), noshow = row.state === "noshow";
  const side = row.business === "hair" ? "clinic" : "firm";
  const live = onCall(device) && last9(device.activePhone) === last9(row.phone);
  const elsewhere = onCall(device) && !live;
  const noLine = !desk.me.line && !desk.me.admin;
  const b = brief(row);
  useEffect(() => { if (live) setRang(true); }, [live]);
  useEffect(() => { if (step.at !== "main") heading.current?.focus({ preventScroll: true }); }, [step.at]);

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
  const finish = (title: string, note: string, notified = false) => {
    setDialog(null);
    // Mid-call they still need to say goodbye. Otherwise straight on to the next person.
    if (live) { setStep({ at: "done", title, note }); onChanged(); return; }
    if (!notified) toast.success(title, { description: note });
    onNext();
  };
  // The dialog has already shown the actual delivery result. Keep that same result in view on a live call.
  const booked = (notice: Notice, date: string, time: string) => {
    finish(`Booked for ${dayWords(date)} at ${timeWords(time)}`, notice.message, true);
  };
  const result = (value: CallResult, title: string, note: string, extra: { phoneGreen?: { date: string; time: string }; callbackAt?: string } = {}) => run(async () => {
    await save({ data: { ...ref, result: value, ...extra } });
    finish(title, note);
  });
  const answer = (id: AnswerId) => {
    if (id === "confirmed") return void result("confirmed", `${f} marked green`, "Confirmed by phone.", { phoneGreen: { date: row.date, time: row.time } });
    if (id === "declined") return void result("declined", "Saved", `We won't ring ${f} again.`);
    if (id === "again") return finish(`Tell ${row.rep ?? "the sales team"}`, `Ask them to ring ${f} and book a new visit.`);
    if (id === "move" || id === "cancel") return setDialog(id);
    if (id === "callback") return setStep({ at: "later" });
    void run(async () => { if (live) device.hangup(); await save({ data: { ...ref, result: "no_answer" } }); setStep({ at: "text" }); onChanged(); });
  };
  const text = (words: string, then: () => void) => run(async () => {
    const sent = await send({ data: { ...ref, body: words } });
    if (!sent.ok) { toast.error(sent.message); return; }
    toast.success(sent.message);
    onChanged();
    then();
  });
  const later = (at: string, label: string) => void result("callback", "Call back saved", `${f} will come up again: ${label.charAt(0).toLowerCase()}${label.slice(1)}.`, { callbackAt: at });
  const about = { business: row.business, name: row.name, place: row.place, date: row.date, time: row.time };
  const texts = noshow ? missedTexts(about) : quickTexts(about), follow = texts[0]!.text;
  const cantCall = noLine ? "Your phone number isn't set up yet. Ask Peter to add it." : elsewhere ? "Finish the call you're on first." : null;
  const ready = device.status === "ready";
  const status = cantCall ?? (ready || live ? null : device.status === "ringing-incoming" ? "Someone is ringing you. Answer at the top." : <>Getting your phone ready. <button type="button" className="at-link" onClick={() => device.retry()}>Try again</button></>);
  const unmarked = b.kind === "unmarked";
  const upcoming = row.state === "upcoming";
  const current = c?.status === "open" && c.date === row.date && c.time === row.time;
  const lines = <div className="at-say">
    {upcoming && <small>Confirm who answered and that it’s private. Check the pass, deposit and provider title first. Pause after each question.</small>}
    {upcoming && c && !current ? <p>The booking changed. Refresh before confirming the details.</p>
      : script(row, desk.me.name, current ? c.callFacts : undefined).map(line => <p key={line}>{line}</p>)}
  </div>;

  const guide = upcoming && current
    ? <CallGuide business={row.business} when={whenWords(row, desk.today)} onTimes={() => setDialog("move")} onLater={() => setStep({ at: "later" })}>{lines}</CallGuide>
    : lines;

  return (
    <div className="at-two" data-at-business={row.business}>
    <article className="at-person">
      <BizChip business={row.business} full />
      {live && <LiveBar device={device} name={f} />}
      <div className="at-step" key={step.at}>
      {step.at === "main" && <>
        <header className="at-who">
          <h2>{row.name}</h2>
          <p>{whenWords(row, desk.today)}, {row.place}</p>
        </header>
        {live ? guide : <>
          <p className="at-why">{b.kind !== "call" && <b>{b.title}{/[?!.]$/.test(b.title) ? "" : "."} </b>}{b.why}</p>
          {b.quote && <blockquote className="at-bubble">{b.quote}</blockquote>}
          {upcoming && <details className="at-script"><summary>Call script</summary>{guide}</details>}
          {unmarked
            ? <button type="button" className="at-big go" disabled={!c?.place.phone || !!cantCall || !ready || onCall(device)} onClick={() => void run(() => device.call(c!.place.phone!, {}))}><Phone size={19} /> Call the {side}</button>
            : <button type="button" className="at-big go" disabled={busy || row.wrongNumber || !row.phone || !!cantCall || !ready} onClick={() => void call()}><Phone size={19} /> Call {f}</button>}
          {unmarked && onCall(device) ? <button type="button" className="at-big stop" onClick={() => device.hangup()}><PhoneOff size={19} /> Hang up</button> : status && <p className="at-status">{status}</p>}
          {unmarked && <p className="at-status">{c ? `${c.place.name}, ${c.place.phone ? phoneWords(c.place.phone) : "no phone number saved"}` : "Finding their number…"}</p>}
        </>}
        {!unmarked && <div className="at-answers" role="group" aria-label="What did they say?">
          <h3>What did they say?</h3>
          {answers(row).map(({ id, label }) => {
            if (id === "confirmed" && !live && !rang) return <PhoneMark key={id} row={row} />;
            const Icon = ICON[id]; return <button type="button" key={id} className={id} disabled={busy || ((id === "move" || id === "cancel") && (!c || (upcoming && !current)))} onClick={() => answer(id)}><Icon size={18} />{id === "confirmed" ? "Spoke by phone · Mark green" : label}</button>; })}
        </div>}
        {c && c.notes.length > 0 && <details className="at-notes"><summary>Notes</summary>{c.notes.map((n) => <div key={n.label}><h3>{n.label}</h3><p>{n.text}</p></div>)}{c.place.address && <div><h3>Address</h3><p>{c.place.address}</p></div>}{row.rep && <div><h3>Booked by</h3><p>{row.rep}</p></div>}</details>}
        {!row.wrongNumber && !unmarked && <button type="button" className="at-quiet" disabled={busy} onClick={() => void result("wrong_number", "Wrong number saved", `Ask ${row.rep ?? "the sales team"} for ${f}'s right number.`)}>Wrong number?</button>}
      </>}

      {step.at === "later" && <>
        <h2 ref={heading} tabIndex={-1}>When should we call {f}?</h2>
        <div className="at-answers">
          {callbackChoices(Date.now(), row.state === "upcoming" ? row.at : null).map((o) => <button type="button" key={o.label} disabled={busy} onClick={() => later(o.at, o.label)}><Clock size={19} />{o.label}</button>)}
        </div>
        <div className="at-own"><label>Another time (Sydney)<input type="datetime-local" value={own} onChange={(e) => setOwn(e.target.value)} /></label>
          {own && <button type="button" className="at-big go" disabled={busy} onClick={() => { const [d, t] = own.split("T"); if (d && t) later(localInstant(d, t, APP_TIMEZONE).toISOString(), "At the time you picked"); }}>Save</button>}</div>
        <button type="button" className="at-quiet" onClick={() => setStep({ at: "main" })}>Back</button>
      </>}

      {step.at === "text" && <>
        <h2 ref={heading} tabIndex={-1}>{c?.noTexts ? "No answer. That's OK" : `Send ${f} this text`}</h2>
        {c?.noTexts ? <><p className="at-why">They asked for no texts, so we&apos;ll just ring again.</p><button type="button" className="at-big go" onClick={onNext}>Next person</button></> : <>
          <blockquote className="at-bubble out">{follow}</blockquote>
          <button type="button" className="at-big go" disabled={busy || noLine} onClick={() => void text(follow, onNext)}>{busy ? "Sending…" : "Send and go to next person"}</button>
          <button type="button" className="at-quiet" disabled={busy} onClick={onNext}>Don&apos;t send</button>
        </>}
      </>}

      {step.at === "done" && <>
        <span className="at-tick"><Check size={30} /></span>
        <h2 ref={heading} tabIndex={-1}>{step.title}</h2>
        <p className="at-why">{step.note}{live ? " Say goodbye, then hang up." : ""}</p>
        <button type="button" className="at-big go" onClick={() => { if (live) device.hangup(); onNext(); }}>{live ? "Hang up and go to next person" : "Next person"}</button>
      </>}

      </div>

      {dialog === "move" && c && (row.business === "hair"
        ? <BookingRescheduleDialog serviceLabel={<BizChip business={row.business} full />} appointmentId={row.appointmentId} onClose={() => setDialog(null)} rebook={noshow ? (input) => rebook({ data: input }) : undefined}
            onSaved={(notice, date, time) => {
              const done = () => booked(notice, date, time);
              if (noshow) return done();
              void moved({ data: ref }).catch((e) => toast.warning(`Moved, but not marked as coming: ${errorText(e)}`)).finally(done);
            }} />
        : <LegalTimeDialog row={row} today={desk.today} rebook={noshow} onClose={() => setDialog(null)} onSaved={booked} />)}
      {dialog === "cancel" && <CancelDialog row={row} today={desk.today} onClose={() => setDialog(null)} onSaved={(notice) => finish("Visit cancelled", notice.message, true)} />}
    </article>
    <Chat row={row} today={desk.today} client={c} error={client.isError ? client.error : null} busy={busy} canText={!noLine} quick={texts} onRetry={() => void client.refetch()} onText={(words, sent) => void text(words, sent)} />
    </div>
  );
}

function LiveBar({ device, name }: { device: Device; name: string }) {
  const [, tick] = useState(0);
  const [muted, setMuted] = useState(false);
  const [keys, setKeys] = useState(false);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(t); }, []);
  const s = device.activeCallStartedAt ? Math.max(0, Math.floor((Date.now() - device.activeCallStartedAt) / 1000)) : 0;
  return (
    <div className="at-live">
      <span className="at-pulse" aria-hidden="true" />
      <b role="status">{device.status === "connecting" ? `Ringing ${name}…` : `Talking to ${name}`}</b>
      {device.status === "in-call" && <time>{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</time>}
      <button type="button" onClick={() => { device.mute(!muted); setMuted(!muted); }}>{muted ? <MicOff size={16} /> : <Mic size={16} />}{muted ? "Unmute" : "Mute"}</button>
      <button type="button" aria-expanded={keys} onClick={() => setKeys(!keys)}>Keypad</button>
      <button type="button" className="hang" onClick={() => device.hangup()}><PhoneOff size={16} />Hang up</button>
      {keys && <div className="at-keys">{"123456789*0#".split("").map((k) => <button type="button" key={k} onClick={() => device.sendDtmf(k)}>{k}</button>)}</div>}
    </div>
  );
}
