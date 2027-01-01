import { createFileRoute, Link } from "@tanstack/react-router";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getFirmMeetingSummary } from "@/legal/lib/firm-meetings.functions";
import { getFirmHalfDone } from "@/legal/lib/firm-deal-money.functions";
import { useAuth } from "@/hooks/useAuth";
import { useCompactCrm } from "@/hooks/use-compact-crm";
import "@/components/business/crm-mobile.css";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { NotificationBell } from "@/components/NotificationBell";
import { CrmCallAlerts } from "@/components/business/CrmCallAlerts";
import { ClinicMetaLeads } from "@/components/ClinicMetaLeads";
import { dealTime, type DealFields } from "@/legal/lib/firm-deal";
import { cardStatus } from "@/legal/lib/firm-today";
import type { FirmApplication } from "@/legal/lib/firm-applications";
import { CrmBusinessViewContext, CrmPipelineContext, type FirmPipelineProps } from "@/legal/components/firms/CrmPipelineContext";
import { useLegalMayOpen } from "@/legal/runtime/legal-menu";
import { ChevronDown, ChevronRight, ExternalLink, KanbanSquare, LayoutList, Loader2, Mail, MapPin, Phone, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { legalAppLink, legalDb } from "@/lib/legal/client";
import { BusinessChip } from "@/components/business/BusinessSwitch";
import { LegalConnectCard, useLegalSession } from "@/components/business/LegalConnect";
import { BUSINESS_COLOR, rememberView, rememberedView, type Business, type BusinessView } from "@/lib/business";
import {
  HALF_DONE_COLUMN,
  HALF_DONE_COUNTS_AS_SIGNED,
  HALF_DONE_LABEL,
  HIDDEN_STAGES,
  PHASES,
  STAGES_BY_BUSINESS,
  daysSince,
  matchesSearch,
  phaseOf,
  stageDef,
  summarise,
  type CrmRecord,
  type HalfDone,
  type Phase,
} from "@/lib/crm/model";

export const Route = createFileRoute("/_dashboard/crm")({
  head: () => ({
    meta: [
      { title: "BOLD CRM" },
      { name: "application-name", content: "BOLD CRM" },
      { name: "apple-mobile-web-app-title", content: "BOLD CRM" },
    ],
    links: [{ rel: "manifest", href: "/crm.webmanifest" }],
  }),
  validateSearch: (s: Record<string, unknown>): { biz?: BusinessView; tab?: "meta-leads" | "videos" | "whatsapp" | "inbox" | "missed" | "meetings" | "today" | "pipeline"; firm?: string; video?: string } => ({
    biz: s.tab === "firms" ? "legal" : s.biz === "hair" || s.biz === "legal" || s.biz === "both" ? s.biz : undefined,
    firm: typeof s.firm === "string" && /^[0-9a-f-]{36}$/i.test(s.firm) ? s.firm : undefined,
    video: typeof s.video === "string" && /^[0-9a-f-]{36}$/i.test(s.video) ? s.video : undefined,
    tab: s.tab === "meta-leads" || s.tab === "videos" || s.tab === "whatsapp" || s.tab === "inbox" || s.tab === "missed" || s.tab === "meetings" || s.tab === "today" || s.tab === "pipeline" ? s.tab : undefined,
  }),
  component: CrmPage,
});

const PAGE = 1000;

async function pageAll<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

type HairRow = {
  id: string;
  clinic_name: string;
  owner_name: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  status: string;
  next_follow_up: string | null;
  created_at: string;
};

type LegalRow = DealFields & {
  id: string;
  firm_name: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  stage: string;
  created_at: string;
  calendly_start_at?: string | null;
  ad_name: string | null;
  campaign_name: string | null;
};

function useHairRecords(enabled: boolean) {
  const [state, setState] = useState<{ rows: CrmRecord[]; loading: boolean; error: string | null }>({ rows: [], loading: true, error: null });
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const rows = await pageAll<HairRow>((from, to) =>
        supabase
          .from("clinics")
          .select("id, clinic_name, owner_name, phone, email, city, state, status, next_follow_up, created_at")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to) as never,
      );
      setState({
        loading: false,
        error: null,
        rows: rows
          .filter((r) => !HIDDEN_STAGES.has(r.status))
          .map((r) => ({
            business: "hair",
            id: r.id,
            name: r.clinic_name,
            person: r.owner_name,
            phone: r.phone,
            email: r.email,
            city: [r.city, r.state].filter(Boolean).join(", ") || null,
            stage: r.status,
            createdAt: r.created_at,
            nextAt: r.next_follow_up,
            source: null,
          })),
      });
    } catch (e) {
      setState({ rows: [], loading: false, error: (e as Error).message });
    }
  }, [enabled]);
  useEffect(() => {
    void load();
  }, [load]);
  return { ...state, reload: load, setRows: (fn: (rows: CrmRecord[]) => CrmRecord[]) => setState((s) => ({ ...s, rows: fn(s.rows) })) };
}

function firmRecord(r: LegalRow): CrmRecord {
  const person = [r.first_name, r.last_name].filter(Boolean).join(" ") || null;
  return {
    business: "legal",
    id: r.id,
    name: r.firm_name || person || "Unnamed firm",
    person: r.firm_name ? person : null,
    phone: r.phone,
    email: r.email,
    city: r.city,
    stage: r.stage,
    createdAt: r.created_at,
    nextAt: r.calendly_start_at ?? null,
    videoNext: r.crm_video_next,
    // Every firm carries its deal fields so the card can say what's next.
    deal: r,
    source: r.ad_name || r.campaign_name,
  };
}

