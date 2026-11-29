import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function FirmPartnerPicker() {
  const [id, setId] = useState("");
  const firms = useQuery({
    queryKey: ["settings-firm-options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("legal_firms")
        .select("id,firm_name,is_active")
        .order("firm_name");
      if (error) throw error;
      return data;
    },
  });
  return (
    <section className="settings-card">
      <h3>Law firm portal</h3>
      {firms.isPending ? (
        <p role="status">Loading law firms…</p>
      ) : firms.isError ? (
        <p role="alert">
          Law firms could not load.{" "}
          <button onClick={() => firms.refetch()}>Retry</button>
        </p>
      ) : (
        <form
          className="settings-picker"
          onSubmit={(event) => {
            event.preventDefault();
            if (id)
              window.location.assign(
                "/firm-portal?viewFirm=" + encodeURIComponent(id),
              );
          }}
        >
          <label>
            Partner law firm
            <select required value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">Choose a law firm</option>
              {firms.data.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.firm_name}
                  {f.is_active ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </label>
          <button className="settings-action" disabled={!id}>
            View as partner
          </button>
        </form>
      )}
    </section>
  );
}
