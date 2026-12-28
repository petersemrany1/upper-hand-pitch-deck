import { GOAL } from "@/lib/attendance/model";
import { percent } from "./bits";

/** The one number the whole job is about, on screen the whole time. */
export function GoalBanner({ now }: { now: number | null }) {
  const there = now !== null && now >= GOAL;
  return (
    <section className={`at-goal ${there ? "there" : ""}`} aria-label={`The goal is ${GOAL}% showing up. This month is at ${percent(now)}.`}>
      <p className="at-goal-target"><b>{GOAL}%</b><span>The goal: <br />people showing up</span></p>
      <div className="at-goal-bar" aria-hidden="true"><i style={{ width: `${now ?? 0}%` }} /><em style={{ left: `${GOAL}%` }} /></div>
      <p className="at-goal-now"><span>{there ? "We're there!" : "This month"} <br />{there ? "Keep it up" : "so far"}</span><b>{percent(now)}</b></p>
    </section>
  );
}
