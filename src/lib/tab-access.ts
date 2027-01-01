// Per-user tab access. Tab keys match the sidebar items.

export type TabKey =
  | "meta_ads"
  | "invoices"
  | "dashboard"
  | "training"
  | "partner_clinics"
  | "sales_portal"
  | "leaderboard"
  | "appointments"
  | "leads"
  | "analytics"
  | "numbers"
  | "numbers_game"
  | "phone"
  | "pitch_deck"
  | "clinics"
  | "sent_links"
  | "chase_queue"
  | "recordings"
  | "sales_test_leads"
  | "todo"
  | "attendance_manager";

export const ALL_TAB_KEYS: TabKey[] = [
  "meta_ads",
  "dashboard",
  "training",
  "partner_clinics",
  "sales_portal",
  "leaderboard",
  "appointments",
  "leads",
  "analytics",
  "numbers",
  "numbers_game",
  "phone",
  "pitch_deck",
  "clinics",
  "sent_links",
  "chase_queue",
  "recordings",
  "sales_test_leads",
  "invoices",
  "todo",
  "attendance_manager",
];

export const TAB_LABELS: Record<TabKey, string> = {
  meta_ads: "Meta Ads",
  invoices: "Invoices",
  dashboard: "Dashboard",
  training: "Training",
  partner_clinics: "Partner Portal",
  sales_portal: "Sales Portal",
  leaderboard: "Leaderboard",
  appointments: "Appointments",
  leads: "Leads",
  analytics: "Analytics",
  numbers: "Numbers",
  numbers_game: "Numbers Game",
  phone: "Messages",
  pitch_deck: "Pitch Deck",
  clinics: "CRM",
  sent_links: "Sent Links",
  chase_queue: "Chase Queue",
  recordings: "Recordings & Transcripts",
  sales_test_leads: "Clinic Meta Leads",
  todo: "To Do",
  attendance_manager: "Attendance Manager",
};

export const TAB_GROUPS: { title: string; tabs: TabKey[] }[] = [
  { title: "General", tabs: ["dashboard", "training", "partner_clinics"] },
  { title: "Sales", tabs: ["sales_portal", "leaderboard", "appointments", "leads", "analytics", "numbers", "numbers_game", "phone", "todo", "chase_queue", "recordings", "invoices", "attendance_manager"] },
  { title: "Clinic Acquisition", tabs: ["pitch_deck", "clinics", "sent_links", "sales_test_leads"] },
];

export const TAB_TO_URL: Record<TabKey, string> = {
  meta_ads: "/meta-ads",
  invoices: "/invoices",
  dashboard: "/",
  training: "/training",
  partner_clinics: "/partner-clinics",
  sales_portal: "/sales-call",
  leaderboard: "/leaderboard",
  appointments: "/booked-appointments",
  leads: "/leads",
  analytics: "/analytics",
  numbers: "/numbers",
  numbers_game: "/numbers-game",
  phone: "/inbox",
  pitch_deck: "/pitch-deck",
  clinics: "/clinics",
  sent_links: "/sent-links",
  chase_queue: "/chase-queue",
  recordings: "/my-recordings",
  sales_test_leads: "/sales-test-leads",
  todo: "/todo",
  attendance_manager: "/attendance-manager",
};

export type RoleKey = "admin" | "rep" | "caller";

// Defaults applied when a user has no explicit allowed_tabs set.
// Admins always get everything, regardless.
export function defaultTabsForRole(role: RoleKey): TabKey[] {
  if (role === "admin") return [...ALL_TAB_KEYS];
  if (role === "caller") return ["clinics", "phone"];
  // rep
  return ["dashboard", "training", "sales_portal", "appointments", "phone", "todo", "chase_queue", "recordings", "invoices"];
}

// Resolve effective tabs given the role and optional override.
export function resolveAllowedTabs(role: RoleKey, override: string[] | null | undefined): TabKey[] {
  if (role === "admin") return [...ALL_TAB_KEYS];
  if (!override || override.length === 0) return defaultTabsForRole(role);
  const set = new Set(override.filter((t): t is TabKey => (ALL_TAB_KEYS as string[]).includes(t)));
  // To Do replaced the Chase Queue: anyone who had the Chase Queue keeps the same access.
  if (set.has("chase_queue")) set.add("todo");
  return ALL_TAB_KEYS.filter((t) => set.has(t) && !(role === "rep" && t === "partner_clinics"));
}

/** Someone hired only to confirm bookings: the Attendance Manager is their whole portal. */
export function isAttendanceOnly(role: string | null, tabs: readonly TabKey[]): boolean {
  return role !== "admin" && tabs.length === 1 && tabs[0] === "attendance_manager";
}

export function isTabAllowed(tabs: TabKey[], tab: TabKey): boolean {
  return tabs.includes(tab);
}

// Empty legacy overrides inherit the role defaults. Use an explicit stored
// marker when an administrator removes the last page.
export const NO_HAIR_PAGES = "no_pages";
export function canConfigureHairTab(role: RoleKey, tab: TabKey) {
  if (role === "admin") return false;
  if (role === "caller") return tab === "clinics";
  return !["partner_clinics", "meta_ads", "numbers", "numbers_game", "sales_test_leads", "chase_queue"].includes(tab);
}
export function changeHairTab(role: RoleKey, before: string[] | null, tab: TabKey, checked: boolean): string[] {
  if (!canConfigureHairTab(role, tab)) throw new Error("This page is controlled by the account role.");
  const next = new Set<string>(before?.length ? before : defaultTabsForRole(role));
  next.delete(NO_HAIR_PAGES);
  if (tab === "todo") next.delete("chase_queue");
  if (checked) next.add(tab); else next.delete(tab);
  return next.size ? [...next] : [NO_HAIR_PAGES];
}

// Map current pathname → TabKey it belongs to. Returns null for pages that
// aren't tab-gated (settings, clients, logs, clinic-portal, etc.).
export function tabForPath(pathname: string): TabKey | null {
  if (pathname.startsWith("/attendance-manager")) return "attendance_manager";
  if (pathname === "/my-recordings") return "recordings";
  if (pathname === "/sales-test-leads") return "sales_test_leads";
  if (pathname === "/numbers-game") return "numbers_game";
  if (pathname === "/numbers") return "numbers";
  if (pathname.startsWith("/meta-ads") || pathname.startsWith("/ad-doctor")) return "meta_ads";
  if (pathname.startsWith("/invoices")) return "invoices";
  if (pathname === "/") return "dashboard";
  if (pathname.startsWith("/training")) return "training";
  if (pathname.startsWith("/partner-clinics")) return "partner_clinics";
  if (pathname.startsWith("/sales-call")) return "sales_portal";
  if (pathname.startsWith("/leaderboard")) return "leaderboard";
  if (pathname.startsWith("/booked-appointments")) return "appointments";
  if (pathname.startsWith("/leads")) return "leads";
  if (pathname.startsWith("/analytics")) return "analytics";
  if (pathname.startsWith("/inbox")) return "phone";
  if (pathname.startsWith("/pitch-deck")) return "pitch_deck";
  if (pathname.startsWith("/clinics") || pathname === "/clinic-contact-review" || pathname.startsWith("/clinic-contact-review/")) return "clinics";
  if (pathname.startsWith("/sent-links")) return "sent_links";
  if (pathname.startsWith("/todo") || pathname.startsWith("/chase-queue")) return "todo";
  if (pathname.startsWith("/crm")) return "clinics";
  if (pathname.startsWith("/reclassifications")) return "partner_clinics";
  return null;
}
