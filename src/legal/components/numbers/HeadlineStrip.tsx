import type { ReactNode } from "react";
import type { HeadlineTile } from "@/lib/headline-strip";
import "./headline-strip.css";

// The four numbers the owner reads first: bookings, shows, cost per lead and
// lead → booking, for every location in the chosen period. Shown on every tab.
export function HeadlineStrip({
  period,
  tiles,
  controls,
  className,
}: {
  period: string;
  tiles: HeadlineTile[];
  controls?: ReactNode;
  className?: string;
}) {
  return (
    <section className={className ? `numbers-headline ${className}` : "numbers-headline"} aria-label="Headline numbers">
      <div className="numbers-headline-top">
        <strong>{period}</strong>
        {controls}
      </div>
      <div className="numbers-headline-tiles">
        {tiles.map((t) => (
          <div key={t.key}>
            <span>{t.label}</span>
            <strong>{t.value}</strong>
            <small>{t.sub}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
