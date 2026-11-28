# Numbers accuracy audit — 29 November 2026

Status: partially verified; not a complete financial sign-off.

## Live observations (approximately 10 am Sydney)

Hair, All time: 1,442 non-test enquiries, 265 eligible bookings, 180 confirmed attendances, 55 no-shows, 21 upcoming and 9 awaiting outcomes. The source-table audit returned 1,444 enquiries including two tests, and 271 appointments including six disqualified appointments. These reconcile: 1444 - 2 = 1442; 271 - 6 = 265; 176 show + 4 proceeded = 180; 180 + 55 + 21 + 9 = 265. Expected attendances are 210, not 210 confirmed attendances.

Hair stored ad spend: 505 rows, $27,382 rounded, matching the All-time report. No manual/import overlap was detected. The connected Meta account reported AUD and Australia/Sydney. This verifies stored totals, not a complete independent Meta spend reconciliation. Today is partial; ten dates between the earliest and latest spend rows have no entries (zero spend versus missing imports not yet independently established). Repeat enquiries are counted as enquiries, not unique people.

Hair payroll caveat: 0.1 hours lacked a rate, identified as Scott Logan by the audit. Peter confirmed Scott is a developer. Do not invent a sales wage. The data still needs an explicit developer/test exclusion or reviewed zero-cost classification; this audit did not change his payroll records or silently remove calls.

Legal All time report: 229 enquiries, 25 booked, 15 confirmed attendance, six no-shows, one upcoming and three awaiting outcome. The split reconciles internally (15 + 6 + 1 + 3 = 25); independent live source-row verification remains outstanding. Expected attendances = 19. The report correctly suppresses advertising and combined costs when coverage is incomplete.

Legal last imported snapshot: 20 November 2026, 12:20 pm. The last-30-day ad screen reported nine missing coverage days. The spend settings offered no manual-sync control; code enables this only when a Legal Meta access token is configured. The current connection must be restored/verified, missing days backfilled and campaign coverage reconciled before sign-off. New code for daily syncing already exists at commit 228cc317; its production setup/success has not been verified by this audit.

## Changes prepared

- Hair call pagination advances by the actual fetched batch size, including records arriving after the count; removed silent 100-page truncation and rejected null/failed pages.
- Source-table audit reads all pages with a stable id tie-breaker, rejects null pages and removes its 40-page truncation.
- Failed labour, revenue or pack reads fail the report instead of becoming zero-valued financial inputs.
- Old totals are hidden while a new selection loads; a failed request shows an explicit error rather than stale figures or an endless initial spinner.
- Hair headline costs explicitly say expected attendance; the existing business rule for future/unresolved bookings is preserved. Added the missing bonus-rate caveat and corrected obsolete audit explanations.
- Restored four source Legal regression suites against the migrated Legal modules, covering reporting, ad/funnel maths, call-hour calculations and spend cutoffs.

## Validation and remaining work

103 targeted tests passed (329 assertions). Typecheck and production build passed before final release checks. No source records, outcomes, pay rates, ad budgets, payments or refunds were modified.

Chrome blocked further automation because another extension UI was open. Production verification of this release and the independent Legal source comparison are outstanding. Publishing must not be described as verified solely because Git was pushed.

## Confirmed import outage cause

The existing GitHub workflow in `petersemrany1/family-law-floater` remains active. Its 28 November run (46096124891) failed when the portal rejected a Windsor subscription-limit error as invalid account data. The five most recent listed daily runs all failed. A fresh Windsor connector read on 29 November independently reproduced the same block: 14 connected accounts against a free-plan allowance of one. No account was disconnected and no plan or billing setting was changed.

The old workflow has only a `LEGAL_WINDSOR_API_KEY` secret; the Hair repository lists no Actions secrets. Local execution has no relevant server credentials. The app already contains a direct Meta import implementation, but no working production credential or successful scheduled run has been verified. A production connection still needs to be configured/verified before live backfill can run.

Extended the direct Meta job's automatic lookback from seven to 30 days: a seven-day replay would leave some of the current nine-day outage unrecovered even after reconnecting. Explicit since/until requests remain supported.

Next concrete completion steps: connect/verify `LEGAL_META_ACCESS_TOKEN` in the Hair Lovable project, publish latest main, run a backfill for 20–28 November (then refresh today's provisional data), verify per-campaign totals and coverage, verify the daily managed job succeeds, and compare the live Numbers page again. Do not send keys in chat. Chrome still blocked browser automation after the user reported dismissing the extension popup; no alternate browser mechanism was used to bypass that block.
