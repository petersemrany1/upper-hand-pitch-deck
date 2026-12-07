import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { offerWorkspaceFn } from "@/legal/lib/firm-offers/functions";
import { ProposalProgress } from "./ProposalProgress";

/** Proposal progress on the firm card: what has happened and what's next. */
export function FirmProposalStatus({
  applicationId,
  onOpen,
}: {
  applicationId: string;
  onOpen: () => void;
}) {
  const get = useServerFn(offerWorkspaceFn);
  const query = useQuery({
    queryKey: ["firm-offers", applicationId],
    queryFn: () => get({ data: { applicationId } }),
    refetchInterval: 60_000,
  });
  const latest = query.data?.offers[0];
  if (!latest)
    return (
      <button type="button" className="text-sm font-semibold text-primary" onClick={onOpen}>
        Prepare proposal →
      </button>
    );
  return (
    <section
      aria-label="Proposal progress"
      className="rounded-lg border bg-white p-3"
      style={{ width: "100%" }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Proposal progress
        </span>
        <button type="button" className="text-sm font-semibold text-primary" onClick={onOpen}>
          Open proposal →
        </button>
      </div>
      <ProposalProgress offer={latest} compact />
    </section>
  );
}