function useLegalRecords(enabled: boolean) {
  const [state, setState] = useState<{ rows: CrmRecord[]; loading: boolean; error: string | null }>({ rows: [], loading: enabled, error: null });
  const load = useCallback(async () => {
    if (!enabled) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      const rows = await pageAll<LegalRow>((from, to) =>
        legalDb()
          .from("firm_applications")
          .select("id, firm_name, first_name, last_name, phone, email, city, stage, created_at, calendly_start_at, ad_name, campaign_name")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      setState({
        loading: false,
        error: null,
        rows: rows.map(firmRecord),
      });
    } catch (e) {
      setState({ rows: [], loading: false, error: (e as Error).message });
    }
  }, [enabled]);
  useEffect(() => {
    void load();
  }, [load]);
  return { ...state, reload: load, setRows: (fn: (rows: CrmRecord[]) => CrmRecord[]) => setState((s) => ({ ...s, rows: fn(s.rows) })) };
}

async function writeStage(r: CrmRecord, stage: string): Promise<void> {
  if (r.business === "hair") {
    const { error } = await supabase.from("clinics").update({ status: stage }).eq("id", r.id);
    if (error) throw new Error(error.message);
    return;
  }
  const db = legalDb();
  const { error } = await db.from("firm_applications").update({ stage }).eq("id", r.id);
  if (error) throw new Error(error.message);
  // Same activity entry the Legal pipeline writes; never blocks the move.
  await db
    .from("firm_application_notes")
    .insert({ application_id: r.id, body: `Moved to ${stageDef("legal", stage).label}`, kind: "system" })
    .then(() => undefined, () => undefined);
}

const LegalFirmsView = lazy(() => import("@/legal/LegalView").then((m) => ({ default: () => <m.LegalView path="/legal/firms" /> })));

function CrmPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { role, allowedTabs } = useAuth();
  const hairOk = role === "admin" || allowedTabs.includes("clinics");
  const compact = useCompactCrm();
  const [showAlerts, setShowAlerts] = useState(false);
  const firmsOk = useLegalMayOpen("/firms");
  const view = !hairOk ? "legal" : firmsOk === false ? "hair" : search.biz ?? rememberedView(true) ?? "both";
  const metaLeads = role === "admin" && search.tab === "meta-leads";
  return (
    <div className={compact ? "crm-shell crm-phone" : "crm-shell flex h-full min-h-0 flex-col"}>
      <header className="crm-page-header flex shrink-0 flex-wrap items-center gap-3 px-4 pt-4 md:px-6">
        <SidebarTrigger className="crm-menu md:hidden" aria-label="Open navigation" />
        <KanbanSquare className="hidden h-6 w-6 md:block" style={{ color: "#f4522d" }} />
        <h1 className="text-2xl font-extrabold" style={{ color: "#111" }}>CRM</h1>
        {!metaLeads && hairOk && firmsOk && <div className="crm-business-picker">
          <label className="sr-only" htmlFor="crm-business">Business pipeline</label>
          <select id="crm-business" value={view} onChange={e=>{
            const biz=e.target.value as BusinessView;
            rememberView(biz);
            void navigate({search:{biz},replace:false});
          }}>
            <option value="hair">Hair Transplants</option><option value="legal">Law firms</option><option value="both">Both businesses</option>
          </select>
        </div>}
        <DropdownMenu><DropdownMenuTrigger className="crm-tools-button">Tools <ChevronDown size={14}/></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={()=>setShowAlerts(!showAlerts)}>{showAlerts?"Hide notifications":"Notifications"}</DropdownMenuItem>
            {role==="admin" && <DropdownMenuItem onSelect={()=>void navigate({search:s=>({...s,tab:metaLeads?undefined:"meta-leads"})})}>{metaLeads?"Back to pipeline":"Clinic Meta leads"}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
        <NotificationBell />
      </header>
      {showAlerts && <CrmCallAlerts />}
      {!metaLeads ? (
        <>
          {view !== "hair" && firmsOk === undefined ? (
            <div className="p-6 text-sm">Loading pipeline…</div>
          ) : view !== "hair" && firmsOk ? (
            <CrmPipelineContext.Provider value={FirmPipeline}>
              <CrmBusinessViewContext.Provider value={view === "both" ? "both" : "legal"}>
                <div className="crm-firms-host flex min-h-0 flex-1 flex-col overflow-hidden pt-2">
                  <Suspense fallback={<div className="p-6 text-sm">Loading pipeline…</div>}>
                    <LegalFirmsView />
                  </Suspense>
                </div>
              </CrmBusinessViewContext.Provider>
            </CrmPipelineContext.Provider>
          ) : (
            <PipelineView hairOnly />
          )}
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <ClinicMetaLeads />
        </div>
      )}
    </div>
  );
}

function FirmPipeline(props: FirmPipelineProps) {
  return <PipelineView firms={props} />;
}

