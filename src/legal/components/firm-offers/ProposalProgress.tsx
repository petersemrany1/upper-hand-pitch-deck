import type { Offer } from "@/legal/lib/firm-offers/model";

type StepState = "done" | "current" | "todo" | "problem";
export type ProgressStep = { label: string; detail?: string; state: StepState };

const when = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : undefined;

function at(o: Offer, ...kinds: string[]) {
  for (let i = o.activity.length - 1; i >= 0; i--)
    if (kinds.includes(o.activity[i]!.kind)) return o.activity[i]!.at;
  return undefined;
}

/** Plain-English progress of one proposal revision, oldest step first. */
export function proposalProgress(o: Offer): { headline: string; next: string; steps: ProgressStep[] } {
  const first = o.draft.contactName.split(" ")[0] || "The firm";
  const emailed = o.annatureEmailedAt;
  const linkMade = at(o, "Signing link requested after PDF review", "Signing requested");
  const bounced = o.firmDelivery?.status === "failed";
  const delivered = !!emailed && !!o.firmDelivery && !bounced;
  const firmSigned = o.signature === "awaiting_peter" || o.signature === "executed";
  const done = o.signature === "executed";
  const withdrawn = o.proposal === "withdrawn" || o.proposal === "revision_requested";
  const declined = o.proposal === "declined";

  const steps: ProgressStep[] = [
    {
      label: `Proposal prepared (revision ${o.revision})`,
      detail: when(at(o, "Draft saved")),
      state: "done",
    },
    emailed
      ? { label: `Emailed to ${o.draft.email} by Annature`, detail: when(emailed), state: "done" }
      : linkMade
        ? {
            label: "Signing link created (shared by you, not emailed)",
            detail: when(linkMade),
            state: "done",
          }
        : { label: "Send it: email it or create a signing link", state: "current" },
  ];
  if (emailed)
    steps.push(
      bounced
        ? {
            label: "Email bounced. It did not reach them",
            detail: "Check the email address",
            state: "problem",
          }
        : delivered
          ? {
              label: "Email delivered (no bounce)",
              detail: when(o.firmDelivery?.sentAt ?? null),
              state: "done",
            }
          : { label: "Checking delivery…", detail: "Updates within 10 minutes", state: "current" },
    );
  if (emailed || linkMade)
    steps.push({
      label: `${first} signs`,
      detail: firmSigned
        ? when(at(o, "Awaiting Peter’s countersignature", "Both signatures verified"))
        : emailed
          ? "Annature sends reminders until signed"
          : undefined,
      state: firmSigned ? "done" : bounced ? "todo" : "current",
    });
  if (emailed || linkMade)
    steps.push({
      label: "You countersign",
      detail: done ? when(at(o, "Both signatures verified")) : undefined,
      state: done ? "done" : firmSigned ? "current" : "todo",
    });

  const headline = withdrawn
    ? "Withdrawn"
    : declined
      ? "Declined or voided in Annature"
      : done
        ? "Signed by both parties"
        : firmSigned
          ? `${first} signed · your turn`
          : bounced
            ? "Email bounced"
            : emailed
              ? `Emailed · waiting for ${first} to sign`
              : linkMade
                ? `Link created · waiting for ${first} to sign`
                : "Prepared · not sent yet";
  const next = withdrawn
    ? "This revision was withdrawn. Prepare a new one to send again."
    : declined
      ? "Annature shows this agreement as declined or voided. Talk to them, then prepare a new revision."
      : done
        ? "Done. The signed PDF is saved on the proposal. Arrange payment (Square / GoCardless)."
        : firmSigned
          ? "Open the proposal and click “Your turn: countersign”."
          : bounced
            ? "Fix their email, withdraw this one and prepare a new revision."
            : emailed
              ? `Nothing to do. Annature reminds ${first} until it’s signed. You’ll get an email when they sign.`
              : linkMade
                ? `Share the link with ${first}, or use “Email it” so Annature sends it with reminders.`
                : "Open the proposal and choose “Email it” or “Create signing link”.";
  return { headline, next, steps };
}

const dot: Record<StepState, { bg: string; fg: string; mark: string }> = {
  done: { bg: "#16a34a", fg: "#fff", mark: "✓" },
  current: { bg: "#2563eb", fg: "#fff", mark: "•" },
  todo: { bg: "#e5e7eb", fg: "#6b7280", mark: "" },
  problem: { bg: "#dc2626", fg: "#fff", mark: "!" },
};

export function ProposalProgress({ offer, compact }: { offer: Offer; compact?: boolean }) {
  const { headline, next, steps } = proposalProgress(offer);
  return (
    <div className="proposal-progress" style={{ display: "grid", gap: compact ? 8 : 10 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: compact ? 14 : 16 }}>{headline}</div>
        <div style={{ fontSize: 13, color: "#4b5563", marginTop: 2 }}>{next}</div>
      </div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
            <span
              aria-hidden="true"
              style={{
                flex: "0 0 18px",
                height: 18,
                borderRadius: 9,
                marginTop: 1,
                background: dot[s.state].bg,
                color: dot[s.state].fg,
                fontSize: 11,
                fontWeight: 700,
                display: "grid",
                placeItems: "center",
              }}
            >
              {dot[s.state].mark}
            </span>
            <span>
              <span
                style={{
                  fontWeight: s.state === "current" || s.state === "problem" ? 600 : 400,
                  color: s.state === "todo" ? "#6b7280" : s.state === "problem" ? "#b91c1c" : undefined,
                }}
              >
                {s.label}
              </span>
              {s.detail && (
                <span style={{ display: "block", color: "#6b7280", fontSize: 12 }}>{s.detail}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
