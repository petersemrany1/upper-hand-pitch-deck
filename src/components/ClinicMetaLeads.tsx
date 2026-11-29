import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

type Lead = {
  id: string;
  created_at: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  city: string | null;
  state: string | null;
  message: string | null;
  source: string | null;
  status: string | null;
};

const fmtDate = (s: string) =>
  new Date(s).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Clinic Meta Leads: test leads from clinic-acquisition Meta ads (admin only). Lives in the CRM. */
export function ClinicMetaLeads() {
  const { role, ready } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    if (role !== "admin") {
      navigate({ to: "/" });
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from("sales_test_leads")
        .select(
          "id, created_at, first_name, last_name, email, phone, company, city, state, message, source, status"
        )
        .order("created_at", { ascending: false })
        .limit(500);
      if (cancelled) return;
      setRows((data as Lead[]) ?? []);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, role, navigate]);

  if (!ready) return null;
  if (role !== "admin") return null;

  return (
    <div className="crm-meta" style={{ padding: "8px 24px 24px" }}>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: "#111" }}>
          Clinic Meta Leads
        </h2>
        <p style={{ fontSize: 13, color: "#6b6b6b", marginTop: 4 }}>
          Sam's Meta ads test leads. Newest first. Kept fully separate from
          patient meta leads and clinic acquisition leads.
        </p>
      </div>

      <div
        style={{
          background: "#fff",
          border: "1px solid #ebebeb",
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead style={{ background: "#fafafa" }}>
            <tr style={{ textAlign: "left", color: "#6b6b6b" }}>
              <th style={th}>Received</th>
              <th style={th}>Name</th>
              <th style={th}>Company</th>
              <th style={th}>Phone</th>
              <th style={th}>Email</th>
              <th style={th}>City / State</th>
              <th style={th}>Message</th>
              <th style={th}>Source</th>
              <th style={th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: "center", color: "#6b6b6b" }}>
                  Loading…
                </td>
              </tr>
            )}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: "center", color: "#6b6b6b" }}>
                  No test leads yet.
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const name = [r.first_name, r.last_name].filter(Boolean).join(" ") || "—";
              const loc = [r.city, r.state].filter(Boolean).join(", ") || "—";
              return (
                <tr key={r.id} style={{ borderTop: "1px solid #f0f0f0" }}>
                  <td data-label="Received" style={td}>{fmtDate(r.created_at)}</td>
                  <td data-label="Name" style={td}>{name}</td>
                  <td data-label="Company" style={td}>{r.company || "—"}</td>
                  <td data-label="Phone" style={td}>{r.phone || "—"}</td>
                  <td data-label="Email" style={td}>{r.email || "—"}</td>
                  <td data-label="City / State" style={td}>{loc}</td>
                  <td data-label="Message" style={{ ...td, maxWidth: 280, whiteSpace: "pre-wrap" }}>
                    {r.message || "—"}
                  </td>
                  <td data-label="Source" style={td}>{r.source || "—"}</td>
                  <td data-label="Status" style={td}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "#ebebeb",
                        color: "#111",
                        fontSize: 11,
                        fontWeight: 500,
                      }}
                    >
                      {r.status || "new"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const th: React.CSSProperties = { padding: "10px 12px", fontWeight: 500, fontSize: 12 };
const td: React.CSSProperties = { padding: "10px 12px", color: "#111", verticalAlign: "top" };