function PipelineView({ firms, hairOnly = false }: { firms?: FirmPipelineProps; hairOnly?: boolean }) {
  const search = Route.useSearch();
  const { role, allowedTabs } = useAuth();
  const hairOk = role === "admin" || allowedTabs.includes("clinics");
  const view: BusinessView = !hairOk ? "legal" : hairOnly ? "hair" : search.biz ?? rememberedView(true) ?? "both";
  const legal = useLegalSession();
  const hair = useHairRecords(hairOk && view !== "legal");
  const legacyRows = useLegalRecords(!firms && !hairOnly && view !== "hair" && !!legal.session);
  const applications = firms?.applications;
  // A dropped card lands in its new column at once, before the server confirms.
  const [landed, setLanded] = useState<Record<string, string>>({});
  const firmRows = useMemo(() => applications?.map(firmRecord), [applications]);
  useEffect(() => {
    if (!Object.keys(landed).length) return;
    const t = setTimeout(() => setLanded({}), 8000);
    return () => clearTimeout(t);
  }, [landed]);
  const legalRows = firmRows && firms ? { rows: firmRows, loading: firms.loading, error: firms.error } : legacyRows;
  const meetingSummary = useFirmMeetingSummary(view !== "hair" && (!!firms || !!legal.session));
  // Look again whenever a law firm moves in or out of Signed, wherever it was moved from.
  const signedKey = legalRows.rows.filter((r) => r.stage === "signed").map((r) => r.id).join(",");
  const halfDone = useFirmHalfDone(view !== "hair" && (!!firms || !!legal.session), `${signedKey}|${JSON.stringify(landed)}`);
  const compact = useCompactCrm();
  const [stageFilter, setStageFilter] = useState({ business: view, key: "" });
  const [q, setQ] = useState("");
  const [layouts,setLayouts]=useState<Partial<Record<"phone"|"desktop","board"|"list">>>({});
  useEffect(()=>{
    try { const stored=JSON.parse(localStorage.getItem("bold.crm.layouts") || "{}");
      if(stored && typeof stored==="object")setLayouts(stored);
    } catch { /* Storage is optional. */ }
  },[]);
  const device=compact?"phone":"desktop";
  const preferred=layouts[device];
  const layout=preferred==="list" || preferred==="board"?preferred:compact?"list":"board";
  const setLayout=(value:"board"|"list")=>{
    const next={...layouts,[device]:value};
    setLayouts(next);
    try {localStorage.setItem("bold.crm.layouts",JSON.stringify(next));}catch { /* Storage is optional. */ }
  };
  const [columnLimits, setColumnLimits] = useState<Record<string, number>>({});
  const [showLost, setShowLost] = useState(false);
  const [openId, setOpenId] = useState<{ business: Business; id: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  // Pointer dragging works in every browser and on touch; a plain click still opens the card.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const openRecord = (r: CrmRecord) => {
    if (r.business === "legal" && firms) firms.onOpen(r.id);
    else setOpenId({ business: r.business, id: r.id });
  };

  const all = useMemo(() => {
    const list: CrmRecord[] = [];
    if (view !== "legal") list.push(...hair.rows);
    if (view !== "hair") list.push(...legalRows.rows);
    return list
      .map((r) => (landed[r.id] && landed[r.id] !== r.stage ? { ...r, stage: landed[r.id] } : r))
      .filter((r) => matchesSearch(r, q));
  }, [view, hair.rows, legalRows.rows, q, landed]);

  const single: Business | null = view === "both" ? null : view;
  const canDrag = !compact && !!single && (single !== "legal" || !firms || !!firms.onMove);
  // Single business: its exact stages. Both: shared phases so they line up.
  const columns = useMemo(() => {
    // Law firms that signed but haven't paid (or paid but haven't signed) get
    // their own column, just before Signed, instead of their usual stage.
    // Signed + GoCardless set up counts as Signed: it sits in Signed, still tagged "charge when ready".
    const asSigned = (r: CrmRecord) => r.business === "legal" && !!halfDone[r.id] && HALF_DONE_COUNTS_AS_SIGNED.has(halfDone[r.id]);
    const half = (r: CrmRecord) => r.business === "legal" && !!halfDone[r.id] && !asSigned(r);
    const rest = all.filter((r) => !half(r)).map((r) => (asSigned(r) && r.stage !== "signed" ? { ...r, stage: "signed" } : r));
    const cols: { key: string; label: string; phase: Phase; rows: CrmRecord[] }[] = single
      ? STAGES_BY_BUSINESS[single]
          .filter((s) => showLost || s.phase !== "lost")
          .map((s) => ({ key: s.value, label: s.label, phase: s.phase, rows: rest.filter((r) => r.stage === s.value) }))
      : PHASES.filter((p) => showLost || p.key !== "lost").map((p) => ({
          key: p.key,
          label: p.label,
          phase: p.key as Phase,
          rows: rest.filter((r) => phaseOf(r) === p.key),
        }));
    if (view !== "hair") {
      const at = cols.findIndex((c) => c.phase === "won");
      cols.splice(at < 0 ? cols.length : at, 0, { ...HALF_DONE_COLUMN, phase: "proposal", rows: all.filter(half) });
    }
    return cols;
  }, [single, all, showLost, view, halfDone]);

  const hairSummary = useMemo(() => summarise(hair.rows), [hair.rows]);
  const legalSummary = useMemo(() => summarise(legalRows.rows), [legalRows.rows]);

  const open = openId
    ? (openId.business === "hair" ? hair.rows : legalRows.rows).find((r) => r.id === openId.id) ?? null
    : null;

  const move = async (r: CrmRecord, stage: string) => {
    if (r.stage === stage) return;
    if (r.business === "legal" && firms) {
      setLanded((m) => ({ ...m, [r.id]: stage }));
      firms.onMove?.(r.id, stage);
      return;
    }
    const setter = r.business === "hair" ? hair.setRows : legacyRows.setRows;
    const previous = r.stage;
    setter((rows) => rows.map((x) => (x.id === r.id ? { ...x, stage } : x)));
    try {
      await writeStage(r, stage);
      toast.success(`${r.name} → ${stageDef(r.business, stage).label}`);
    } catch (e) {
      setter((rows) => rows.map((x) => (x.id === r.id ? { ...x, stage: previous } : x)));
      toast.error((e as Error).message);
    }
  };

  const dragged = dragId ? all.find((r) => r.id === dragId) ?? null : null;
  const selectedStage = stageFilter.business === view && columns.some(col => col.key === stageFilter.key)
    ? stageFilter.key : "";
  const halfOnly = selectedStage === HALF_DONE_COLUMN.key;
  const halfCount = columns.find(col => col.key === HALF_DONE_COLUMN.key)?.rows.length;
  const visibleColumns = compact
    ? columns.filter(col => selectedStage ? col.key === selectedStage : col.rows.length > 0)
    : halfOnly ? columns.filter(col => col.key === selectedStage) : columns;
  const summary = (
    <div className="grid shrink-0 gap-3 px-4 pb-3 md:grid-cols-2 md:px-6">
      {view !== "legal" && <SummaryCard business="hair" label="Clinics" s={hairSummary} loading={hair.loading} />}
      {view !== "hair" &&
        (firms || legal.session ? (
          <SummaryCard business="legal" label="Law firms" s={legalSummary} loading={legalRows.loading} />
        ) : legal.ready ? (
          <LegalConnectCard compact />
        ) : null)}
    </div>
  );

  const loading = (view !== "legal" && hair.loading) || (view !== "hair" && (!!firms || !!legal.session) && legalRows.loading);

  return (
    <MeetingSummaryContext.Provider value={meetingSummary}>
    <HalfDoneContext.Provider value={halfDone}>
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="crm-toolbar flex shrink-0 flex-wrap items-center gap-3 px-4 pb-3 pt-3 md:px-6 md:pr-16">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: "#8a8a86" }} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search records"
            placeholder="Search name, person, phone…"
            className="w-56 rounded-md py-1.5 pl-8 pr-2 text-sm outline-none"
            style={{ border: "1px solid #e6e6e3", background: "#fff" }}
          />
        </div>
        <DropdownMenu><DropdownMenuTrigger className="crm-view-options" aria-label="Pipeline view options">
          {layout==="board"?<KanbanSquare size={16}/>:<LayoutList size={16}/>}<span>{layout==="board"?"Board":"List"}</span><ChevronDown size={14}/>
        </DropdownMenuTrigger><DropdownMenuContent align="end">
          <DropdownMenuCheckboxItem checked={layout==="board"} onSelect={()=>setLayout("board")}>Board view</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={layout==="list"} onSelect={()=>setLayout("list")}>List view</DropdownMenuCheckboxItem>
          <DropdownMenuSeparator/>
          <DropdownMenuCheckboxItem checked={showLost} onCheckedChange={v=>setShowLost(v===true)}>Include lost records</DropdownMenuCheckboxItem>
        </DropdownMenuContent></DropdownMenu>
          {(compact || layout==="list") && (
            <label className="crm-stage-filter crm-desk-stage">
              <span className="sr-only">Stage</span>
              <select aria-label="Pipeline stage filter" value={selectedStage}
                onChange={(e) => setStageFilter({ business: view, key: e.target.value })}>
                <option value="">All stages</option>
                {columns.map(col => <option key={col.key} value={col.key}>{col.label} ({col.rows.length})</option>)}
              </select>
            </label>
          )}
          {halfCount !== undefined && (
            <button
              type="button"
              aria-pressed={halfOnly}
              onClick={() => setStageFilter({ business: view, key: halfOnly ? "" : HALF_DONE_COLUMN.key })}
              className="rounded-full px-3 py-1.5 text-[12px] font-semibold"
              style={halfOnly ? { background: "#111", color: "#fff" } : { background: "#fff", color: "#111", border: "1px solid #e6e6e3" }}
              title="Firms that signed but haven't paid, or paid but haven't signed"
            >
              Collect money · {halfCount}{halfOnly ? " ✕" : ""}
            </button>
          )}
      </header>

      <details className="crm-totals"><summary>Pipeline totals</summary>{summary}</details>

      {(hair.error || legalRows.error) && (
        <div className="mx-4 mb-2 rounded-md px-3 py-2 text-xs md:mx-6" style={{ background: "#fdf0f0", color: "#b83232" }}>
          {hair.error && <div>Hair: {hair.error}</div>}
          {legalRows.error && <div>Legal: {legalRows.error}</div>}
        </div>
      )}

      {loading && all.length === 0 ? (
        <div className="flex items-center gap-2 px-6 py-8 text-sm" style={{ color: "#6b6b68" }}>
          <Loader2 className="h-4 w-4 animate-spin" /> Loading pipeline…
        </div>
      ) : layout === "board" ? (
        <DndContext
          sensors={sensors}
          onDragStart={(e) => setDragId(String(e.active.id))}
          onDragCancel={() => setDragId(null)}
          onDragEnd={(e: DragEndEvent) => {
            const r = all.find((x) => x.id === e.active.id);
            setDragId(null);
            const to = e.over?.id ? String(e.over.id) : null;
            // Dropping on "Signed or paid" means they've signed (e.g. on paper, outside Annature).
            const stage = to === HALF_DONE_COLUMN.key ? (r?.business === "legal" ? "signed" : null) : to;
            if (r && stage && single) void move(r, stage);
          }}
        >
        <div className="crm-board min-h-0 flex-1 overflow-x-auto px-4 pb-4 md:px-6">
          <div className="crm-columns flex h-full min-h-[420px] gap-3">
            {visibleColumns.map((col) => (
              <BoardColumn key={col.key} id={col.key} canDrop={canDrag && (col.key !== HALF_DONE_COLUMN.key || single === "legal")}>
                <div className="flex items-center gap-2 px-3 pb-1.5 pt-2.5">
                  <span className="text-[12px] font-semibold" style={{ color: col.phase === "lost" ? "#8a8a86" : "#111" }}>{col.label}</span>
                  <span className="ml-auto rounded-full px-1.5 text-[11px] font-medium" style={{ background: "#fff", color: "#6b6b68" }}>{col.rows.length}</span>
                </div>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                  {col.rows.slice(0, columnLimits[view + ":" + col.key] ?? 150).map((r) => (
                    <RecordCard
                      key={`${r.business}:${r.id}`}
                      r={r}
                      showStage={!single}
                      draggable={canDrag}
                      onOpen={() => openRecord(r)}
                    />
                  ))}
                  {compact && col.rows.length === 0 && <p className="p-2 text-sm">No matching records in this stage.</p>}
                  {col.rows.length > (columnLimits[view + ":" + col.key] ?? 150) && (
                    <button
                      type="button"
                      className="crm-load-more w-full"
                      aria-label={"Show more records in " + col.label}
                      onClick={() => {
                        const key = view + ":" + col.key;
                        setColumnLimits(previous => ({ ...previous, [key]: (previous[key] ?? 150) + 150 }));
                      }}
                    >
                      Show more records
                    </button>
                  )}
                </div>
              </BoardColumn>
            ))}
            {compact && visibleColumns.length === 0 && <p className="py-3 text-sm">No matching records.</p>}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {dragged ? (
            <div style={{ transform: "rotate(2deg)", boxShadow: "0 8px 24px rgba(0,0,0,.15)", borderRadius: 8 }}>
              <RecordCardBody r={dragged} showStage={!single} draggable onOpen={() => undefined} innerRef={() => undefined} dragProps={{}} dragging={false} />
            </div>
          ) : null}
        </DragOverlay>
        </DndContext>
      ) : (
        <ListView compact={compact} rows={selectedStage ? columns.find(col=>col.key===selectedStage)?.rows ?? [] : all.filter(r=>showLost || phaseOf(r)!=="lost")} onOpen={openRecord} />
      )}

      {open && <RecordDrawer key={open.business + ":" + open.id} r={open} onClose={() => setOpenId(null)} onMove={move} />}
    </div>
    </HalfDoneContext.Provider>
    </MeetingSummaryContext.Provider>
  );
}

