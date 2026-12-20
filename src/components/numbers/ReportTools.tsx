import { useAuth } from "@/hooks/useAuth";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, X, Ban, Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  getNumbersReport,
  listSpendRows,
  setAppointmentOutcomeFromNumbers,
  upsertManualSpend,
  deleteSpendRow,
  type SpendRow,
} from "@/lib/ad-spend.functions";
import { getNumbersReport as legalReport } from "@/legal/lib/numbers.functions";
import {
  ReportingSettings,
  type SettingsPanel,
} from "@/legal/components/numbers/ReportingSettings";
import { CARD, MUTED, money, todaySydney } from "./format";
import type { Business } from "@/lib/ad-doctor/engine";
import "@/legal/components/numbers/numbers.css";

type Props = {
  range: { from: string | null; to: string };
  business: Business;
  refresh: () => void;
};
export default function ReportTools({ range, business, refresh }: Props) {
  const { user } = useAuth();
  const hair = business === "hair";
  const fetchReport = useServerFn(getNumbersReport),
    fetchLegal = useServerFn(legalReport);
  const [countMyPay, setCountMyPay] = useState(true);
  const [panel, setPanel] = useState<SettingsPanel>(null);
  const args = { ...range, excludePeter: !countMyPay };
  const report = useQuery({
    queryKey: ["numbers-settings", user?.id, business, args],
    staleTime: 30000,
    retry: 1,
    queryFn: async () =>
      hair ? fetchReport({ data: args }) : fetchLegal({ data: args }),
  });
  const data = report.data;
  if (report.error)
    return (
      <p role="alert">
        Reporting settings couldn’t load.{" "}
        <button onClick={() => void report.refetch()}>Try again</button>
      </p>
    );
  if (!data) return <p role="status">Loading hours, pay rates and outcomes…</p>;
  const reload = async () => {
    refresh();
    await report.refetch();
  };
  const labour = data.labourByLocation;
  const wage = labour.reduce((sum, l) => sum + l.hourly_cost, 0);
  const bonus = labour.reduce((sum, l) => sum + l.bonus_cost, 0);
  const missing =
    labour.some((l) => l.hours_missing_rate || l.bonus_missing_rate) ||
    ("labourComplete" in data && !data.labourComplete);
  return (
    <section>
      <p>
        Estimated labour · {money(wage)} wages + {money(bonus)} bonuses ={" "}
        {money(wage + bonus)}
        {missing ? " · incomplete rates" : ""}
      </p>
      <label>
        <input
          type="checkbox"
          checked={countMyPay}
          onChange={(e) => setCountMyPay(e.target.checked)}
        />{" "}
        Include my pay
      </label>
      {data.warnings?.map((w, i) => (
        <p key={i}>{w}</p>
      ))}
      {"rates" in data ? (
        <>
          <button onClick={() => setPanel("menu")}>Reporting settings</button>
          <ReportingSettings
            {...{
              data,
              range,
              panel,
              setPanel,
              countMyPay,
              setCountMyPay,
              onSaved: reload,
            }}
          />
        </>
      ) : (
        <HairSettings {...{ data, range, reload }} />
      )}
    </section>
  );
}
function HairSettings({
  data,
  range,
  reload,
}: {
  data: Awaited<ReturnType<typeof getNumbersReport>>;
  range: Props["range"];
  reload: () => void;
}) {
  const { user } = useAuth();
  const [showUnresolved, setShowUnresolved] = useState(false),
    [spendPanel, setSpendPanel] = useState(false);
  const [editing, setEditing] = useState<Partial<SpendRow> | null>(null);
  const saveOutcome = useServerFn(setAppointmentOutcomeFromNumbers);
  const saveSpend = useServerFn(upsertManualSpend),
    removeSpend = useServerFn(deleteSpendRow);
  const fetchSpend = useServerFn(listSpendRows);
  const spend = useQuery({
    queryKey: ["numbers-settings", user?.id, "hair-spend", range],
    queryFn: () => fetchSpend({ data: range }),
    enabled: spendPanel,
  });
  const spendRows = spend.data ?? [];
  const needsOutcome = data.needsOutcome;
  const markOutcome = async (
    id: string,
    outcome: "show" | "noshow" | "disqualified",
  ) => {
    if (
      !window.confirm(
        outcome === "noshow"
          ? "Record this appointment as a no-show?"
          : "Record this outcome? This may automatically refund the booking fee.",
      )
    )
      return;
    try {
      await saveOutcome({ data: { appointmentId: id, outcome } });
      toast.success("Outcome recorded");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <>
      <div className="num-range">
        <button onClick={() => setShowUnresolved(!showUnresolved)}>
          Needs outcome ({needsOutcome.length})
        </button>
        <a href="/rep-hours">Rep hours &amp; rates</a>
        <button onClick={() => setSpendPanel(!spendPanel)}>
          Spend entries
        </button>
      </div>
      {spendPanel &&
        !spend.data &&
        (spend.error ? (
          <button onClick={() => void spend.refetch()}>
            Retry loading spend
          </button>
        ) : (
          <p>Loading spend…</p>
        ))}
      {/* Needs-outcome panel */}
      {showUnresolved && (
        <div style={CARD}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>
            Appointments with no outcome recorded
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              maxHeight: 380,
              overflowY: "auto",
            }}
          >
            {needsOutcome.map((n) => (
              <div
                key={n.appointment_id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 10px",
                  background: "#faf9f7",
                  borderRadius: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 600, minWidth: 160 }}>
                  {n.patient_name}
                </div>
                <div style={{ fontSize: 12, color: "#6b6b6b", minWidth: 120 }}>
                  {n.appointment_date ?? "—"} {n.appointment_time ?? ""}
                </div>
                <div style={{ fontSize: 12, color: "#6b6b6b", flex: 1 }}>
                  {n.clinic_name ?? "—"}
                </div>
                <button
                  onClick={() => void markOutcome(n.appointment_id, "show")}
                  style={{
                    fontSize: 12,
                    padding: "5px 10px",
                    borderRadius: 8,
                    border: "0.5px solid #bcd8c4",
                    background: "#eef7f0",
                    color: "#2f6f4f",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Check className="h-3 w-3" /> Show
                </button>
                <button
                  onClick={() => void markOutcome(n.appointment_id, "noshow")}
                  style={{
                    fontSize: 12,
                    padding: "5px 10px",
                    borderRadius: 8,
                    border: "0.5px solid #e6c0c0",
                    background: "#fdeeee",
                    color: "#b03030",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <X className="h-3 w-3" /> No-show
                </button>
                <button
                  onClick={() =>
                    void markOutcome(n.appointment_id, "disqualified")
                  }
                  style={{
                    fontSize: 12,
                    padding: "5px 10px",
                    borderRadius: 8,
                    border: "0.5px solid #e8e8e6",
                    background: "#f4f4f2",
                    color: "#6b6b6b",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Ban className="h-3 w-3" /> Disqualified
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual spend panel */}
      {spendPanel && spend.data && (
        <div style={CARD}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              marginBottom: 10,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              Spend entries in this range
            </div>
            <div style={{ flex: 1 }} />
            <button
              onClick={() =>
                setEditing({ date: todaySydney(), ad_name: "", spend_aud: 0 })
              }
              style={{
                fontSize: 12,
                padding: "6px 10px",
                borderRadius: 8,
                border: "0.5px solid #e8e8e6",
                background: "#fff",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <Plus className="h-3 w-3" /> Add row
            </button>
          </div>

          {editing && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                alignItems: "center",
                padding: 10,
                background: "#faf9f7",
                borderRadius: 10,
                marginBottom: 10,
              }}
            >
              <input
                type="date"
                value={editing.date ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, date: e.target.value })
                }
                style={{ ...CARD, padding: "6px 8px", fontSize: 12 }}
              />
              <input
                placeholder="Ad name"
                value={editing.ad_name ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, ad_name: e.target.value })
                }
                style={{
                  ...CARD,
                  padding: "6px 8px",
                  fontSize: 12,
                  minWidth: 200,
                }}
              />
              <input
                placeholder="Ad set (optional)"
                value={editing.adset_name ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, adset_name: e.target.value })
                }
                style={{ ...CARD, padding: "6px 8px", fontSize: 12 }}
              />
              <input
                placeholder="Campaign e.g. Hair Transplant Perth"
                value={editing.campaign_name ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, campaign_name: e.target.value })
                }
                style={{
                  ...CARD,
                  padding: "6px 8px",
                  fontSize: 12,
                  minWidth: 240,
                }}
              />
              <input
                type="number"
                placeholder="Spend AUD"
                value={editing.spend_aud ?? 0}
                onChange={(e) =>
                  setEditing({ ...editing, spend_aud: Number(e.target.value) })
                }
                style={{
                  ...CARD,
                  padding: "6px 8px",
                  fontSize: 12,
                  width: 120,
                }}
              />
              <input
                type="number"
                placeholder="Impressions"
                value={editing.impressions ?? 0}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    impressions: Number(e.target.value),
                  })
                }
                style={{
                  ...CARD,
                  padding: "6px 8px",
                  fontSize: 12,
                  width: 120,
                }}
              />
              <input
                type="number"
                placeholder="Clicks"
                value={editing.clicks ?? 0}
                onChange={(e) =>
                  setEditing({ ...editing, clicks: Number(e.target.value) })
                }
                style={{
                  ...CARD,
                  padding: "6px 8px",
                  fontSize: 12,
                  width: 100,
                }}
              />
              <button
                onClick={async () => {
                  if (
                    !editing.date ||
                    !editing.ad_name ||
                    editing.date > todaySydney() ||
                    !Number.isFinite(Number(editing.spend_aud)) ||
                    Number(editing.spend_aud) < 0
                  ) {
                    toast.error("Date and ad name are required");
                    return;
                  }
                  try {
                    await saveSpend({
                      data: {
                        id: editing.id,
                        date: editing.date,
                        ad_name: editing.ad_name,
                        adset_name: editing.adset_name ?? null,
                        campaign_name: editing.campaign_name ?? null,
                        spend_aud: Number(editing.spend_aud ?? 0),
                        impressions: Number(editing.impressions ?? 0),
                        clicks: Number(editing.clicks ?? 0),
                      },
                    });
                    toast.success("Saved");
                    setEditing(null);
                    await spend.refetch();
                    reload();
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
                style={{
                  fontSize: 12,
                  padding: "6px 14px",
                  borderRadius: 8,
                  border: "none",
                  background: "#111",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                Save
              </button>
              <button
                onClick={() => setEditing(null)}
                style={{
                  fontSize: 12,
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "0.5px solid #e8e8e6",
                  background: "#fff",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
            </div>
          )}

          <div style={{ maxHeight: 320, overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {[
                    "Date",
                    "Ad",
                    "Campaign",
                    "Spend",
                    "Impr.",
                    "Clicks",
                    "Source",
                    "",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        textAlign: "left",
                        fontSize: 11,
                        color: "#6b6b6b",
                        padding: "6px 8px",
                        borderBottom: "0.5px solid #e8e8e6",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {spendRows.map((r) => (
                  <tr
                    key={r.id}
                    style={{ borderBottom: "0.5px solid #f0f0ee" }}
                  >
                    <td style={{ fontSize: 12, padding: "6px 8px" }}>
                      {r.date}
                    </td>
                    <td style={{ fontSize: 12, padding: "6px 8px" }}>
                      {r.ad_name}
                      {(r.adset_name || r.ad_id) && (
                        <div style={{ color: MUTED, fontSize: 11 }}>
                          {[r.adset_name, r.ad_id].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        fontSize: 12,
                        padding: "6px 8px",
                        color: "#6b6b6b",
                      }}
                    >
                      {r.campaign_name ?? "—"}
                    </td>
                    <td style={{ fontSize: 12, padding: "6px 8px" }}>
                      {money(r.spend_aud)}
                    </td>
                    <td style={{ fontSize: 12, padding: "6px 8px" }}>
                      {r.impressions}
                    </td>
                    <td style={{ fontSize: 12, padding: "6px 8px" }}>
                      {r.clicks}
                    </td>
                    <td
                      style={{
                        fontSize: 11,
                        padding: "6px 8px",
                        color: "#6b6b6b",
                      }}
                    >
                      {r.source}
                    </td>
                    <td style={{ padding: "6px 8px", display: "flex", gap: 6 }}>
                      <button
                        onClick={() => setEditing(r)}
                        style={{
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                          color: "#6b6b6b",
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            if (!window.confirm("Remove this spend entry?"))
                              return;
                            await removeSpend({ data: { id: r.id } });
                            await spend.refetch();
                            reload();
                          } catch (e) {
                            toast.error((e as Error).message);
                          }
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                          color: "#b03030",
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
                {spendRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      style={{ fontSize: 12, color: "#6b6b6b", padding: 12 }}
                    >
                      No spend rows in this range yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
