import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { listReps } from "@/utils/sales-call.functions";
import { ALL_TAB_KEYS, TAB_LABELS, resolveAllowedTabs } from "@/lib/tab-access";
import { PORTAL_PAGES, type PortalPage } from "@/legal/lib/portal-pages";
import { roleMayOpen } from "@/legal/lib/roles";
import { setStaffTabAccessFn } from "@/legal/lib/staff-admin.functions";
import { TabAccessPicker } from "@/legal/components/settings/tab-access-picker";
import { EditRepDialog, type Rep } from "./TeamSection";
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

function hairPages(rep: Rep) {
  const role =
    rep.role === "admin"
      ? "admin"
      : ["caller", "clinic_setter"].includes(rep.role)
        ? "caller"
        : "rep";
  const granted = resolveAllowedTabs(role, rep.allowed_tabs);
  return ALL_TAB_KEYS.map((tab) => ({
    title: TAB_LABELS[tab],
    open:
      granted.includes(tab) &&
      (role === "admin" ||
        !["meta_ads", "numbers", "numbers_game"].includes(tab)) &&
      !(role === "caller" && tab === "dashboard"),
  }));
}

type LegalRow = Awaited<ReturnType<typeof legalDirectory>>[number];
function legalPages(rep: LegalRow) {
  const role = {
    isAdmin: rep.role === "admin",
    isStaff: true,
    isSetter: false,
    salesOnly: false,
    firmId: null,
    pages: (rep.pages ?? []) as PortalPage[],
  };
  return [
    ...PORTAL_PAGES,
    { url: "/transcripts", title: "Transcripts" },
    { url: "/numbers", title: "Numbers" },
    { url: "/settings", title: "Manage settings" },
    { url: "/ad-briefing", title: "Ad briefing" },
    { url: "/handover-check", title: "Handover checks" },
  ].map((page) => ({ title: page.title, open: roleMayOpen(role, page.url) }));
}

