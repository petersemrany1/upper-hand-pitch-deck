// Portal-owned (not from the Legal app). Law Firms → Meetings: the setter line —
// the separate number + name that the automatic setter-call texts come from.
// Replies to it show in the firm's thread tagged with this name, and the reply
// box answers from this line by default.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { buyNewSetterLine, getSetterLineSetup, sendSetterTest, setSetterLine } from "@/legal/lib/firm-meetings.functions";

export function SetterLineSetting() {
  const get = useServerFn(getSetterLineSetup);
  const save = useServerFn(setSetterLine);
  const client = useQueryClient();
  const setup = useQuery({ queryKey: ["setter-line-setup"], queryFn: () => get(), staleTime: 60_000 });
  const [number, setNumber] = useState("");
  const [name, setName] = useState("Sophie");
  useEffect(() => {
    if (setup.data?.line) {
      setNumber(setup.data.line.number);
      setName(setup.data.line.name);
    }
  }, [setup.data?.line]);
  const mutation = useMutation({
    mutationFn: () => save({ data: { number, name } }),
    onSuccess: () => {
      toast.success("Setter line saved");
      void client.invalidateQueries({ queryKey: ["setter-line-setup"] });
      void client.invalidateQueries({ queryKey: ["firm-conversation"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const buy = useServerFn(buyNewSetterLine);
  const buying = useMutation({
    mutationFn: () => buy({ data: { name } }),
    onSuccess: (r) => {
      toast.success(`New setter line ${r.line?.number ?? ""} is ready`);
      void client.invalidateQueries({ queryKey: ["setter-line-setup"] });
      void client.invalidateQueries({ queryKey: ["firm-conversation"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const test = useServerFn(sendSetterTest);
  const [testTo, setTestTo] = useState("peter@gobold.com.au");
  const [testResult, setTestResult] = useState<string | null>(null);
  const testing = useMutation({
    mutationFn: () => test({ data: { to: testTo, firstName: "Peter" } }),
    onSuccess: (r) =>
      setTestResult(
        r.ok
          ? `Sent to ${testTo} from ${r.from} (replies go to ${r.replyTo}). Receipt ${r.receipt ?? "—"}.`
          : `Not sent: ${r.error}`,
      ),
    onError: (e: Error) => setTestResult(`Not sent: ${e.message}`),
  });
  const line = setup.data?.line;
  const free = (setup.data?.numbers ?? []).filter((n) => !n.inUse);
  return (
    <div className="rounded-lg border border-border bg-card p-4 md:col-span-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <MessageSquare className="h-4 w-4 text-violet-600" /> Setter line
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        The 5-minute “book a time” text and the setter-call reminders come from this number, signed with this name (not
        yours). When a firm replies to it, the reply shows in their thread tagged with this name and your reply goes back
        from the same number. Choose “My number” in the reply box to answer from your own number instead.
      </p>
      {setup.isLoading ? (
        <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
      ) : setup.error ? (
        <p className="mt-2 text-sm text-destructive">{(setup.error as Error).message}</p>
      ) : (
        <>
          <p className="mt-2 text-sm">
            {line ? (
              <>
                Texts go from <strong>{line.number}</strong> as <strong>{line.name}</strong>.
              </>
            ) : (
              <span className="text-amber-700">Not set up yet — setter texts are waiting (the emails still go).</span>
            )}
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="text-xs">
              Number
              <select
                className="mt-1 block rounded-md border border-border bg-background px-2 py-1.5 text-sm"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              >
                <option value="">Choose a spare Bold mobile…</option>
                {free.map((n) => (
                  <option key={n.number} value={n.number}>
                    {n.number}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              Name on the texts
              <input
                className="mt-1 block w-32 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
                value={name}
                maxLength={30}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              disabled={!number || name.trim().length < 2 || mutation.isPending || (number === line?.number && name.trim() === line?.name)}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? "Saving…" : "Save"}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3 text-xs">
            <label>
              Send the 5-minute email as a test to
              <input
                aria-label="Test email address"
                className="mt-1 block w-60 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="rounded-md border border-border px-3 py-1.5 text-sm font-semibold disabled:opacity-50"
              disabled={testing.isPending || !testTo.includes("@")}
              onClick={() => testing.mutate()}
            >
              {testing.isPending ? "Sending…" : "Send test email"}
            </button>
            {testResult && <p className="w-full" role="status">{testResult}</p>}
          </div>
          {!line && (
            <div className="mt-2 text-xs">
              {!free.length && (
                <p className="text-amber-700">
                  No spare Bold mobile in Twilio. Every number is already a Sales Call, Legal pool or direct number.
                </p>
              )}
              <button
                type="button"
                className="mt-1 font-semibold underline disabled:opacity-50"
                disabled={buying.isPending || name.trim().length < 2}
                onClick={() =>
                  window.confirm(
                    `Buy a new Australian mobile from Twilio for the setter line (texts signed "${name.trim()}")? It adds a monthly number fee to the Twilio bill.`,
                  ) && buying.mutate()
                }
              >
                {buying.isPending ? "Buying…" : "Buy a new number for the setter line"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
