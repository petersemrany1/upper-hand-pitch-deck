import { describe, expect, it } from "vitest";
import { enableSignerEmail, verifyEmailSigner, type SigningRecipient } from "./signing-email";
import { proposalProgress } from "../../components/firm-offers/ProposalProgress";
import type { Offer } from "./model";

const r: SigningRecipient = {
  id: "firm", name: "Test Signer", email: "signer@example.com", type: "signer", order: 1,
  muted: true, status: "sent", sms_auth: "+61400000000", redirects: { session_completed: "https://example.com/done" },
};
describe("emailing an existing signing link", () => {
  it("sends the required identity and preserves the existing authentication and redirects", () => {
    expect(enableSignerEmail(r)).toEqual({
      name: r.name, email: r.email, type: r.type, order: 1, muted: false,
      sms_auth: r.sms_auth, redirects: r.redirects,
    });
  });
  it("protects private passwords and rejects the wrong signer", () => {
    expect(() => enableSignerEmail({ ...r, password: true })).toThrow();
    expect(() => verifyEmailSigner(r, "firm", "different@example.com")).toThrow();
    expect(() => verifyEmailSigner({ ...r, order: 2 }, "firm", r.email)).toThrow();
  });
  it("never labels a signing timestamp as inbox delivery", () => {
    const offer = { draft: { contactName: r.name, email: r.email }, activity: [{kind: "Signing requested", at: "2026-12-07T03:00:00Z"}],
      firmDelivery: { status: "sent", muted: true }, signature: "pending" } as Offer;
    expect(proposalProgress(offer).headline).toContain("Link created");
    const emailed = proposalProgress({ ...offer, annatureEmailedAt: "2026-12-07T04:00:00Z" });
    expect(emailed.headline).toContain("Emailed");
    expect(emailed.steps.some(s => /delivered/i.test(s.label))).toBe(false);
  });
});
