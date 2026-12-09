// After Peter countersigns a proposal signed on a call, collect the money.
//
// Preferred: GoCardless. The firm gets one email + text with a link to connect
// its business account (a direct debit mandate). Follow-ups go out on days
// 2, 4 and 7 while it isn't connected. As soon as it is, we charge the first
// payment on that mandate and track it until it clears.
//
// Fallback while GoCardless isn't connected (no access token): a Square card
// payment link, sent once.
//
// Every send is claimed in firm_offer_operations first, so it goes out at most once.
import { legalEnv } from "@/legal/runtime/env";
import { type Offer, type PaymentRequest } from "./model";
import { claimOperation, finishOperation, saveOffer } from "./store.server";
import {
  bankFollowUpDue,
  bankFollowUpMessages,
  bankSetupMessages,
  firstPaymentTerms,
  paymentMessages,
} from "./pay-request";

/** Proposals fully signed before this went live were already sorted by hand: never message them. */
const STARTED = "2026-12-09T00:00:00Z";

type Message = { sms: string; subject: string; text: string };

/** Firms Peter handles himself: never send them automatic payment messages (Peter, 2026-12-09). */
const NEVER_AUTO_SEND = [/aujla/i, /ajula/i];
export function blockedFromAutoSend(o: Offer) {
  const who = [o.draft.firmName, o.draft.contactName, o.draft.email, o.details?.billingEmail, o.details?.legalName]
    .filter(Boolean)
    .join(" ");
  return NEVER_AUTO_SEND.some((r) => r.test(who));
}

/** Email + text the firm. Returns what went out, for the activity line. */
async function deliver(o: Offer, m: Message, emailKey: string) {
  if (blockedFromAutoSend(o))
    return { ok: false, sent: [] as string[], failed: ["blocked: Peter handles this firm himself"], note: "Not sent: Peter handles this firm himself" };
  const to = o.details?.billingEmail || o.draft.email;
  const sent: string[] = [];
  const failed: string[] = [];
  try {
    const { sendFirmHandover, HANDOVER_FROM } = await import("@/legal/lib/email.server");
    const mail = await sendFirmHandover({
      from: HANDOVER_FROM,
      to: [to],
      subject: m.subject,
      text: m.text,
      replyTo: o.company.email,
      idempotencyKey: emailKey,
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
      body: m.sms,
      userId: legalEnv["BOLD_COUNTERSIGNER_USER_ID"] ?? "",
    })) as { status?: string; rejectionReason?: string };
    if (r?.status === "rejected") failed.push(`text (${r.rejectionReason})`);
    else sent.push("texted");
  } catch (e) {
    failed.push(`text (${(e as Error).message})`);
  }
  const note = [sent.length ? sent.join(" and ") : "", failed.length ? `Couldn't send: ${failed.join(", ")}` : ""]
    .filter(Boolean)
    .join(". ");
  return { ok: sent.length > 0, sent, failed, note };
}

const withPayment = (o: Offer, p: PaymentRequest): Offer => ({
  ...o,
  payments: [...o.payments.filter((x) => x.id !== p.id && x.block !== p.block), p].sort((a, b) => a.block - b.block),
});

export async function requestFirstPayment(o: Offer): Promise<Offer> {
  if (blockedFromAutoSend(o)) return o;
  const terms = firstPaymentTerms(o);
  const done = o.activity.find((a) => a.kind === "Both signatures verified");
  if (!terms || !done || done.at < STARTED) return o;
  const p = o.payments.find((x) => x.block === 1);
  if (p?.paymentProvider === "gocardless") return requestBankSetup(o, p, terms.cents);
  if (p) return p.linkId ? requestCardPayment(o, p, terms.cents) : o; // A Square invoice made another way.
  const { gocardlessReady } = await import("./gocardless.server");
  return gocardlessReady() ? requestBankSetup(o, undefined, terms.cents) : requestCardPayment(o, undefined, terms.cents);
}

// ---- GoCardless ----

async function requestBankSetup(o: Offer, p: PaymentRequest | undefined, cents: number): Promise<Offer> {
  const gc = await import("./gocardless.server");
  if (!p?.billingRequestId) {
    const draft: PaymentRequest = p ?? {
      id: crypto.randomUUID(),
      block: 1,
      paymentProvider: "gocardless",
      amountCents: cents,
      status: "awaiting_payment",
      dueDate: new Date().toISOString().slice(0, 10),
    };
    const billingRequestId = await gc.createBankSetup(o, draft);
    p = { ...draft, billingRequestId, url: gc.bankSetupUrl(o.id) };
    o = await saveOffer(withPayment(o, p), "Payment setup ready", "GoCardless");
  }
  const key = `pay-request:${o.id}:1`;
  if (!(await claimOperation(o, key, "payment_request"))) return o; // Sent (or tried) once already.
  const r = await deliver(o, bankSetupMessages(o, p.url!), `firm-offer-pay-email/${o.id}/1`);
  await finishOperation(key, r.ok ? "succeeded" : "failed", { sent: r.sent, failed: r.failed });
  return saveOffer(o, r.ok ? "Payment request sent" : "Payment request failed", `GoCardless setup link ${r.note}`);
}

/**
 * Not connected yet? Follow up on days 2, 4 and 7. Connected? Note it, and
 * then just watch for the charge Peter makes himself in GoCardless.
 */
