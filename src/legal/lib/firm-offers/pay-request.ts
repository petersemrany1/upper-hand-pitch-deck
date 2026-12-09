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
  const first = o.draft.contactName.trim().split(/\s+/)[0] || "there";
  const what = terms.split
    ? `your first payment of ${money(terms.cents)} (incl. GST)`
    : `your payment of ${money(terms.cents)} (incl. GST)`;
  return {
    sms: `Hi ${first}, it's Peter from Bold. Thanks for signing, I've countersigned too. Here's the secure link for ${what}: ${url}`,
    subject: `${o.draft.firmName}: ${terms.split ? "your first payment" : "your payment"}`,
    text: [
      `Hi ${first},`,
      "",
      "Thanks for signing. I've countersigned the agreement, so you're all set on our side.",
      "",
      `Here's the secure link for ${what}, covering ${terms.split ? "your first " : ""}${terms.shows} qualified shows:`,
      url,
      "",
      "As soon as that's through we'll start booking your appointments.",
      "",
      "Peter",
      "Bold",
    ].join("\n"),
  };
}

// ---- GoCardless: connect the bank account once, then we charge it ----
// Tone: easy and routine. Say what happens and why it's the simple option;
// no "BSB / account number / direct debit authority" talk up front, GoCardless's
// own page handles that part.

export function bankSetupMessages(o: Offer, url: string) {
  const terms = firstPaymentTerms(o)!;
  const first = o.draft.contactName.trim().split(/\s+/)[0] || "there";
  const amount = `${money(terms.cents)} (incl. GST)`;
  const shows = `${terms.split ? "your first " : ""}${terms.shows} qualified shows`;
  return {
    sms:
      `Hi ${first}, it's Peter from Bold. Thanks for signing, I've countersigned too. ` +
      `Last step is setting up payment, it takes about a minute: ${url}\n` +
      `It's through GoCardless: connect your business account once, we take ${amount} for ${shows}, ` +
      `and adding more shows later is one click in your portal.`,
    subject: `${o.draft.firmName}: last step, set up payment`,
    text: [
      `Hi ${first},`,
      "",
      "Thanks for signing. I've countersigned, so the agreement is all done.",
      "",
      "The last step is setting up payment. It takes about a minute:",
      url,
      "",
      "We use GoCardless because it's the easiest way for both of us. You connect your business account once, and then:",
      `- ${amount} for ${shows} comes out automatically`,
      "- adding more shows later is one click in your portal, nothing to fill in again",
      "- GoCardless emails you before each payment, so there are no surprises",
      "",
      "As soon as it's set up we'll start booking your appointments.",
      "",
      "Peter",
      "Bold",
    ].join("\n"),
  };
}

/** Follow-up days after the first send, if the account still isn't connected. */
export const BANK_FOLLOW_UP_DAYS = [2, 4, 7] as const;

export function bankFollowUpMessages(o: Offer, url: string, day: (typeof BANK_FOLLOW_UP_DAYS)[number]) {
  const first = o.draft.contactName.trim().split(/\s+/)[0] || "there";
  const last = day === 7;
  return {
    sms: last
      ? `Hi ${first}, Peter from Bold. Last nudge from me on the payment setup for ${o.draft.firmName}: ${url}\nIf you'd rather pay another way, just reply here.`
      : `Hi ${first}, Peter from Bold. Quick reminder to set up payment for ${o.draft.firmName}, it takes about a minute: ${url}\nOnce it's done we start booking your appointments.`,
    subject: `${o.draft.firmName}: ${last ? "payment setup, last reminder" : "reminder, set up payment"}`,
    text: [
      `Hi ${first},`,
      "",
      last
        ? "Just a last nudge on the payment setup. It takes about a minute:"
        : "A quick reminder to set up payment. It takes about a minute:",
      url,
      "",
      last
        ? "If you'd rather pay another way, just reply to this email and we'll sort it out."
        : "As soon as it's done we'll start booking your appointments.",
      "",
      "Peter",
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
