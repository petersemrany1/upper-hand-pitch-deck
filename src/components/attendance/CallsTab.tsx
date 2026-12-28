import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, PhoneIncoming, Search } from "lucide-react";
import { toast } from "sonner";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { BizChip, last9, phoneWords, whenWords } from "./bits";
import { callTime } from "@/lib/attendance/flow";
import { onCall, Person, type Device } from "./Person";

type Group = { id: "save" | "booked" | "coming" | "missed"; title: string; rows: DeskRow[] };
const gotInTouch = (r: DeskRow) => r.call.callNow && (r.call.reason === "rang_back" || r.call.reason === "replied");
/** Built around one question: how do we get the people coming up to show up? */
export function groupRows(rows: DeskRow[]): Group[] {
  const booked = rows.filter((r) => r.callbackAt !== null && r.call.reason === "callback").sort((a, b) => a.callbackAt! - b.callbackAt!);
  const rest = rows.filter((r) => !booked.includes(r));
  return [
    { id: "save", title: "Save these first", rows: rest.filter((r) => r.list === "call" || r.list === "wrote_back") },
    { id: "booked", title: "Scheduled calls", rows: booked },
    { id: "coming", title: "Coming up", rows: rest.filter((r) => r.list === "coming") },
    { id: "missed", title: "Missed their visit", rows: rest.filter((r) => r.list === "noshow").sort((a, b) => Number(gotInTouch(b)) - Number(gotInTouch(a)) || (b.at ?? 0) - (a.at ?? 0)) },
  ];
}
/** Who is next: calls booked for now, then the people to save, minus anyone just done. Missed visits are never pushed. */
export function nextUp(rows: DeskRow[], finished: Record<string, number>, loadedAt: number): DeskRow[] {
  const [save, booked] = groupRows(rows);
  return [...booked!.rows, ...save!.rows].filter((r) => r.call.callNow && (finished[r.key] ?? 0) < loadedAt);
}
/** The one word or two that says where someone is up to. */
function mark(r: DeskRow): { text: string; tone: "good" | "warn" | "" } {
  if (r.list === "noshow" || r.list === "wrote_back") return r.call.reason === "rang_back" ? { text: "Rang you", tone: "warn" } : r.call.reason === "replied" ? { text: "Texted you", tone: "warn" } : { text: r.tries ? "Tried" : "", tone: "" };
  if (r.list === "coming") return r.said === "yes_text" || r.said === "yes_phone" ? { text: "Said yes", tone: "good" } : { text: "No reply yet", tone: "" };
  if (r.wrongNumber) return { text: "Wrong number", tone: "" };
  if (r.textedYes) return { text: "Texted yes", tone: "good" };
  if (r.call.reason === "rang_back") return { text: "Rang you", tone: "warn" };
  if (r.call.reason === "replied") return { text: "Texted you", tone: "warn" };
  return r.call.callNow ? { text: "No yes yet", tone: "warn" } : { text: "Tried today", tone: "" };
}

type Props = { desk: Desk; loadedAt: number; hidden: boolean; onShow(): void };
export function CallsTab(props: Props) {
  return <Work {...props} device={useTwilioDevice(true)} />;
}

