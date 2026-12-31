import { useState, type ReactNode } from "react";
import { CalendarClock } from "lucide-react";
import { concerns } from "@/lib/attendance/concerns";
import type { Biz } from "@/lib/attendance/model";

type GuideProps = {
  business: Biz;
  when?: string;
  children: ReactNode;
  onTimes?: () => void;
};

export function CallGuide({ business, when = "[day] at [time]", children, onTimes }: GuideProps) {
  const [selected, select] = useState<number | null>(null);
  const options = concerns(business, when);
  const active = selected === null ? null : options[selected];
  return (
    <div className="at-guide">
      <div className="at-tabs small" role="group" aria-label="Call guide">
        <button type="button" aria-pressed={!active} onClick={() => select(null)}>Main script</button>
        <button type="button" aria-pressed={!!active} onClick={() => select(selected ?? 0)}>If they hesitate</button>
      </div>
      {!active ? children : <>
        <div className="at-concerns" role="group" aria-label="What’s getting in the way?">
          {options.map(({ label }, i) => <button type="button" key={label} aria-pressed={selected === i}
            onClick={() => select(i)}>{label}</button>)}
        </div>
        <div className="at-response" aria-live="polite" aria-atomic="true">
          <h3>{active.label}</h3>
          <p>“{active.ask}”</p>
          <small>Pause and listen. If it fits, follow up.</small>
          <p>“{active.follow}”</p>
          <aside>{active.note}</aside>
          {active.times && (onTimes
            ? <button type="button" className="at-btn primary" onClick={onTimes}><CalendarClock size={17} />See available times</button>
            : <small>Open their booking in Calendar and select “They need a new time” to see availability.</small>)}
        </div>
      </>}
    </div>
  );
}