function AccessCard({
  business,
  status,
  pages,
  children,
}: {
  business: string;
  status: string;
  pages?: { title: string; open: boolean }[];
  children?: ReactNode;
}) {
  return (
    <section className="settings-access">
      <h4>{business}</h4>
      <p>{status}</p>
      {pages &&
        [true, false].map((allowed) => (
          <div key={String(allowed)}>
            <strong>{allowed ? "Can open" : "Cannot open"}</strong>
            <p>
              {pages
                .filter((p) => p.open === allowed)
                .map((p) => p.title)
                .join(", ") || "None"}
            </p>
          </div>
        ))}
      {children}
    </section>
  );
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
  const [editHair, setEditHair] = useState<Rep | null>(null);
  const [editLegal, setEditLegal] = useState<{
    id: string;
    pages: PortalPage[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(false);
  const cache = useQueryClient();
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
  const matches = people.filter((p) =>
    (p.name + " " + p.email)
      .toLowerCase()
      .includes(filter.toLowerCase().trim()),
  );
  const p = people.find((row) => row.key === selected);
  const loading = (hair && h.isPending) || (legal && l.isPending);
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ["settings-hair-team"] });
    void cache.invalidateQueries({ queryKey: ["settings-legal-team"] });
  };
  const selectPerson = (key: string) => {
    setSelected(key);
    setEditLegal(null);
  };
  async function saveLegal() {
    if (!editLegal) return;
    setBusy(true);
    try {
      await setStaffTabAccessFn({
        data: { repId: editLegal.id, pages: editLegal.pages },
      });
      setEditLegal(null);
      await l.refetch();
      toast.success("Legal permissions saved");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not save Legal permissions",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="settings-card">
        <h3>Find a team member</h3>
        <label className="settings-search">
          <Search size={17} />
          <input
            type="search"
            aria-label="Search team members"
            placeholder="Search name or email"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              selectPerson("");
            }}
          />
        </label>
        {loading && <p role="status">Loading team…</p>}
        {hair && h.isError && (
          <p role="alert">
            Hair Transplants access could not load.{" "}
            <button onClick={() => h.refetch()}>Retry</button>
          </p>
        )}
        {legal && l.isError && (
          <p role="alert">
            Legal access could not load.{" "}
            <button onClick={() => l.refetch()}>Retry</button>
          </p>
        )}
        {p ? (
          <div>
            <button className="settings-link" onClick={() => selectPerson("")}>
              ← All team members
            </button>
            <h3>{p.name}</h3>
            <p>{p.email}</p>
            <div className="settings-access-grid">
              {hair && (
                <AccessCard
                  business="Hair Transplants"
                  status={
                    h.isPending
                      ? "Loading access…"
                      : h.isError
                        ? "Access unavailable"
                        : p.hair
                          ? (p.hair.is_active ? "Active" : "Inactive") +
                            " · " +
                            p.hair.role
                          : "No matching account"
                  }
                  pages={p.hair?.is_active ? hairPages(p.hair) : undefined}
                >
                  {p.hair && (
                    <button
                      className="settings-link"
                      onClick={() => setEditHair(p.hair!)}
                    >
                      Edit Hair Transplants account
                    </button>
                  )}
                </AccessCard>
              )}
              {legal && (
                <AccessCard
                  business="Legal"
                  status={
                    l.isPending
                      ? "Loading access…"
                      : l.isError
                        ? "Access unavailable"
                        : p.legal
                          ? (!p.legal.is_active
                              ? "Inactive"
                              : !p.legal.user_id
                                ? "Login not linked"
                                : "Active") +
                            " · " +
                            p.legal.role
                          : "No matching account"
                  }
                  pages={
                    p.legal?.is_active && p.legal.user_id
                      ? legalPages(p.legal)
                      : undefined
                  }
                >
                  {p.legal && p.legal.role !== "admin" && (
                    <button
                      className="settings-link"
                      onClick={() =>
                        setEditLegal({
                          id: p.legal!.id,
                          pages: [...(p.legal!.pages ?? [])] as PortalPage[],
                        })
                      }
                    >
                      Edit Legal permissions
                    </button>
                  )}
                </AccessCard>
              )}
            </div>
            {editLegal && (
              <div className="settings-access">
                <h4>Edit Legal permissions for {p.name}</h4>
                <TabAccessPicker
                  value={editLegal.pages}
                  disabled={busy}
                  onChange={(pages) => setEditLegal({ ...editLegal, pages })}
                />
                <div className="settings-actions">
                  <button disabled={busy} onClick={() => setEditLegal(null)}>
                    Cancel
                  </button>
                  <button
                    className="settings-action"
                    disabled={busy}
                    onClick={saveLegal}
                  >
                    {busy ? "Saving…" : "Save Legal permissions"}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="settings-directory">
            {matches.map((row) => (
              <button key={row.key} onClick={() => selectPerson(row.key)}>
                <span>
                  <b>{row.name}</b>
                  <small>{row.email}</small>
                </span>
                <span>
                  {[row.hair && "Hair Transplants", row.legal && "Legal"]
                    .filter(Boolean)
                    .join(" · ")}{" "}
                  <ChevronRight size={15} />
                </span>
              </button>
            ))}
            {!loading && !matches.length && <p>No matching team members.</p>}
          </div>
        )}
      </section>
      <details
        className="settings-card"
        open={manage}
        onToggle={(e) => {
          const open = e.currentTarget.open;
          setManage(open);
          if (!open) refresh();
        }}
      >
        <summary>Manage team accounts and invitations</summary>
        {manage && children}
      </details>
      {editHair && (
        <EditRepDialog
          rep={editHair}
          onClose={() => setEditHair(null)}
          onDone={() => {
            setEditHair(null);
            void h.refetch();
          }}
        />
      )}
    </>
  );
}
