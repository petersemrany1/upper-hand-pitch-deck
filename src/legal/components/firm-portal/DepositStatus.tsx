import { useEffect, useState } from "react";
type ReadDeposit = (input: {data: {firmId: string; appointmentId: string}}) =>
  Promise<{status: string | null; amount: number | null} | null>;
type Visit = { id: string; firm_id: string; outcome: string | null };

export function DepositStatus({ visit, load }: { visit: Visit; load: ReadDeposit }) {
  const { id, firm_id: firmId, outcome } = visit;
  const key = JSON.stringify([firmId, id, outcome]);
  const [receipt, setReceipt] = useState<{ key: string; message: string } | null>(null);
  useEffect(() => {
    if (!id || !firmId || outcome === "noshow" || outcome === "disqualified") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      try {
        const info = await load({ data: { appointmentId: id, firmId } });
        if (!active) return;
        const amount = info?.amount ? "$" + info.amount : "";
        const message = info?.status ? [info.status, amount].filter(Boolean).join(" · ")
          : amount ? "Confirm attendance to start the " + amount + " deposit refund." : "";
        setReceipt({ key, message });
        if (info?.status === "Refund pending") timer = setTimeout(check, 30000);
      } catch {
        if (active) setReceipt({ key, message: outcome ? "Refund status unavailable. Reopen this booking to check." : "" });
      }
    }
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [load, key, id, firmId, outcome]);
  return receipt?.key === key && receipt.message
    ? <p role="status" className="my-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">{receipt.message}</p>
    : null;
}
