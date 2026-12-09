// After Peter countersigns a proposal signed on a call, collect the money.
//
// Preferred: GoCardless. The firm gets one email + text with a link to connect
// its business account (a direct debit mandate). Follow-ups go out on days
// 2, 4 and 7 while it isn't connected. As soon as it is, we charge the first
// payment on that mandate and track it until it clears.
//
// Fallback while GoCardless isn't connected (no access token): a Bold Stripe
// card payment link, sent once.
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

/** Email + text the firm. Returns what went out, for the activity line. */
async function deliver(o: Offer, m: Message, emailKey: string) {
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
  const terms = firstPaymentTerms(o);
  const done = o.activity.find((a) => a.kind === "Both signatures verified");
  if (!terms || !done || done.at < STARTED) return o;
  const p = o.payments.find((x) => x.block === 1);
  if (p?.paymentProvider === "gocardless") return requestBankSetup(o, p, terms.cents);
  if (p) return p.paymentProvider === "stripe" ? requestCardPayment(o, p, terms.cents) : o; // Square invoice etc.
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

/** Bank connected? Charge it. Charged? Track it. Neither? Follow up on days 2, 4 and 7. */
export async function syncBankPayments(o: Offer, now = new Date()): Promise<Offer> {
  const gc = await import("./gocardless.server");
  for (const p of o.payments) {
    if (p.paymentProvider !== "gocardless" || !p.billingRequestId || p.status === "paid") continue;
    if (!p.mandateId) {
      const { mandate, cancelled } = await gc.connectedMandate(p.billingRequestId);
      if (mandate) {
        const next = { ...p, mandateId: mandate, status: "processing" as const };
        o = await saveOffer(withPayment(o, next), "Bank account connected", "GoCardless");
        o = await chargeBlock(o, next);
      } else if (!cancelled && !o.paused && !o.optedOut) {
        o = await followUp(o, p, now);
      }
      continue;
    }
    if (!p.chargeId) {
      o = await chargeBlock(o, p);
      continue;
    }
    const charge = await gc.chargeStatus(p.chargeId);
    const status = gc.paymentStatusFrom(charge.status);
    if (status === p.status && charge.charge_date === p.chargeDate) continue;
    const next = { ...p, status, chargeDate: charge.charge_date, ...(status === "paid" ? { receivedCents: p.amountCents } : {}) };
    const kind =
      status === "paid"
        ? "Payment received"
        : status === "failed"
          ? "Payment failed"
          : status === "reversed"
            ? "Payment reversed by their bank"
            : "Payment scheduled";
    o = await saveOffer(withPayment(o, { ...next, failureNote: status === "failed" ? `GoCardless: ${charge.status.replaceAll("_", " ")}` : undefined }), kind, `GoCardless · ${charge.charge_date}`);
  }
  return o;
}

async function chargeBlock(o: Offer, p: PaymentRequest): Promise<Offer> {
  const gc = await import("./gocardless.server");
  const charge = await gc.chargeMandate(o, p, p.mandateId!);
  return saveOffer(
    withPayment(o, { ...p, chargeId: charge.id, chargeDate: charge.charge_date, status: gc.paymentStatusFrom(charge.status) }),
    "Payment scheduled",
    `${(p.amountCents / 100).toLocaleString("en-AU", { style: "currency", currency: "AUD" })} comes out ${charge.charge_date} (GoCardless)`,
  );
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

// ---- Stripe card link (fallback) ----

async function requestCardPayment(o: Offer, p: PaymentRequest | undefined, cents: number): Promise<Offer> {
  const terms = firstPaymentTerms(o)!;
  if (!p?.url) {
    const { createPackPaymentLink } = await import("@/legal/lib/contracts/stripe-bold.server");
    const link = await createPackPaymentLink({
      productName: `${o.draft.firmName}: ${terms.split ? `first payment (${terms.shows} qualified shows)` : `${terms.shows} qualified shows`}`,
      amountCents: cents,
      metadata: { offer_id: o.id, block: "1" },
      idempotencyKey: `firm-offer-pay:${o.id}:1`,
    });
    p = {
      id: crypto.randomUUID(),
      block: 1,
      paymentProvider: "stripe",
      amountCents: cents,
      status: "awaiting_payment",
      dueDate: new Date().toISOString().slice(0, 10),
      url: link.url,
      linkId: link.linkId,
    } satisfies PaymentRequest;
    o = await saveOffer(withPayment(o, p), "Payment link ready");
  }
  const key = `pay-request:${o.id}:1`;
  if (!(await claimOperation(o, key, "payment_request"))) return o;
  const r = await deliver(o, paymentMessages(o, p.url!), `firm-offer-pay-email/${o.id}/1`);
  await finishOperation(key, r.ok ? "succeeded" : "failed", { sent: r.sent, failed: r.failed });
  return saveOffer(o, r.ok ? "Payment request sent" : "Payment request failed", r.ok ? `Link ${r.note}` : r.note);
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

/** The bank-setup link was opened: note it once, and hand back a fresh GoCardless page. */
export async function openBankSetup(o: Offer): Promise<string | null> {
  const p = o.payments.find((x) => x.paymentProvider === "gocardless" && x.billingRequestId);
  if (!p || p.mandateId) return null;
  if (!p.openedAt) await saveOffer(withPayment(o, { ...p, openedAt: new Date().toISOString() }), "Payment link opened").catch(() => undefined);
  const { bankSetupPage } = await import("./gocardless.server");
  return bankSetupPage(o, p.billingRequestId!);
}
