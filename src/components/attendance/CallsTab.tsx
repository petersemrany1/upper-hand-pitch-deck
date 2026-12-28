import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, PhoneIncoming, Search } from "lucide-react";
import { toast } from "sonner";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { firstName } from "@/lib/attendance/flow";
import { SAID_LABEL } from "@/lib/attendance/model";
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
/** Who is next: the call list first, then missed visits, minus anyone just done or skipped. */
export function nextUp(rows: DeskRow[], finished: Record<string, number>, skipped: readonly string[], loadedAt: number): DeskRow[] {
  const [now, missed] = groupRows(rows);
  return [...now!.rows, ...missed!.rows].filter((r) => !skipped.includes(r.key) && (finished[r.key] ?? 0) < loadedAt);
}

type Props = { desk: Desk; loadedAt: number; view: "calls" | "everyone" | "results"; onView(v: "calls" | "everyone"): void };
export function CallsTab(props: Props) {
  return <Work {...props} device={useTwilioDevice(true)} />;
}

export function Work({ desk, loadedAt, view, onView, device }: Props & { device: Device }) {
  const queries = useQueryClient();
  const [started, setStarted] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [finished, setFinished] = useState<Record<string, number>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const queue = useMemo(() => nextUp(desk.rows, finished, skipped, loadedAt), [desk.rows, finished, skipped, loadedAt]);
  // The open person stays put when the list refreshes, even once they've left it.
  const kept = useRef<DeskRow | null>(null);
  const row = (picked ? desk.rows.find((r) => r.key === picked) ?? (kept.current?.key === picked ? kept.current : null) : null) ?? (started ? queue[0] ?? null : null);
  useEffect(() => { kept.current = row; if (row && picked !== row.key) setPicked(row.key); }, [row, picked]);

  const ringing = device.status === "ringing-incoming" ? device.incomingFrom : null;
  const caller = ringing ? desk.rows.find((r) => last9(r.phone) === last9(ringing)) : undefined;
  const answered = device.status === "in-call" ? desk.rows.find((r) => last9(r.phone) === last9(device.activePhone)) : undefined;
  // Answering someone's call-back brings up that person.
  useEffect(() => { if (answered && answered.key !== picked) { setPicked(answered.key); onView("calls"); } }, [answered?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => void queries.invalidateQueries({ queryKey: ["attendance"] });
  const open = (key: string) => {
    if (onCall(device)) { toast.info("Finish the call you're on first."); return; }
    setPicked(key); onView("calls");
  };
  const next = () => { if (row) setFinished((d) => ({ ...d, [row.key]: Date.now() })); setPicked(null); setStarted(true); refresh(); };
  const groups = groupRows(desk.rows), later = groups[2]!.rows.length, unmarked = groups[3]!.rows;
  const skip = () => {
    const at = unmarked.findIndex((r) => r.key === row?.key);
    if (row && queue.some((r) => r.key === row.key)) setSkipped((s) => [...s, row.key]);
    // Checking who showed up runs through that list; anyone else goes back to the calls.
    setPicked(at >= 0 ? unmarked[at + 1]?.key ?? null : null); setStarted(true);
  };
  const passed = desk.rows.filter((r) => skipped.includes(r.key) && r.call.callNow && (finished[r.key] ?? 0) < loadedAt).length;
  const left = queue.length;
  const hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false }));

  return (
    <>
      {ringing && <div className="at-ringing" role="status"><PhoneIncoming size={18} /><span>{caller ? <><b>{caller.name}</b> is ringing you back.</> : <><b>{phoneWords(ringing)}</b> is ringing you.</>} Answer at the top of the screen.</span></div>}
      <div className="at-stage" hidden={view !== "calls"}>
        {row ? <>
          <p className="at-left">{!queue.some((r) => r.key === row.key) ? "" : left === 1 ? "Last one" : `${left} people to go`}</p>
          <Person key={row.key} row={row} desk={desk} device={device} onNext={next} onSkip={skip} onChanged={refresh} />
        </> : !started && queue.length ? (
          <article className="at-person">
            <h2>Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, {firstName(desk.me.name)}</h2>
            <p className="at-why">{queue.length === 1 ? "1 person needs a call." : `${queue.length} people need a call.`} We&apos;ll show you who to ring and what to say, one at a time.</p>
            <button type="button" className="at-big go" onClick={() => setStarted(true)}>Start</button>
          </article>
        ) : (
          <article className="at-person">
            <h2>{passed ? "Nearly done" : "You're all done for now"}</h2>
            <p className="at-why">{passed ? `You skipped ${passed === 1 ? "1 person" : `${passed} people`}.` : later ? `${later === 1 ? "1 person needs" : `${later} people need`} another call later. They'll come up here by themselves.` : "New people will come up here by themselves."}</p>
            {passed > 0 && <button type="button" className="at-big go" onClick={() => { setSkipped([]); setStarted(true); }}>Go back to them</button>}
            {!passed && unmarked.length > 0 && <button type="button" className="at-big soft" onClick={() => open(unmarked[0]!.key)}>Check who showed up ({unmarked.length})</button>}
          </article>
        )}
      </div>
      <div hidden={view !== "everyone"}><Everyone groups={groups} today={desk.today} onOpen={open} /></div>
    </>
  );
}

function Everyone({ groups, today, onOpen }: { groups: Group[]; today: string; onOpen(key: string): void }) {
  const [search, setSearch] = useState("");
  const words = search.trim().toLowerCase(), digits = search.replace(/\D/g, "").replace(/^(61|0)/, "");
  const match = (r: DeskRow) => !words || r.name.toLowerCase().includes(words) || (digits.length >= 3 && last9(r.phone).includes(digits));
  const shown = groups.map((g) => ({ ...g, rows: g.rows.filter(match) })).filter((g) => g.rows.length);
  return (
    <div className="at-everyone">
      <label className="at-search"><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find someone by name or phone" aria-label="Find someone by name or phone" /></label>
      {!shown.length && <p className="at-none">{words ? "Nobody by that name or number." : "Nobody here yet."}</p>}
      {shown.map((g) => (
        <section key={g.id}>
          <h2>{g.title} <span>{g.rows.length}</span></h2>
          {g.rows.map((r) => (
            <button type="button" key={r.key} className="at-row" onClick={() => onOpen(r.key)}>
              <span><b>{r.name}</b> <BizChip business={r.business} /><small>{whenWords(r, today)}, {r.place}</small></span>
              <em>{g.id === "coming" ? (r.said === "nothing" ? "No reply yet" : SAID_LABEL[r.said]) : g.id === "unmarked" ? "Not marked yet" : r.textedYes ? "Texted yes" : r.call.note}</em>
              <ChevronRight size={16} />
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
