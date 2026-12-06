-- Ruby: an AI voice assistant (Retell) that rings Hair patients who have not
-- replied YES to their confirmation texts. Per clinic, off by default.
-- When on for a clinic: the YES text moves to two days before, the 4:30pm
-- call-alert email is replaced by up to four Ruby calls, and nobody is emailed.
-- Ruby can confirm, move the booking (deposit always carries over) or flag it
-- for the team. Everything she does is recorded here for the portal.

ALTER TABLE public.clinic_reminder_settings ADD COLUMN IF NOT EXISTS ai_calls boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.appointment_ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_id uuid NOT NULL REFERENCES public.appointment_reminders(id) ON DELETE CASCADE,
  revision uuid NOT NULL,
  appointment_id uuid REFERENCES public.clinic_appointments(id) ON DELETE SET NULL,
  attempt integer NOT NULL CHECK (attempt BETWEEN 1 AND 4),
  to_number text NOT NULL,
  from_number text,
  status text NOT NULL DEFAULT 'dialing' CHECK (status IN ('dialing','ongoing','ended','failed_to_start')),
  retell_call_id text UNIQUE,
  outcome text CHECK (outcome IN ('confirmed','rescheduled','cancel_request','wants_person','wrong_number','follow_up')),
  outcome_note text,
  answered boolean,
  disconnection_reason text,
  duration_ms integer,
  summary text,
  transcript text,
  recording_url text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reminder_id, revision, attempt)
);
CREATE INDEX IF NOT EXISTS appointment_ai_calls_reminder_idx ON public.appointment_ai_calls(reminder_id, created_at DESC);
ALTER TABLE public.appointment_ai_calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS appointment_ai_calls_read ON public.appointment_ai_calls;
CREATE POLICY appointment_ai_calls_read ON public.appointment_ai_calls FOR SELECT TO authenticated
  USING (EXISTS(SELECT 1 FROM public.appointment_reminders r WHERE r.id=reminder_id AND public.can_manage_booking(r.appointment_id)));
REVOKE INSERT,UPDATE,DELETE ON public.appointment_ai_calls FROM authenticated,anon;
GRANT SELECT ON public.appointment_ai_calls TO authenticated;
GRANT ALL ON public.appointment_ai_calls TO service_role;

