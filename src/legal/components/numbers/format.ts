// Ported from the Legal app (family-law-floater/src/components/numbers/format.ts). Re-run the port script to refresh.
import type { CSSProperties } from "react";
import { APP_TIMEZONE } from "@/legal/lib/timezone";

// Shared look + number formatting for the Numbers page. Kept in one place so
// every tab reads the same way.

export const FONT = "var(--font-body, system-ui), sans-serif";

export const CARD: CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 14,
  padding: 18,
};

export const INK = "var(--foreground)";
export const MUTED = "var(--muted-foreground)";
export const FAINT = "#8a8a86";
export const GREEN = "#2f6f4f";
export const AMBER = "#8a5a2b";
export const AMBER_DOT = "#c98a2e";
export const RED = "#b03030";
export const GREY_DOT = "#c2c2be";

export const LABEL: CSSProperties = {
  fontSize: 11,
  letterSpacing: 0.6,
  textTransform: "uppercase",
  color: FAINT,
  fontWeight: 500,
};

export const BIG: CSSProperties = {
  fontSize: 30,
  fontWeight: 600,
  color: INK,
  fontVariantNumeric: "tabular-nums",
  letterSpacing: -0.5,
  marginTop: 4,
  lineHeight: 1.1,
};

export const th2: CSSProperties = {
  padding: "8px 8px",
  fontWeight: 500,
  whiteSpace: "nowrap",
  fontSize: 11.5,
  color: FAINT,
  textAlign: "left",
};
export const th2r: CSSProperties = { ...th2, textAlign: "right" };
export const td2: CSSProperties = { padding: "9px 8px", whiteSpace: "nowrap", fontSize: 13 };
export const td2r: CSSProperties = {
  ...td2,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
};

export type RangeKey = "month" | "lastmonth" | "30d" | "60d" | "90d" | "all" | "custom";

export function todaySydney(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: APP_TIMEZONE });
}

export function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function resolveRange(
  key: RangeKey,
  cf: string,
  ct: string,
): { from: string | null; to: string | null } {
  const today = todaySydney();
  if (key === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (key === "lastmonth") {
    const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const mm = String(pm).padStart(2, "0");
    return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(last).padStart(2, "0")}` };
  }
  if (key === "30d") return { from: shiftDays(today, -29), to: today };
  if (key === "60d") return { from: shiftDays(today, -59), to: today };
  if (key === "90d") return { from: shiftDays(today, -89), to: today };
  if (key === "custom") return { from: cf || null, to: ct || null };
  return { from: null, to: null };
}

export const money = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-AU", { maximumFractionDigits: 0 })}`;

/** "$1,234" or "—" when the figure can't be computed. */
export const moneyOrDash = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : money(n);

/** Percentage from a ratio (0.25 → "25%"). One decimal only when under 10%. */
export const pctOrDash = (ratio: number | null | undefined) => {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "—";
  const v = ratio * 100;
  return `${v > 0 && v < 10 ? v.toFixed(1) : v.toFixed(0)}%`;
};

export const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

/** spend ÷ divisor, or null when either side is zero. */
export const perUnit = (amount: number, divisor: number): number | null =>
  amount > 0 && divisor > 0 ? amount / divisor : null;

export const oneDp = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toFixed(1);

export type Tone = "green" | "amber" | "red" | "grey";

export const TONE: Record<Tone, { text: string; dot: string; bg: string }> = {
  green: { text: GREEN, dot: GREEN, bg: "#eef7f0" },
  amber: { text: AMBER, dot: AMBER_DOT, bg: "#fdf5e6" },
  red: { text: RED, dot: RED, bg: "#fdeeee" },
  grey: { text: MUTED, dot: GREY_DOT, bg: "#f4f4f2" },
};

export const rowStyle = (selected: boolean, clickable: boolean): CSSProperties => ({
  borderTop: "0.5px solid #f0f0ee",
  cursor: clickable ? "pointer" : "default",
  background: selected ? "#f5f4ef" : "transparent",
});