function SummaryCard({ business, label, s, loading }: { business: Business; label: string; s: ReturnType<typeof summarise>; loading: boolean }) {
  const c = BUSINESS_COLOR[business];
  const stats = [
    { k: "In play", v: s.open },
    { k: "Meetings & proposals", v: s.meetings },
    { k: "Signed", v: s.signed },
    { k: "Lost", v: s.lost },
  ];
  return (
    <div className="crm-summary-card flex items-center gap-4 rounded-xl px-4 py-3" style={{ background: "#fff", border: `1px solid ${c.border}` }}>
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.fg }} />
        <div>
          <div className="text-sm font-semibold" style={{ color: c.fg }}>{business === "hair" ? "Hair Transplants" : "Legal"}</div>
          <div className="text-[11px]" style={{ color: "#8a8a86" }}>{loading ? "Loading…" : `${s.total} ${label.toLowerCase()}`}</div>
        </div>
      </div>
      <div className="ml-auto grid grid-cols-4 gap-4">
        {stats.map((x) => (
          <div key={x.k} className="text-right">
            <div className="text-lg font-bold leading-none" style={{ color: "#111" }}>{loading ? "–" : x.v}</div>
            <div className="mt-1 text-[10px] uppercase tracking-wide" style={{ color: "#8a8a86" }}>{x.k}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function fmtDay(iso: string): string {
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

type MeetingSummary = Awaited<ReturnType<typeof getFirmMeetingSummary>>;
const MeetingSummaryContext = createContext<MeetingSummary>({});
const HalfDoneContext = createContext<Record<string, HalfDone>>({});

/** Firms that signed but haven't paid, or paid but haven't signed. Refreshed every 2 minutes. */
function useFirmHalfDone(enabled: boolean, moved: unknown): Record<string, HalfDone> {
  const fetchHalfDone = useServerFn(getFirmHalfDone);
  const [state, setState] = useState<Record<string, HalfDone>>({});
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () => fetchHalfDone().then((s) => live && setState(s), () => undefined);
    void load();
    // A card just moved: look again once the new stage is saved.
    const soon = window.setTimeout(load, 2_500);
    const t = window.setInterval(load, 120_000);
    return () => {
      live = false;
      window.clearTimeout(soon);
      window.clearInterval(t);
    };
  }, [enabled, fetchHalfDone, moved]);
  return state;
}

const HALF_DONE_TONE: Record<HalfDone, string> = {
  countersign: "bg-indigo-100 text-indigo-900",
  signed_unpaid: "bg-amber-100 text-amber-900",
  payment_link_sent: "bg-amber-50 text-amber-900",
  payment_link_opened: "bg-amber-100 text-amber-900",
  bank_connected: "bg-emerald-100 text-emerald-900",
  payment_processing: "bg-emerald-50 text-emerald-800",
  payment_failed: "bg-red-100 text-red-800",
  paid_unsigned: "bg-sky-100 text-sky-900",
};
const HALF_DONE_ICON: Record<HalfDone, string> = {
  countersign: "✍️",
  signed_unpaid: "💵",
  payment_link_sent: "📨",
  payment_link_opened: "👀",
  bank_connected: "🏦",
  payment_processing: "⏳",
  payment_failed: "⚠️",
  paid_unsigned: "💰",
};

function HalfDoneTag({ r }: { r: CrmRecord }) {
  const h = useContext(HalfDoneContext)[r.id];
  if (r.business !== "legal" || !h) return null;
  return (
    <div className={"mt-1.5 rounded px-1.5 py-1 text-[11px] font-semibold " + HALF_DONE_TONE[h]}>
      {HALF_DONE_ICON[h]} {HALF_DONE_LABEL[h]}
    </div>
  );
}

/** Every firm's next Google Meet / last one held, refreshed every minute. */
function useFirmMeetingSummary(enabled: boolean): MeetingSummary {
  const fetchSummary = useServerFn(getFirmMeetingSummary);
  const [summary, setSummary] = useState<MeetingSummary>({});
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () => fetchSummary().then((s) => live && setSummary(s), () => undefined);
    void load();
    const t = window.setInterval(load, 60_000);
    window.addEventListener("firm-meeting-outcome", load);
    return () => {
      live = false;
      window.clearInterval(t);
      window.removeEventListener("firm-meeting-outcome", load);
    };
  }, [enabled, fetchSummary]);
  return summary;
}

