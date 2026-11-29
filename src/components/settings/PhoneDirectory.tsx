import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { listPhoneNumbers } from "@/utils/phone-pool.functions";
import { fetchPoolNumbers } from "@/legal/lib/phone-numbers";

async function hairNumbers() {
  const result = await listPhoneNumbers();
  if (!result.success) throw new Error(result.error);
  return result.numbers;
}

export function PhoneDirectory({
  hair,
  legal,
  hairControls,
  legalControls,
}: {
  hair: boolean;
  legal: boolean;
  hairControls: ReactNode;
  legalControls: ReactNode;
}) {
  const h = useQuery({
    queryKey: ["settings-hair-numbers"],
    queryFn: hairNumbers,
    enabled: hair,
  });
  const l = useQuery({
    queryKey: ["settings-legal-numbers"],
    queryFn: fetchPoolNumbers,
    enabled: legal,
  });
  const [manage, setManage] = useState<"hair" | "legal" | null>(null);
  const rows = [
    ...(hair ? (h.data ?? []) : []).map((n) => ({
      ...n,
      business: "Hair Transplants",
    })),
    ...(legal ? (l.data ?? []) : []).map((n) => ({ ...n, business: "Legal" })),
  ];
  function managePool(next: "hair" | "legal") {
    if (manage === "hair") void h.refetch();
    if (manage === "legal") void l.refetch();
    setManage(next === manage ? null : next);
  }
  return (
    <>
      <section className="settings-card">
        <h3>Number directory</h3>
        {hair && h.isError && (
          <p role="alert">
            Hair Transplants numbers could not load.{" "}
            <button onClick={() => h.refetch()}>Retry</button>
          </p>
        )}
        {legal && l.isError && (
          <p role="alert">
            Legal numbers could not load.{" "}
            <button onClick={() => l.refetch()}>Retry</button>
          </p>
        )}
        {((hair && h.isPending) || (legal && l.isPending)) && (
          <p role="status">Loading phone numbers…</p>
        )}
        <div className="settings-table">
          <table>
            <thead>
              <tr>
                <th>Phone number</th>
                <th>Business</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.business + n.id}>
                  <td>{n.number}</td>
                  <td>{n.business}</td>
                  <td>{n.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (!hair || h.isSuccess) && (!legal || l.isSuccess) && (
          <p>No numbers in either available pool.</p>
        )}
        <div className="settings-actions">
          {hair && (
            <button
              className="settings-link"
              aria-expanded={manage === "hair"}
              onClick={() => managePool("hair")}
            >
              Manage Hair Transplants numbers
            </button>
          )}
          {legal && (
            <button
              className="settings-link"
              aria-expanded={manage === "legal"}
              onClick={() => managePool("legal")}
            >
              Manage Legal numbers
            </button>
          )}
        </div>
      </section>
      {manage === "hair" && hairControls}
      {manage === "legal" && legalControls}
    </>
  );
}
