import { GOAL } from "@/lib/attendance/model";
import { rateZone, rateZones } from "./rateZones";
import { percent } from "./bits";

/** The track ends at the goal. Keep displaying the actual show rate even above it. */
export function GoalBanner({ now }: { now: number | null }) {
  const current = percent(now);
  const progress = Math.min(Math.max(now ?? 0, 0), GOAL);
  const reached = progress === GOAL;
  const zone = now === null ? null : rateZone(now);
  const description = zone ? `${current} show rate this month. ${rateZones[zone].label}. Goal ${GOAL}%.` : "No results yet";
  return (
    <section className="at-goal" data-zone={zone ?? "empty"} aria-label="Monthly show rate">
      <div className="at-goal-now">
        <span>Show rate this month</span>
        {zone ? <div className="at-goal-value"><b>{current}</b><strong>{rateZones[zone].label}</strong></div> : <strong>No results yet</strong>}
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
      <ul className="at-goal-key" aria-label="Show rate zones">
        {Object.entries(rateZones).map(([key, item]) => (
          <li key={key} data-zone={key} aria-current={key === zone ? "true" : undefined}>
            <span className="sr-only">{item.label} </span>{item.range}
          </li>
        ))}
      </ul>
    </section>
  );
}
