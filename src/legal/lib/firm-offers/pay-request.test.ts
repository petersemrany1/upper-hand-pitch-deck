import { describe, expect, it } from "bun:test";
import type { Offer } from "./model";
import { firstPaymentTerms, paymentMessages } from "./pay-request";

const offer = (draft: Partial<Offer["draft"]>, extra: Partial<Offer> = {}) =>
  ({
    draft: {
      firmName: "New co",
      contactName: "Susannah Quinn",
      priceCents: 185000,
      arrangement: "split",
      showCount: 10,
      ...draft,
    },
    ...extra,
  }) as Offer;

describe("first payment request", () => {
  it("asks for the first half of a split pack", () => {
    expect(firstPaymentTerms(offer({}))).toEqual({ cents: 1017500, shows: 5, split: true });
    const m = paymentMessages(offer({}), "https://buy.stripe.com/x");
    expect(m.sms).not.toContain("Peter");
    expect(m.sms).toContain("your first payment of $10,175.00 (incl. GST): https://buy.stripe.com/x");
    expect(m.text).toContain("covering your first 5 qualified shows");
  });

  it("asks for the whole pack when paid upfront", () => {
    expect(firstPaymentTerms(offer({ arrangement: "upfront" }))?.cents).toBe(2035000);
    expect(paymentMessages(offer({ arrangement: "upfront" }), "u").text).toContain("covering 10 qualified shows");
  });

  it("skips agreements whose price lives in an uploaded PDF", () => {
    expect(firstPaymentTerms(offer({ priceCents: null, arrangement: null }))).toBeNull();
    expect(
      firstPaymentTerms(offer({}, { uploadedAgreement: {} as Offer["uploadedAgreement"] })),
    ).toBeNull();
  });
});

import { bankFollowUpDue, bankFollowUpMessages, bankSetupMessages } from "./pay-request";

describe("GoCardless payment setup messages", () => {
  const o = offer({ email: "sq@firm.com.au", applicationId: "a" });
  it("is short, automated and impersonal, with the link", () => {
    const m = bankSetupMessages(o, "https://theboldportal.com/pay/x");
    expect(m.sms).toBe(
      "Thanks for signing. Last step is setting up payment, it takes about a minute: https://theboldportal.com/pay/x\nIt's a secure portal through GoCardless. Adding more packs later is one click in your portal.",
    );
    expect(m.text).toContain("one click in your portal");
    for (const msg of [m, bankFollowUpMessages(o, "u", 2), bankFollowUpMessages(o, "u", 7)])
      expect(msg.sms + msg.text).not.toMatch(/Peter|Susannah/);
    // Nothing that reads like a bank form up front.
    for (const scary of ["BSB", "account number", "authority", "authorise"]) {
      expect(m.sms.toLowerCase()).not.toContain(scary.toLowerCase());
      expect(m.text.toLowerCase()).not.toContain(scary.toLowerCase());
    }
  });
  it("last reminder offers another way to pay", () => {
    expect(bankFollowUpMessages(o, "u", 7).sms).toContain("To pay another way");
    expect(bankFollowUpMessages(o, "u", 2).sms).not.toContain("another way");
  });
  it("follows up on days 2, 4 and 7, during business hours only", () => {
    const sent = "2026-12-09T01:00:00Z"; // Wed 12pm Sydney
    expect(bankFollowUpDue(sent, new Date("2026-12-11T00:00:00Z"))).toBe(2); // Fri 11am
    expect(bankFollowUpDue(sent, new Date("2026-12-11T08:00:00Z"))).toBeNull(); // Fri 7pm
    expect(bankFollowUpDue(sent, new Date("2026-12-12T00:00:00Z"))).toBeNull(); // day 3
    expect(bankFollowUpDue(sent, new Date("2026-12-16T00:00:00Z"))).toBe(7);
    expect(bankFollowUpDue(sent, new Date("2026-12-17T00:00:00Z"))).toBeNull();
  });
});

describe("never auto-send", () => {
  it("blocks Aujla Legal however it's spelled", async () => {
    const { blockedFromAutoSend } = await import("./pay-request.server");
    expect(blockedFromAutoSend(offer({ firmName: "Aujla Legal", contactName: "Jaz Aujla" }))).toBe(true);
    expect(blockedFromAutoSend(offer({ firmName: "Ajula legal" }))).toBe(true);
    expect(blockedFromAutoSend(offer({}))).toBe(false);
  });
});
