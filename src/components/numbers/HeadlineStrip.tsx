import type { CSSProperties, ReactNode } from "react";
import type { HeadlineTile } from "@/lib/headline-strip";
import { CARD, FAINT, INK, LABEL, MUTED } from "./format";

// The four numbers the owner reads first: bookings, shows, cost per lead and
// lead → booking, for the whole account in the chosen period.

const CSS = `
.headline-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0}
.headline-strip>div{padding:4px 18px;min-width:0}
.headline-strip>div+div{border-left:0.5px solid #ececea}
.headline-strip>div:first-child{padding-left:0}
@media (max-width:820px){
.headline-strip{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:18px}
.headline-strip>div{padding:0 12px}
.headline-strip>div:nth-child(odd){padding-left:0;border-left:0}
}
`;

export function HeadlineStrip({ period, tiles, controls, style }: { period: string; tiles: HeadlineTile[]; controls?: ReactNode; style?: CSSProperties }) {
  return (
    <section aria-label="Headline numbers" style={{ ...CARD, padding: "16px 22px 20px", ...style }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: INK }}>{period}</div>
        {controls}
      </div>
      <div className="headline-strip">
        {tiles.map((t) => (
          <div key={t.key}>
            <div style={{ ...LABEL, color: FAINT }}>{t.label}</div>
            <div style={{ fontSize: 40, fontWeight: 650, color: INK, letterSpacing: -1, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>
              {t.value}
            </div>
            <div style={{ fontSize: 12, color: MUTED, marginTop: 6, minHeight: 16 }}>{t.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
