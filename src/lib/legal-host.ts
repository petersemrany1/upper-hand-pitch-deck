// boldfamilylaw.com.au is Legal Group's own address (served by this portal
// since the Legal move). Things people see before signing in, the tab title and
// icon use Legal Group branding there.
export function isLegalHost(): boolean {
  return typeof window !== "undefined" && /(^|\.)boldfamilylaw\.com\.au$/.test(window.location.hostname);
}

export const BOLD_LOGO_URL = "/media/bold-logo.png";

export const LEGAL_BRAND = { name: "Legal Group", logo: BOLD_LOGO_URL, alt: "Legal Group" };

// Staff and partner screens (sign-in, sidebar, clinic and law-firm portals) are
// "Bold Portal". Client-facing pages and the Sales Call keep their white-label
// names (Hair Transplant Group / Legal Group).
export const PORTAL_BRAND = { name: "Bold Portal", logo: "/prominent-app-180.png", alt: "Prominent" };

// Only the signed-in portal layout and login page use this installation icon.
// Client pages reached from booking texts retain their own branding.
export const portalHead = () => ({
  links: [{ rel: "apple-touch-icon", sizes: "180x180", href: PORTAL_BRAND.logo }],
});

/** Pages members of the public (patients / legal clients) open from a text. */
export function isClientFacingPath(pathname: string): boolean {
  return /^\/(squarepayment|pay-deposit|thank-you|deposit-confirmed|deposit-cancelled|meet|privacy)(\/|$)/.test(pathname);
}


/** The portal's own address. Staff and partner pages opened on an older
 * address forward here (same page, same query); client pages, API routes and
 * webhooks stay where they are so links already sent keep working. */
export const PORTAL_ORIGIN = "https://theboldportal.com";
const OLD_PORTAL_HOSTS = new Set([
  "hairtransplantgroup.lovable.app",
  "boldfamilylaw.com.au",
  "www.boldfamilylaw.com.au",
]);

/** Where this page should forward to, or null to stay. */
export function portalRedirectUrl(loc: { hostname: string; pathname: string; search: string; hash: string }): string | null {
  if (!OLD_PORTAL_HOSTS.has(loc.hostname)) return null;
  if (/^\/(api|functions|email|__|\.well-known)(\/|$)/.test(loc.pathname) || loc.pathname.startsWith("/__")) return null;
  if (isClientFacingPath(loc.pathname)) return null;
  return `${PORTAL_ORIGIN}${loc.pathname}${loc.search}${loc.hash}`;
}
