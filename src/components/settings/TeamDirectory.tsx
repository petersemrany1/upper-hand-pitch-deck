import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { listReps, setRepPage } from "@/utils/sales-call.functions";
import {
  ALL_TAB_KEYS,
  TAB_LABELS,
  canConfigureHairTab,
  resolveAllowedTabs,
  type TabKey,
  type RoleKey,
} from "@/lib/tab-access";
import {
  PORTAL_PAGES,
  CALL_REVIEW_PAGES,
  type PortalPage,
} from "@/legal/lib/portal-pages";
import { setStaffPageFn } from "@/legal/lib/staff-admin.functions";
import { peopleByLogin } from "@/lib/settings-people";

async function hairDirectory() {
  const r = await listReps();
  if (!r.success) throw new Error(r.error);
  return r.reps.filter((rep) => rep.email?.trim());
}
async function legalDirectory() {
  const { data, error } = await supabase.rpc("legal_list_staff_portal_access");
  if (error) throw error;
  return data;
}
type Hair = Awaited<ReturnType<typeof hairDirectory>>[number];
type Legal = Awaited<ReturnType<typeof legalDirectory>>[number];

function Checks({
  person,
  business,
  pages,
  message,
  busy,
  toggle,
}: {
  person: string;
  business: string;
  pages: { id: string; label: string; on: boolean; fixed?: boolean }[];
  message?: string;
  busy: boolean;
  toggle: (id: string, on: boolean) => void;
}) {
  const box = (page: (typeof pages)[number]) => (
    <label key={page.id}>
      <input
        type="checkbox"
        aria-label={business + " " + page.label + " for " + person}
        checked={page.on}
        disabled={page.fixed}
        onChange={(e) => toggle(page.id, e.target.checked)}
      />
      {page.label}
    </label>
  );
  const editable = pages.filter((p) => !p.fixed);
  const fixed = pages.filter((p) => p.fixed);
  return (
    <fieldset className="settings-checks" disabled={busy}>
      <legend>{business}</legend>
      {message && <p>{message}</p>}
      {editable.map(box)}
      {fixed.length > 0 &&
        (editable.length ? (
          <details>
            <summary>Role-managed pages</summary>
            {fixed.map(box)}
          </details>
        ) : (
          fixed.map(box)
        ))}
    </fieldset>
  );
}
function hairChoices(rep: Hair) {
  const role: RoleKey =
    rep.role === "admin"
      ? "admin"
      : ["caller", "clinic_setter"].includes(rep.role)
        ? "caller"
        : "rep";
  const granted = resolveAllowedTabs(role, rep.allowed_tabs);
  const pages = ALL_TAB_KEYS.filter((key) => key !== "chase_queue")
    .map((id) => ({
      id,
      label: id === "sales_portal" ? "Sales Call" : TAB_LABELS[id],
      on:
        (role === "admin" || canConfigureHairTab(role, id)) &&
        granted.includes(id),
      fixed: !canConfigureHairTab(role, id),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [
    ...pages,
    {
      id: "settings",
      label: "Personal settings",
      on: role !== "caller",
      fixed: true,
    },
  ];
}
function legalChoices(rep: Legal) {
  const pages = rep.pages ?? [];
  return [
    ...PORTAL_PAGES.map((p) => ({
      id: p.url as string,
      label: p.title,
      on: pages.includes(p.url),
      fixed: rep.role === "admin",
    })),
    {
      id: "/transcripts",
      label: "Transcripts (included with call access)",
      on: CALL_REVIEW_PAGES.some((url) => pages.includes(url)),
      fixed: true,
    },
    ...["Numbers", "Manage settings", "Ad briefing", "Handover checks"].map(
      (label) => ({ id: label, label, on: rep.role === "admin", fixed: true }),
    ),
  ].sort((a, b) => a.label.localeCompare(b.label));
}
export function TeamDirectory({
  hair,
  legal,
  children,
}: {
  hair: boolean;
  legal: boolean;
  children: ReactNode;
}) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [accounts, setAccounts] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [result, setResult] = useState({ text: "", error: false });
  const h = useQuery({
    queryKey: ["settings-hair-team"],
    queryFn: hairDirectory,
    enabled: hair,
  });
  const l = useQuery({
    queryKey: ["settings-legal-team"],
    queryFn: legalDirectory,
    enabled: legal,
  });
  const people = peopleByLogin(
    hair ? (h.data ?? []) : [],
    legal ? (l.data ?? []) : [],
  );
  const p = people.find(
    (row) =>
      row.key === selected ||
      (row.legal && "legal-" + row.legal.id === selected) ||
      (row.hair && "hair-" + row.hair.id === selected),
  );
  const matches = people.filter((row) =>
    (row.name + " " + row.email)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const groups = [
    { name: "Hair Transplants", enabled: hair, query: h },
    { name: "Legal", enabled: legal, query: l },
  ].filter((g) => g.enabled);
  async function toggle(scope: "hair" | "legal", id: string, checked: boolean) {
    if (!p || lock.current) return;
    lock.current = true;
    setBusy(true);
    setResult({ text: "Saving…", error: false });
    try {
      if (scope === "hair" && p.hair) {
        await setRepPage({
          data: { id: p.hair.id, tab: id as TabKey, checked },
        });
      } else if (scope === "legal" && p.legal) {
        await setStaffPageFn({
          data: { repId: p.legal.id, page: id as PortalPage, checked },
        });
      } else return;
      await (scope === "hair" ? h : l).refetch({ throwOnError: true });
      setResult({ text: "Saved", error: false });
    } catch (e) {
      setResult({
        text:
          e instanceof Error
            ? e.message
            : "Could not confirm this change. Refresh and check the box again.",
        error: true,
      });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const back = () => {
    setSelected("");
    setAccounts(false);
    setResult({ text: "", error: false });
  };
  if (accounts)
    return (
      <>
        <button
          className="settings-link justify-self-start"
          onClick={() => {
            back();
            if (hair) void h.refetch();
            if (legal) void l.refetch();
          }}
        >
          ← Team members
        </button>
        {children}
      </>
    );
  return (
    <section className="settings-card">
      {groups.map((g) =>
        g.query.isError ? (
          <p key={g.name} role="alert">
            {g.name} access could not load.{" "}
            <button onClick={() => void g.query.refetch()}>Retry</button>
          </p>
        ) : g.query.isPending ? (
          <p key={g.name} role="status">
            Loading {g.name}…
          </p>
        ) : null,
      )}
      {p ? (
        <>
          <button className="settings-link" disabled={busy} onClick={back}>
            ← Team members
          </button>
          <div className="settings-bar">
            <div>
              <h3>{p.name}</h3>
              <p>{p.email}</p>
            </div>
            <span role={result.error ? "alert" : "status"}>{result.text}</span>
          </div>
          <div className="settings-access-grid">
            {hair && h.isSuccess && (
              <Checks
                person={p.name}
                business="Hair Transplants"
                busy={busy}
                message={
                  !p.hair
                    ? "No account"
                    : !p.hair.is_active
                      ? "Inactive account"
                      : p.hair.role === "admin"
                        ? "Administrator · full access"
                        : undefined
                }
                pages={p.hair?.is_active ? hairChoices(p.hair) : []}
                toggle={(id, on) => void toggle("hair", id, on)}
              />
            )}
            {legal && l.isSuccess && (
              <Checks
                person={p.name}
                business="Legal"
                busy={busy}
                message={
                  !p.legal
                    ? "No account"
                    : !p.legal.is_active
                      ? "Inactive account"
                      : !p.legal.user_id
                        ? "Login not linked"
                        : p.legal.role === "admin"
                          ? "Administrator · full access"
                          : undefined
                }
                pages={
                  p.legal?.is_active && p.legal.user_id
                    ? legalChoices(p.legal)
                    : []
                }
                toggle={(id, on) => void toggle("legal", id, on)}
              />
            )}
          </div>
        </>
      ) : (
        <>
          <div className="settings-bar">
            <h3>Team members</h3>
            <button className="settings-link" onClick={() => setAccounts(true)}>
              Manage accounts
            </button>
          </div>
          <label className="settings-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search team members"
              placeholder="Search name or email"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <div className="settings-directory">
            {matches.map((row) => (
              <button key={row.key} onClick={() => setSelected(row.key)}>
                <span>
                  <b>{row.name}</b>
                  <small>{row.email}</small>
                </span>
                <span>
                  {[row.hair && "Hair Transplants", row.legal && "Legal"]
                    .filter(Boolean)
                    .join(" · ")}
                  <ChevronRight size={15} />
                </span>
              </button>
            ))}
          </div>
          {!matches.length && groups.every((g) => g.query.isSuccess) && (
            <p>No matching team members.</p>
          )}
        </>
      )}
    </section>
  );
}
