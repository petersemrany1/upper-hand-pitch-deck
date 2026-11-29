// boldfamilylaw.com.au is Legal Group's own address (served by this portal
// since the Legal move). Things people see before signing in, the tab title and
// icon use Legal Group branding there.
export function isLegalHost(): boolean {
  return typeof window !== "undefined" && /(^|\.)boldfamilylaw\.com\.au$/.test(window.location.hostname);
}

export const LEGAL_BRAND = { name: "Legal Group", logo: "/media/bold-logo.jpeg", alt: "Legal Group" };

// Staff and partner screens (sign-in, sidebar, clinic and law-firm portals) are
// "Bold Portal". Client-facing pages and the Sales Call keep their white-label
// names (Hair Transplant Group / Legal Group).
export const PORTAL_BRAND = { name: "Bold Portal", logo: "/media/bold-logo.jpeg", alt: "Bold" };

/** Pages members of the public (patients / legal clients) open from a text. */
export function isClientFacingPath(pathname: string): boolean {
  return /^\/(squarepayment|pay-deposit|thank-you|deposit-confirmed|deposit-cancelled)(\/|$)/.test(pathname);
}
