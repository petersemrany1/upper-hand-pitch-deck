# Reception passes

For a paid in-person booking, review the confirmation text and send it. The pass opens automatically after the text is accepted. Use **Review booking pass** to reopen it. Check the recipient and photo, then select **Send booking pass**. Closing the preview only reserves its reference. The handover remains independent. No old appointments are messaged at deployment.

The server uses the current booking, payment, confirmation log, opt-outs, clinic or office, and the authenticated rep. The review expires after ten minutes. Edited Legal confirmation texts are matched by their exact saved digest. A changed appointment requires a fresh review. Missing or unsupported details block the message. Zoom appointments skip reception passes.

Each reviewed appointment revision has one server-only reference. The dispatch claim is atomic. A provider rejection releases it. Timeouts, ambiguous results and accepted messages stay locked. Verify the provider receipt and inbox before intervening. A submitted message does not imply handset delivery. Do not resend the confirmation to recover an uncertain pass.

Apply 20261231110000_booking_pass_dispatches.sql before releasing the app. The media handler only returns the reviewed image for a valid opaque token during a 30-minute window while the booking still matches. Never log or paste a media URL into a ticket. The image itself is not stored in a public bucket or sent to an image generation service. The portal uses its existing messaging accounts and status callbacks. BOOKING_PASS_HAIR=off and BOOKING_PASS_LEGAL=off disable each service, including pending media downloads. Legal also requires its existing live switch.

## Test bookings

Use the Hair sandbox’s simulated payment, or reset the Legal test payment and mark it confirmed as an admin. A new test run needs its own current appointment and confirmation. The pass popup separately identifies the test and still requires a real click to text the approved test mobile. Old confirmations and old dispatches do not carry into a reset session. Reopening a paid record never initiates a pass send.

The server reads the private test-recipient table provisioned by 20261231120000_pass_sandbox.sql. The migration grants no enrolment rights. A test payment only works for an approved lead and matching mobile with an admin signed in. Never store private enrolment data in the repository.

## Verification

Run bun scripts/check-booking-pass-dialog.tsx, bun test src/lib/booking-pass, bun scripts/check-booking-pass-flow.ts and node scripts/test-booking-pass-claims.mjs with PGlite installed or PGLITE_MODULE pointing to its entry point. The fixtures do not contact a customer. Run bun scripts/preview-booking-pass.ts for synthetic image samples. Only rebuild artwork.json when the approved template changes.
