import { useEffect, useRef, useState } from "react";
import { GOAL, score, type Tally } from "@/lib/attendance/model";
import { ORANGE_START, rateZone } from "./rateZones";
import { percent } from "./bits";

export type Point = { key: string; label: string; full: string; t: Tally };
const H = 300, TOP = 26, BOTTOM = 34, LEFT = 46, RIGHT = 8, PAD = 28;

/** The share of people who showed, over time, against the goal. A rate, never a head count. */
export function RateChart({ points }: { points: Point[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e!.contentRect.width))));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const known = points.flatMap((p) => { const s = score(p.t); return s === null ? [] : [{ ...p, s }]; });
  if (known.length < 2) return <p className="at-muted">The graph starts once there are two results to compare.</p>;
  // Zoom in enough to see movement, but always say where the bottom is.
  const low = Math.max(0, Math.min(50, Math.floor((Math.min(...known.map((p) => p.s)) - 5) / 10) * 10));
  const x = (i: number) => LEFT + PAD + (i / (known.length - 1)) * (width - LEFT - RIGHT - 2 * PAD);
  const y = (v: number) => TOP + ((100 - v) / (100 - low)) * (H - TOP - BOTTOM);
  const ticks = Array.from({ length: Math.floor((100 - low) / 10) + 1 }, (_, i) => low + i * 10).filter((v) => v !== GOAL && (v - low) % (100 - low > 60 ? 20 : 10) === 0);
  const last = known.length - 1, few = known.length <= 7 && width > 460;
  // Keep each number off the line and off the goal: below it when the line comes down to it or the goal is close above.
  const under = (i: number) => (known[i]!.s < GOAL && known[i]!.s > GOAL - 12) || (i === last && known[i - 1]!.s > known[i]!.s);
  const every = Math.ceil(known.length / Math.max(2, Math.floor((width - LEFT - RIGHT) / 74)));
  const p = at === null ? null : known[at] ?? null;
  return (
    <div className="at-chart" ref={box} onPointerLeave={() => setAt(null)}>
      <svg width={width} height={H} role="img" aria-label={`Show-up rate over time. ${known.map((k) => `${k.full}: ${percent(k.s)}`).join(". ")}. Goal ${GOAL}%.`}
        onPointerMove={(e) => { const left = e.clientX - e.currentTarget.getBoundingClientRect().left; setAt(Math.max(0, Math.min(last, Math.round(((left - LEFT - PAD) / (width - LEFT - RIGHT - 2 * PAD)) * last)))); }}>
        <rect x={LEFT} y={y(ORANGE_START)} width={width - LEFT - RIGHT} height={y(low) - y(ORANGE_START)} fill="#c52e25" opacity={0.045} />
        <rect x={LEFT} y={y(GOAL)} width={width - LEFT - RIGHT} height={y(ORANGE_START) - y(GOAL)} fill="#f98414" opacity={0.13} />
        <rect x={LEFT} y={y(100)} width={width - LEFT - RIGHT} height={y(GOAL) - y(100)} fill="#0b7a4b" opacity={0.1} rx={4} />
        {ticks.map((v) => <g key={v}><line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} stroke="#ebecef" /><text x={LEFT - 10} y={y(v) + 4} textAnchor="end">{v}%</text></g>)}
        <line x1={LEFT} x2={width - RIGHT} y1={y(GOAL)} y2={y(GOAL)} stroke="#16181d" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={LEFT - 10} y={y(GOAL) + 4} textAnchor="end" className="strong">{GOAL}%</text>
        <text x={LEFT + 10} y={y(GOAL) - 8} className="strong">Goal</text>
        {p && <line x1={x(at!)} x2={x(at!)} y1={TOP} y2={H - BOTTOM} stroke="#a5a9b2" />}
        <polyline points={known.map((k, i) => `${x(i)},${y(k.s)}`).join(" ")} fill="none" stroke="#475569" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        {known.map((k, i) => <g key={k.key} data-zone={rateZone(k.s)}>
          <circle cx={x(i)} cy={y(k.s)} r={i === last || i === at ? 7 : 5} fill="var(--rate-ink)" stroke="#fff" strokeWidth={2} />
          {(few || i === last) && <text x={i === last ? x(i) + PAD : x(i)} y={y(k.s) + (under(i) ? 28 : -14)} textAnchor={i === last ? "end" : "middle"} className={i === last ? "now" : "strong"}>{percent(k.s)}</text>}
          {(last - i) % every === 0 && <text x={x(i)} y={H - 8} textAnchor="middle">{k.label}</text>}
        </g>)}
      </svg>
      {p && <div className="at-tip" style={{ left: Math.max(96, Math.min(width - 96, x(at!))), top: y(p.s) > 130 ? y(p.s) - 104 : y(p.s) + 18 }}><b>{percent(p.s)}</b><span>{p.full}</span><span>{p.t.showed} of {p.t.showed + p.t.noshow + p.t.cancelled} showed</span></div>}
    </div>
  );
}
