// Legal Numbers page, laid out exactly like the Hair Numbers page
// (src/routes/_dashboard.numbers.tsx) and built from the same components, so
// the owner reads both the same way. The figures are Legal's own: the report
// comes from makeNumbersReport and is reshaped in ./hair-view.ts.
// Brain and Ideation are Legal-only tools, kept as the last two tabs.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Clock, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  deleteManualSpend,
  getNumbersReport,
  saveManualSpend,
  syncLegalMetaSpend,
} from "@/legal/lib/numbers.functions";
import type { AdPerformanceRow as HairAdPerformanceRow } from "@/lib/ad-spend.functions";
import { formatSydney, sydneyTodayISO } from "@/legal/lib/timezone";
import { AMBER, CARD, FONT, INK, MUTED, money, td2, td2r, th2, th2r } from "@/components/numbers/format";
import { freeShowsPurchased } from "@/components/numbers/model";
import { CityRail } from "@/components/numbers/CityRail";
import { CityDetail } from "@/components/numbers/CityDetail";
import { CompareTable } from "@/components/numbers/CompareTable";
import { AdsTab } from "@/components/numbers/AdsTab";
import { CostPerLeadStrip } from "@/components/numbers/CostPerLeadStrip";
import { HeadlineStrip } from "@/components/numbers/HeadlineStrip";
import { Footnote, Note } from "@/components/numbers/primitives";
import { HEADLINE_LOADING, buildHeadline, periodLabel } from "@/lib/headline-strip";
import { STAGE_LABEL, isUntrackedAd, pipelineOf, pipelineSentence, stageOf } from "./model";
import { resolveRange, type RangeKey } from "./format";
import { legalNumbersView } from "./hair-view";
import { CallInsights } from "./CallInsights";
import { Ideation, type CreativeDraft } from "./Ideation";
import type { HookListItem } from "@/legal/lib/call-hooks";
import { ReportingSettings, type SettingsPanel } from "./ReportingSettings";
import "@/legal/components/dashboard/legal-reporting.css";
import "./insights.css";
import "./numbers.css";

export type NumbersView = "performance" | "packs" | "brain" | "ideation";

const EMPTY_DRAFT: CreativeDraft = { hook: "", meat: "", cta: "", sourceCallId: null, concern: "" };

const TABS: [NumbersView, string][] = [
  ["performance", "Performance"],
  ["packs", "Firms & packs"],
  ["brain", "Brain"],
  ["ideation", "Ideation"],
];

// Same responsive shell as the Hair page: city rail beside the detail on wide
// screens, stacked on narrow ones.
const SHELL_CSS = `
.numbers-shell{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}
.numbers-shell>*{min-width:0}
@media (min-width:1024px){.numbers-shell{grid-template-columns:250px minmax(0,1fr)}.numbers-rail{position:sticky;top:16px}}
@media (max-width:900px){.numbers-funnel{grid-template-columns:1fr!important}.numbers-arrow{padding:6px 0!important;width:auto!important;align-items:flex-start!important}.numbers-split{grid-template-columns:1fr!important}}
@media (max-width:1023px){.numbers-rail-list{flex-direction:row!important;overflow-x:auto;gap:6px!important;padding-bottom:4px}.numbers-rail-item{width:auto!important;min-width:170px;flex:0 0 auto}.numbers-rail-divider,.numbers-rail-note{display:none}}
.numbers-rail-item:hover{background:#f0f0ee}
.numbers-rail-item[aria-current="true"]:hover{background:#111}
`;

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });

