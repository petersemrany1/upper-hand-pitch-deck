import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { listDirectLines, provisionDirectLine } from "@/utils/phone-pool.functions";

type Person = {
  repId: string;
  name: string;
  email: string | null;
  number: string | null;
  enabled: boolean | null;
};

async function people(): Promise<Person[]> {
  const r = await listDirectLines();
  if (!r.success) throw new Error(r.error);
  return r.people;
}

/**
 * Each person's own number. Only the Sales Call rotates numbers; every other
 * call (clinic CRM, Law Firms, inbox, lead pages) goes out on this number, so
 * clinics and firms always see the same caller.
 */
export function DirectNumbers() {
  const q = useQuery({ queryKey: ["settings-direct-lines"], queryFn: people });
  const [person, setPerson] = useState<Person | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const lock = useRef(false);

  async function buy(p: Person) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      const result = await provisionDirectLine({ data: { repId: p.repId } });
      if (!result.success) throw new Error(result.error);
      await q.refetch();
      setStatus(`${p.name}'s direct number is ${result.number}`);
      setPerson(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not set up the number.");
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <section className="settings-card">
      <div className="settings-bar">
        <h3>Direct numbers</h3>
      </div>
      <p>
        Each person's own number. The Sales Call rotates through the business
        numbers; every other call (clinics, firms, inbox) uses the caller's
        direct number.
      </p>
      {q.isError ? (
        <p role="alert">
          Direct numbers could not load. <button onClick={() => q.refetch()}>Retry</button>
        </p>
      ) : q.isPending ? (
        <p role="status">Loading direct numbers…</p>
      ) : (
        <div className="settings-directory settings-numbers">
          {q.data.map((p) => (
            <button
              key={p.repId}
              disabled={!!p.number}
              onClick={() => {
                setError("");
                setPerson(p);
              }}
            >
              <span>
                <b>{p.name}</b>
                <small>{p.email ?? ""}</small>
              </span>
              <span>
                {p.number
                  ? p.number + (p.enabled === false ? " (off)" : "")
                  : "Give direct number ›"}
              </span>
            </button>
          ))}
        </div>
      )}
      <p role="status">{status}</p>
      <Dialog
        open={!!person}
        onOpenChange={(v) => {
          if (!v && !lock.current) setPerson(null);
        }}
      >
        <DialogContent className="settings-dialog">
          <DialogTitle>Direct number for {person?.name}</DialogTitle>
          <DialogDescription>
            Buys a new Australian mobile number in Twilio for {person?.name} only.
            Twilio monthly rental applies. Calls back to it ring {person?.name}.
          </DialogDescription>
          <div className="settings-actions">
            <button disabled={pending} onClick={() => setPerson(null)}>
              Cancel
            </button>
            <button
              className="settings-action"
              disabled={pending}
              onClick={() => person && void buy(person)}
            >
              {pending ? "Buying…" : "Buy number"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
