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
  const first = (o.portalSigning?.forwards?.at(-1)?.name ?? o.draft.contactName).split(" ")[0] || "The firm";
  const emailed = o.annatureEmailedAt;
  const linkMade = at(o, "Signing link requested after PDF review", "Signing requested");
  const bounced = o.firmDelivery?.status === "failed";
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
      ? { label: `Emailed to ${o.details?.signatoryEmail ?? o.draft.email}${o.portalSigning ? "" : " by Annature"}`, detail: when(emailed), state: "done" }
      : linkMade
        ? {
            label: "Signing link created",
            detail: when(linkMade),
            state: "done",
          }
        : { label: "Send it: email it or create a signing link", state: "current" },
  ];
  for (const f of o.portalSigning?.forwards ?? [])
    steps.push({ label: `${f.byName} sent it on to ${f.name} to sign`, detail: `${f.email} · ${when(f.at)}`, state: "done" });
  for (const q of o.portalSigning?.questions ?? [])
    steps.push({ label: `${q.by} asked: "${q.text.length > 90 ? `${q.text.slice(0, 90)}…` : q.text}"`, detail: `${when(q.at)} · emailed to you`, state: "done" });
  if (bounced)
    steps.push({ label: "Email bounced", detail: "Check the email address", state: "problem" });
  if (emailed || linkMade)
    steps.push({
      label: `${first} signs`,
      detail: firmSigned
        ? when(at(o, "Awaiting Peter’s countersignature", "Both signatures verified"))
        : o.portalSigning?.firstViewedAt
          ? `Opened it ${when(o.portalSigning.lastViewedAt ?? o.portalSigning.firstViewedAt)}, not signed yet`
          : undefined,
      state: firmSigned ? "done" : bounced ? "todo" : "current",
    });
  if (emailed || linkMade)
    steps.push({
      label: "You countersign",
      detail: done ? when(at(o, "Both signatures verified")) : undefined,
      state: done ? "done" : firmSigned ? "current" : "todo",
    });

  // ---- Money, once both have signed ----
  const pay = o.payments.find((p) => p.block === 1);
  const paid = pay?.status === "paid";
  const failed = pay?.status === "failed" || pay?.status === "reversed" || pay?.status === "disputed";
  const bank = pay?.paymentProvider === "gocardless";
  const connected = !!pay?.mandateId;
  const requested = at(o, "Payment request sent");
  const reminders = o.activity.filter((a) => a.kind === "Payment reminder sent").length;
  if (done && !withdrawn && !declined) {
    steps.push({
      label: bank ? "Payment setup link sent (email + text)" : "Payment link sent (email + text)",
      detail: requested
        ? `${when(requested)}${reminders ? ` · ${reminders} reminder${reminders > 1 ? "s" : ""} since` : ""}`
        : at(o, "Payment request failed")
          ? "Couldn't send, check their email and mobile"
          : "Sending in the next few minutes",
      state: requested ? "done" : at(o, "Payment request failed") ? "problem" : "current",
    });
    if (bank)
      steps.push({
        label: `${first} connects their bank account`,
        detail: connected
          ? when(at(o, "Bank account connected"))
          : pay?.openedAt
            ? `Opened the link ${when(pay.openedAt)}, not finished yet`
            : undefined,
        state: connected ? "done" : requested ? "current" : "todo",
      });
    const charging = pay?.status === "processing";
    steps.push({
      label: paid
        ? "Paid"
        : failed
          ? "Payment failed"
          : charging
            ? `Charged · comes out ${pay?.chargeDate ?? "soon"}`
            : bank
              ? "You charge them in GoCardless"
              : "Paid",
      detail: paid ? when(at(o, "Payment received", "Block 1: paid")) : failed ? pay?.failureNote ?? "Give them a call" : undefined,
      state: paid ? "done" : failed ? "problem" : charging || connected ? "current" : "todo",
    });
  }

  const headline = withdrawn
    ? "Withdrawn"
    : declined
      ? o.portalSigning ? "Declined" : "Declined or voided in Annature"
      : done
        ? paid
          ? "Signed and paid"
          : failed
            ? "Signed · payment failed"
            : pay?.status === "processing"
              ? "Signed · payment on its way"
              : connected
                ? "Signed · GoCardless set up"
              : "Signed · collecting money"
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
      ? o.portalSigning?.declined
        ? `${o.portalSigning.declined.by} declined to sign: "${o.portalSigning.declined.reason}". Talk to them, then prepare a new revision.`
        : "Annature shows this agreement as declined or voided. Talk to them, then prepare a new revision."
      : done
        ? paid
          ? "All done. Signed by both and paid."
          : failed
            ? `The payment didn't go through. Give ${first} a call.`
            : pay?.status === "processing"
              ? "You've charged them in GoCardless and it's on its way. Nothing to do."
              : connected
                ? `${first} is set up on GoCardless. Charge them in GoCardless when you're ready; it shows here as paid once it clears.`
              : bank
                ? `${first} has the GoCardless link by email and text. Reminders go out automatically on days 2, 4 and 7.`
                : `${first} has the payment link by email and text.`
        : firmSigned
          ? "Open the proposal and click “Your turn: countersign”."
          : bounced
            ? "Fix their email, withdraw this one and prepare a new revision."
            : emailed
              ? `Signing email sent. The next step is ${first}’s signature.`
              : linkMade
                ? `Share the link with ${first}, or choose “Email it” to send the signing email.`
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
