-- Reset and synchronize from the appointment itself. Older sync triggers matched
-- on the old date and could miss a reminder already left two reschedules behind.
CREATE OR REPLACE FUNCTION public.reset_appointment_confirmation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.appointment_date IS DISTINCT FROM OLD.appointment_date OR NEW.appointment_time IS DISTINCT FROM OLD.appointment_time OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id OR NEW.patient_phone IS DISTINCT FROM OLD.patient_phone THEN
    UPDATE public.appointment_reminders SET
      booking_date=NEW.appointment_date,booking_time=NEW.appointment_time::time,patient_phone=NEW.patient_phone,
      confirmation_revision=gen_random_uuid(),confirmation_state='not_requested',
      confirmation_requested_at=null,confirmation_followup_at=null,confirmation_email_at=null,confirmation_ack_at=null,
      confirmation_confirmed_at=null,confirmation_method=null,confirmation_reason=null,confirmation_last_reply=null,
      confirmation_last_reply_at=null,confirmation_call_result=null,confirmation_last_call_at=null,
      three_day_sms_sent=false,twentyfour_hour_sms_sent=false,three_day_sms_sent_at=null,twentyfour_hour_sms_sent_at=null,
      three_day_sms_claim=null,twentyfour_hour_sms_claim=null,schedule_changed_at=now(),updated_at=now()
    WHERE appointment_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.reset_appointment_confirmation() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER zz_reset_appointment_confirmation AFTER UPDATE ON public.clinic_appointments
FOR EACH ROW EXECUTE FUNCTION public.reset_appointment_confirmation();

-- Repair only linked, active upcoming reminders whose stored time is already
-- stale. Sent-message history remains attached to its original revision.
UPDATE public.appointment_reminders r SET
  booking_date=a.appointment_date,booking_time=a.appointment_time::time,patient_phone=a.patient_phone,
  confirmation_revision=gen_random_uuid(),confirmation_state='not_requested',
  confirmation_requested_at=null,confirmation_followup_at=null,confirmation_email_at=null,confirmation_ack_at=null,
  confirmation_confirmed_at=null,confirmation_method=null,confirmation_reason=null,confirmation_last_reply=null,
  confirmation_last_reply_at=null,confirmation_call_result=null,confirmation_last_call_at=null,
  three_day_sms_sent=false,twentyfour_hour_sms_sent=false,three_day_sms_sent_at=null,twentyfour_hour_sms_sent_at=null,
  three_day_sms_claim=null,twentyfour_hour_sms_claim=null,schedule_changed_at=now(),updated_at=now()
FROM public.clinic_appointments a
WHERE r.appointment_id=a.id AND r.status='confirmed' AND a.outcome IS NULL AND a.disqualified_at IS NULL
  AND (a.appointment_date+a.appointment_time::time) > (now() AT TIME ZONE 'Australia/Sydney')
  AND (r.booking_date IS DISTINCT FROM a.appointment_date OR r.booking_time IS DISTINCT FROM a.appointment_time::time);

-- Called immediately before transport, after sender selection. A worker may
-- have claimed an old revision before the clinic changed the appointment.
CREATE OR REPLACE FUNCTION public.can_send_confirmation_delivery(p_delivery uuid,p_body text,p_destination text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.appointment_reminder_deliveries d
    JOIN public.appointment_reminders r ON r.id=d.reminder_id
    JOIN public.clinic_appointments a ON a.id=r.appointment_id
    JOIN public.clinic_reminder_settings s ON s.clinic_id=a.clinic_id
    WHERE d.id=p_delivery AND d.status='sending' AND d.revision=r.confirmation_revision
      AND d.body=p_body AND d.destination=p_destination
      AND r.status='confirmed' AND a.outcome IS NULL AND a.disqualified_at IS NULL
      AND a.appointment_date=r.booking_date AND a.appointment_time::time=r.booking_time
      AND public.reminder_phone(a.patient_phone)=p_destination AND public.reminder_phone(r.patient_phone)=p_destination
      AND (a.appointment_date+a.appointment_time::time) AT TIME ZONE s.timezone > now()
      AND s.mode<>'off' AND d.kind IN ('3day','24h','request','followup','ack')
      AND (d.kind IN ('3day','24h') OR s.mode='confirmation')
      AND ((d.kind='ack' AND r.confirmation_state='confirmed' AND r.confirmation_method='sms') OR (d.kind<>'ack' AND r.confirmation_state<>'confirmed'))
      AND NOT EXISTS(SELECT 1 FROM public.patient_sms_opt_outs o WHERE o.phone=p_destination)
  )
$$;
REVOKE ALL ON FUNCTION public.can_send_confirmation_delivery(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.can_send_confirmation_delivery(uuid,text,text) TO service_role;
