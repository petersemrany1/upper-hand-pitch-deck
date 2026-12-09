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
    expect(m.sms).toContain("Hi Susannah");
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