-- Reasons that still allow Ruby to ring. Anything else (a patient reply the
-- inbox team is handling, or something Ruby already flagged) stops her.
CREATE OR REPLACE FUNCTION public.ai_call_reason_allows(p_reason text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_reason IS NULL OR p_reason IN ('no_reply','short_notice','delivery_failed','opt_out')
$$;

-- Atomic claim: re-checks everything under a row lock so two workers can never
-- ring the same patient twice, and attempts are strictly sequential.
CREATE OR REPLACE FUNCTION public.claim_ai_confirmation_call(p_reminder uuid,p_revision uuid,p_attempt integer,p_to text,p_from text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r appointment_reminders; a clinic_appointments; s clinic_reminder_settings; call_id uuid;
BEGIN
  SELECT * INTO r FROM appointment_reminders WHERE id=p_reminder FOR UPDATE;
  IF NOT FOUND OR r.confirmation_revision<>p_revision OR r.status<>'confirmed' OR r.confirmation_state='confirmed' THEN RETURN null; END IF;
  IF NOT public.ai_call_reason_allows(r.confirmation_reason) THEN RETURN null; END IF;
  SELECT * INTO a FROM clinic_appointments WHERE id=r.appointment_id;
  SELECT * INTO s FROM clinic_reminder_settings WHERE clinic_id=a.clinic_id;
  IF s.mode IS DISTINCT FROM 'confirmation' OR NOT coalesce(s.ai_calls,false) OR a.outcome IS NOT NULL OR a.disqualified_at IS NOT NULL THEN RETURN null; END IF;
  IF (a.appointment_date+a.appointment_time::time) AT TIME ZONE s.timezone <= now()+interval '2 hours' THEN RETURN null; END IF;
  IF (SELECT count(*) FROM appointment_ai_calls c WHERE c.reminder_id=r.id AND c.revision=p_revision)<>p_attempt-1 THEN RETURN null; END IF;
  IF EXISTS(SELECT 1 FROM appointment_ai_calls c WHERE c.reminder_id=r.id AND c.revision=p_revision AND (c.status IN ('dialing','ongoing') OR c.created_at>now()-interval '90 minutes')) THEN RETURN null; END IF;
  INSERT INTO appointment_ai_calls(reminder_id,revision,appointment_id,attempt,to_number,from_number)
  VALUES(r.id,p_revision,r.appointment_id,p_attempt,p_to,p_from)
  ON CONFLICT (reminder_id,revision,attempt) DO NOTHING RETURNING id INTO call_id;
  RETURN call_id;
END $$;
REVOKE ALL ON FUNCTION public.claim_ai_confirmation_call(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_confirmation_call(uuid,uuid,integer,text,text) TO service_role;

-- Ruby heard a clear yes.
CREATE OR REPLACE FUNCTION public.ai_confirm_appointment(p_call uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c appointment_ai_calls; r appointment_reminders;
BEGIN
  SELECT * INTO c FROM appointment_ai_calls WHERE id=p_call FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Call not found'; END IF;
  SELECT * INTO r FROM appointment_reminders WHERE id=c.reminder_id FOR UPDATE;
  IF r.confirmation_revision<>c.revision OR r.status<>'confirmed' THEN RETURN 'changed'; END IF;
  UPDATE appointment_reminders SET confirmation_state='confirmed',confirmation_confirmed_at=coalesce(confirmation_confirmed_at,now()),
    confirmation_method='phone',confirmation_reason=null,confirmation_call_result='ai_confirmed',confirmation_last_call_at=now(),updated_at=now()
  WHERE id=r.id;
  UPDATE appointment_ai_calls SET outcome='confirmed',updated_at=now() WHERE id=p_call;
  RETURN 'confirmed';
END $$;
REVOKE ALL ON FUNCTION public.ai_confirm_appointment(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_confirm_appointment(uuid) TO service_role;

-- Ruby hands the booking to the team. No email: it shows on Booked Appointments.
CREATE OR REPLACE FUNCTION public.ai_flag_appointment(p_call uuid,p_outcome text,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c appointment_ai_calls; r appointment_reminders;
BEGIN
  IF p_outcome NOT IN ('cancel_request','wants_person','wrong_number','follow_up','unreached') THEN RAISE EXCEPTION 'Invalid outcome'; END IF;
  SELECT * INTO c FROM appointment_ai_calls WHERE id=p_call FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Call not found'; END IF;
  SELECT * INTO r FROM appointment_reminders WHERE id=c.reminder_id FOR UPDATE;
  IF p_outcome<>'unreached' THEN
    UPDATE appointment_ai_calls SET outcome=coalesce(outcome,p_outcome),outcome_note=coalesce(left(nullif(btrim(p_note),''),500),outcome_note),updated_at=now() WHERE id=p_call;
  END IF;
  IF r.confirmation_revision<>c.revision OR r.status<>'confirmed' OR r.confirmation_state='confirmed' THEN RETURN; END IF;
  UPDATE appointment_reminders SET confirmation_state='needs_call',confirmation_reason='ai_'||p_outcome,
    confirmation_last_reply=CASE WHEN nullif(btrim(p_note),'') IS NOT NULL THEN 'Ruby: '||left(btrim(p_note),480) ELSE confirmation_last_reply END,
    confirmation_last_call_at=now(),confirmation_call_result='ai_'||p_outcome,updated_at=now()
  WHERE id=r.id;
END $$;
REVOKE ALL ON FUNCTION public.ai_flag_appointment(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_flag_appointment(uuid,text,text) TO service_role;

-- Ruby moves the booking. Same effect as a staff reschedule (the booking slot
-- guard still blocks double bookings), recorded as "Hair Transplant Group
-- (Ruby)". The patient agreed the new time on the call, so it is confirmed.
CREATE OR REPLACE FUNCTION public.ai_commit_reschedule(p_call uuid,p_request uuid,p_date date,p_time text,p_sms text,p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c appointment_ai_calls; r appointment_reminders; a clinic_appointments; previous appointment_reschedules;
BEGIN
  SELECT * INTO c FROM appointment_ai_calls WHERE id=p_call;
  IF NOT FOUND THEN RAISE EXCEPTION 'Call not found'; END IF;
  SELECT * INTO a FROM clinic_appointments WHERE id=c.appointment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(a.clinic_id::text,0));
  SELECT * INTO a FROM clinic_appointments WHERE id=c.appointment_id FOR UPDATE;
  SELECT * INTO previous FROM appointment_reschedules WHERE id=p_request;
  IF FOUND THEN
    IF previous.appointment_id<>a.id OR previous.new_date<>p_date OR previous.new_time::time<>p_time::time THEN RAISE EXCEPTION 'Request already used'; END IF;
    RETURN previous.id;
  END IF;
  SELECT * INTO r FROM appointment_reminders WHERE id=c.reminder_id FOR UPDATE;
  IF r.confirmation_revision<>c.revision OR r.status<>'confirmed' OR a.outcome IS NOT NULL OR a.disqualified_at IS NOT NULL THEN RAISE EXCEPTION 'This booking changed during the call'; END IF;
  IF a.appointment_date=p_date AND a.appointment_time::time=p_time::time THEN RAISE EXCEPTION 'Choose a different date or time'; END IF;
  UPDATE clinic_appointments SET appointment_date=p_date,appointment_time=p_time WHERE id=a.id;
  UPDATE meta_leads SET booking_date=p_date,booking_time=p_time WHERE id=a.lead_id;
  INSERT INTO appointment_reschedules(id,appointment_id,actor_id,actor_name,actor_role,old_date,old_time,new_date,new_time,reason,sms_body,sms_phone)
  VALUES(p_request,a.id,'00000000-0000-4000-8000-00000000a1a1','Ruby (AI assistant)','ai',a.appointment_date,a.appointment_time,p_date,p_time,'Moved by the patient on a Ruby confirmation call. Deposit carried over.',p_sms,p_phone);
  INSERT INTO clinic_appointment_notes(appointment_id,clinic_id,author_name,author_type,body)
  VALUES(a.id,a.clinic_id,'Hair Transplant Group','admin','Rescheduled by Hair Transplant Group: '||a.appointment_date||' '||a.appointment_time||' → '||p_date||' '||p_time||'. Patient moved it on a confirmation call; their deposit carries over.');
  -- The schedule change trigger issued a new revision; the patient agreed this time on the call.
  UPDATE appointment_reminders SET confirmation_state='confirmed',confirmation_confirmed_at=now(),confirmation_method='phone',
    confirmation_reason=null,confirmation_call_result='ai_rescheduled',confirmation_last_call_at=now(),updated_at=now()
  WHERE id=r.id;
  UPDATE appointment_ai_calls SET outcome='rescheduled',outcome_note=format('Moved from %s %s to %s %s',a.appointment_date,left(a.appointment_time,5),p_date,left(p_time,5)),updated_at=now() WHERE id=p_call;
  RETURN p_request;
END $$;
REVOKE ALL ON FUNCTION public.ai_commit_reschedule(uuid,uuid,date,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_commit_reschedule(uuid,uuid,date,text,text,text) TO service_role;

-- Admin switch per clinic. Saved separately so the main settings form keeps its RPC.
CREATE OR REPLACE FUNCTION public.set_clinic_ai_calls(p_clinic uuid,p_enabled boolean)
RETURNS public.clinic_reminder_settings LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE saved clinic_reminder_settings;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.booking_sales_actor() WHERE role='admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  UPDATE clinic_reminder_settings SET ai_calls=p_enabled,updated_at=clock_timestamp() WHERE clinic_id=p_clinic RETURNING * INTO saved;
  IF NOT FOUND THEN RAISE EXCEPTION 'Clinic settings not found'; END IF;
  RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.set_clinic_ai_calls(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_clinic_ai_calls(uuid,boolean) TO authenticated;
