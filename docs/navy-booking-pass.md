# Reception passes

After a deposit, an in-person booking and its confirmation text, staff can select **Review booking pass**. Check the recipient and photo, then select **Send booking pass**. Closing the preview only reserves its reference. The handover remains independent. No old appointments are messaged at deployment.

The server uses the current booking, payment, confirmation log, opt-outs, clinic or office, and the authenticated rep. The review expires after ten minutes. Edited Legal confirmation texts are matched by their exact saved digest. A changed appointment requires a fresh review. Missing or unsupported details block the message. Zoom appointments skip reception passes.

Each reviewed appointment revision has one server-only reference. The dispatch claim is atomic. A provider rejection releases it. Timeouts, ambiguous results and accepted messages stay locked. Verify the provider receipt and inbox before intervening. A submitted message does not imply handset delivery. Do not resend the confirmation to recover an uncertain pass.

Apply 20261231110000_booking_pass_dispatches.sql before releasing the app. The media handler only returns the reviewed image for a valid opaque token during a 30-minute window while the booking still matches. Never log or paste a media URL into a ticket. The image itself is not stored in a public bucket or sent to an image generation service. The portal uses its existing messaging accounts and status callbacks. BOOKING_PASS_HAIR=off and BOOKING_PASS_LEGAL=off disable each service, including pending media downloads. Legal also requires its existing live switch.

## Verification

Run bun test src/lib/booking-pass, bun scripts/check-booking-pass-flow.ts and node scripts/test-booking-pass-claims.mjs with PGlite installed or PGLITE_MODULE pointing to its entry point. The fixtures do not contact a customer. Run bun scripts/preview-booking-pass.ts for synthetic image samples. Only rebuild artwork.json when the approved template changes.
