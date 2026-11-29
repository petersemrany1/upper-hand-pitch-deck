import { describe, expect, test } from "bun:test";
import { portalRedirectUrl } from "./legal-host";

const at = (url: string) => {
  const u = new URL(url);
  return { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash };
};

describe("portal address forwarding", () => {
  test("staff and partner pages on old addresses move to theboldportal.com, keeping the path", () => {
    expect(portalRedirectUrl(at("https://hairtransplantgroup.lovable.app/sales-call?biz=legal"))).toBe("https://theboldportal.com/sales-call?biz=legal");
    expect(portalRedirectUrl(at("https://boldfamilylaw.com.au/firm-portal#x"))).toBe("https://theboldportal.com/firm-portal#x");
    expect(portalRedirectUrl(at("https://www.boldfamilylaw.com.au/login"))).toBe("https://theboldportal.com/login");
  });
  test("client pages, API routes and other hosts stay put", () => {
    expect(portalRedirectUrl(at("https://hairtransplantgroup.lovable.app/squarepayment?t=1"))).toBeNull();
    expect(portalRedirectUrl(at("https://boldfamilylaw.com.au/deposit-confirmed?lead=1"))).toBeNull();
    expect(portalRedirectUrl(at("https://boldfamilylaw.com.au/api/public/legal-client-leads"))).toBeNull();
    expect(portalRedirectUrl(at("https://theboldportal.com/login"))).toBeNull();
    expect(portalRedirectUrl(at("https://id-preview--abc.lovable.app/login"))).toBeNull();
  });
});
