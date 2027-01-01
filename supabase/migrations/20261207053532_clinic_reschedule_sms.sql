-- Clinic reschedules use the existing durable patient SMS outbox. No historical
-- messages are queued and no clinic email is created by this flow.
CREATE OR REPLACE FUNCTION public.clinic_reschedule_version(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
  SELECT jsonb_build_object('snapshot',s,'version',md5(s::text))
  FROM (SELECT public.booking_schedule_snapshot(p_id) s) snapshot
$$;
REVOKE ALL ON FUNCTION public.clinic_reschedule_version(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.clinic_reschedule_version(uuid) TO service_role;

-- The authenticated application resolves p_actor from the verified session.
-- Only the server can call this function; membership is rechecked at commit.
CREATE OR REPLACE FUNCTION public.commit_clinic_reschedule(
  p_id uuid,p_request uuid,p_actor uuid,p_actor_role text,p_version text,
  p_date date,p_time text,p_sms text,p_phone text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE a public.clinic_appointments; snapshot jsonb; previous public.appointment_reschedules; actor_name text;
BEGIN
  SELECT * INTO a FROM public.clinic_appointments WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(a.clinic_id::text,0));
  SELECT * INTO a FROM public.clinic_appointments WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found'; END IF;
  IF p_actor_role='clinic' AND EXISTS(SELECT 1 FROM public.clinic_portal_users WHERE id=p_actor AND clinic_id=a.clinic_id) THEN
    SELECT clinic_name INTO actor_name FROM public.partner_clinics WHERE id=a.clinic_id;
  ELSIF p_actor_role='admin' AND EXISTS(SELECT 1 FROM public.sales_reps WHERE id=p_actor AND is_active AND role='admin') THEN
    actor_name:='Hair Transplant Group';
  ELSE
    RAISE EXCEPTION 'You do not have access to this booking';
  END IF;
  SELECT * INTO previous FROM public.appointment_reschedules WHERE id=p_request;
  IF FOUND THEN
    IF previous.appointment_id IS DISTINCT FROM p_id OR previous.actor_id IS DISTINCT FROM p_actor OR previous.actor_role IS DISTINCT FROM p_actor_role OR previous.new_date IS DISTINCT FROM p_date OR previous.new_time::time IS DISTINCT FROM p_time::time THEN RAISE EXCEPTION 'Request already used'; END IF;
    IF a.appointment_date IS DISTINCT FROM p_date OR a.appointment_time::time IS DISTINCT FROM p_time::time THEN RAISE EXCEPTION 'The appointment changed again. Refresh before sending a confirmation.'; END IF;
    RETURN previous.id;
  END IF;
  snapshot:=public.booking_schedule_snapshot(p_id);
  IF md5(snapshot::text) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Appointment or availability changed. Refresh and review the new details.'; END IF;
  IF a.outcome IS NOT NULL OR a.disqualified_at IS NOT NULL OR snapshot#>>'{reminder,status}' IS DISTINCT FROM 'confirmed' THEN RAISE EXCEPTION 'Only active confirmed appointments can be rescheduled'; END IF;
  IF a.appointment_date=p_date AND a.appointment_time::time=p_time::time THEN RAISE EXCEPTION 'Choose a different date or time'; END IF;
  IF p_date IS NULL OR p_time IS NULL OR (p_date+p_time::time) <= (now() AT TIME ZONE 'Australia/Sydney') THEN RAISE EXCEPTION 'Choose a future appointment time'; END IF;
  IF coalesce(btrim(p_sms),'')='' OR coalesce(p_phone,'') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'A valid patient phone and updated message are required'; END IF;
  UPDATE public.clinic_appointments SET appointment_date=p_date,appointment_time=p_time WHERE id=p_id;
  UPDATE public.meta_leads SET booking_date=p_date,booking_time=p_time WHERE id=a.lead_id;
  INSERT INTO public.appointment_reschedules(id,appointment_id,actor_id,actor_name,actor_role,old_date,old_time,new_date,new_time,sms_body,sms_phone)
  VALUES(p_request,p_id,p_actor,actor_name,p_actor_role,a.appointment_date,a.appointment_time,p_date,p_time,p_sms,p_phone);
  INSERT INTO public.clinic_appointment_notes(appointment_id,clinic_id,author_name,author_type,body)
  VALUES(p_id,a.clinic_id,actor_name,p_actor_role,'Rescheduled by '||actor_name||': '||a.appointment_date||' '||a.appointment_time||' → '||p_date||' '||p_time||'. Updated patient text requested.');
  RETURN p_request;
END $$;
REVOKE ALL ON FUNCTION public.commit_clinic_reschedule(uuid,uuid,uuid,text,text,date,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_clinic_reschedule(uuid,uuid,uuid,text,text,date,text,text,text) TO service_role;
