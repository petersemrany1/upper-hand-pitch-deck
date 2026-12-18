import type { Enquiry } from "./attribution";
import { dayOf } from "./evidence";

// One-time reconciliation with the original August 2026 Meta CSVs. The CRM
// bulk import used its import time. Keep the actual submission day for reporting.
// Keys are digests of opaque BOLD row UUIDs. No contacts or Meta lead IDs.
const controlAdId = "120248806392370599";
const verified = new Map<string, [string, string, string]>([
  // CRM day, submission day in Sydney, exported ad ID. Five submissions for
  // My ex controlled every dollar matched on both phone and email.
  ...[
    "eee3c68fb952966c96294d390bfc1b93",
    "59da3a8ab74e0ee7903cddb0bda4d4cf",
    "0066af8d96c726649f3a52775da859b1",
    "59fbd4dbfcfba08fdafd1cdc151717e8",
    "b7ec97ef1288786637baf0844313fda3",
  ].map((digest): [string, [string, string, string]] => [
    digest,
    ["2026-08-26", "2026-08-25", controlAdId],
  ]),
  // Phone, email and original submission time.
  [
    "cb8c348ca04e8e5a3dd5685c1aa6579f",
    ["2026-08-25", "2026-08-25", "120248790310170599"],
  ],
  // Unique phone and exact full name in the same import.
  [
    "9eb941fd4b1b7da476e14760827e2f04",
    ["2026-08-26", "2026-08-25", "120248932680680599"],
  ],
  // Meta submission ID, phone, email, title and submission time all agree.
  [
    "3f830e94c127ade0c5b10fd8e0f6bce5",
    ["2026-08-27", "2026-08-27", "120251514714330180"],
  ],
]);

export async function reconcileLegalImports(rows: Enquiry[]) {
  await Promise.all(
    rows.map(async (r) => {
      const day = dayOf(r.created);
      if (day < "2026-08-25" || day > "2026-08-27") return;
      const bytes = new TextEncoder().encode("ad-doctor:" + r.id);
      const hash = Buffer.from(await crypto.subtle.digest("SHA-256", bytes))
        .toString("hex")
        .slice(0, 32);
      const match = verified.get(hash);
      if (match && day === match[0])
        r.exported = { day: match[1], adId: match[2] };
    }),
  );
}