export function NumbersDashboard({
  initialView = "performance",
  userId,
}: {
  initialView?: NumbersView;
  userId?: string;
}) {
  const [view, setView] = useState<NumbersView>(initialView);

  // ---- Ideation draft, saved per admin in this browser (unchanged from the old page).
  const [draft, setDraft] = useState<CreativeDraft>(EMPTY_DRAFT);
  const [pendingHook, setPendingHook] = useState<HookListItem | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [draftOwner, setDraftOwner] = useState<string | undefined>();
  const [storageStatus, setStorageStatus] = useState<"saved" | "unavailable" | "loading">("loading");
  useEffect(() => {
    setDraft(EMPTY_DRAFT);
    setPendingHook(null);
    setDraftLoaded(false);
    try {
      const raw = userId ? localStorage.getItem(`numbers-creative-draft:${userId}`) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          ["hook", "meat", "cta", "concern"].every(
            (k) => typeof parsed[k] === "string" && parsed[k].length <= 4000,
          ) &&
          (parsed.sourceCallId === null || typeof parsed.sourceCallId === "string")
        )
          setDraft(parsed);
      }
      setStorageStatus(userId ? "saved" : "unavailable");
    } catch {
      setStorageStatus("unavailable");
    }
    setDraftOwner(userId);
    setDraftLoaded(true);
  }, [userId]);
  useEffect(() => {
    if (!draftLoaded || !userId || draftOwner !== userId) return;
    try {
      localStorage.setItem(`numbers-creative-draft:${userId}`, JSON.stringify(draft));
      setStorageStatus("saved");
    } catch {
      setStorageStatus("unavailable");
    }
  }, [draft, draftLoaded, draftOwner, userId]);
  const useHook = (item: HookListItem) => {
    if (!item.hook || !draftLoaded) return;
    if (draft.hook.trim() && draft.hook !== item.hook) setPendingHook(item);
    else setDraft({ ...draft, hook: item.hook, sourceCallId: item.callId, concern: item.insight ?? "" });
    setView("ideation");
  };

  // ---- Report
  const [rangeKey, setRangeKey] = useState<RangeKey>("month");
  const [customFrom, setCustomFrom] = useState(resolveRange("month", "", "").from!);
  const [customTo, setCustomTo] = useState(sydneyTodayISO());
  const [locFilter, setLocFilter] = useState("");
  const [countMyPay, setCountMyPay] = useState(true);
  const [showUnresolved, setShowUnresolved] = useState(false);
  const [spendPanel, setSpendPanel] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<SettingsPanel>(null);
  const [drill, setDrill] = useState<HairAdPerformanceRow | null>(null);

  const range = useMemo(() => resolveRange(rangeKey, customFrom, customTo), [rangeKey, customFrom, customTo]);
  // The Legal server refuses a backwards or future range, so don't ask for one.
  const validRange =
    rangeKey !== "custom" || (!!customFrom && !!customTo && customFrom <= customTo && customTo <= sydneyTodayISO());

  const load = useServerFn(getNumbersReport);
  const report = useQuery({
    queryKey: ["legal-numbers", range.from, range.to, countMyPay],
    queryFn: () => load({ data: { ...range, excludePeter: !countMyPay } }),
    staleTime: 60_000,
    enabled: validRange,
  });
  const data = validRange ? report.data : undefined;
  const loadedOnce = !!data;
  const loading = report.isFetching;

  const v = useMemo(() => legalNumbersView(data, locFilter), [data, locFilter]);
  const { cities, all, unallocated, website, selectedCity, scope, diagnosed, scopeDiagnosis, adRows } = v;

  const headline = v.headline ? buildHeadline(v.headline) : HEADLINE_LOADING;

  // Broken-feed alarm. Legal imports Meta spend each morning; a failed or
  // overdue import means the marketing figures are missing days.
  const syncState = data?.syncState ?? null;
  const lastSynced = syncState?.last_synced_at ?? null;
  const feedBroken =
    loadedOnce &&
    (syncState?.last_status === "error" || !lastSynced || Date.now() - Date.parse(lastSynced) > 26 * 3600000);

  const needsOutcome = data?.needsOutcome ?? [];
  const warnings = data?.warnings ?? [];
  const packEconomics = data?.packEconomics ?? [];
  const packTotals = useMemo(
    () =>
      packEconomics.reduce(
        (a, p) => ({
          purchased: a.purchased + p.shows_purchased,
          delivered: a.delivered + p.shows_delivered,
          owed: a.owed + p.shows_owed,
          valueOwed: a.valueOwed + p.value_owed,
          value: a.value + p.amount_paid_ex_gst,
          freeShows: a.freeShows + freeShowsPurchased(p),
        }),
        { purchased: 0, delivered: 0, owed: 0, valueOwed: 0, value: 0, freeShows: 0 },
      ),
    [packEconomics],
  );

  // ---- Manual spend
  const saveSpend = useServerFn(saveManualSpend);
  const removeSpend = useServerFn(deleteManualSpend);
  const syncSpend = useServerFn(syncLegalMetaSpend);
  const [editing, setEditing] = useState<{ date: string; ad_name: string; spend_aud: string; location: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const mutate = async (work: () => Promise<unknown>, done = "Saved") => {
    setBusy(true);
    try {
      await work();
      await report.refetch();
      toast.success(done);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const isReportTab = view === "performance" || view === "packs";
  const drillRows = drill ? v.outcomes.filter((l) => l.reporting_key === drill.ad_key) : [];

  return (
    <div style={{ background: "#f7f7f5", minHeight: "100%", fontFamily: FONT, padding: 24 }}>
      <style>{SHELL_CSS}</style>
      <div style={{ maxWidth: 1400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Header */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <h1 style={{ fontSize: 26, fontWeight: 600, color: INK, margin: 0 }}>Numbers</h1>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, background: "#eeeeec", borderRadius: 10, padding: 3, marginLeft: 8 }}>
            {TABS.map(([k, label]) => (
              <button
                key={k}
                onClick={() => setView(k)}
                style={{ fontSize: 12.5, padding: "6px 14px", borderRadius: 8, border: "none", cursor: "pointer", background: view === k ? "#fff" : "transparent", fontWeight: view === k ? 600 : 400, color: INK }}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ fontSize: 12, color: syncState?.last_status === "error" ? "#b03030" : MUTED }}>
            Spend last synced: {lastSynced ? formatSydney(lastSynced) : "never"}
            {syncState?.last_status === "error" && syncState.last_message ? ` — ${syncState.last_message}` : ""}
          </div>
          <button
            onClick={() => void report.refetch()}
            title="Reload enquiries and the latest imported ad spend"
            disabled={loading || !validRange}
            style={{ ...CARD, padding: "6px 12px", fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
          >
            <RefreshCw className="h-3 w-3" /> Refresh report
          </button>
        </div>

        {/* Headline: the four numbers for every location in the chosen period. */}
        <HeadlineStrip
          period={!validRange ? "Choose dates" : periodLabel(range.from, range.to, sydneyTodayISO())}
          tiles={headline}
          controls={
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, background: "#f0f0ee", padding: 4, borderRadius: 10 }}>
                {([
                  ["month", "This month"],
                  ["lastmonth", "Last month"],
                  ["30d", "Last 30 days"],
                  ["60d", "Last 60 days"],
                  ["90d", "Last 90 days"],
                  ["all", "All time"],
                  ["custom", "Custom"],
                ] as [RangeKey, string][]).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setRangeKey(k)}
                    style={{ fontSize: 12, padding: "6px 12px", borderRadius: 8, border: "none", cursor: "pointer", background: rangeKey === k ? "#fff" : "transparent", fontWeight: rangeKey === k ? 600 : 400, color: INK }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {rangeKey === "custom" && (
                <>
                  <input type="date" value={customFrom} max={customTo || sydneyTodayISO()} onChange={(e) => setCustomFrom(e.target.value)} style={{ ...CARD, padding: "6px 10px", fontSize: 12 }} />
                  <input type="date" value={customTo} min={customFrom} max={sydneyTodayISO()} onChange={(e) => setCustomTo(e.target.value)} style={{ ...CARD, padding: "6px 10px", fontSize: 12 }} />
                </>
              )}
            </div>
          }
        />

        {!validRange && (
          <Note tone="amber">Choose a start and end date, with the start first and neither date in the future.</Note>
        )}

        {isReportTab && (
          <>
            {/* Secondary controls */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <label
                style={{ ...CARD, padding: "6px 12px", fontSize: 12, display: "flex", alignItems: "center", gap: 8, cursor: "pointer", userSelect: "none" }}
                title="Untick to see every cost, profit and cost-per-show figure with Peter's hours and booking bonuses removed"
              >
                <input type="checkbox" checked={countMyPay} onChange={(e) => setCountMyPay(e.target.checked)} style={{ accentColor: INK, cursor: "pointer" }} />
                Count my pay as a cost
              </label>

              {needsOutcome.length > 0 && (
                <button
                  onClick={() => setShowUnresolved((x) => !x)}
                  style={{ padding: "7px 12px", fontSize: 12, fontWeight: 600, borderRadius: 999, border: "0.5px solid #e0b060", background: "#fdf5e6", color: "#8a5a2b", cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
                >
                  <AlertTriangle className="h-3 w-3" /> Needs outcome ({needsOutcome.length})
                </button>
              )}

              <button
                onClick={() => setSettingsPanel("rates")}
                disabled={!data}
                style={{ fontSize: 12, padding: "6px 12px", borderRadius: 999, border: "0.5px solid #d8d8d5", background: "#fff", color: INK, cursor: data ? "pointer" : "default", display: "flex", alignItems: "center", gap: 6 }}
              >
                <Clock className="h-3 w-3" /> Rep hours &amp; rates
              </button>

              <button
                onClick={() => setSpendPanel((x) => !x)}
                disabled={!data}
                style={{ ...CARD, padding: "6px 12px", fontSize: 12, cursor: data ? "pointer" : "default" }}
              >
                {spendPanel ? "Hide spend entries" : "Edit spend by hand"}
              </button>
            </div>

            {report.error && (
              <div role="alert" style={{ ...CARD, padding: 18, color: "#8d1f1f" }}>
                Could not verify the numbers for this selection. {(report.error as Error).message} Use Refresh report to try again.
              </div>
            )}
            {!loadedOnce && !report.error && validRange && (
              <div style={{ ...CARD, padding: 18, display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, color: MUTED }}>
                <Loader2 className="h-4 w-4 animate-spin" />
                Working out the numbers from every enquiry, call and booking… this can take up to half a minute.
              </div>
            )}
            {feedBroken && (
              <div
                role="alert"
                style={{ ...CARD, background: "#fdecec", border: "1px solid #b03030", color: "#8d1f1f", padding: 14, display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, lineHeight: 1.5 }}
              >
                <AlertTriangle className="h-4 w-4" style={{ flex: "0 0 auto", marginTop: 2 }} />
                <div>
                  <strong>
                    {lastSynced
                      ? `Ad spend has not imported since ${formatSydney(lastSynced, { dateStyle: "medium" })} — marketing figures below are missing days and will read low`
                      : "No ad spend has been imported yet — marketing figures below cannot be worked out"}
                  </strong>
                  {syncState?.last_status === "error" && syncState.last_message && <div style={{ marginTop: 4 }}>{syncState.last_message}</div>}
                </div>
              </div>
            )}

            {loadedOnce && (
              <CostPerLeadStrip scope={scope} city={selectedCity || "All cities"} isAll={!selectedCity} loading={loading} spendStale={feedBroken} />
            )}

            {warnings.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {warnings.map((w) => <Note key={w} tone="red">{w}</Note>)}
              </div>
            )}

            {/* Needs-outcome panel. Legal outcomes are recorded by the firm, so this lists them only. */}
            {showUnresolved && (
              <div style={CARD}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Consultations with no outcome recorded</div>
                <div style={{ fontSize: 12, color: MUTED, marginBottom: 10 }}>
                  Record the result in the firm portal. Until then they count as shows here, never as confirmed attendance.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 380, overflowY: "auto" }}>
                  {needsOutcome.map((n) => (
                    <div key={n.appointment_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "#faf9f7", borderRadius: 10, flexWrap: "wrap" }}>
                      <div style={{ fontSize: 13, fontWeight: 600, minWidth: 160 }}>{n.client_name}</div>
                      <div style={{ fontSize: 12, color: "#6b6b6b", minWidth: 120 }}>
                        {n.appointment_date ?? "—"} {n.appointment_time ?? ""}
                      </div>
                      <div style={{ fontSize: 12, color: "#6b6b6b", flex: 1 }}>{n.firm_name ?? "—"}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Manual spend panel */}
            {spendPanel && data && (
              <div style={CARD}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>Spend entries in this range</div>
                  <div style={{ flex: 1 }} />
                  {data.manualSyncAvailable && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void mutate(
                          () => syncSpend({ data: { from: range.from ?? data.reportingRange.from, to: range.to ?? sydneyTodayISO() } }),
                          "Meta spend synced",
                        )
                      }
                      style={{ fontSize: 12, padding: "6px 10px", borderRadius: 8, border: "0.5px solid #e8e8e6", background: "#fff", cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                    >
                      <RefreshCw className="h-3 w-3" /> {busy ? "Syncing…" : "Sync Meta spend"}
                    </button>
                  )}
                  <button
                    onClick={() => setEditing({ date: sydneyTodayISO(), ad_name: "", spend_aud: "", location: "" })}
                    style={{ fontSize: 12, padding: "6px 10px", borderRadius: 8, border: "0.5px solid #e8e8e6", background: "#fff", cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                  >
                    <Plus className="h-3 w-3" /> Add row
                  </button>
                </div>

                {editing && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: 10, background: "#faf9f7", borderRadius: 10, marginBottom: 10 }}>
                    <input type="date" value={editing.date} max={sydneyTodayISO()} onChange={(e) => setEditing({ ...editing, date: e.target.value })} style={{ ...CARD, padding: "6px 8px", fontSize: 12 }} />
                    <input placeholder="Ad / description" value={editing.ad_name} onChange={(e) => setEditing({ ...editing, ad_name: e.target.value })} style={{ ...CARD, padding: "6px 8px", fontSize: 12, minWidth: 200 }} />
                    <input placeholder="City e.g. Brisbane (optional)" value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} style={{ ...CARD, padding: "6px 8px", fontSize: 12, minWidth: 200 }} />
                    <input type="number" min={0} step="0.01" placeholder="Spend AUD" value={editing.spend_aud} onChange={(e) => setEditing({ ...editing, spend_aud: e.target.value })} style={{ ...CARD, padding: "6px 8px", fontSize: 12, width: 120 }} />
                    <button
                      disabled={busy}
                      onClick={async () => {
                        if (!editing.date || !editing.ad_name.trim() || editing.spend_aud === "") {
                          toast.error("Date, ad and spend are required");
                          return;
                        }
                        const ok = await mutate(() =>
                          saveSpend({
                            data: { date: editing.date, ad_name: editing.ad_name.trim(), spend_aud: Number(editing.spend_aud), location: editing.location.trim() || null },
                          }),
                        );
                        if (ok) setEditing(null);
                      }}
                      style={{ fontSize: 12, padding: "6px 14px", borderRadius: 8, border: "none", background: "#111", color: "#fff", cursor: "pointer" }}
                    >
                      Save
                    </button>
                    <button onClick={() => setEditing(null)} style={{ fontSize: 12, padding: "6px 10px", borderRadius: 8, border: "0.5px solid #e8e8e6", background: "#fff", cursor: "pointer" }}>
                      Cancel
                    </button>
                  </div>
                )}

                <div style={{ maxHeight: 320, overflowY: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        {["Date", "Ad", "Campaign", "City", "Spend", "Impr.", "Clicks", "Source", ""].map((h) => (
                          <th key={h} style={{ textAlign: "left", fontSize: 11, color: "#6b6b6b", padding: "6px 8px", borderBottom: "0.5px solid #e8e8e6" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.spendRows.map((r) => (
                        <tr key={r.id} style={{ borderBottom: "0.5px solid #f0f0ee" }}>
                          <td style={{ fontSize: 12, padding: "6px 8px" }}>{r.date}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px" }}>{r.ad_name}{(r.adset_name || r.ad_id) && <div style={{ color: MUTED, fontSize: 11 }}>{[r.adset_name, r.ad_id].filter(Boolean).join(" · ")}</div>}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px", color: "#6b6b6b" }}>{r.campaign_name ?? "—"}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px", color: "#6b6b6b" }}>{r.location ?? "—"}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px" }}>{money(Number(r.spend_aud))}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px" }}>{r.impressions}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px" }}>{r.clicks}</td>
                          <td style={{ fontSize: 11, padding: "6px 8px", color: "#6b6b6b" }}>{r.source}</td>
                          <td style={{ padding: "6px 8px" }}>
                            {r.source === "manual" && (
                              <button
                                disabled={busy}
                                title="Remove this manual entry"
                                onClick={() => {
                                  if (window.confirm("Remove this manual spend entry?"))
                                    void mutate(() => removeSpend({ data: { id: r.id } }), "Removed");
                                }}
                                style={{ border: "none", background: "transparent", cursor: "pointer", color: "#b03030" }}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {data.spendRows.length === 0 && (
                        <tr><td colSpan={9} style={{ fontSize: 12, color: "#6b6b6b", padding: 12 }}>No spend rows in this range yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div style={{ fontSize: 11, color: "#9a9a97", marginTop: 10 }}>
                  Meta spend imports automatically each morning; only manual entries can be removed here. A manual entry on a day Meta already covers is flagged above so the same cost is not counted twice.
                </div>
              </div>
            )}
          </>
        )}

        {view === "performance" && loadedOnce && (
          <div className="numbers-shell">
            <div className="numbers-rail">
              <CityRail all={all} items={diagnosed} selected={selectedCity} onSelect={setLocFilter} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
              <CityDetail
                scope={scope}
                avg={all}
                isAll={!selectedCity}
                diagnosis={scopeDiagnosis}
                unallocated={unallocated}
                website={website}
                countMyPay={!data?.peterExcluded}
              />
              <AdsTab
                rows={adRows}
                loading={loading}
                onDrill={setDrill}
                isWebsiteRow={(r) => isUntrackedAd(r)}
                websiteLabel="Website & untracked enquiries"
                websiteNote="No ad recorded; enquiries with a known city still count in its totals."
                footnote={
                  <Footnote>
                    A show is any booking not marked no-show. Winning = cost per show at least 20% under the average shown above. Poor = 20% over. Too early = fewer than 3 shows.
                    Not booking = 10+ enquiries, none booked, and they have been called. Not called yet = 10+ enquiries, none booked, most still to call. Copies of an ad with the same name share one row across campaigns.
                    Awaiting spend = some days in this range have no verified Meta import yet. Unmatched ad = the enquiry names an ad that no Meta import matches, so its cost is unknown.
                  </Footnote>
                }
              />
              <CompareTable rows={diagnosed} all={all} selected={selectedCity} onSelect={setLocFilter} />
            </div>
          </div>
        )}

        {/* Firms & packs */}
        {view === "packs" && loadedOnce && (
          <div style={{ ...CARD, marginTop: 18 }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>Firm packs — delivered vs owed</div>
              <div style={{ fontSize: 12, color: "#6b6b6b" }}>
                {packTotals.owed} show{packTotals.owed === 1 ? "" : "s"} still owed
                {packTotals.valueOwed > 0 ? ` · ${money(packTotals.valueOwed)} of pack value not yet delivered` : ""}
              </div>
            </div>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "#6b6b6b" }}>
                    <th style={th2}>Firm</th>
                    <th style={th2r}>Purchased</th>
                    <th style={th2r}>Delivered</th>
                    <th style={th2r}>Still owed</th>
                    <th style={th2r}>Value owed</th>
                    <th style={th2r}>Pack value</th>
                    <th style={th2r}>Rate / show</th>
                    <th style={th2r}>Free shows</th>
                  </tr>
                </thead>
                <tbody>
                  {packEconomics.map((p) => (
                    <tr key={p.firm_id} style={{ borderTop: "0.5px solid #f0f0ee" }}>
                      <td style={td2}>
                        {p.firm_name}
                        {p.city ? <span style={{ color: "#9a9a97" }}> · {p.city}</span> : null}
                        {p.over_delivered > 0 && <span style={{ color: "#b03030", marginLeft: 6 }}>over by {p.over_delivered}</span>}
                      </td>
                      <td style={td2r}>{p.shows_purchased || "—"}</td>
                      <td style={td2r}>{p.shows_delivered || "—"}</td>
                      <td style={{ ...td2r, fontWeight: p.shows_owed > 0 ? 600 : 400, color: p.shows_owed > 0 ? "#8a5a2b" : "#6b6b6b" }}>{p.shows_owed || "—"}</td>
                      <td style={td2r}>{p.value_owed > 0 ? money(p.value_owed) : "—"}</td>
                      <td style={td2r}>{p.amount_paid_ex_gst > 0 ? money(p.amount_paid_ex_gst) : "—"}</td>
                      <td style={td2r}>{p.effective_rate ? money(p.effective_rate) : "—"}</td>
                      <td style={td2r}>{freeShowsPurchased(p) || "—"}</td>
                    </tr>
                  ))}
                  {packEconomics.length === 0 && (
                    <tr><td colSpan={8} style={{ ...td2, color: "#9a9a97" }}>No firm packs yet.</td></tr>
                  )}
                  <tr style={{ borderTop: "0.5px solid #111", fontWeight: 600 }}>
                    <td style={td2}>TOTAL</td>
                    <td style={td2r}>{packTotals.purchased}</td>
                    <td style={td2r}>{packTotals.delivered}</td>
                    <td style={{ ...td2r, color: packTotals.owed > 0 ? "#8a5a2b" : "#6b6b6b" }}>{packTotals.owed}</td>
                    <td style={td2r}>{packTotals.valueOwed > 0 ? money(packTotals.valueOwed) : "—"}</td>
                    <td style={td2r}>{packTotals.value > 0 ? money(packTotals.value) : "—"}</td>
                    <td style={td2r}>—</td>
                    <td style={td2r}>{packTotals.freeShows || "—"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 11, color: "#9a9a97", marginTop: 10 }}>
              Pack value is each pack's shows × its price per show, ex GST: the contracted value, not verified cash received. Rate per show is pack value ÷ all shows in the firm's packs, free shows included.
              Delivered counts consultations marked attended or signed. Shows still owed are pack shows not yet delivered. Packs are set up on each firm's page; this table is read-only.
            </div>
          </div>
        )}

        {/* Legal-only tools */}
        {(view === "brain" || view === "ideation") && (
          <div
            className="legal-reporting legal-numbers-tools numbers-page"
            style={{ padding: 0, height: "auto", overflow: "visible", background: "transparent", maxWidth: "none" }}
          >
            {view === "brain" && <CallInsights onUseHook={useHook} />}
            {view === "ideation" && (
              <Ideation
                draft={draft}
                onChange={setDraft}
                pendingHook={pendingHook}
                onAcceptHook={() => {
                  if (pendingHook?.hook)
                    setDraft({ ...draft, hook: pendingHook.hook, sourceCallId: pendingHook.callId, concern: pendingHook.insight ?? "" });
                  setPendingHook(null);
                }}
                onDismissHook={() => setPendingHook(null)}
                onUseHook={useHook}
                onViewBrain={() => setView("brain")}
                storageStatus={storageStatus}
              />
            )}
          </div>
        )}
      </div>

      {/* Rep hours & rates (Legal keeps these in its reporting settings dialog). */}
      {data && (
        <ReportingSettings
          data={data}
          range={range}
          panel={settingsPanel}
          setPanel={setSettingsPanel}
          countMyPay={countMyPay}
          setCountMyPay={setCountMyPay}
          onSaved={() => report.refetch()}
        />
      )}

      {/* Drilldown */}
      {drill && (
        <div
          onClick={() => setDrill(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 50, fontFamily: FONT }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ ...CARD, maxWidth: 900, width: "100%", maxHeight: "80vh", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{isUntrackedAd(drill) ? "Website & untracked enquiries" : drill.ad_name}</div>
              <div style={{ flex: 1 }} />
              <button onClick={() => setDrill(null)} style={{ border: "none", background: "transparent", cursor: "pointer" }}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {(() => {
              // Are these enquiries being called, or just sitting there?
              const staged = drillRows.map((r) => ({ r, stage: stageOf({ status: r.status, calls: r.calls, booked: r.is_booked }) }));
              const p = pipelineOf(staged.map((s) => ({ status: s.r.status, calls: s.r.calls, booked: s.r.is_booked })));
              const order = { toCall: 0, chasing: 1, spoke: 2, booked: 3 } as const;
              staged.sort((a, b) => order[a.stage] - order[b.stage]);
              const outcome = (r: (typeof drillRows)[number]) =>
                r.is_showed ? "attended" : r.is_noshow ? "no-show" : r.is_upcoming ? "consult coming up" : r.needs_outcome ? "needs outcome" : r.is_disqualified ? "disqualified" : "";
              return (
                <>
                  <div style={{ fontSize: 13.5, color: p.toCall > 0 ? AMBER : MUTED, marginBottom: 12, lineHeight: 1.5 }}>
                    {pipelineSentence(p)}
                    {p.toCall > 0 && <span style={{ fontWeight: 600 }}> — {p.toCall === p.total ? "nobody has been called yet." : `${p.toCall} still waiting for a first call.`}</span>}
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        {["Client", "Enquired", "Calls", "Last called", "Where it's at"].map((h) => (
                          <th key={h} style={{ textAlign: "left", fontSize: 11, color: "#6b6b6b", padding: "6px 8px", borderBottom: "0.5px solid #e8e8e6" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {staged.map(({ r, stage }) => (
                        <tr key={r.lead_id} style={{ borderBottom: "0.5px solid #f0f0ee" }}>
                          <td style={{ fontSize: 12, padding: "6px 8px", fontWeight: 600 }}>{[r.first_name, r.last_name].filter(Boolean).join(" ") || "—"}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px", color: "#6b6b6b" }}>{formatSydney(r.created_at, { dateStyle: "medium" })}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px", color: r.calls === 0 ? "#b03030" : "#111" }}>{r.calls}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px", color: "#6b6b6b" }}>{r.last_called_at ? formatSydney(r.last_called_at, { dateStyle: "medium" }) : "never"}</td>
                          <td style={{ fontSize: 12, padding: "6px 8px", fontWeight: 600, color: stage === "toCall" ? "#b03030" : stage === "booked" ? "#2f6f4f" : "#111" }}>
                            {STAGE_LABEL[stage]}
                            {stage === "booked" && outcome(r) ? <span style={{ fontWeight: 400, color: "#6b6b6b" }}> · {outcome(r)}</span> : null}
                          </td>
                        </tr>
                      ))}
                      {staged.length === 0 && (
                        <tr><td colSpan={5} style={{ fontSize: 12, color: "#6b6b6b", padding: 12 }}>No enquiries from this ad in this range.</td></tr>
                      )}
                    </tbody>
                  </table>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
