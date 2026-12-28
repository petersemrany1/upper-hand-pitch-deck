import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Client, Item } from "@/lib/attendance/actions.server";
import type { DeskRow } from "@/lib/attendance/desk.server";
import { getRecording } from "@/lib/attendance/desk.functions";
import { firstName } from "@/lib/attendance/flow";
import { missedTexts, quickTexts } from "@/lib/attendance/messages";
import { errorText, phoneWords, stamp, whenWords } from "./bits";

type Props = {
  row: DeskRow; today: string; client: Client | undefined; error: unknown; busy: boolean; canText: boolean;
  onRetry(): void; onClose(): void; onText(words: string, sent: () => void): void; onMove(): void; onCancel(): void; onWrongNumber(): void;
};
/** Everything that isn't the next step lives in here, out of the way. */
export function More({ row, today, client: c, error, busy, canText, onRetry, onClose, onText, onMove, onCancel, onWrongNumber }: Props) {
  const [body, setBody] = useState("");
  const f = firstName(row.name), noshow = row.state === "noshow", upcoming = row.state === "upcoming";
  const about = { business: row.business, name: row.name, place: row.place, date: row.date, time: row.time };
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="at-dialog at-more w-full overflow-y-auto sm:max-w-md">
        <SheetHeader><SheetTitle>{row.name}</SheetTitle><SheetDescription>{whenWords(row, today)}, {row.place}<br />{phoneWords(row.phone)}{row.rep ? ` · Booked by ${row.rep}` : ""}</SheetDescription></SheetHeader>
        {(upcoming || noshow) && <nav className="at-menu" aria-label="Other things you can do">
          <button type="button" disabled={busy || !c} onClick={onMove}>{noshow ? "Book a new time" : "Move to a new time"}<ChevronRight size={16} /></button>
          {upcoming && <button type="button" disabled={busy || !c} onClick={onCancel}>Cancel the visit<ChevronRight size={16} /></button>}
          {!row.wrongNumber && <button type="button" disabled={busy} onClick={onWrongNumber}>It&apos;s the wrong number<ChevronRight size={16} /></button>}
        </nav>}
        <section>
          <h3>Send {f} a text</h3>
          {c?.noTexts ? <p className="at-muted">They asked for no texts, so only call.</p> : <>
            <div className="at-quick">{(noshow ? missedTexts(about) : quickTexts(about)).map((t) => <button type="button" key={t.label} onClick={() => setBody(t.text)}>{t.label}</button>)}</div>
            <textarea rows={4} maxLength={800} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Pick one above or write your own" aria-label="Text message" />
            <button type="button" className="at-big soft" disabled={busy || !canText || !body.trim()} onClick={() => onText(body.trim(), () => setBody(""))}>Send text</button>
          </>}
        </section>
        {error ? <p role="alert">{errorText(error)} <button type="button" className="at-link" onClick={onRetry}>Try again</button></p> : !c ? <p className="at-muted" role="status">Loading their history…</p> : <History client={c} />}
      </SheetContent>
    </Sheet>
  );
}

function History({ client: c }: { client: Client }) {
  const [all, setAll] = useState(false);
  const shown = all ? c.items : c.items.slice(0, 6);
  return (
    <>
      {c.notes.length > 0 && <section><h3>Notes</h3>{c.notes.map((n) => <details key={n.label}><summary>{n.label}</summary><p className="at-pre">{n.text}</p></details>)}{c.place.address && <p className="at-muted">Address: {c.place.address}</p>}</section>}
      <section>
        <h3>History</h3>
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