const STATUS_TONE: Record<string, string> = {
  blue: "text-indigo-800",
  red: "text-red-700",
  amber: "text-amber-800",
  green: "text-emerald-800",
  grey: "text-neutral-600",
};

/** One line on a law-firm card: a reply, the meeting, or the next step. */
function DealCardDetails({ r }: { r: CrmRecord }) {
  const meeting = useContext(MeetingSummaryContext)[r.id];
  if (r.business !== "legal" || !r.deal) return null;
  const status = cardStatus({ ...r.deal, id: r.id, stage: r.stage } as FirmApplication, r.deal.crm_waiting ? { ...r.deal.crm_waiting, application_id: r.id } : undefined, meeting);
  if (!status) return null;
  return (
    <div className={"mt-1.5 flex items-start gap-1.5 text-[12px] font-medium leading-snug " + STATUS_TONE[status.tone]}>
      <span aria-hidden className={"mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full " + (status.tone === "grey" ? "bg-neutral-400" : "bg-current")} />
      <span className="line-clamp-2">{status.text}</span>
    </div>
  );
}
function BoardColumn({ id, canDrop, children }: { id: string; canDrop: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !canDrop });
  return (
    <div
      ref={setNodeRef}
      className="crm-column flex w-[264px] shrink-0 flex-col rounded-xl transition-colors"
      style={{ background: isOver ? "#e4e4ff" : "#f1f1ef", outline: isOver ? "2px dashed #4f46e5" : undefined, outlineOffset: -2 }}
    >
      {children}
    </div>
  );
}

