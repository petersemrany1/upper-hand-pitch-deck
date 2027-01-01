import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUp, Phone, PhoneIncoming } from "lucide-react";
import type { Client, Item } from "@/lib/attendance/actions.server";
import type { DeskRow } from "@/lib/attendance/desk.server";
import { getRecording } from "@/lib/attendance/desk.functions";
import { dayWords } from "@/lib/attendance/messages";
import { dayIn, daysBetween } from "@/lib/attendance/model";
import { APP_TIMEZONE } from "@/lib/timezone";
import { BizChip, errorText, phoneWords } from "./bits";

const clock = (at: string) => new Date(at).toLocaleTimeString("en-AU", { timeZone: APP_TIMEZONE, hour: "numeric", minute: "2-digit" });
const length = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} sec` : ""}` : `${s} sec`);
/** Oldest first and split by day, the way a phone shows it. */
export function byDay(items: readonly Item[], today: string): { day: string; items: Item[] }[] {
  const days: { date: string; day: string; items: Item[] }[] = [];
  for (const i of [...items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const date = dayIn(APP_TIMEZONE, Date.parse(i.at)), ago = daysBetween(date, today);
    if (days.at(-1)?.date !== date) days.push({ date, day: ago === 0 ? "Today" : ago === 1 ? "Yesterday" : dayWords(date), items: [] });
    days.at(-1)!.items.push(i);
  }
  return days;
}

type Props = { row: DeskRow; today: string; client: Client | undefined; error: unknown; busy: boolean; canText: boolean; quick: { label: string; text: string }[]; onRetry(): void; onText(words: string, sent: () => void): void };
/** Every text and call with them, like the messages on a phone. */
export function Chat({ row, today, client: c, error, busy, canText, quick, onRetry, onText }: Props) {
  const [body, setBody] = useState("");
  const scroller = useRef<HTMLDivElement>(null), atEnd = useRef(true), box = useRef<HTMLTextAreaElement>(null);
  const count = c?.items.length ?? 0;
  // Open on the newest message and follow new ones, unless they've scrolled up to read.
  useLayoutEffect(() => { const el = scroller.current; if (el && atEnd.current) el.scrollTop = el.scrollHeight; }, [count]);
  useLayoutEffect(() => { const el = box.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight + 2, 150)}px`; } }, [body]);
  const send = () => { atEnd.current = true; onText(body.trim(), () => setBody("")); };
  return (
    <section className="at-chat" data-booking={row.business + ":" + row.appointmentId} aria-label={`Texts and calls with ${row.name}`}>
      <header><b>{row.name}</b><span>{phoneWords(row.phone)}</span><BizChip business={row.business} /></header>
      <div className="at-feed" ref={scroller} tabIndex={0} onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {error && !c ? <p className="at-feed-note" role="alert">{errorText(error)} <button type="button" className="at-link" onClick={onRetry}>Try again</button></p>
          : !c ? <p className="at-feed-note" role="status">Loading…</p>
          : !count ? <p className="at-feed-note">No texts or calls yet.</p>
          : byDay(c.items, today).map((d) => <Fragment key={d.day}><h3>{d.day}</h3>{d.items.map((i) => <Entry key={`${i.type}:${i.id}`} item={i} client={c} />)}</Fragment>)}
      </div>
      <footer>
        {c?.noTexts ? <p className="at-feed-note">They asked for no texts, so only call.</p> : <>
          {!body && <div className="at-quick">{quick.map((t) => <button type="button" key={t.label} onClick={() => { setBody(t.text); box.current?.focus(); }}>{t.label}</button>)}</div>}
          <div className="at-compose">
            <textarea ref={box} rows={1} maxLength={800} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a text" aria-label="Write a text" />
            <button type="button" aria-label="Send text" disabled={busy || !canText || !body.trim()} onClick={send}><ArrowUp size={20} /></button>
          </div>
        </>}
      </footer>
    </section>
  );
}

function Entry({ item: i, client: c }: { item: Item; client: Client }) {
  if (i.type === "note") return <p className="at-event">{i.title}{i.body ? ` · ${i.body}` : ""} · {clock(i.at)}</p>;
  if (i.type === "text") return (
    <div data-at-message={i.out ? undefined : i.id} className={`at-msg ${i.out ? "out" : ""}`}>
      <p>{i.body}</p>
      <small>{clock(i.at)}{/not delivered/.test(i.title) && <b> · Not delivered</b>}</small>
    </div>
  );
  const Icon = i.out ? Phone : PhoneIncoming;
  return (
    <div className="at-callrow">
      <span className="at-callicon"><Icon size={16} /></span>
      <div>
        <b>{i.title}</b>
        <small>{clock(i.at)}{i.seconds ? ` · ${length(i.seconds)}` : ""}</small>
        {i.body && <details><summary>Read it</summary><p>{i.body}</p></details>}
        {i.recording && <Recording item={i} client={c} />}
      </div>
    </div>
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
  return <button type="button" className="at-link" disabled={state === "loading"} onClick={() => void play()}>{state === "loading" ? "Loading…" : state === "error" ? "Couldn't load. Try again" : "Listen"}</button>;
}
