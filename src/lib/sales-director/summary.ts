import { ratio, type Rep } from "./evidence";
import type { Report } from "./review.server";
export type Entry = Report["queue"][number];
export type Scope = Rep | "Team";
export type View = "No sale" | "Paid" | "All calls" | "After coaching";
export const reasonFor = (c: Entry) =>
  c.script?.read?.focus ??
  c.assessment?.result?.issue ??
  c.signals[0]?.label ??
  "Reason unclear";
export function summarise(reports: Report[], scope: Scope) {
  const selected = reports.filter((r) => scope === "Team" || scope === r.rep);
  const calls = selected
    .flatMap((r) => r.queue)
    .sort((a, b) => a.priority - b.priority || b.at - a.at);
  const unique = new Map<string, Entry>();
  const repeats = new Map<string, number>();
  for (const c of calls) {
    repeats.set(c.lead, (repeats.get(c.lead) ?? 0) + 1);
    const prev = unique.get(c.lead);
    if (
      !prev ||
      (c.attributed && !prev.attributed) ||
      (c.attributed === prev.attributed && c.at > prev.at)
    )
      unique.set(c.lead, c);
  }
  const people = [...unique.values()];
  const paid = people.filter((c) => c.paid);
  const noSale = calls.filter((c) => !c.paid);
  const sales = scope === "Team" ? paid : paid.filter((c) => c.won);
  const qualified = people.filter((c) => c.qualified === "yes");
  const dials = selected.reduce((n, r) => n + r.stats.reached.d, 0);
  const pickups = selected.reduce((n, r) => n + r.stats.reached.n, 0);
  const reasons = new Map<string, Set<string>>();
  for (const c of noSale) {
    const label = reasonFor(c);
    const leads = reasons.get(label) ?? new Set<string>();
    leads.add(c.lead);
    reasons.set(label, leads);
  }
  const topics = [...reasons]
    .map(([label, leads]) => ({ label, count: leads.size }))
    .sort((a, b) => b.count - a.count);
  const views: Record<View, Entry[]> = {
    "No sale": noSale,
    Paid: calls.filter((c) => c.paid),
    "All calls": calls,
    "After coaching": calls.filter((c) => c.follow),
  };
  return {
    calls,
    repeats,
    topics,
    views,
    conversations: people.length,
    booked: people.filter((c) => c.booked).length,
    paid: sales.length,
    other: paid.length - sales.length,
    later: sales.filter((c) => c.later).length,
    attended: people.filter((c) => c.attended).length,
    without: people.length - paid.length,
    overdue: noSale.filter((c) => c.label === "Callback overdue"),
    missing: noSale.filter((c) => c.label === "No time set"),
    scheduled: people.filter((c) => !c.paid && c.label === "Callback booked")
      .length,
    rate: ratio(sales.length, people.length),
    qualified: ratio(
      qualified.filter((c) => c.paid && (scope === "Team" || c.won)).length,
      qualified.length,
    ),
    pickup: ratio(pickups, dials),
  };
}