/** The list on the left, the person on the right. */
export function Work({ desk, loadedAt, hidden, onShow, device }: Props & { device: Device }) {
  const queries = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [onPhone, setOnPhone] = useState(false); // small screens show the list or the person, not both
  const [finished, setFinished] = useState<Record<string, number>>({});
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const queue = useMemo(() => nextUp(desk.rows, finished, loadedAt), [desk.rows, finished, loadedAt]);
  // The open person stays put when the list refreshes, even once they've left it.
  const kept = useRef<DeskRow | null>(null);
  const row = (picked ? desk.rows.find((r) => r.key === picked) ?? (kept.current?.key === picked ? kept.current : null) : null) ?? queue[0] ?? null;
  useEffect(() => { kept.current = row; if (row && picked !== row.key) setPicked(row.key); }, [row, picked]);

  const ringing = device.status === "ringing-incoming" ? device.incomingFrom : null;
  const caller = ringing ? desk.rows.find((r) => last9(r.phone) === last9(ringing)) : undefined;
  const answered = device.status === "in-call" ? desk.rows.find((r) => last9(r.phone) === last9(device.activePhone)) : undefined;
  // Answering someone's call-back brings up that person.
  useEffect(() => { if (answered && answered.key !== picked) { setPicked(answered.key); setOnPhone(true); onShow(); } }, [answered?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => void queries.invalidateQueries({ queryKey: ["attendance"] });
  const open = (key: string) => {
    if (onCall(device) && key !== row?.key) { toast.info("Finish the call you're on first."); return; }
    setPicked(key); setOnPhone(true);
  };
  const next = () => {
    const at = queue.findIndex((r) => r.key === row?.key), rest = queue.filter((r) => r.key !== row?.key);
    if (row) setFinished((d) => ({ ...d, [row.key]: Date.now() }));
    // Carry on down the list from where they are, then back to the top.
    setPicked((queue[at + 1] ?? rest[0])?.key ?? null);
    refresh();
  };
  const words = search.trim().toLowerCase(), digits = search.replace(/\D/g, "").replace(/^(61|0)/, "");
  const match = (r: DeskRow) => !words || r.name.toLowerCase().includes(words) || (digits.length >= 3 && last9(r.phone).includes(digits));
  const now = Date.now();
  const ahead = desk.rows.filter((r) => r.state === "upcoming"), yes = ahead.filter((r) => r.said === "yes_text" || r.said === "yes_phone").length;
  const done = (r: DeskRow) => (finished[r.key] ?? 0) >= loadedAt;
  const groups = groupRows(desk.rows).map((g) => ({ ...g, rows: g.rows.filter((r) => match(r) && !(done(r) && r.call.callNow)) })).filter((g) => g.rows.length);

  return (
    <div hidden={hidden}>
      {ringing && <div className="at-ringing" role="status"><PhoneIncoming size={18} /><span>{caller ? <><b>{caller.name}</b> is ringing you back.</> : <><b>{phoneWords(ringing)}</b> is ringing you.</>} Answer at the top of the screen.</span></div>}
      <div className={`at-desk ${onPhone ? "open" : ""}`}>
        <aside className="at-list" aria-label="People">
          <label className="at-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find someone" aria-label="Find someone by name or phone" /></label>
          {!groups.length && <p className="at-none">{words ? "Nobody by that name or number." : "Nobody here yet."}</p>}
          {groups.map((g) => {
            const show = !!words || (toggled[g.id] ?? g.id !== "missed");
            return (
              <section key={g.id}>
                <button type="button" className="at-group" aria-expanded={show} onClick={() => setToggled((t) => ({ ...t, [g.id]: !show }))}>{g.title} <span>{g.rows.length}</span>{g.id === "missed" && !show && g.rows.some(gotInTouch) && <em>{g.rows.filter(gotInTouch).length} got in touch</em>}<ChevronDown size={16} /></button>
                {show && g.rows.map((r) => {
                  const m = g.id === "booked" ? { text: r.call.callNow ? "Call now" : "", tone: "warn" } : mark(r);
                  return <button type="button" key={r.key} className="at-row" aria-current={r.key === row?.key} onClick={() => open(r.key)}>
                    <b>{r.name}</b><BizChip business={r.business} />
                    <small>{g.id === "booked" ? `Call ${callTime(r.callbackAt!, now).toLowerCase()}` : whenWords(r, desk.today)}<em className={m.tone}>{m.text}</em></small>
                  </button>;
                })}
              </section>
            );
          })}
        </aside>
        <div className="at-main">
          <button type="button" className="at-back" onClick={() => setOnPhone(false)}><ArrowLeft size={16} /> Everyone</button>
          {row ? <Person key={row.key} row={row} desk={desk} device={device} onNext={next} onChanged={refresh} />
            : <article className="at-person"><div className="at-step"><h2>Nobody needs a call right now</h2><p className="at-why">{ahead.length ? `${yes} of the ${ahead.length} people coming up ${yes === 1 ? "has" : "have"} said yes. The rest come up here by themselves when it's time to call.` : "New people come up here by themselves."}</p></div></article>}
        </div>
      </div>
    </div>
  );
}
