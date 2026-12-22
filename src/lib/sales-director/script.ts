import type { Practice, Example } from "./daily";
export type Line = {
  text: string;
  who: "rep" | "caller" | "unknown";
  source: "channel" | "inferred" | "unknown";
  at: number | null;
};
export const skills = [
  "Discovery",
  "Impact",
  "Consult value",
  "Readiness",
  "Price",
  "Payment options",
  "Deposit",
  "Payment link",
  "Callback",
  "Decision maker",
  "Respect a no",
  "Good process",
  "Unclear",
] as const;
export type Readout = {
  focus: (typeof skills)[number];
  decision: string;
  why: string;
  next: string;
  say: string;
  anchor: number;
  draft: string;
  practice?: Practice;
};
export type ScriptBrief = {
  pause?: import("./recovery").Pause;
  model?: Example;
  state: string;
  read: Readout | null;
};
export type Script = ScriptBrief & { lines: Line[]; dual: boolean };

// Keep a continuous passage around the decision, including both sides of the response.
export function passage(lines: Line[], anchor: number) {
  const i = Math.max(0, Math.min(anchor, lines.length - 1));
  let from = Math.max(0, i - 2),
    to = Math.min(lines.length, i + 6);
  while (
    from > 0 &&
    i - from < 5 &&
    !lines.slice(from, i).some((x) => x.who === "rep")
  )
    from--;
  while (
    to < lines.length &&
    to - i < 8 &&
    !lines.slice(i + 1, to).some((x) => x.who === "rep")
  )
    to++;
  return { from, to };
}
