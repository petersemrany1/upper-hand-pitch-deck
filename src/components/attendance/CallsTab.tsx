import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, PhoneIncoming, Search } from "lucide-react";
import { toast } from "sonner";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { BizChip, last9, phoneWords, whenWords } from "./bits";
import { onCall, Person, type Device } from "./Person";

type Group = { id: "now" | "missed" | "later" | "unmarked" | "coming"; title: string; rows: DeskRow[] };
export function groupRows(rows: DeskRow[]): Group[] {
  const pick = (test: (r: DeskRow) => boolean) => rows.filter(test);
  const working = (r: DeskRow) => r.list === "call" || r.list === "wrote_back" || r.list === "noshow";
  return [
    { id: "now", title: "To call", rows: pick((r) => (r.list === "call" || r.list === "wrote_back") && r.call.callNow) },
    { id: "missed", title: "Missed their visit", rows: pick((r) => r.list === "noshow" && r.call.callNow).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)) },
    { id: "later", title: "Call again later", rows: pick((r) => working(r) && !r.call.callNow) },
    { id: "unmarked", title: "Did they show up?", rows: pick((r) => r.list === "unmarked") },
    { id: "coming", title: "Coming up", rows: pick((r) => r.list === "coming") },
  ];
}
/** Who is next: the call list first, then missed visits, minus anyone just done. */
export function nextUp(rows: DeskRow[], finished: Record<string, number>, loadedAt: number): DeskRow[] {
  const [now, missed] = groupRows(rows);
  return [...now!.rows, ...missed!.rows].filter((r) => (finished[r.key] ?? 0) < loadedAt);
}
const SHUT: Group["id"][] = ["later", "unmarked", "coming"];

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
            const show = !!words || (toggled[g.id] ?? !SHUT.includes(g.id));
            return (
              <section key={g.id}>
                <button type="button" className="at-group" aria-expanded={show} onClick={() => setToggled((t) => ({ ...t, [g.id]: !show }))}>{g.title} <span>{g.rows.length}</span><ChevronDown size={16} /></button>
                {show && g.rows.map((r) => (
                  <button type="button" key={r.key} className="at-row" aria-current={r.key === row?.key} onClick={() => open(r.key)}>
                    <b>{r.name}</b><BizChip business={r.business} />
                    <small>{whenWords(r, desk.today)}{r.textedYes && r.call.callNow ? <em>Texted yes</em> : r.call.reason === "rang_back" && r.call.callNow ? <em>Rang you</em> : r.call.reason === "replied" && r.call.callNow ? <em>Texted you</em> : null}</small>
                  </button>
                ))}
              </section>
            );
          })}
        </aside>
        <div className="at-main">
          <button type="button" className="at-back" onClick={() => setOnPhone(false)}><ArrowLeft size={16} /> Everyone</button>
          {row ? <Person key={row.key} row={row} desk={desk} device={device} onNext={next} onChanged={refresh} />
            : <article className="at-person"><div className="at-step"><h2>You&apos;re all done for now</h2><p className="at-why">New people will come up here by themselves.</p></div></article>}
        </div>
      </div>
    </div>
  );
}
