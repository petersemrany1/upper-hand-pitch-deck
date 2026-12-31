import { GOAL } from "@/lib/attendance/model";
import { percent } from "./bits";

/** The track ends at the goal. Keep displaying the actual show rate even above it. */
export function GoalBanner({ now }: { now: number | null }) {
  const current = percent(now);
  const progress = Math.min(Math.max(now ?? 0, 0), GOAL);
  const reached = progress === GOAL;
  const description = now === null ? "No results yet" : `${current} show rate this month. Goal ${GOAL}%.`;
  return (
    <section className="at-goal" aria-label="Monthly show rate">
      <div className="at-goal-now">
        <span>Show rate this month</span>
        {now === null ? <strong>No results yet</strong> : <b>{current}</b>}
      </div>
      <div className="at-goal-target">
        <span>{reached ? "Goal reached" : "Goal"}</span>
        <b>{GOAL}%</b>
      </div>
      <div className="at-goal-bar" role="progressbar" aria-label="Progress towards the monthly show rate goal"
        aria-valuemin={0} aria-valuemax={GOAL} aria-valuenow={now === null ? undefined : progress}
        aria-valuetext={description}>
        <i style={{ width: `${Number(((progress * 100) / GOAL).toFixed(2))}%` }} />
      </div>
    </section>
  );
}
