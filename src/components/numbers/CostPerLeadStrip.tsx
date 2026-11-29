import { spendKnown, type CityStats } from "./model";
import { BIG, CARD, FAINT, INK, LABEL, MUTED, money, moneyOrDash, oneDp } from "./format";

// The three headline costs, in plain language: what a show costs in ad money,
// what it costs in rep time, and what it costs all in. A show is any booking
// not marked no-show (see expectedShows in model.ts), so a fresh booking
// counts straight away and only drops out when someone marks it a no-show.
// Everything else on the page is detail underneath these.

const CSS = `
.cpl-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
@media (max-width:820px){.cpl-strip{grid-template-columns:1fr}}
`;

function Tile({ label, value, sub, accent, warn }: { label: string; value: string; sub: string; accent?: boolean; warn?: boolean }) {
  return (
    <div style={{ ...CARD, padding: 18, background: accent ? "#111" : "#fff", border: warn ? "1px solid #b03030" : accent ? "0.5px solid #111" : CARD.border }}>
      <div style={{ ...LABEL, color: accent ? "rgba(255,255,255,0.65)" : FAINT, display: "flex", alignItems: "center", gap: 6 }}>
        {warn && <span title="Ad spend feed has stopped updating" style={{ color: accent ? "#ff9f9f" : "#b03030", fontWeight: 700 }}>⚠</span>}
        {label}
      </div>
      <div style={{ ...BIG, fontSize: 34, color: accent ? "#fff" : INK }}>{value}</div>
      <div style={{ fontSize: 12, color: accent ? "rgba(255,255,255,0.7)" : MUTED, marginTop: 6 }}>{sub}</div>
    </div>
  );
}

/** "28 Nov" / "27 Nov and 28 Nov" for the part-day spend caveat. */
export function partialSpendCaveat(days: string[]): string | null {
  if (days.length === 0) return null;
  const label = days
    .map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" }))
    .join(" and ");
  return `Ad spend for ${label} is only part of the day so far (Meta's figure is pulled again every 15 minutes and settles after midnight), while every lead from that day is counted, so the marketing figures read a little low until then.`;
}

// With every city selected, the leads/booked/shows totals and the per-lead
// marketing figure are already in the headline strip at the top of the page,
// so they are not repeated here; a single city still shows its own.
export function CostPerLeadStrip({ scope, city, isAll = false, loading, spendStale = false, partialSpendDays = [] }: { scope: CityStats; city: string; isAll?: boolean; loading: boolean; spendStale?: boolean; partialSpendDays?: string[] }) {
  const shows = scope.shows;
  const noShowsYet = shows === 0;
  const noHours = !scope.hoursOk;
  const n = (x: number) => x.toLocaleString("en-AU");

  // Anything that makes these figures less than exact, said plainly.
  const caveats: string[] = [];
  if (noShowsYet) caveats.push("No bookings in this range yet, so nothing can be worked out per show.");
  if (noHours && !noShowsYet) caveats.push("No rep hours recorded for this range, so the labour figures are blank.");
  if (scope.hoursMissingRate > 0)
    caveats.push(`${oneDp(scope.hoursMissingRate)} rep hours have no pay rate saved, so they cost nothing here — the real labour figure is higher.`);
  if (scope.bonusMissingRate > 0)
    caveats.push(`${n(scope.bonusMissingRate)} bookings have no bonus rate saved, so the labour figure is incomplete.`);
  if (scope.hoursFallback > 0)
    caveats.push(`${oneDp(scope.hoursFallback)} rep hours were estimated from call times rather than entered by hand.`);
  if (scope.upcoming > 0)
    caveats.push(`${n(scope.upcoming)} booked consults haven't happened yet. They count as shows until marked no-show, so these figures will rise if people don't turn up.`);
  if (spendStale)
    caveats.push("The ad spend feed has stopped updating, so the marketing figures are missing days and read low.");
  const partial = spendStale ? null : partialSpendCaveat(partialSpendDays);
  if (partial) caveats.push(partial);
  if (scope.needsOutcome > 0)
    caveats.push(`${n(scope.needsOutcome)} past consults have no outcome saved. They count as shows until marked no-show.`);
  if (scope.noshow > 0)
    caveats.push(`${n(scope.noshow)} no-show${scope.noshow === 1 ? "" : "s"} taken out.`);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 15, fontWeight: 600, color: INK }}>Estimated cost per expected attendance</div>
        <div style={{ fontSize: 12.5, color: MUTED }}>
          {city}
          {isAll ? "" : ` · ${n(scope.leads)} leads → ${n(scope.booked)} booked → ${n(shows)} expected attendances (${n(scope.showed)} confirmed)`}
          {loading ? " · updating…" : ""}
        </div>
      </div>

      <div className="cpl-strip">
        <Tile
          warn={spendStale}
          label="Marketing per expected attendance"
          value={moneyOrDash(scope.adCostPerShow)}
          sub={spendKnown(scope) ? `${money(scope.spend)} of ad spend ÷ ${n(shows)} expected attendances` : "Waiting for every day's ad spend to import"}
        />
        <Tile
          label="Labour per expected attendance"
          value={moneyOrDash(scope.labourPerShow)}
          sub={
            noHours
              ? "No rep hours recorded for this range"
              : `${money(scope.labourCost)} in wages and booking bonuses ÷ ${n(shows)} expected attendances`
          }
        />
        <Tile
          accent
          warn={spendStale}
          label="Marketing + labour per expected attendance"
          value={moneyOrDash(scope.trueCostPerShow)}
          sub={noHours ? "Needs rep hours to work out" : !spendKnown(scope) ? "Waiting for every day's ad spend to import" : `${money(scope.totalCost)} all in ÷ ${n(shows)} expected attendances`}
        />
      </div>

      <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5 }}>
        {!isAll && (
          <div>
            · Per lead, for reference: {moneyOrDash(scope.costPerLead)} marketing, {moneyOrDash(scope.labourPerLead)} labour,{" "}
            {moneyOrDash(scope.totalCostPerLead)} all in.
          </div>
        )}
        <div>
          · Per booking: {moneyOrDash(scope.costPerBooked)} marketing
          {scope.hoursOk && scope.hoursPerBooking !== null
            ? ` · ${oneDp(scope.hoursPerBooking)} rep hours per booking`
            : ""}
          .
        </div>
        {caveats.map((c) => (
          <div key={c}>· {c}</div>
        ))}
      </div>
    </div>
  );
}
