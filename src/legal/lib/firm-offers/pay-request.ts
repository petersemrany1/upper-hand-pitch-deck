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
