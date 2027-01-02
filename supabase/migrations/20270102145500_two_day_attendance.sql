-- Capture first delivery, rather than the send time or the latest provider retry.
ALTER TABLE public.appointment_reminder_deliveries ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE public.legal_appointment_reminder_jobs ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
CREATE OR REPLACE FUNCTION public.attendance_delivery_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE delivered boolean;
BEGIN
  IF TG_OP='UPDATE' AND OLD.delivered_at IS NOT NULL THEN
    NEW.delivered_at := OLD.delivered_at;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME='legal_appointment_reminder_jobs' THEN
    delivered := NEW.delivery_status IN ('delivered','read');
  ELSE
    delivered := NEW.status IN ('delivered','read');
  END IF;
  IF delivered THEN NEW.delivered_at := clock_timestamp(); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.attendance_delivery_receipt() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER attendance_hair_receipt BEFORE INSERT OR UPDATE OF status ON public.appointment_reminder_deliveries
FOR EACH ROW EXECUTE FUNCTION public.attendance_delivery_receipt();
CREATE OR REPLACE TRIGGER attendance_legal_receipt BEFORE INSERT OR UPDATE OF delivery_status ON public.legal_appointment_reminder_jobs
FOR EACH ROW EXECUTE FUNCTION public.attendance_delivery_receipt();

