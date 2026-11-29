-- Legal uses the same attendance stop conditions and unanswered-second-text alert as Hair.
ALTER TABLE public.legal_appointment_sms_receipts ADD COLUMN IF NOT EXISTS matched_appointment boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.legal_claim_appointment_reminder(p_id uuid, p_from text, p_to text, p_settings_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j legal_appointment_reminder_jobs; s legal_appointment_attendance; a legal_firm_appointments; cfg legal_firm_reminder_settings; start_at timestamptz; last_contact timestamptz;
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
  IF j.kind='ack' OR s.status IN ('confirmed','review','needs_call') OR s.called_at IS NOT NULL OR s.latest_reply_at IS NOT NULL THEN RETURN false; END IF;
  IF s.booking_changed_at>now()-interval '10 minutes' THEN RETURN false; END IF;
  IF j.kind IN ('request','followup','call') AND cfg.mode<>'confirmation' THEN RETURN false; END IF;
  IF j.kind IN ('request','followup') AND cfg.confirmation_enabled_at>now()-interval '10 minutes' THEN RETURN false; END IF;
  IF j.kind='call' AND (
    s.status<>'awaiting' OR (now() AT TIME ZONE 'Australia/Sydney')::time < time '16:30'
    OR (now() AT TIME ZONE 'Australia/Sydney')::time >= time '17:00'
    OR NOT extract(dow FROM now() AT TIME ZONE 'Australia/Sydney')::integer=ANY(cfg.staffed_days)
    OR (now() AT TIME ZONE 'Australia/Sydney')::date=ANY(cfg.closure_dates)
    OR NOT EXISTS (SELECT 1 FROM legal_appointment_reminder_jobs WHERE appointment_id=j.appointment_id AND booking_version=j.booking_version AND kind='request' AND state='sent')
    OR NOT EXISTS (SELECT 1 FROM legal_appointment_reminder_jobs WHERE appointment_id=j.appointment_id AND booking_version=j.booking_version AND kind='followup' AND state='sent' AND sent_at<=now()-interval '30 minutes')
  ) THEN RETURN false; END IF;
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
  IF j.kind='call' THEN UPDATE legal_appointment_attendance SET status=CASE WHEN status='review' THEN 'review' ELSE 'needs_call' END,reason=COALESCE(reason,'Attendance has not been confirmed') WHERE appointment_id=j.appointment_id; END IF;
  RETURN true;
END $function$;

-- The existing opt-out, opt-in and reply handlers retain their original definitions.
-- Only pending work for the booking whose attendance changed is affected.
CREATE OR REPLACE FUNCTION public.legal_stop_attendance_jobs()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  UPDATE legal_appointment_reminder_jobs SET state='cancelled',last_error='Attendance follow-up stopped'
  WHERE appointment_id=NEW.appointment_id AND booking_version=NEW.booking_version AND state='pending';
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER legal_stop_attendance_jobs
AFTER UPDATE OF status, latest_reply_at, called_at ON public.legal_appointment_attendance
FOR EACH ROW WHEN (NEW.status IN ('confirmed','review','needs_call') OR NEW.latest_reply_at IS NOT NULL OR NEW.called_at IS NOT NULL)
EXECUTE FUNCTION public.legal_stop_attendance_jobs();

-- Acknowledgements are historical kinds only. Retain the history, suppress newly queued thank-yous.
CREATE OR REPLACE FUNCTION public.legal_skip_attendance_ack()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN RETURN NULL; END $$;
CREATE OR REPLACE TRIGGER legal_skip_attendance_ack
BEFORE INSERT ON public.legal_appointment_reminder_jobs
FOR EACH ROW WHEN (NEW.kind='ack' AND NEW.state='pending') EXECUTE FUNCTION public.legal_skip_attendance_ack();

-- Log the inbound SMS and handle its appointment reply in one transaction.
-- A provider retry can then continue other handlers without duplicating inbox messages or restarting a chase.
CREATE OR REPLACE FUNCTION public.legal_store_reminder_inbound(
  p_sid text, p_thread uuid, p_lead uuid, p_phone text, p_from text, p_to text, p_body text, p_opt_out text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE matched boolean; already_seen boolean; supplied_body text;
BEGIN
  IF coalesce(p_sid,'')='' THEN RAISE EXCEPTION 'Missing SMS provider reference'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('legal-inbound:' || p_sid,0));
  IF NOT EXISTS (SELECT 1 FROM legal_sms_messages WHERE direction='inbound' AND twilio_sid=p_sid) THEN
    INSERT INTO legal_sms_messages(thread_id,lead_id,direction,body,twilio_sid,delivery_status,phone)
      VALUES(p_thread,p_lead,'inbound',p_body,p_sid,'received',p_phone);
  END IF;
  SELECT true,matched_appointment INTO already_seen, matched FROM legal_appointment_sms_receipts WHERE sid=p_sid;
  IF already_seen THEN RETURN matched; END IF;
  SELECT EXISTS (
    SELECT 1 FROM legal_appointment_reminder_jobs j
    JOIN legal_appointment_attendance s ON s.appointment_id=j.appointment_id AND s.booking_version=j.booking_version
    JOIN legal_firm_appointments a ON a.id=s.appointment_id
    JOIN legal_firm_reminder_settings cfg ON cfg.firm_id=a.firm_id
    WHERE j.from_phone=p_to AND j.to_phone=p_from AND j.kind IN ('request','followup')
      AND j.state IN ('sent','sending','uncertain') AND j.claimed_at>now()-interval '7 days'
      AND a.status='booked' AND a.outcome IS NULL AND a.appointment_date >= (now() AT TIME ZONE cfg.timezone)::date
  ) INTO matched;
  IF matched OR coalesce(p_opt_out,'')<>'' OR upper(trim(p_body)) IN
    ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','REVOKE','OPTOUT','START','UNSTOP') THEN
    supplied_body := CASE WHEN p_body ~* '^[[:space:]]*(yes|y)[.![:space:]]*$' THEN 'YES' ELSE p_body END;
    PERFORM legal_record_appointment_reply(p_sid,p_from,p_to,supplied_body,p_opt_out);
    UPDATE legal_appointment_sms_receipts SET matched_appointment=matched WHERE sid=p_sid;
  ELSE
    INSERT INTO legal_appointment_sms_receipts(sid) VALUES(p_sid) ON CONFLICT DO NOTHING;
  END IF;
  RETURN matched;
END $$;
REVOKE ALL ON FUNCTION public.legal_store_reminder_inbound(text,uuid,uuid,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.legal_store_reminder_inbound(text,uuid,uuid,text,text,text,text,text) TO service_role;

-- New firms start with the same YES workflow. Existing firms keep their explicit settings.
ALTER TABLE public.legal_firm_reminder_settings ALTER COLUMN mode SET DEFAULT 'confirmation';
