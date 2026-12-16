# Clinic reschedule patient texts

Clinic staff choose an available time, review the patient’s updated message, then click **OK, reschedule and send text**. Confirmation saves the appointment and an SMS outbox event in one transaction, synchronizes the lead/reminders through the existing booking workflow, and automatically sends the text through the existing sender. Closing or going back during review makes no changes.

The saved appointment remains visible if delivery fails. Definite failures can retry the same event; uncertain outcomes require checking with Hair Transplant Group. Duplicate requests retain the original event ID. Clinic access is checked against the authenticated session and rechecked in the commit; administrator partner views also work. Sales rescheduling keeps its existing patient-text and clinic-email review.

The reminder reset trigger now also copies the latest appointment date, time and phone by appointment ID. This repairs the case where an older sync trigger could leave a reminder several reschedules behind. A second migration repairs only already-mismatched, active upcoming reminders, retaining sent history on the old revision. Scheduled texts perform a final revision/time/phone/attendance check after selecting the sender; manual confirmation and reschedule texts also recheck after sender selection. Messages already accepted by the SMS provider cannot be recalled by this change.

## Release order

1. Apply `20261207053532_clinic_reschedule_sms.sql`, then `20261207055205_reject_stale_appointment_texts.sql` to the Hair Transplant Group database. The first adds two service-role-only functions. The second repairs stale active upcoming reminder schedules and adds the final reminder-send check. Neither sends patient messages or changes RLS policies.
2. Verify the three new callable functions have `SECURITY INVOKER` and allow execution only to the service role/owner. Verify the private reset trigger and zero linked active upcoming reminders with a mismatched date/time.
3. Deploy the updated `send-appointment-reminders` Edge Function after the new SQL guard exists. Do not deploy the worker first; it deliberately refuses sending if it cannot verify the current appointment.
4. Merge and publish the application change through the existing Lovable release process.
5. Open a real clinic’s reschedule screen read-only and verify the review prompt. Trace the reported patient’s original/rescheduled times against the message history when identified. Do not confirm a real appointment or send test messages to patients.

The new application requires the migration before publication. The prior UI can remain live after the additive migration. No background job or new paid service is introduced.

## Validation

32 focused tests passed across the clinic UI, authenticated server handler, existing sales UI, availability rules, and SMS/email duplicate protection. The isolated PostgreSQL rescheduling suite passes with migration replay, clinic isolation, direct-call denial, verified actors, stale snapshots, past-time rejection, reminder/lead synchronization, ownership/deposit preservation, repeated request IDs and superseded-message rejection. TypeScript, focused ESLint, and the production build pass.

Browser verification and production release are pending completion of the browser handoff. No patient was contacted during automated testing.

Additional stale-message validation: reminder/confirmation unit tests and isolated SQL checks cover a reminder left on the original time, repair replay, two successive reschedules, a claimed old text, return to a previous time with a new revision, mismatched text body and attendance confirmed after claiming. The initial live incident has not yet been traced to a specific patient/message.
