// Ported from the Legal app (family-law-floater/src/components/firms/FirmMissedCalls.tsx). Re-run the port script to refresh.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Phone, PhoneMissed } from "lucide-react";
import { getMissedFirmCalls } from "@/legal/lib/firm-conversations.functions";
import { displayName, formatDateTime, type FirmApplication } from "@/legal/lib/firm-applications";
import type { FirmMissedCallCursor } from "@/legal/lib/firm-callbacks";
import { Button } from "@/legal/components/ui/button";

export function FirmMissedCalls({
  applications,
  search,
  onSelect,
  onCall,
  waitingIds,
}: {
  applications: FirmApplication[];
  search: string;
  onSelect: (id: string) => void;
  onCall?: (id: string) => void;
  /** Firms still waiting on us: their missed calls haven't been returned. */
  waitingIds?: Set<string>;
}) {
  const getCalls = useServerFn(getMissedFirmCalls);
  const history = useInfiniteQuery({
    queryKey: ["firm-missed-calls"],
    initialPageParam: undefined as FirmMissedCallCursor | undefined,
    queryFn: ({ pageParam }) => getCalls({ data: pageParam ? { before: pageParam } : {} }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 5000,
  });
  const calls = history.data?.pages.flatMap((page) => page.calls) ?? [];
  const needle = search.trim().toLowerCase();
  const visible = calls.filter((call) => {
    const app = applications.find((firm) => firm.id === call.application_id);
    return !needle || `${app ? displayName(app) : ""} ${call.phone}`.toLowerCase().includes(needle);
  });
  // One row per firm: how many times they rang, when last, and whether it's been returned.
  const groups = [...visible.reduce((map, call) => {
    const key = call.application_id || call.phone;
    const g = map.get(key) ?? { key, applicationId: call.application_id, phone: call.phone, calls: [] as typeof visible };
    g.calls.push(call);
    return map.set(key, g);
  }, new Map<string, { key: string; applicationId: string; phone: string; calls: typeof visible }>()).values()];
  return (
    <section className="mx-auto max-w-4xl p-4 sm:p-6" aria-label="Missed firm calls">
      <h2 className="mb-1 font-semibold">Missed calls</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Shared with your team, including earlier calls and voicemails.
      </p>
      {history.isLoading && <p>Loading missed calls…</p>}
      {history.error && (
        <p role="alert" className="mb-3 text-destructive">
          Could not load missed calls.{" "}
          <button className="underline" onClick={() => void history.refetch()}>
            Try again
          </button>
        </p>
      )}
      {groups.map((g) => {
        const app = applications.find((firm) => firm.id === g.applicationId);
        const last = g.calls[0];
        const voicemails = g.calls.filter((c) => c.status === "voicemail").length;
        const returned = !waitingIds || !g.applicationId ? null : !waitingIds.has(g.applicationId);
        return (
          <div key={g.key} className="mb-2 flex w-full items-center gap-3 rounded-lg border border-border bg-card p-4">
            <PhoneMissed size={18} className={"shrink-0 " + (returned === false ? "text-red-600" : "text-muted-foreground")} />
            <button type="button" onClick={() => onSelect(g.applicationId)} className="min-w-0 flex-1 text-left">
              <p className="font-semibold hover:underline">{app ? displayName(app) : g.phone}</p>
              <p className="text-sm text-muted-foreground">
                {g.calls.length === 1 ? "Rang once" : `Rang ${g.calls.length} times`}
                {voicemails ? ` · ${voicemails === 1 ? "left a voicemail" : `${voicemails} voicemails`}` : ""} · last {formatDateTime(last.created_at)}
              </p>
              {returned !== null && (
                <p className={"text-xs font-medium " + (returned ? "text-emerald-700" : "text-red-700")}>
                  {returned ? "You've been in touch since" : "Not returned yet"}
                </p>
              )}
            </button>
            {onCall && g.applicationId && (
              <button
                type="button"
                onClick={() => onCall(g.applicationId)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-semibold hover:border-primary hover:text-primary"
              >
                <Phone size={14} /> Call back
              </button>
            )}
          </div>
        );
      })}
      {!history.isLoading && !history.error && !visible.length && (
        <p className="py-8 text-center text-muted-foreground">
          {needle ? "No loaded missed calls match your search." : "No missed calls."}
        </p>
      )}
      {history.hasNextPage && (
        <Button
          variant="outline"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? "Loading…" : "Load earlier missed calls"}
        </Button>
      )}
    </section>
  );
}