function DraggableCard({ id, enabled, children }: { id: string; enabled: boolean; children: (p: { ref: (el: HTMLElement | null) => void; props: Record<string, unknown>; dragging: boolean }) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled: !enabled });
  return <>{children({ ref: setNodeRef, props: enabled ? { ...attributes, ...listeners } : {}, dragging: isDragging })}</>;
}

function RecordCard({
  r,
  showStage,
  draggable,
  onOpen,
}: {
  r: CrmRecord;
  showStage: boolean;
  draggable: boolean;
  onOpen: () => void;
}) {
  return (
    <DraggableCard id={r.id} enabled={draggable}>
      {({ ref, props, dragging }) => (
        <RecordCardBody r={r} showStage={showStage} draggable={draggable} onOpen={onOpen} innerRef={ref} dragProps={props} dragging={dragging} />
      )}
    </DraggableCard>
  );
}

function RecordCardBody({
  r,
  showStage,
  draggable,
  onOpen,
  innerRef,
  dragProps,
  dragging,
}: {
  r: CrmRecord;
  showStage: boolean;
  draggable: boolean;
  onOpen: () => void;
  innerRef: (el: HTMLElement | null) => void;
  dragProps: Record<string, unknown>;
  dragging: boolean;
}) {
  const c = BUSINESS_COLOR[r.business];
  const age = daysSince(r.createdAt);
  const meet = useContext(MeetingSummaryContext)[r.id];
  return (
    <button
      type="button"
      ref={innerRef}
      {...dragProps}
      onClick={onOpen}
      className="block w-full touch-manipulation rounded-lg p-2.5 text-left transition-shadow hover:shadow-sm"
      style={{ background: "#fff", borderLeft: `3px solid ${c.fg}`, cursor: draggable ? "grab" : "pointer", opacity: dragging ? 0.35 : 1 }}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" style={{ color: "#111" }}>{r.name}</div>
          {r.person && r.person.trim().toLowerCase()!==r.name.trim().toLowerCase() && <div className="truncate text-[11px]" style={{ color: "#6b6b68" }}>{r.person}</div>}
        </div>
        {showStage && <BusinessChip business={r.business} />}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]" style={{ color: "#8a8a86" }}>
        {showStage && <span style={{ color: "#3f3f3c" }}>{stageDef(r.business, r.stage).label}</span>}
        {r.city && <span className="truncate">{r.city}</span>}
        {r.nextAt && !r.deal && !meet && <span style={{ color: c.fg }}>{r.business === "legal" ? "Meeting" : "Follow up"} {fmtDay(r.nextAt)}</span>}
        <span className="ml-auto">{age === 0 ? "today" : `${age}d`}</span>
      </div>
      <HalfDoneTag r={r} />
      <DealCardDetails r={r} />
    </button>
  );
}

