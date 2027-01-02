import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, PhoneIncoming, Search } from "lucide-react";
import { toast } from "sonner";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import type { Biz } from "@/lib/attendance/model";
import { BizChip, last9, phoneWords, whenWords } from "./bits";
import { callTime } from "@/lib/attendance/flow";
import { readiness, REPLY_WINDOW } from "@/lib/attendance/readiness";
import { ReplyBell, type ReplyTarget } from "./ReplyBell";
import { Calendar } from "./Calendar";
import { onCall, Person, type Device } from "./Person";

type Group = { id: "save" | "booked" | "review" | "coming" | "missed"; title: string; rows: DeskRow[] };
const gotInTouch = (r: DeskRow) => r.call.callNow && (r.call.reason === "rang_back" || r.call.reason === "replied");
/** Built around one question: how do we get the people coming up to show up? */
export function groupRows(rows: DeskRow[]): Group[] {
  const booked = rows.filter((r) => r.callbackAt !== null && r.call.reason === "callback").sort((a, b) => a.callbackAt! - b.callbackAt!);
  const rest = rows.filter((r) => !booked.includes(r));
  const urgent = rest.filter(r => r.list === "call" && r.urgent && (r.call.callNow || r.call.reason === "waiting"));
  const review = rest.filter(r => !urgent.includes(r) && (r.list === "wrote_back" ||
    (r.state === "upcoming" && (r.list === "call" || readiness(r).tone === "warn"))));
  return [
    { id: "save", title: "Urgent", rows: urgent },
    { id: "booked", title: "Scheduled calls", rows: booked },
    { id: "review", title: "Needs review", rows: review },
    { id: "coming", title: "Coming up", rows: rest.filter((r) => r.list === "coming" && !review.includes(r)) },
    { id: "missed", title: "Missed their visit", rows: rest.filter((r) => r.list === "noshow").sort((a, b) => Number(gotInTouch(b)) - Number(gotInTouch(a)) || (b.at ?? 0) - (a.at ?? 0)) },
  ];
}
/** Who is next: calls booked for now, then the people to save, minus anyone just done. Missed visits are never pushed. */
export function nextUp(rows: DeskRow[], finished: Record<string, number>, loadedAt: number): DeskRow[] {
  const [save, booked, review] = groupRows(rows);
  return [...booked!.rows, ...save!.rows, ...review!.rows].filter((r) => r.call.callNow && (finished[r.key] ?? 0) < loadedAt);
}
/** The one word or two that says where someone is up to. */
function mark(r: DeskRow): { text: string; tone: string } {
  if (r.list === "noshow" || r.list === "wrote_back") return r.call.reason === "rang_back" ? { text: "Rang you", tone: "warn" } : r.call.reason === "replied" ? { text: "Texted you", tone: "warn" } : { text: r.tries ? "Tried" : "", tone: "" };
  return readiness(r);
}

type Props = { desk: Desk; loadedAt: number; hidden: boolean; calendar?: boolean; onBusiness?(business: Biz): void; onShow(): void };
export function CallsTab(props: Props) {
  const [reply, setReply] = useState<ReplyTarget | null>(null);
  const device = useTwilioDevice(true);
  return <>
    <ReplyBell desk={props.desk} onOpen={setReply} />
    <Work {...props} device={device} reply={reply} onHandled={setReply} />
  </>;
}

