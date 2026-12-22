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
};
export type ScriptBrief = { state: string; read: Readout | null };
export type Script = ScriptBrief & { lines: Line[]; dual: boolean };

// Keep a continuous passage around the decision, including both sides of the response.
export function passage(lines: Line[], anchor: number) {
  const i = Math.max(0, Math.min(anchor, lines.length - 1));
  let from = Math.max(0, i - 2),
    to = Math.min(lines.length, i + 4);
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
const day = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  year: "numeric",
});
type DailyCall = {
  at: number;
  rep: string;
  lead: string;
  paid: boolean;
  script?: ScriptBrief;
};
export function coachingDays(calls: DailyCall[]) {
  const groups = new Map<string, DailyCall[]>();
  for (const c of [...calls].sort((a, b) => b.at - a.at)) {
    if (c.paid) continue;
    const key = c.rep + " · " + day.format(c.at);
    const group = groups.get(key) ?? [];
    group.push(c);
    groups.set(key, group);
  }
  return Array.from(groups, ([label, group]) => {
    const themes = new Map<string, Set<string>>();
    const done = group.flatMap((c) => {
      const read = c.script?.read;
      if (!read) return [];
      const leads = themes.get(read.focus) ?? new Set<string>();
      leads.add(c.lead);
      themes.set(read.focus, leads);
      return [read];
    });
    // One vote per enquiry and behaviour. A repeat dial must not dominate the day.
    const score = (r: Readout) =>
      r.focus === "Unclear"
        ? -1
        : ["Good process", "Respect a no"].includes(r.focus)
          ? 0
          : themes.get(r.focus)!.size;
    const top = done.sort((a, b) => score(b) - score(a))[0];
    return {
      label,
      at: group[0].at,
      rep: group[0].rep,
      total: group.length,
      reviewed: done.length,
      focus: top?.focus,
      count: top ? themes.get(top.focus)!.size : 0,
      message:
        top && score(top) >= 0
          ? group[0].rep +
            ", " +
            top.draft.replace(/^([A-HJ-Z])/, (x) => x.toLowerCase())
          : "",
    };
  });
}
