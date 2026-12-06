-- Ruby callbacks: "I'm busy, call me at 5" books one extra call at that time.
ALTER TABLE public.appointment_ai_calls ADD COLUMN IF NOT EXISTS callback_at timestamptz;
ALTER TABLE public.appointment_ai_calls DROP CONSTRAINT IF EXISTS appointment_ai_calls_attempt_check;
ALTER TABLE public.appointment_ai_calls ADD CONSTRAINT appointment_ai_calls_attempt_check CHECK (attempt BETWEEN 1 AND 6);
ALTER TABLE public.appointment_ai_calls DROP CONSTRAINT IF EXISTS appointment_ai_calls_outcome_check;
ALTER TABLE public.appointment_ai_calls ADD CONSTRAINT appointment_ai_calls_outcome_check
  CHECK (outcome IN ('confirmed','rescheduled','cancel_request','wants_person','wrong_number','follow_up','callback'));

CREATE OR REPLACE FUNCTION public.ai_schedule_callback(p_call uuid,p_at timestamptz,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE appointment_ai_calls SET outcome=coalesce(outcome,'callback'),callback_at=p_at,
    outcome_note=coalesce(left(nullif(btrim(p_note),''),500),outcome_note),updated_at=now()
  WHERE id=p_call;
  IF NOT FOUND THEN RAISE EXCEPTION 'Call not found'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.ai_schedule_callback(uuid,timestamptz,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_schedule_callback(uuid,timestamptz,text) TO service_role;

-- Same claim as before, except a requested callback that is now due may run
-- sooner than the usual 90-minute gap, and allows up to six calls in total.
CREATE OR REPLACE FUNCTION public.claim_ai_confirmation_call(p_reminder uuid,p_revision uuid,p_attempt integer,p_to text,p_from text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r appointment_reminders; a clinic_appointments; s clinic_reminder_settings; call_id uuid; latest appointment_ai_calls;
BEGIN
  SELECT * INTO r FROM appointment_reminders WHERE id=p_reminder FOR UPDATE;
  IF NOT FOUND OR r.confirmation_revision<>p_revision OR r.status<>'confirmed' OR r.confirmation_state='confirmed' THEN RETURN null; END IF;
  IF NOT public.ai_call_reason_allows(r.confirmation_reason) THEN RETURN null; END IF;
  SELECT * INTO a FROM clinic_appointments WHERE id=r.appointment_id;
  SELECT * INTO s FROM clinic_reminder_settings WHERE clinic_id=a.clinic_id;
  IF s.mode IS DISTINCT FROM 'confirmation' OR NOT coalesce(s.ai_calls,false) OR a.outcome IS NOT NULL OR a.disqualified_at IS NOT NULL THEN RETURN null; END IF;
  IF (a.appointment_date+a.appointment_time::time) AT TIME ZONE s.timezone <= now()+interval '2 hours' THEN RETURN null; END IF;
  IF (SELECT count(*) FROM appointment_ai_calls c WHERE c.reminder_id=r.id AND c.revision=p_revision)<>p_attempt-1 THEN RETURN null; END IF;
  IF EXISTS(SELECT 1 FROM appointment_ai_calls c WHERE c.reminder_id=r.id AND c.revision=p_revision AND c.status IN ('dialing','ongoing')) THEN RETURN null; END IF;
  SELECT * INTO latest FROM appointment_ai_calls c WHERE c.reminder_id=r.id AND c.revision=p_revision ORDER BY c.created_at DESC LIMIT 1;
  IF latest.id IS NOT NULL THEN
    IF latest.callback_at IS NOT NULL THEN
      IF latest.callback_at>now() THEN RETURN null; END IF;
    ELSIF latest.created_at>now()-interval '90 minutes' OR p_attempt>4 THEN RETURN null;
    END IF;
  END IF;
  INSERT INTO appointment_ai_calls(reminder_id,revision,appointment_id,attempt,to_number,from_number)
  VALUES(r.id,p_revision,r.appointment_id,p_attempt,p_to,p_from)
  ON CONFLICT (reminder_id,revision,attempt) DO NOTHING RETURNING id INTO call_id;
  RETURN call_id;
END $$;
REVOKE ALL ON FUNCTION public.claim_ai_confirmation_call(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_confirmation_call(uuid,uuid,integer,text,text) TO service_role;