function ListView({ rows, onOpen, compact }: { compact: boolean; rows: CrmRecord[]; onOpen: (r: CrmRecord) => void }) {
  const showDeal = rows.some(r=>r.deal);
  const [limit,setLimit]=useState(100);
  const sorted = [...rows].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,limit);
  const more=rows.length>limit && <button className="crm-load-more" onClick={()=>setLimit(n=>n+100)}>Show more records ({rows.length-limit} remaining)</button>;
  if (compact) return (
    <div className="crm-list px-4 pb-4">
      {sorted.length === 0 && <p className="py-3 text-sm">No matching records.</p>}
      {sorted.map(r => (
        <button className="crm-list-row" key={`${r.business}:${r.id}`} onClick={() => onOpen(r)}>
          <span className="min-w-0">
            <strong className="block">{r.name}</strong>
            {r.person && r.person.trim().toLowerCase()!==r.name.trim().toLowerCase() && <span className="block text-xs text-neutral-600">{r.person}</span>}
            <DealCardDetails r={r} />
            <span className="block text-xs text-neutral-700">{stageDef(r.business, r.stage).label}</span>
            <HalfDoneTag r={r} />
          </span>
          <span className="text-right"><BusinessChip business={r.business} /><small className="block text-neutral-500">{fmtDay(r.createdAt)}</small></span><ChevronRight size={16} aria-hidden className="shrink-0 text-neutral-400"/>
        </button>
      ))}{more}
    </div>
  );
  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 pb-4 md:px-6">
      <table className="w-full overflow-hidden rounded-xl text-sm" style={{ background: "#fff", border: "1px solid #ebebeb" }}>
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wide" style={{ color: "#8a8a86", background: "#fafaf9" }}>
            <th className="px-3 py-2 font-medium">Business</th>
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Stage</th>
            {showDeal && <th className="px-3 py-2 font-medium">What's next</th>}
            <th className="hidden px-3 py-2 font-medium md:table-cell">City</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">Phone</th>
            <th className="px-3 py-2 font-medium">Added</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={`${r.business}:${r.id}`} onClick={() => onOpen(r)} className="cursor-pointer hover:bg-neutral-50" style={{ borderTop: "1px solid #f3f3f1" }}>
              <td className="px-3 py-2"><BusinessChip business={r.business} /></td>
              <td className="px-3 py-2">
                <button type="button" className="font-semibold text-left hover:underline" onClick={e=>{e.stopPropagation();onOpen(r);}}>{r.name}</button>
                {r.person && r.person.trim().toLowerCase()!==r.name.trim().toLowerCase() && <div className="text-xs" style={{ color: "#6b6b68" }}>{r.person}</div>}
              </td>
              <td className="px-3 py-2" style={{ color: "#3f3f3c" }}>{stageDef(r.business, r.stage).label}<HalfDoneTag r={r} /></td>
              {showDeal && <td className="min-w-48 max-w-80 px-3 py-2"><DealCardDetails r={r} /></td>}
              <td className="hidden px-3 py-2 md:table-cell" style={{ color: "#6b6b68" }}>{r.city ?? "—"}</td>
              <td className="hidden px-3 py-2 md:table-cell" style={{ color: "#6b6b68" }}>{r.phone ?? "—"}</td>
              <td className="px-3 py-2 text-xs" style={{ color: "#8a8a86" }}>{fmtDay(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>{sorted.length===0 && <p className="p-4 text-sm">No matching records.</p>}{more}
    </div>
  );
}

type ActivityItem = { id: string; at: string; text: string; kind: "note" | "system" | "contact" };

function useActivity(r: CrmRecord) {
  return useQuery({
    queryKey: ["crm-record-activity", r.business, r.id],
    gcTime: 0,
    queryFn: async (): Promise<ActivityItem[]> => {
      if (r.business === "legal") {
        const { data, error } = await legalDb()
          .from("firm_application_notes")
          .select("id, body, kind, created_at")
          .eq("application_id", r.id)
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) throw error;
        return (data ?? []).map((n: { id: string; created_at: string; body: string; kind: string }) => ({
          id: n.id, at: n.created_at, text: n.body, kind: n.kind === "system" ? "system" : "note",
        }));
      }
      const { data, error } = await supabase
        .from("clinic_contacts")
        .select("id, contact_type, outcome, notes, created_at")
        .eq("clinic_id", r.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []).map(c => ({
        id: c.id, at: c.created_at, kind: "contact",
        text: [c.contact_type, c.outcome, c.notes].filter(Boolean).join(" · "),
      }));
    },
  });
}

