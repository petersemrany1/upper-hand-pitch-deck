CREATE OR REPLACE FUNCTION public.guard_manual_attendance_text()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  booking public.appointment_reminders;
BEGIN
  FOR booking IN SELECT r.* FROM public.appointment_reminders r
    WHERE r.appointment_id = NEW.appointment_id AND r.status = 'confirmed'
    ORDER BY r.id FOR SHARE
  LOOP
    IF booking.confirmation_state = 'confirmed' THEN
      RAISE EXCEPTION 'Attendance is already confirmed for this appointment.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.sms_messages m
      WHERE m.direction = 'inbound' AND m.twilio_message_sid IS NOT NULL
        AND public.reminder_phone(m.from_number) = public.reminder_phone(booking.patient_phone)
        AND m.created_at >= booking.schedule_changed_at
        AND lower(trim(m.body)) ~ '^(yes|y)[.![:space:]]*$'
        AND NOT EXISTS (SELECT 1 FROM public.appointment_reply_receipts rr WHERE rr.provider_id = m.twilio_message_sid)
        AND public.confirmation_reply_matches(booking,m.from_number,m.to_number,m.created_at)
    ) THEN
      RAISE EXCEPTION 'A YES reply is awaiting processing. Refresh the appointment before sending.';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_manual_attendance_text() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER guard_manual_attendance_text
BEFORE INSERT OR UPDATE OF sms_status ON public.appointment_confirmation_events
FOR EACH ROW WHEN (NEW.kind = 'sms' AND NEW.sms_status IN ('pending','sending'))
EXECUTE FUNCTION public.guard_manual_attendance_text();
