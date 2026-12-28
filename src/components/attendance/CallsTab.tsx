import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, PhoneIncoming, Search } from "lucide-react";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { SAID_LABEL, type Biz } from "@/lib/attendance/model";
import { BizChip, phoneWords, whenWords } from "./bits";
import { ClientCard } from "./ClientCard";

type Group = { id: string; title: string; hint: string; rows: DeskRow[]; open: boolean };
const last9 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);

export function groupRows(rows: DeskRow[]): Group[] {
  const pick = (test: (r: DeskRow) => boolean) => rows.filter(test);
  const working = (r: DeskRow) => r.list === "call" || r.list === "wrote_back" || r.list === "noshow";
  return [
    { id: "now", title: "Call now", hint: "Haven't said yes. Soonest first.", rows: pick((r) => (r.list === "call" || r.list === "wrote_back") && r.call.callNow), open: true },
    { id: "missed", title: "Missed their visit", hint: "Ring them and book a new time.", rows: pick((r) => r.list === "noshow" && r.call.callNow).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), open: true },
    { id: "later", title: "Later", hint: "Tried already, or asked for another time.", rows: pick((r) => working(r) && !r.call.callNow), open: true },
    { id: "unmarked", title: "Not marked yet", hint: "The visit time has passed. Ask the clinic or firm if they showed.", rows: pick((r) => r.list === "unmarked"), open: false },
    { id: "coming", title: "Coming up", hint: "Said yes, or too early to call.", rows: pick((r) => r.list === "coming"), open: false },
  ];
}

export function CallsTab({ desk, business }: { desk: Desk; business: Biz | "both" }) {
  const device = useTwilioDevice(true);
  const queries = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => {
    const words = search.trim().toLowerCase(), digits = search.replace(/\D/g, "").replace(/^(61|0)/, "");
    return desk.rows.filter((r) => (business === "both" || r.business === business)
      && (!words || r.name.toLowerCase().includes(words) || (digits.length >= 3 && last9(r.phone).includes(digits))));
  }, [desk.rows, business, search]);
  const groups = useMemo(() => groupRows(rows), [rows]);
  const queue = [...groups[0]!.rows, ...groups[1]!.rows];
  // The open person stays put when the list refreshes, even if they just left it.
  const kept = useRef<DeskRow | null>(null);
  const row = desk.rows.find((r) => r.key === picked) ?? (kept.current?.key === picked ? kept.current : null) ?? queue[0] ?? null;
  useEffect(() => { kept.current = row; if (row && !picked) setPicked(row.key); }, [row, picked]);

  const ringing = device.status === "ringing-incoming" ? device.incomingFrom : null;
  const caller = ringing ? desk.rows.find((r) => last9(r.phone) === last9(ringing)) : undefined;
  useEffect(() => { if (caller) setPicked(caller.key); }, [caller?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => queries.invalidateQueries({ queryKey: ["attendance"] });
  const next = () => {
    const rest = queue.filter((r) => r.key !== row?.key);
    const from = queue.findIndex((r) => r.key === row?.key);
    setPicked((queue.slice(from + 1)[0] ?? rest[0])?.key ?? null);
    void refresh();
  };

  return (
    <div className="at-desk">
      <aside className="at-list" aria-label="People to call">
        <label className="at-search"><Search size={14} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find by name or phone" aria-label="Find by name or phone" /></label>
        {groups.map((g) => {
          const open = search ? true : (toggled[g.id] ?? g.open);
          return (
            <section key={g.id}>
              <button type="button" className="at-group" aria-expanded={open} onClick={() => setToggled((t) => ({ ...t, [g.id]: !open }))}>
                <span>{g.title}</span><b className={g.id === "now" && g.rows.length ? "hot" : ""}>{g.rows.length}</b><ChevronDown size={14} style={{ transform: open ? undefined : "rotate(-90deg)" }} />
              </button>
              {open && <p className="at-hint">{g.rows.length ? g.hint : g.id === "now" ? "Nobody to call right now. Nice work." : "Nobody here."}</p>}
              {open && g.rows.map((r) => (
                <button type="button" key={r.key} className="at-row" aria-current={r.key === row?.key} onClick={() => setPicked(r.key)}>
                  <span className="at-row-top"><strong>{r.name}</strong><BizChip business={r.business} /></span>
                  <span className="at-row-when">{whenWords(r, desk.today)} · {r.place}</span>
                  <span className={`at-row-note ${r.call.callNow ? "go" : ""}`}>
                    {g.id === "coming" ? (r.said === "nothing" ? "No reply yet, too early to call" : SAID_LABEL[r.said]) : g.id === "unmarked" ? "Waiting for showed or didn't show" : r.textedYes ? "Texted yes. Read it and mark them" : r.call.note}
                    {r.tries > 0 && g.id !== "coming" && g.id !== "unmarked" ? ` · ${r.tries} ${r.tries === 1 ? "try" : "tries"}` : ""}
                  </span>
                </button>
              ))}
            </section>
          );
        })}
      </aside>
      <div className="at-main">
        {ringing && <div className="at-ringing" role="status"><PhoneIncoming size={16} /> {caller ? <><b>{caller.name}</b> is ringing you back.</> : <>{phoneWords(ringing)} is ringing. They aren&apos;t on your list.</>} Answer at the top of the screen.</div>}
        {row ? <ClientCard key={row.key} row={row} desk={desk} device={device} onNext={next} onChanged={() => void refresh()} />
          : <div className="at-empty"><b>All clear.</b><p>Nobody needs a call right now. The list checks for new people by itself.</p></div>}
      </div>
    </div>
  );
}
