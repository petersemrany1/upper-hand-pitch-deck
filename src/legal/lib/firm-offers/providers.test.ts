import { afterEach, describe, expect, it } from "vitest";
import { signingConfigurationBlockers, verifyHook } from "./providers.server";
import { TEMPLATE_VERSION } from "./model";

const live = {
  BOLD_OFFERS_MODE: "live",
  BOLD_OFFERS_LIVE_ENABLED: "true",
  BOLD_COMPANY_APPROVED: "true",
  BOLD_TEMPLATE_APPROVED_VERSION: TEMPLATE_VERSION,
  BOLD_OFFER_ORIGIN: "https://boldfamilylaw.com.au",
  BOLD_COUNTERSIGNER_USER_ID: "peter",
  BOLD_ANNATURE_DOWNLOAD_HOSTS: "annature.com.au",
};

describe("firm offer signing setup", () => {
  afterEach(() => {
    delete process.env.LEGAL_LIVE;
  });
  it("needs no pasted Annature account or webhook key when the Annature login is set", () => {
    expect(signingConfigurationBlockers({ ...live, ANNATURE_ID: "id", ANNATURE_KEY: "key" })).toEqual([]);
  });
  it("still asks for them without an Annature login", () => {
    const missing = signingConfigurationBlockers(live);
    expect(missing).toContain("BOLD_ANNATURE_ACCOUNT_ID");
    expect(missing).toContain("BOLD_ANNATURE_WEBHOOK_SECRET");
  });
  it("the code defaults line up with the current template once live", () => {
    process.env.LEGAL_LIVE = "true";
    expect(
      signingConfigurationBlockers().filter((m) => /template|COMPANY|enabled/i.test(m)),
    ).toEqual([]);
  });
  it("accepts an Annature endpoint key looked up at request time", () => {
    expect(verifyHook("annature", "{}", "k1", {}, "k1")).toBe(true);
    expect(verifyHook("annature", "{}", "k2", {}, "k1")).toBe(false);
    expect(verifyHook("annature", "{}", "k1", {})).toBe(false);
  });
});
