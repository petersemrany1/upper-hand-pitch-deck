// Wording and amount for the first payment request after both signatures are in.
import { pricing, type Offer } from "./model";

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Null when the price lives in an uploaded agreement (nothing to charge automatically). */
export function firstPaymentTerms(o: Offer) {
  if (o.uploadedAgreement || o.draft.priceCents === null || o.draft.arrangement === null)
    return null;
  const p = pricing(o.draft.priceCents, o.draft.arrangement, o.draft.showCount, o.draft.firstBlockShows);
  return { cents: p.blockCents, shows: p.blockShows, split: o.draft.arrangement === "split" };
}

export function paymentMessages(o: Offer, url: string) {
  const terms = firstPaymentTerms(o)!;
  const what = terms.split
    ? `your first payment of ${money(terms.cents)} (incl. GST)`
    : `your payment of ${money(terms.cents)} (incl. GST)`;
  return {
    sms: `Thanks for signing. Here's the secure link for ${what}: ${url}`,
    subject: `${o.draft.firmName}: ${terms.split ? "your first payment" : "your payment"}`,
    text: [
      "Thanks for signing. The agreement is now complete.",
      "",
      `Here's the secure link for ${what}, covering ${terms.split ? "your first " : ""}${terms.shows} qualified shows:`,
      url,
      "",
      "As soon as that's through we'll start booking your appointments.",
      "",
      "Bold",
    ].join("\n"),
  };
}

// ---- GoCardless: connect the bank account once, then we charge it ----
// Automated, neutral tone (Peter, 2026-12-09): no "Peter from Bold", no names,
// no bank-form words (BSB, account number, authority). GoCardless's own page
// handles those.

export function bankSetupMessages(o: Offer, url: string) {
  return {
    sms:
      `Thanks for signing. Last step is setting up payment, it takes about a minute: ${url}\n` +
      `It's a secure portal through GoCardless. Adding more packs later is one click in your portal.`,
    subject: `${o.draft.firmName}: last step, set up payment`,
    text: [
      "Thanks for signing. The agreement is now complete.",
      "",
      "The last step is setting up payment. It takes about a minute:",
      url,
      "",
      "It's a secure portal through GoCardless. Once it's set up, adding more packs later is one click in your portal.",
      "",
      "As soon as it's done we'll start booking your appointments.",
      "",
      "Bold",
    ].join("\n"),
  };
}

/** Follow-up days after the first send, if the account still isn't connected. */
export const BANK_FOLLOW_UP_DAYS = [2, 4, 7] as const;

export function bankFollowUpMessages(o: Offer, url: string, day: (typeof BANK_FOLLOW_UP_DAYS)[number]) {
  const last = day === 7;
  return {
    sms: last
      ? `Final reminder: payment setup for ${o.draft.firmName} is still to do, it takes about a minute: ${url}\nTo pay another way, reply to this message.`
      : `Reminder: payment setup for ${o.draft.firmName} is still to do, it takes about a minute: ${url}\nOnce it's done we start booking your appointments.`,
    subject: `${o.draft.firmName}: ${last ? "final reminder, set up payment" : "reminder, set up payment"}`,
    text: [
      last
        ? "Final reminder: your payment setup is still to do. It takes about a minute:"
        : "Reminder: your payment setup is still to do. It takes about a minute:",
      url,
      "",
      "It's a secure portal through GoCardless.",
      "",
      last
        ? "To pay another way, reply to this email."
        : "As soon as it's done we'll start booking your appointments.",
      "",
      "Bold",
    ].join("\n"),
  };
}

/** Which follow-up is due now: one of BANK_FOLLOW_UP_DAYS during 9am to 5pm their time, else null. */
export function bankFollowUpDue(sentAt: string, now: Date, timezone = "Australia/Sydney") {
  const day = (at: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const elapsed = Math.round((Date.parse(day(now)) - Date.parse(day(new Date(sentAt)))) / 86_400_000);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (hour < 9 || hour >= 17) return null;
  return (BANK_FOLLOW_UP_DAYS as readonly number[]).includes(elapsed)
    ? (elapsed as (typeof BANK_FOLLOW_UP_DAYS)[number])
    : null;
}
