# Ad Doctor

Ad Doctor lives under Growth at `/ad-doctor` on the portal. It requires an administrator login. Legal and BOLD partner data also require the legal admin check. It does not change the existing Numbers report.

## What the owner sees

- Ads opens on the last 30 days in Sydney, by city. Sort by attended visits or a column of your choice. Book rate is bookings divided by enquiries. Costs divide ad spend by booked enquiries or confirmed attendees. Outcomes follow the original enquiry. Pending appointments are excluded from attendance.
- All cities groups by Meta video ID, falling back to creative ID or the individual ad. Expand an entry to inspect the underlying ad IDs. Reused names and different video uploads alone cannot prove footage is identical.
- Hook & Hold uses Meta's three-second video plays divided by impressions and ThruPlays divided by three-second plays. These are viewing ratios. Missing or inconsistent evidence leaves an unavailable rate. A ThruPlay can include a shorter completion.
- No-shows is owner-only, grouped by the appointment date. A private review checks saved text before the visit, excludes same-day and later calls, and marks a later attendance. Each person contributes once per pattern. The optional Ask Astra review uses anonymous process indicators only. Hypotheses require verification.
- Ask refreshes the data. A saved correction or result informs future questions on that ad. A plan is a draft. Marking it tried starts a before-and-after comparison using equal complete days, up to 30 on each side, excluding the action day and today. Correlation alone does not establish lift. Personal corrections, plans and results are stored per login and business in the browser. Clearing site data removes them. Avoid entering personal information.
- Creative studio accepts local files, including folders synced with Google Drive. Where the Meta connection and browser allow, it imports an ad's video. The browser renders three selected clips, optional cutaways, captions and overlays in real time. Keep the tab visible. Output is MP4 or WebM depending on the browser. The approved voiceover is an independent MP3. No AI likeness synthesis or automatic lip sync is connected.
- Competitor research opens an Australian Meta Ad Library search. There is no automatic competitor collection. The creative prompts work from BOLD's evidence. No creative is published directly from the studio.

## Money and attribution

Amounts in the analysis engine are integer AUD cents. A lead is linked by a unique ad ID or a single compatible name, campaign and available ad set. Ambiguous enquiries remain outside per-ad totals. Meta delivery and CRM enquiry dates use different measurement systems. The earliest imported date is never labelled proof of full account history.

- Standard comparison values exclude GST. A billable hair attendance is $800 and a family law attendance is $1,850. Known free hair trials and free slots earn nothing. Multiple attendances on a single enquiry require reconciliation. These are comparison rates, independent of historical invoices.
- A confirmed sale is a separate quality signal. Missing partner reports do not count as losses. A no-show generates no appointment fee. A later attended rebooking can earn one fee.
- Contribution equals fee value minus matched spend, estimated wages and booking bonuses. Wages use the portal’s call-day estimates, allocated by call seconds or call counts when day duration is zero. Legal hour overrides are respected. This is an estimate before overhead, communications costs, unlinked credits, refunds and tax reconciliation.
- BOLD partner applications count as paying wins only with signature and positive payment evidence. A bank connection or pending charge does not qualify. The receipt view uses recorded offer payments and separates paid repeat order value. Do not add this cash view to attendance value. Unlinked clinic contracts and repeat orders require reconciliation. Unrecorded receipts are unknown. Cash received is not profit.

## Decision limits

The recommendation engine compares outcome rates per dollar within a campaign and market. It uses 95% Wilson intervals on binary lead outcomes, divided by spend per lead. This is a screening rule. It cannot control for audience selection, differing delays or auction conditions. The proposed minimum for a scale review is three wins on each side. Pause reviews require ten enquiries on the subject ad, at least three peer wins, known non-positive contribution and no pending outcomes. Missing history, possible duplicates, unavailable live state and partial costs can prevent changes. These proposed safeguards need calibration against real outcomes. The ranked list is a heuristic and cannot guarantee a profit-maximising decision.

## Release status and configuration

Keep live actions off during initial verification. The page uses existing portal authentication, Meta, CRM, Twilio and reporting connections. No Windsor subscription is needed by the page.

1. The portal migration `0060_ad_doctor` creates a service-role-only review table. The Supabase copy is for deployments using that migration runner. History is on by default and can be disabled with `AD_DOCTOR_HISTORY=false`. Opening the report saves eligible snapshots even without the timed job. Review retention and restrict access to stored media findings. No raw audio, video, transcript or signed playback URL is written by this job.
2. The question and script features use the portal's existing Legal Anthropic connection. For video review set server-only `AD_DOCTOR_GEMINI_KEY` and `AD_DOCTOR_GEMINI_MODEL`. For call analysis enable `AD_DOCTOR_REVIEW_CALLS=true` only with an approved provider and recording permissions. For approved voiceover set `AD_DOCTOR_ELEVENLABS_KEY` and `AD_DOCTOR_APPROVED_VOICE_ID`. Never place secrets in client variables.
3. Schedule the authenticated route `POST /api/public/cron/ad-doctor` every five minutes using the existing Lovable cron credential. It rotates across the three businesses. Its snapshot windows cover recent activity, the daily review of the last three days, the last week on Monday and the last 30 days on the first of a month. It sends no messages. Release and scheduler activation are separate.
4. Optional `AD_DOCTOR_AUTO_AUDIO=true` and `AD_DOCTOR_AUTO_VIDEO=true` enable paid background review with configured providers. Each invocation attempts at most one linked call and one short Meta MP4 for the selected business. Prior missed-appointment calls take precedence. Failed claims stay marked attempted to prevent repeat charges. Longer footage can be selected in Studio for a compressed review. Detailed manual analysis and scheduled sampling are distinct. There is no claim of complete historic audio coverage.
5. Match known campaign totals, old uploads and no-show cases against real accounts before enabling writes. `AD_DOCTOR_LIVE_ACTIONS=true` exposes a separate approval step only for eligible pause and scale proposals. Review live permissions and budget ownership in a test account first. Scaling requires the operator to specify an increased AUD daily budget. The target must be an individual daily ad set with a single ad and no campaign-level budget. The preview expires after two minutes. Targets are reread before the write and verified afterwards. No automated spending or automatic publishing is enabled.
6. Review media, attribution and partner outcomes in the private owner view before connecting downstream staff coaching. The separate Sales Director has no confirmed interface in this branch. No recommendations are sent to reps.

## Checks

Run `bun test src/lib/ad-doctor src/lib/firm-ads.test.ts src/lib/numbers-ad-report.test.ts`, scoped ESLint and `npm run build`. The separate project-wide TypeScript check also encounters existing fetch typing errors in unrelated modules. Browser verification used isolated fixtures. No provider, payment or ad mutation was exercised.