function RecordDrawer({ r, onClose, onMove }: { r: CrmRecord; onClose: () => void; onMove: (r: CrmRecord, stage: string) => Promise<void> }) {
  const c = BUSINESS_COLOR[r.business];
  const activity = useActivity(r);
  const items = activity.data;
  const opener = useRef(typeof document === "undefined" ? null : document.activeElement);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const addNote = async () => {
    if (saving || !note.trim()) return;
    setSaving(true);
    try {
      const { error } = r.business === "legal"
        ? await legalDb().from("firm_application_notes").insert({ application_id: r.id, body: note.trim(), kind: "user" })
        : await supabase.from("clinic_contacts").insert({ clinic_id: r.id, contact_type: "Note", notes: note.trim() });
      if (error) throw error;
      setNote("");
      await activity.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the note. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/20" />
      <Dialog.Content
        aria-describedby={undefined}
        onOpenAutoFocus={event => { event.preventDefault(); closeButton.current?.focus(); }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
        }}
        className="crm-record fixed inset-y-0 right-0 z-[71] flex h-full w-full max-w-md flex-col overflow-hidden"
        style={{ background: "#fff", borderLeft: `3px solid ${c.fg}` }}
      >
        <div className="flex items-start gap-3 px-5 pb-3 pt-5" style={{ borderBottom: "1px solid #f1f1ef" }}>
          <div className="min-w-0 flex-1">
            <BusinessChip business={r.business} />
            <Dialog.Title className="mt-1.5 text-lg font-bold leading-snug text-neutral-950">{r.name}</Dialog.Title>
            {r.person && r.person.trim().toLowerCase()!==r.name.trim().toLowerCase() && <div className="text-sm" style={{ color: "#6b6b68" }}>{r.person}</div>}
          </div>
          <button ref={closeButton} type="button" onClick={onClose} aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-neutral-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "#8a8a86" }}>Stage</div>
            <select
              aria-label="Record stage"
              value={r.stage}
              onChange={(e) => void onMove(r, e.target.value)}
              className="w-full rounded-md px-3 py-2 text-sm"
              style={{ border: `1px solid ${c.border}`, background: c.bg, color: "#111" }}
            >
              {!STAGES_BY_BUSINESS[r.business].some((s) => s.value === r.stage) && <option value={r.stage}>{r.stage}</option>}
              {STAGES_BY_BUSINESS[r.business].map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5 text-sm">
            {r.phone && (
              <a href={`tel:${r.phone}`} className="flex items-center gap-2" style={{ color: "#111" }}>
                <Phone className="h-3.5 w-3.5" style={{ color: "#8a8a86" }} /> {r.phone}
              </a>
            )}
            {r.email && (
              <a href={`mailto:${r.email}`} className="flex items-center gap-2 truncate" style={{ color: "#111" }}>
                <Mail className="h-3.5 w-3.5" style={{ color: "#8a8a86" }} /> {r.email}
              </a>
            )}
            {r.city && (
              <div className="flex items-center gap-2" style={{ color: "#111" }}>
                <MapPin className="h-3.5 w-3.5" style={{ color: "#8a8a86" }} /> {r.city}
              </div>
            )}
            {r.source && <div className="text-xs" style={{ color: "#8a8a86" }}>From ad: {r.source}</div>}
            <div className="text-xs" style={{ color: "#8a8a86" }}>Added {fmtDay(r.createdAt)} · {daysSince(r.createdAt)} days ago</div>
          </div>

          {r.business === "hair" ? (
            <Link
              to="/clinics"
              search={{ clinic: r.id } as never}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-white"
              style={{ background: c.fg }}
            >
              Open clinic workspace <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : legalAppLink("/firms").external ? (
            <a
              href={legalAppLink("/firms").href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-white"
              style={{ background: c.fg }}
            >
              Open in Legal firm pipeline — call, SMS, proposal <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}

          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "#8a8a86" }}>Activity</div>
            <div className="mb-3 flex gap-2">
              <input
                aria-label="Add a note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void addNote()}
                placeholder="Add a note…"
                className="flex-1 rounded-md px-3 py-1.5 text-sm outline-none"
                style={{ border: "1px solid #e6e6e3" }}
              />
              <button
                type="button"
                onClick={() => void addNote()}
                disabled={saving || !note.trim()}
                className="rounded-md px-3 text-sm font-medium text-white disabled:opacity-50"
                style={{ background: "#111" }}
              >
                Save
              </button>
            </div>
            {activity.isError && (
              <p role="alert" className="mb-2 text-sm">Couldn’t load the latest activity.{" "}
                <button className="underline" onClick={() => void activity.refetch()}>Retry</button>
              </p>
            )}
            {!items && activity.isError ? null : !items ? (
              <div className="text-xs" style={{ color: "#8a8a86" }}>Loading…</div>
            ) : items.length === 0 ? (
              <div className="text-xs" style={{ color: "#8a8a86" }}>No activity yet.</div>
            ) : (
              <ol className="space-y-2.5">
                {items.map((a) => (
                  <li key={a.id} className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: a.kind === "system" ? "#cfcfcb" : c.fg }} />
                    <div className="min-w-0">
                      <div className="whitespace-pre-wrap text-sm" style={{ color: a.kind === "system" ? "#6b6b68" : "#111" }}>{a.text}</div>
                      <div className="text-[11px]" style={{ color: "#a3a3a0" }}>
                        {new Date(a.at).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