/** The list on the left, the person on the right. */
export function Work({ desk, loadedAt, hidden, calendar, onBusiness, onShow, device, reply, onHandled }: Props & { device: Device; reply?: ReplyTarget | null; onHandled?(value: null): void }) {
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

  // Match the separate script tab to the booking the team member is viewing.
  const visibleBusiness = !hidden && !calendar ? row?.business : undefined;
  useEffect(() => {
    if (visibleBusiness) onBusiness?.(visibleBusiness);
  }, [visibleBusiness, onBusiness]);

  const ringing = device.status === "ringing-incoming" ? device.incomingFrom : null;
  const number = last9(ringing || (device.status === "in-call" ? device.activePhone : null));
  const matches = number ? desk.rows.filter((r) => last9(r.phone) === number) : [];
  const shared = matches.some((r) => r.business !== matches[0]?.business);
  // Keep an open booking on its own script. Never pick a business from the order of phone matches.
  const caller = shared ? undefined : matches[0];
  const answered = device.status === "in-call" ? matches.find((r) => r.key === row?.key) ?? caller : undefined;
  // Answering someone's call-back brings up that person.
  useEffect(() => { if (answered && (answered.key !== picked || calendar)) { setPicked(answered.key); setOnPhone(true); onShow(); } }, [answered?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => void queries.invalidateQueries({ queryKey: ["attendance"] });
  const open = (key: string) => {
    if (onCall(device) && key !== row?.key) { toast.info("Finish the call you're on first."); return; }
    setPicked(key); setOnPhone(true); onShow();
  };
  useEffect(() => {
    if (!reply) return;
    onHandled?.(null);
    if (onCall(device) && row?.key !== reply.key) {
      toast.info("Finish this call first. The message is waiting in Replies.");
      return;
    }
    const target = desk.rows.find(r => r.key === reply.key);
    if (!target) return;
    setPicked(target.key);
    setOnPhone(true);
    onShow();
    void queries.invalidateQueries({ queryKey: ["attendance", "client", target.business, target.appointmentId] });
    // A stale chat may still be mounted. Wait for the requested message.
    let tries = 0;
    const move = () => {
      const chat = document.querySelector<HTMLElement>(".at-main .at-chat");
      if (chat?.dataset.booking === target.business + ":" + target.appointmentId) {
        const message = Array.from(chat.querySelectorAll<HTMLElement>("[data-at-message]")).find(el => el.dataset.atMessage === reply.message);
        if (message || tries === 0) {
          (message ?? chat).scrollIntoView({ block: "center" });
          if (message) return true;
        }
      }
      return false;
    };
    const timer = setInterval(() => { if (move() || ++tries >= 30) clearInterval(timer); }, 150);
    // Keep the short scroll retry alive across the state transition, never across bookings.
    scrollTimer.current = timer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reply]);
  const scrollTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => () => clearInterval(scrollTimer.current), []);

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
  const ahead = desk.rows.filter((r) => r.state === "upcoming"), green = ahead.filter((r) => readiness(r).tone === "good").length;
  const done = (r: DeskRow) => (finished[r.key] ?? 0) >= loadedAt;
  const groups = groupRows(desk.rows).map((g) => ({ ...g, rows: g.rows.filter((r) => match(r) && !(done(r) && r.call.callNow)) })).filter((g) => g.rows.length);

  return (
    <div hidden={hidden}>
      {ringing && <div className="at-ringing" role="status"><PhoneIncoming size={18} /><span>{caller ? <><BizChip business={caller.business} /> <b>{caller.name}</b> is ringing you back.</> : <><b>{phoneWords(ringing)}</b> is ringing you.</>} Answer at the top of the screen.</span></div>}
      {shared && <div className="at-shared" role="status">
        <strong>This number has Hair and Legal bookings. Check which appointment they mean.</strong>
        {matches.map((r) => (
          <button key={r.key} type="button" aria-pressed={r.key === row?.key && !calendar}
            onClick={() => { setPicked(r.key); setOnPhone(true); onShow(); }}>
            <BizChip business={r.business} /> {r.name} · {whenWords(r, desk.today)}
          </button>
        ))}
      </div>}
      <div hidden={!calendar}><Calendar desk={desk} onOpen={open} onBusiness={!hidden && calendar ? onBusiness : undefined} /></div>
      <div hidden={!!calendar} className={`at-desk ${onPhone ? "open" : ""}`}>
        <aside className="at-list" aria-label="People">
          <label className="at-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find someone" aria-label="Find someone by name or phone" /></label>
          {!groups.length && <p className="at-none">{words ? "Nobody by that name or number." : "Nobody here yet."}</p>}
          {groups.map((g) => {
            const show = !!words || (toggled[g.id] ?? g.id !== "missed");
            return (
              <section key={g.id}>
                <button type="button" className="at-group" aria-expanded={show} onClick={() => setToggled((t) => ({ ...t, [g.id]: !show }))}>{g.title} <span>{g.rows.length}</span>{g.id === "missed" && !show && g.rows.some(gotInTouch) && <em>{g.rows.filter(gotInTouch).length} replied</em>}<ChevronDown size={16} /></button>
                {show && g.rows.map((r) => {
                  const m = g.id === "booked" ? { text: r.call.callNow ? "Call now" : "", tone: "warn" } : mark(r);
                  return <button type="button" key={r.key} className="at-row" data-at-business={r.business} aria-current={r.key === row?.key} onClick={() => open(r.key)}>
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
            : <article className="at-person"><div className="at-step"><h2>Nobody needs a call right now</h2><p className="at-why">{ahead.length ? `${green} of ${ahead.length} upcoming visits are green. Urgent opens ${REPLY_WINDOW / 60_000} minutes after a YES text is delivered without a reply. Call from 2pm local time.` : "New people come up here by themselves."}</p></div></article>}
        </div>
      </div>
    </div>
  );
}
