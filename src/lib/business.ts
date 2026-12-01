// The portal serves two businesses. Sections that exist for both show a
// Hair Transplants / Legal switch at the top; the choice lives in the URL
// (?biz=legal) so links and refreshes keep it, and the last pick is
// remembered across the whole portal.

export type Business = "hair" | "legal";
export type BusinessView = Business | "both";

export const BUSINESS_LABEL: Record<BusinessView, string> = {
  hair: "Hair Transplants",
  legal: "Legal",
  both: "Both",
};

// Brand colour per business, used for chips, dots and the switch.
export const BUSINESS_COLOR: Record<Business, { fg: string; bg: string; border: string }> = {
  hair: { fg: "#c2410c", bg: "#fff1ee", border: "#fbd5c9" },
  legal: { fg: "#1e40af", bg: "#eef2ff", border: "#c7d2fe" },
};

export type SwitchableSection = {
  // Upper Hand path prefix the section lives at.
  path: string;
  // Matching page in the Legal app.
  legalPath: string;
  // Whether a combined "Both" view exists.
  both?: boolean;
  // "Both" shows the two pages one above the other (whole-page dashboards)
  // instead of side by side, and is where the section opens by default.
  stacked?: boolean;
  // The Legal screen to show when it lives at a different path (e.g. /legal/dashboard).
  legalNative?: string;
};

export const SWITCHABLE_SECTIONS: SwitchableSection[] = [
  { path: "/", legalPath: "/dashboard", legalNative: "/legal/dashboard", both: true, stacked: true },
  { path: "/partner-clinics", legalPath: "/firm-portal", legalNative: "/legal/firm-portal", both: true, stacked: true },
  { path: "/sales-call", legalPath: "/sales-call" },
  { path: "/inbox", legalPath: "/inbox" },
  { path: "/booked-appointments", legalPath: "/booked-appointments" },
  { path: "/numbers", legalPath: "/numbers", both: true },
  { path: "/pitch-deck", legalPath: "/pitch-deck" },
  { path: "/leads", legalPath: "/leads" },
  { path: "/leaderboard", legalPath: "/leaderboard" },
  { path: "/my-recordings", legalPath: "/transcripts" },
  { path: "/training", legalPath: "/training" },
];

export function sectionForPath(pathname: string): SwitchableSection | null {
  return (
    SWITCHABLE_SECTIONS.find(
      (s) => pathname === s.path || (s.path !== "/" && pathname.startsWith(`${s.path}/`)),
    ) ?? null
  );
}

export function parseBusinessView(value: unknown, allowBoth: boolean): BusinessView | null {
  if (value === "hair" || value === "legal") return value;
  if (value === "both" && allowBoth) return "both";
  return null;
}

// One choice for the whole portal: switching to Legal on any page keeps every
// other page on Legal until Hair Transplants is picked again. "Both" only
// carries to pages that have a Both view; elsewhere the last single pick wins.
const LAST_VIEW_KEY = "upperhand-biz:last";
const LAST_BUSINESS_KEY = "upperhand-biz:last-business";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function rememberedView(allowBoth: boolean): BusinessView | null {
  const last = read(LAST_VIEW_KEY);
  if (last === "hair" || last === "legal") return last;
  if (last === "both") {
    if (allowBoth) return "both";
    const business = read(LAST_BUSINESS_KEY);
    return business === "hair" || business === "legal" ? business : null;
  }
  return null;
}

export function rememberView(view: BusinessView): void {
  try {
    window.localStorage.setItem(LAST_VIEW_KEY, view);
    if (view !== "both") window.localStorage.setItem(LAST_BUSINESS_KEY, view);
  } catch {
    /* private mode: the URL still carries the choice */
  }
}
