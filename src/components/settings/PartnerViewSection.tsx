import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { listPartnerViewClinics } from "@/lib/partner-view.functions";
import { DEMO_CLINIC_ID, DEMO_CLINIC_NAME } from "@/lib/demo-clinic";
import { supabase } from "@/integrations/supabase/client";

type Option = { id: string; name: string; active: boolean };
async function clinics(): Promise<Option[]> {
  return (await listPartnerViewClinics()).map((c) => ({
    id: c.id,
    name: c.clinic_name,
    active: c.is_active,
  }));
}
async function firms(): Promise<Option[]> {
  const { data, error } = await supabase
    .from("legal_firms")
    .select("id,firm_name,is_active")
    .order("firm_name");
  if (error) throw error;
  return data.map((f) => ({
    id: "firm/" + f.id,
    name: f.firm_name,
    active: f.is_active,
  }));
}
function useOptions(enabled: boolean, load: () => Promise<Option[]>) {
  const [options, setOptions] = useState<Option[]>([]);
  const [status, setStatus] = useState("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    setStatus("loading");
    load()
      .then((rows) => {
        if (current) {
          setOptions(rows);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (current) setStatus("error");
      });
    return () => {
      current = false;
    };
  }, [enabled, load, attempt]);
  return { options, status, retry: () => setAttempt((i) => i + 1) };
}
export function PartnerViewSection({
  hair = true,
  legal = false,
}: {
  hair?: boolean;
  legal?: boolean;
}) {
  const navigate = useNavigate();
  const [id, setId] = useState("");
  const h = useOptions(hair, clinics);
  const l = useOptions(legal, firms);
  const groups = [
    { enabled: hair, name: "Hair Transplants", list: h },
    { enabled: legal, name: "Legal", list: l },
  ].filter((g) => g.enabled);
  return (
    <section id="partner-view" className="settings-card">
      <form
        className="settings-picker"
        onSubmit={(e) => {
          e.preventDefault();
          if (hair && id === DEMO_CLINIC_ID)
            window.location.assign("/demo-clinic?from=partner-view");
          else if (legal && l.options.some((o) => o.id === id))
            window.location.assign(
              "/firm-portal?viewFirm=" + encodeURIComponent(id.slice(5)),
            );
          else if (hair && h.options.some((o) => o.id === id))
            void navigate({ to: "/clinic-portal", search: { viewClinic: id } });
        }}
      >
        <label>
          Partner
          <select required value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choose a clinic or law firm</option>
            {groups.map((g) => (
              <optgroup key={g.name} label={g.name}>
                {g.list === h && (
                  <option value={DEMO_CLINIC_ID}>
                    {DEMO_CLINIC_NAME} (training)
                  </option>
                )}
                {g.list.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.active ? "" : " (inactive)"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="settings-action" disabled={!id}>
          Open partner view
        </button>
      </form>
      {groups.map((g) =>
        g.list.status === "error" ? (
          <p key={g.name} role="alert">
            Could not load {g.name} partners.{" "}
            <button onClick={g.list.retry}>Retry</button>
          </p>
        ) : g.list.status === "loading" ? (
          <p key={g.name} role="status">
            Loading {g.name} partners…
          </p>
        ) : null,
      )}
    </section>
  );
}