export async function syncBankPayments(o: Offer, now = new Date()): Promise<Offer> {
  const gc = await import("./gocardless.server");
  for (const p of o.payments) {
    if (p.paymentProvider !== "gocardless" || !p.billingRequestId || p.status === "paid") continue;
    if (!p.mandateId) {
      const { mandate, cancelled } = await gc.connectedMandate(p.billingRequestId);
      if (mandate)
        o = await saveOffer(
          withPayment(o, { ...p, mandateId: mandate }),
          "Bank account connected",
          "GoCardless is set up. Charge them in GoCardless when you're ready.",
        );
      else if (!cancelled && !o.paused && !o.optedOut) o = await followUp(o, p, now);
      continue;
    }
    const money = gc.moneyFromMandate(await gc.mandatePayments(p.mandateId), p.amountCents);
    if (money.status === p.status && money.chargeDate === p.chargeDate && money.clearedCents === (p.receivedCents ?? 0)) continue;
    const kind =
      money.status === "paid"
        ? "Payment received"
        : money.status === "processing"
          ? "Payment on its way"
          : money.status === "failed"
            ? "Payment failed"
            : money.status === "reversed"
              ? "Payment reversed by their bank"
              : money.status === "partially_paid"
                ? "Part payment received"
                : "Payment update";
    o = await saveOffer(
      withPayment(o, {
        ...p,
        status: money.status,
        chargeId: money.latest?.id,
        chargeDate: money.chargeDate,
        receivedCents: money.clearedCents,
        failureNote: money.status === "failed" ? `GoCardless: ${money.latest!.status.replaceAll("_", " ")}` : undefined,
      }),
      kind,
      `GoCardless${money.chargeDate ? ` · ${money.chargeDate}` : ""}`,
    );
  }
  return o;
}

async function followUp(o: Offer, p: PaymentRequest, now: Date): Promise<Offer> {
  const sentAt = o.activity.find((a) => a.kind === "Payment request sent")?.at;
  if (!sentAt || !p.url) return o;
  const day = bankFollowUpDue(sentAt, now, o.timezone || "Australia/Sydney");
  if (!day) return o;
  const key = `pay-follow-up:${o.id}:1:${day}`;
  if (!(await claimOperation(o, key, "payment_follow_up"))) return o;
  const r = await deliver(o, bankFollowUpMessages(o, p.url, day), `firm-offer-pay-follow-up/${o.id}/1/${day}`);
  await finishOperation(key, r.ok ? "succeeded" : "failed", { sent: r.sent, failed: r.failed });
  return saveOffer(o, r.ok ? "Payment reminder sent" : "Payment reminder failed", `Day ${day}: ${r.note}`);
}

// ---- Card link (fallback while GoCardless isn't connected) ----
// Square, on the account the portal already uses for legal client deposits.
// Links made before this (Stripe) keep working and are still tracked.

async function requestCardPayment(o: Offer, p: PaymentRequest | undefined, cents: number): Promise<Offer> {
  const terms = firstPaymentTerms(o)!;
  if (!p?.url) {
    const { createPackCardLink } = await import("./square-pack.server");
    const link = await createPackCardLink({
      offerId: o.id,
      block: 1,
      itemName: `${o.draft.firmName}: ${terms.split ? `first payment (${terms.shows} qualified shows)` : `${terms.shows} qualified shows`}`,
      amountCents: cents,
      email: o.details?.billingEmail || o.draft.email,
    });
    p = {
      id: crypto.randomUUID(),
      block: 1,
      paymentProvider: "square",
      amountCents: cents,
      status: "awaiting_payment",
      dueDate: new Date().toISOString().slice(0, 10),
      url: link.url,
      orderId: link.orderId,
      linkId: link.linkId,
    } satisfies PaymentRequest;
    o = await saveOffer(withPayment(o, p), "Payment link ready", "Square");
  }
  const key = `pay-request:${o.id}:1`;
  if (!(await claimOperation(o, key, "payment_request"))) return o;
  const r = await deliver(o, paymentMessages(o, p.url!), `firm-offer-pay-email/${o.id}/1`);
  await finishOperation(key, r.ok ? "succeeded" : "failed", { sent: r.sent, failed: r.failed });
  return saveOffer(o, r.ok ? "Payment request sent" : "Payment request failed", r.ok ? `Card link ${r.note}` : r.note);
}

/** Card links have no invoice to poll: read what's been paid on the link instead. */
export async function syncLinkPayments(o: Offer): Promise<Offer> {
  for (const p of o.payments) {
    if (!p.linkId || p.status === "paid") continue;
    let paid = 0;
    if (p.paymentProvider === "stripe") {
      const { paidThroughLink } = await import("@/legal/lib/contracts/stripe-bold.server");
      paid = await paidThroughLink(p.linkId);
    } else if (p.paymentProvider === "square" && p.orderId && !p.invoiceId) {
      const { paidOnOrder } = await import("./square-pack.server");
      paid = await paidOnOrder(p.orderId);
    } else continue;
    if (!paid || paid === (p.receivedCents ?? 0)) continue;
    const status = paid >= p.amountCents ? "paid" : "partially_paid";
    o = await saveOffer(
      {
        ...o,
        payments: o.payments.map((x) => (x.id === p.id ? { ...x, status, receivedCents: paid } : x)),
      },
      status === "paid" ? "Payment received" : "Part payment received",
      p.paymentProvider === "square" ? "Square" : "Stripe",
    );
  }
  return o;
}

/** The bank-setup link was opened: note it once, and hand back a fresh GoCardless page. */
export async function openBankSetup(o: Offer): Promise<string | null> {
  const p = o.payments.find((x) => x.paymentProvider === "gocardless" && x.billingRequestId);
  if (!p || p.mandateId) return null;
  if (!p.openedAt) await saveOffer(withPayment(o, { ...p, openedAt: new Date().toISOString() }), "Payment link opened").catch(() => undefined);
  const { bankSetupPage } = await import("./gocardless.server");
  return bankSetupPage(o, p.billingRequestId!);
}