-- Respect a human review, an explicit callback or a new, unprocessed reply.
-- This check is repeated inside the locked claim, not just when planning jobs.
CREATE OR REPLACE FUNCTION public.attendance_hold_request(biz text, aid uuid, lead uuid, phone_number text, visit_day date, visit_time time, changed timestamptz, asked timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
  SELECT coalesce((
    SELECT (e.kind IN ('wrong_number','callback','declined','confirmed') OR e.detail='Attendance review · confident')
    FROM public.attendance_events e
    WHERE e.appointment_id=aid AND e.business=biz AND e.created_at>=changed
      AND e.appointment_date=visit_day AND e.appointment_time::time=visit_time
      AND right(regexp_replace(e.phone,'[^0-9]','','g'),9)=right(regexp_replace(phone_number,'[^0-9]','','g'),9)
      AND (e.kind IN ('wrong_number','callback','declined','confirmed','no_answer','voicemail') OR
        (e.kind='outcome' AND e.detail IN ('Attendance review · confident','Attendance review · confidence removed')))
    ORDER BY e.created_at DESC LIMIT 1),false)
  OR EXISTS (SELECT FROM public.sms_messages m WHERE m.direction='inbound'
      AND m.created_at>=changed AND m.lead_id=lead
      AND right(regexp_replace(m.from_number,'[^0-9]','','g'),9)=right(regexp_replace(phone_number,'[^0-9]','','g'),9)
      AND (m.created_at>=asked OR m.body ~* '^[[:space:]]*yes[.![:space:]]*$'))
  OR (biz='legal' AND EXISTS (SELECT FROM public.legal_sms_messages m WHERE m.direction='inbound'
      AND m.created_at>=changed AND m.lead_id=lead
      AND right(regexp_replace(m.phone,'[^0-9]','','g'),9)=right(regexp_replace(phone_number,'[^0-9]','','g'),9)
      AND (m.created_at>=asked OR m.body ~* '^[[:space:]]*yes[.![:space:]]*$')));
$$;
REVOKE ALL ON FUNCTION public.attendance_hold_request(text,uuid,uuid,text,date,time,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_hold_request(text,uuid,uuid,text,date,time,timestamptz,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_confirmation_delivery(p_reminder uuid,p_revision uuid,p_kind text,p_settings_version timestamptz,p_body text,p_destination text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r appointment_reminders; a clinic_appointments; s clinic_reminder_settings; delivery uuid;
BEGIN
  SELECT * INTO r FROM appointment_reminders WHERE id=p_reminder FOR UPDATE;
  IF NOT FOUND OR r.confirmation_revision<>p_revision OR r.status<>'confirmed' THEN RETURN null; END IF;
  SELECT * INTO a FROM clinic_appointments WHERE id=r.appointment_id;
  SELECT * INTO s FROM clinic_reminder_settings WHERE clinic_id=a.clinic_id;
  IF s.mode IS NULL OR s.mode='off' OR s.updated_at<>p_settings_version OR a.outcome IS NOT NULL OR a.disqualified_at IS NOT NULL OR a.appointment_date<>r.booking_date OR a.appointment_time::time<>r.booking_time THEN RETURN null; END IF;
  IF (a.appointment_date+a.appointment_time::time) AT TIME ZONE s.timezone <= now() THEN RETURN null; END IF;
  IF p_kind IN ('request','followup','call_email','ack') AND s.mode<>'confirmation' THEN RETURN null; END IF;
  IF p_kind IN ('ack','call_email') THEN RETURN null; END IF;
  IF s.mode='confirmation' THEN
    -- Old senders cannot double up with a legacy three-day text, 1pm retry or a second day-before message.
    IF p_kind NOT IN ('request','followup','24h') OR r.twentyfour_hour_sms_sent OR r.confirmation_followup_at IS NOT NULL THEN RETURN null; END IF;
    IF (now() AT TIME ZONE s.timezone)::time NOT BETWEEN time '09:00' AND time '14:59:59.999999'
      OR r.booking_date-(now() AT TIME ZONE s.timezone)::date NOT IN (1,2,3)
      OR r.schedule_changed_at>now()-interval '10 minutes'
      OR reminder_phone(r.patient_phone) IS DISTINCT FROM reminder_phone(p_destination)
      OR reminder_phone(a.patient_phone) IS DISTINCT FROM reminder_phone(p_destination) THEN RETURN null; END IF;
    IF p_kind='24h' THEN
      IF r.confirmation_state<>'confirmed' OR r.confirmation_confirmed_at IS NULL
        OR (now() AT TIME ZONE s.timezone)::date<>r.booking_date-1
        OR (r.confirmation_confirmed_at AT TIME ZONE s.timezone)::date>=r.booking_date-1 THEN RETURN null; END IF;
    ELSE
      IF r.confirmation_state='confirmed' OR r.confirmation_last_reply_at IS NOT NULL
        OR (r.confirmation_state='needs_call' AND NOT(coalesce(r.confirmation_call_result,'') IN ('no_answer','voicemail','ai_unreached') OR coalesce(r.confirmation_reason,'')='no_reply'))
        OR public.attendance_hold_request('hair',a.id,a.lead_id,r.patient_phone,r.booking_date,r.booking_time,r.schedule_changed_at,r.confirmation_requested_at)
        THEN RETURN null; END IF;
      IF p_kind='request' AND r.confirmation_requested_at IS NOT NULL THEN RETURN null; END IF;
      IF p_kind='followup' AND (r.confirmation_requested_at IS NULL
        OR (now() AT TIME ZONE s.timezone)::date<>r.booking_date-1
        OR (r.confirmation_requested_at AT TIME ZONE s.timezone)::date>=r.booking_date-1
        OR NOT EXISTS(SELECT FROM appointment_reminder_deliveries d WHERE d.reminder_id=r.id
          AND d.revision=p_revision AND d.kind='request' AND d.status IN ('delivered','read'))) THEN RETURN null; END IF;
    END IF;
    IF EXISTS (SELECT FROM appointment_reminder_deliveries d WHERE d.reminder_id=r.id AND d.revision=p_revision
         AND d.kind IN ('3day','request','followup','24h') AND d.status NOT IN ('failed','undelivered')
         AND (d.kind IN ('followup','24h') OR (d.created_at AT TIME ZONE s.timezone)::date=(now() AT TIME ZONE s.timezone)::date)) THEN RETURN null; END IF;
  ELSIF r.confirmation_state='confirmed' THEN RETURN null;
  END IF;
  -- A received reply suppresses chasing even if its webhook/RPC failed. The
  -- worker reconciles it separately; claiming never sends a false no-reply alert.
  IF p_kind IN ('3day','24h','request','followup','call_email') AND EXISTS(
    SELECT 1 FROM sms_messages incoming WHERE incoming.direction='inbound'
      AND incoming.twilio_message_sid IS NOT NULL
      AND reminder_phone(incoming.from_number)=reminder_phone(r.patient_phone)
      AND (p_kind NOT IN ('3day','24h') OR (
        lower(trim(incoming.body)) ~ '^(yes|y)[.![:space:]]*$'
        AND NOT EXISTS (SELECT 1 FROM appointment_reply_receipts receipt
          WHERE receipt.provider_id=incoming.twilio_message_sid)
      ))
      AND confirmation_reply_matches(r,incoming.from_number,incoming.to_number,incoming.created_at)
  ) THEN RETURN null; END IF;
  IF p_kind='3day' AND (r.three_day_sms_sent OR r.three_day_sms_claim IS NOT NULL) THEN RETURN null; END IF;
  IF p_kind='24h' AND (r.twentyfour_hour_sms_sent OR r.twentyfour_hour_sms_claim IS NOT NULL) THEN RETURN null; END IF;
  IF p_kind<>'call_email' AND EXISTS(SELECT 1 FROM patient_sms_opt_outs WHERE phone=reminder_phone(r.patient_phone)) THEN
    IF s.mode='confirmation' AND r.confirmation_state<>'confirmed' THEN UPDATE appointment_reminders SET confirmation_state='needs_call',confirmation_reason='opt_out' WHERE id=r.id; END IF;
    RETURN null;
  END IF;
  INSERT INTO appointment_reminder_deliveries(reminder_id,revision,kind,body,destination)
  VALUES(r.id,p_revision,p_kind,p_body,p_destination)
  ON CONFLICT(reminder_id,revision,kind) DO UPDATE SET status='sending',error=null,attempts=appointment_reminder_deliveries.attempts+1,updated_at=now(),body=excluded.body,destination=excluded.destination
    WHERE appointment_reminder_deliveries.status='failed' AND appointment_reminder_deliveries.attempts<3 AND appointment_reminder_deliveries.updated_at<now()-interval '5 minutes'
  RETURNING id INTO delivery;
  RETURN delivery;
END $$;

REVOKE ALL ON FUNCTION public.claim_confirmation_delivery(uuid,uuid,text,timestamptz,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_confirmation_delivery(uuid,uuid,text,timestamptz,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.legal_claim_appointment_reminder(p_id uuid, p_from text, p_to text, p_settings_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j legal_appointment_reminder_jobs; s legal_appointment_attendance; a legal_firm_appointments; cfg legal_firm_reminder_settings; start_at timestamptz; last_contact timestamptz; initial timestamptz;
BEGIN
  SELECT * INTO j FROM legal_appointment_reminder_jobs WHERE id=p_id;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO a FROM legal_firm_appointments WHERE id=j.appointment_id FOR UPDATE;
  SELECT * INTO s FROM legal_appointment_attendance WHERE appointment_id=j.appointment_id FOR UPDATE;
  SELECT * INTO cfg FROM legal_firm_reminder_settings WHERE firm_id=a.firm_id FOR SHARE;
  SELECT * INTO j FROM legal_appointment_reminder_jobs WHERE id=p_id FOR UPDATE;
  IF s.appointment_id IS NULL OR j.state<>'pending' OR j.due_at>now() OR j.booking_version<>s.booking_version OR a.status<>'booked' OR a.outcome IS NOT NULL OR cfg.mode='off' OR cfg.firm_id IS NULL THEN RETURN false; END IF;
  BEGIN start_at := (a.appointment_date::text || ' ' || a.appointment_time)::timestamp AT TIME ZONE cfg.timezone;
  EXCEPTION WHEN OTHERS THEN RETURN false; END;
  IF start_at IS NULL OR start_at<=now() THEN RETURN false; END IF;
  IF p_settings_updated_at IS NOT NULL AND p_settings_updated_at<>cfg.updated_at THEN RETURN false; END IF;
  -- Re-read attendance under the same booking and attendance locks as inbound replies.
  IF j.kind IN ('ack','call') OR a.disqualified_at IS NOT NULL THEN RETURN false; END IF;
  IF cfg.mode='confirmation' THEN
    IF j.kind NOT IN ('request','followup','1d') OR (now() AT TIME ZONE cfg.timezone)::time NOT BETWEEN time '09:00' AND time '14:59:59.999999'
      OR a.appointment_date-(now() AT TIME ZONE cfg.timezone)::date NOT IN (1,2,3) THEN RETURN false; END IF;
    IF j.kind='1d' THEN
      IF s.status<>'confirmed' OR s.confirmed_at IS NULL OR (s.confirmed_at AT TIME ZONE cfg.timezone)::date>=a.appointment_date-1
        OR (now() AT TIME ZONE cfg.timezone)::date<>a.appointment_date-1 THEN RETURN false; END IF;
    ELSE
      SELECT sent_at INTO initial FROM legal_appointment_reminder_jobs WHERE appointment_id=a.id AND booking_version=s.booking_version AND kind='request' AND state='sent';
      IF s.status IN ('confirmed','review') OR s.latest_reply_at IS NOT NULL
         OR ((s.status='needs_call' OR s.called_at IS NOT NULL) AND coalesce(s.call_outcome,'') NOT IN ('no_answer','voicemail'))
         OR public.attendance_hold_request('legal',a.id,a.lead_id,p_to,a.appointment_date,a.appointment_time::time,s.booking_changed_at,initial) THEN RETURN false; END IF;
      IF j.kind='followup' AND (initial IS NULL OR (initial AT TIME ZONE cfg.timezone)::date>=a.appointment_date-1
        OR (now() AT TIME ZONE cfg.timezone)::date<>a.appointment_date-1
        OR NOT EXISTS(SELECT FROM legal_appointment_reminder_jobs k WHERE k.appointment_id=a.id AND k.booking_version=s.booking_version AND k.kind='request' AND k.state='sent' AND k.delivery_status IN ('delivered','read'))) THEN RETURN false; END IF;
    END IF;
    IF EXISTS(SELECT FROM legal_appointment_reminder_jobs k WHERE k.appointment_id=a.id AND k.booking_version=s.booking_version
        AND k.kind IN ('3d','request','followup','1d') AND k.state IN ('sending','sent','uncertain')
        AND (k.kind IN ('followup','1d') OR (coalesce(k.sent_at,k.claimed_at) AT TIME ZONE cfg.timezone)::date=(now() AT TIME ZONE cfg.timezone)::date)) THEN RETURN false; END IF;
  ELSIF s.status IN ('confirmed','review','needs_call') OR s.called_at IS NOT NULL OR s.latest_reply_at IS NOT NULL THEN RETURN false;
  END IF;
  IF s.booking_changed_at>now()-interval '10 minutes' THEN RETURN false; END IF;
  IF j.kind IN ('request','followup','call') AND cfg.mode<>'confirmation' THEN RETURN false; END IF;
  IF j.kind IN ('request','followup') AND cfg.confirmation_enabled_at>now()-interval '10 minutes' THEN RETURN false; END IF;
  IF j.kind<>'call' AND (p_to IS NULL OR EXISTS(SELECT 1 FROM legal_appointment_sms_opt_outs WHERE phone=p_to)) THEN RETURN false; END IF;
  IF j.kind IN ('request','followup','3d','1d') THEN
    SELECT max(COALESCE(sent_at,claimed_at)) INTO last_contact FROM legal_appointment_reminder_jobs
    WHERE appointment_id=j.appointment_id AND kind<>'call' AND state IN ('sending','sent','uncertain');
    IF last_contact>now()-interval '2 hours' THEN
      UPDATE legal_appointment_reminder_jobs SET due_at=last_contact+interval '2 hours' WHERE id=j.id;
      RETURN false;
    END IF;
  END IF;
  IF j.kind='followup' AND NOT EXISTS(SELECT 1 FROM legal_appointment_reminder_jobs WHERE appointment_id=j.appointment_id AND booking_version=j.booking_version AND kind='request' AND state='sent') THEN RETURN false; END IF;
  UPDATE legal_appointment_reminder_jobs SET state='sending',claimed_at=now(),from_phone=p_from,to_phone=p_to WHERE id=j.id;
  IF j.kind='request' AND s.status='unrequested' THEN UPDATE legal_appointment_attendance SET status='awaiting' WHERE appointment_id=j.appointment_id; END IF;
  RETURN true;
END $function$;

REVOKE ALL ON FUNCTION public.legal_claim_appointment_reminder(uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.legal_claim_appointment_reminder(uuid,text,text,timestamptz) TO service_role;
