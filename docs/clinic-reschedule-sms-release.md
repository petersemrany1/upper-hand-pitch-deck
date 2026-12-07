# Clinic reschedule patient texts

Clinic staff choose an available time, review the patient’s updated message, then click **OK, reschedule and send text**. Confirmation saves the appointment and an SMS outbox event in one transaction, synchronizes the lead/reminders through the existing booking workflow, and automatically sends the text through the existing sender. Closing or going back during review makes no changes.

The saved appointment remains visible if delivery fails. Definite failures can retry the same event; uncertain outcomes require checking with Hair Transplant Group. Duplicate requests retain the original event ID. Clinic access is checked against the authenticated session and rechecked in the commit; administrator partner views also work. Sales rescheduling keeps its existing patient-text and clinic-email review.

## Release order

1. Apply only `20261207053532_clinic_reschedule_sms.sql` to the Hair Transplant Group database. It adds two service-role-only functions and does not modify historical appointments, queue historical messages, or change RLS policies.
2. Verify both functions exist, have `SECURITY INVOKER`, and allow execution only to the service role/owner. Confirm the service role has the existing table privileges.
3. Merge and publish the application change through the existing Lovable release process.
4. Open a real clinic’s reschedule screen read-only and verify the review prompt. Do not confirm a real appointment or send test messages to patients.

The new application requires the migration before publication. The prior UI can remain live after the additive migration. No background job or new paid service is introduced.

## Validation

32 unit/component assertions suites' tests passed across the clinic UI, authenticated server handler, existing sales UI, availability rules, and SMS/email duplicate protection. The isolated PostgreSQL rescheduling suite passes with migration replay, clinic isolation, direct-call denial, verified actors, stale snapshots, past-time rejection, reminder/lead synchronization, ownership/deposit preservation, repeated request IDs and superseded-message rejection. TypeScript, focused ESLint, and the production build pass.

Browser verification and production release are pending completion of the browser handoff. No patient was contacted during automated testing.
