import { useState, type ReactNode } from "react";
import { CalendarClock, Phone, Star } from "lucide-react";
import { concerns, type Concern } from "@/lib/attendance/concerns";
import type { Biz } from "@/lib/attendance/model";

type GuideProps = {
  business: Biz;
  when?: string;
  children: ReactNode;
  onTimes?: () => void;
  onLater?: () => void;
};

type Actions = Pick<GuideProps, "onTimes" | "onLater">;

function TimesButton({ onTimes }: Actions) {
  return onTimes
    ? <button type="button" className="at-btn primary" onClick={onTimes}><CalendarClock size={17} />See available times</button>
    : <small>Open their booking in Calendar and select “They need a new time” to see availability.</small>;
}

function CallbackGuide({ active, onTimes, onLater }: Actions & { active: Concern }) {
  const [path, setPath] = useState<"timing" | "unsure" | "busy">("timing");
  const callback = active.callback!;
  return (
    <>
      <small>If they’re busy, skip the opener and choose “Busy now”.</small>
      {path !== "busy" && <p>“{active.ask}”</p>}
      <div className="at-branches" role="group" aria-label="Why do they want to call back?">
        {([["timing", "Checking time"], ["unsure", "Having doubts"], ["busy", "Busy now"]] as const).map(([id, text]) =>
          <button type="button" key={id} aria-pressed={path === id} onClick={() => setPath(id)}>{text}</button>)}
      </div>
      {path === "timing" && <>
        <p>“{active.follow}”</p>
        <TimesButton onTimes={onTimes} />
      </>}
      {path === "unsure" && <>
        <p>“What was the main thing you wanted to find out when you booked?”</p>
        <small>Listen, then use their own words.</small>
        <p>“{callback.unsure}”</p>
      </>}
      {path === "busy" && <>
        <p>“{callback.busy}”</p>
        <aside>{active.note}</aside>
        {onLater
          ? <button type="button" className="at-btn primary" onClick={onLater}><Phone size={16} />Choose callback time</button>
          : <small>In their booking, select “They want a call later” to choose a time.</small>}
      </>}
    </>
  );
}

export function CallGuide({ business, when = "[day] at [time]", children, onTimes, onLater }: GuideProps) {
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
          {options.map(({ label, callback }, i) => <button type="button" key={label} aria-pressed={selected === i}
            className={callback ? "at-featured" : undefined} onClick={() => select(i)}>
            {callback && <Star size={14} aria-hidden="true" fill="currentColor" />}{label}
          </button>)}
        </div>
        <div className="at-response" key={active.label} aria-live="polite" aria-atomic="true">
          <h3>{active.label}</h3>
          {active.callback ? <CallbackGuide active={active} onTimes={onTimes} onLater={onLater} /> : <>
            <p>“{active.ask}”</p>
            {active.verifiedRate
              ? <div className="at-clinic-rate"><strong>Only if this clinic has confirmed the figure</strong><p>“{active.verifiedRate}”</p></div>
              : <small>Pause and listen. If it fits, follow up.</small>}
            <p>“{active.follow}”</p>
            <aside>{active.note}</aside>
            {active.times && <TimesButton onTimes={onTimes} />}
          </>}
        </div>
      </>}
    </div>
  );
}
