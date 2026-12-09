// After Peter countersigns a proposal signed on a call, the firm gets its first
// payment link by email and text, once. Payments go to Bold's Stripe account.
import { legalEnv } from "@/legal/runtime/env";
import { type Offer, type PaymentRequest } from "./model";
import { claimOperation, finishOperation, saveOffer } from "./store.server";
import { firstPaymentTerms, paymentMessages } from "./pay-request";

/** Proposals fully signed before this went live were already sorted by hand: never message them. */
const STARTED = "2026-12-09T00:00:00Z";

export async function requestFirstPayment(o: Offer): Promise<Offer> {
  const terms = firstPaymentTerms(o);
  const done = o.activity.find((a) => a.kind === "Both signatures verified");
  if (!terms || !done || done.at < STARTED) return o;
  let p = o.payments.find((x) => x.block === 1);
  if (p && p.paymentProvider !== "stripe") return o; // An invoice exists another way.
  if (!p?.url) {
    const { createPackPaymentLink } = await import("@/legal/lib/contracts/stripe-bold.server");
    const link = await createPackPaymentLink({
      productName: `${o.draft.firmName}: ${terms.split ? `first payment (${terms.shows} qualified shows)` : `${terms.shows} qualified shows`}`,
      amountCents: terms.cents,
      metadata: { offer_id: o.id, block: "1" },
      idempotencyKey: `firm-offer-pay:${o.id}:1`,
    });
    p = {
      id: crypto.randomUUID(),
      block: 1,
      paymentProvider: "stripe",
      amountCents: terms.cents,
      status: "awaiting_payment",
      dueDate: new Date().toISOString().slice(0, 10),
      url: link.url,
      linkId: link.linkId,
    } satisfies PaymentRequest;
    o = await saveOffer(
      { ...o, payments: [...o.payments.filter((x) => x.block !== 1), p] },
      "Payment link ready",
    );
  }
  const key = `pay-request:${o.id}:1`;
  if (!(await claimOperation(o, key, "payment_request"))) return o; // Sent (or tried) once already.
  const { sms, subject, text } = paymentMessages(o, p.url!);
  const to = o.details?.billingEmail || o.draft.email;
  const sent: string[] = [];
  const failed: string[] = [];
  try {
    const { sendFirmHandover, HANDOVER_FROM } = await import("@/legal/lib/email.server");
    const mail = await sendFirmHandover({
      from: HANDOVER_FROM,
      to: [to],
      subject,
      text,
      replyTo: o.company.email,
      idempotencyKey: `firm-offer-pay-email/${o.id}/1`,
    });
    if (mail.ok) sent.push(`emailed to ${to}`);
    else failed.push(`email to ${to}`);
  } catch {
    failed.push(`email to ${to}`);
  }
  try {
    const { sendFirmText } = await import("@/legal/lib/firm-conversations.server");
    const r = (await sendFirmText({
      applicationId: o.draft.applicationId,
      id: crypto.randomUUID(),
      body: sms,
      userId: legalEnv["BOLD_COUNTERSIGNER_USER_ID"] ?? "",
    })) as { status?: string; rejectionReason?: string };
    if (r?.status === "rejected") failed.push(`text (${r.rejectionReason})`);
    else sent.push("texted");
  } catch (e) {
    failed.push(`text (${(e as Error).message})`);
  }
  await finishOperation(key, sent.length ? "succeeded" : "failed", { sent, failed });
  const note = [
    sent.length ? `Link ${sent.join(" and ")}` : "",
    failed.length ? `Couldn't send: ${failed.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(". ");
  return saveOffer(o, sent.length ? "Payment request sent" : "Payment request failed", note);
}

/** Stripe payment links have no invoice to poll: look for completed checkouts instead. */
export async function syncLinkPayments(o: Offer): Promise<Offer> {
  for (const p of o.payments) {
    if (p.paymentProvider !== "stripe" || !p.linkId || p.status === "paid") continue;
    const { paidThroughLink } = await import("@/legal/lib/contracts/stripe-bold.server");
    const paid = await paidThroughLink(p.linkId);
    if (!paid || paid === (p.receivedCents ?? 0)) continue;
    const status = paid >= p.amountCents ? "paid" : "partially_paid";
    o = await saveOffer(
      {
        ...o,
        payments: o.payments.map((x) => (x.id === p.id ? { ...x, status, receivedCents: paid } : x)),
      },
      `Block ${p.block}: ${status}`,
    );
  }
  return o;
}
