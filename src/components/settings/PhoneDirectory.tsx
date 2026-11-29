import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listPhoneNumbers,
  provisionNumber,
  retireNumber,
} from "@/utils/phone-pool.functions";
import {
  fetchPoolNumbers,
  formatLastUsed,
  setPoolNumberStatus,
} from "@/legal/lib/phone-numbers";
import {
  buyPoolNumber,
  diagnosePoolNumbers,
  releasePoolNumber,
} from "@/legal/lib/phone-numbers.functions";
import { NumberHealth } from "./NumberHealth";
import { BUSINESS_LABEL, type Business } from "@/lib/business";

async function hairNumbers() {
  const r = await listPhoneNumbers();
  if (!r.success) throw new Error(r.error);
  return r.numbers;
}
type Row = {
  id: string;
  number: string;
  scope: Business;
  status: string;
  calls: number;
  last: string | null;
  release?: string | null;
  released?: string | null;
};
type Task = { kind: "add" | "health" } | { kind: "number"; row: Row };
export function PhoneDirectory({
  hair,
  legal,
}: {
  hair: boolean;
  legal: boolean;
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
  const [task, setTask] = useState<Task | null>(null);
  const [scope, setScope] = useState<Business>(hair ? "hair" : "legal");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState("");
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  const rows: Row[] = [
    ...(hair ? (h.data ?? []) : []).map((n) => ({
      ...n,
      scope: "hair" as const,
      calls: n.call_count,
      last: n.last_used_at,
      release: n.release_due_at,
      released: n.released_at,
    })),
    ...(legal ? (l.data ?? []) : []).map((n) => ({
      ...n,
      scope: "legal" as const,
      calls: n.call_count,
      last: n.last_used_at,
    })),
  ];
  function open(next: Task | null) {
    if (lock.current) return;
    setTask(next);
    setConfirm("");
    setError("");
    setDiagnostics([]);
  }
  async function run(fn: () => Promise<void>, message: string, stay = false) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    setStatus("");
    try {
      await fn();
      if (hair) await h.refetch();
      if (legal) await l.refetch();
      setStatus(message);
      if (!stay) setTask(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The request failed. Check the phone list before retrying.",
      );
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  const r = task?.kind === "number" ? task.row : null;
  const businessSelect =
    hair && legal ? (
      <label className="settings-control">
        Business
        <select
          value={scope}
          disabled={pending}
          onChange={(e) => {
            setScope(e.target.value as Business);
            setDiagnostics([]);
            setError("");
          }}
        >
          <option value="hair">Hair Transplants</option>
          <option value="legal">Legal</option>
        </select>
      </label>
    ) : (
      <p>{BUSINESS_LABEL[scope]}</p>
    );
  return (
    <section className="settings-card">
      <div className="settings-bar">
        <h3>Business numbers</h3>
        <button
          className="settings-action"
          onClick={() => open({ kind: "add" })}
        >
          Add number
        </button>
      </div>
      {[
        { name: "Hair Transplants", enabled: hair, q: h },
        { name: "Legal", enabled: legal, q: l },
      ].map(
        ({ name, enabled, q }) =>
          enabled &&
          (q.isError ? (
            <p key={name} role="alert">
              {name} numbers could not load.{" "}
              <button onClick={() => q.refetch()}>Retry</button>
            </p>
          ) : q.isPending ? (
            <p key={name} role="status">
              Loading {name} numbers…
            </p>
          ) : null),
      )}
      <div className="settings-directory settings-numbers">
        {rows.map((n) => (
          <button
            key={n.scope + n.id}
            onClick={() => open({ kind: "number", row: n })}
          >
            <span>
              <b>{n.number}</b>
              <small>{BUSINESS_LABEL[n.scope]}</small>
            </span>
            <span>{n.released ? "Released" : n.status} ›</span>
          </button>
        ))}
      </div>
      {(!hair || h.isSuccess) && (!legal || l.isSuccess) && !rows.length && (
        <p>No business numbers yet.</p>
      )}
      <div className="settings-bar">
        <button
          className="settings-link"
          onClick={() => open({ kind: "health" })}
        >
          Number health
        </button>
        <p role="status">{status}</p>
      </div>
      <Dialog
        open={!!task}
        onOpenChange={(v) => {
          if (!v) open(null);
        }}
      >
        <DialogContent className="settings-dialog">
          <DialogTitle>
            {task?.kind === "add"
              ? "Add a phone number"
              : r
                ? r.number
                : "Number health"}
          </DialogTitle>
          <DialogDescription>
            {task?.kind === "add"
              ? "Buy an Australian mobile number for this business. Twilio rental charges apply."
              : r
                ? BUSINESS_LABEL[r.scope] +
                  " · " +
                  (r.released ? "released" : r.status)
                : "Check the numbers used for calls and texts."}
          </DialogDescription>
          {task?.kind === "add" && (
            <>
              {businessSelect}
              <button
                className="settings-action"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    if (scope === "hair") {
                      const result = await provisionNumber();
                      if (!result.success) throw new Error(result.error);
                    } else {
                      const result = await buyPoolNumber();
                      if (!result.ok) throw new Error(result.error);
                    }
                  }, "Number added")
                }
              >
                {pending ? "Buying…" : "Buy number"}
              </button>
            </>
          )}
          {task?.kind === "health" && (
            <>
              {businessSelect}
              {scope === "hair" ? (
                <NumberHealth numbers={h.data ?? []} />
              ) : (
                <>
                  <button
                    className="settings-action"
                    disabled={pending}
                    onClick={() =>
                      void run(
                        async () => {
                          const result = await diagnosePoolNumbers();
                          setDiagnostics([
                            ...(result.recovered.length
                              ? [
                                  "Recovered " +
                                    result.recovered.length +
                                    " numbers",
                                ]
                              : []),
                            ...(result.ownedError ? [result.ownedError] : []),
                            ...result.steps.map(
                              (s) =>
                                (s.ok ? "Pass · " : "Fail · ") +
                                s.step +
                                " · " +
                                s.detail,
                            ),
                          ]);
                        },
                        "Legal number check finished",
                        true,
                      )
                    }
                  >
                    {pending
                      ? "Checking…"
                      : "Check and repair Twilio connection"}
                  </button>
                  <ul>
                    {diagnostics.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
          {r && (
            <>
              <dl className="settings-facts">
                <dt>Calls made</dt>
                <dd>{r.calls}</dd>
                <dt>Last used</dt>
                <dd>{formatLastUsed(r.last)}</dd>
                {r.release && !r.released && (
                  <>
                    <dt>Release due</dt>
                    <dd>{formatLastUsed(r.release)}</dd>
                  </>
                )}
              </dl>
              {!confirm ? (
                <div className="settings-actions">
                  {r.scope === "hair" ? (
                    r.status === "active" && (
                      <button
                        className="settings-secondary"
                        onClick={() => setConfirm("Retire")}
                      >
                        Retire number
                      </button>
                    )
                  ) : (
                    <>
                      <button
                        className="settings-secondary"
                        onClick={() =>
                          setConfirm(
                            r.status === "active" ? "Deactivate" : "Reactivate",
                          )
                        }
                      >
                        {r.status === "active" ? "Deactivate" : "Reactivate"}
                      </button>
                      <button
                        className="settings-secondary"
                        onClick={() => setConfirm("Release")}
                      >
                        Release number
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <>
                  <p>
                    {confirm === "Release"
                      ? "Release this number from Twilio permanently? Calls and texts to it will stop."
                      : confirm === "Retire"
                        ? "Stop outbound calls now? Callbacks and texts continue for 60 days before release. Rental continues during this period."
                        : confirm === "Deactivate"
                          ? "Stop using this number for outbound calls and texts?"
                          : "Return this number to the outbound pool?"}
                  </p>
                  <div className="settings-actions">
                    <button disabled={pending} onClick={() => setConfirm("")}>
                      Cancel
                    </button>
                    <button
                      className="settings-action"
                      disabled={pending}
                      onClick={() =>
                        void run(async () => {
                          if (confirm === "Retire") {
                            const result = await retireNumber({
                              data: { id: r.id, release: false },
                            });
                            if (!result.success) throw new Error(result.error);
                          } else if (confirm === "Release")
                            await releasePoolNumber({ data: { id: r.id } });
                          else
                            await setPoolNumberStatus(
                              r.id,
                              confirm === "Reactivate" ? "active" : "inactive",
                            );
                        }, "Phone number updated")
                      }
                    >
                      {pending ? "Saving…" : confirm + " number"}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
