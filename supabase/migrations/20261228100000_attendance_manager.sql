-- Attendance Manager (Peter, 2026-12-28): one person confirms every Hair and
-- Legal booking turns up. Goal 90% a month. This adds the permanent record the
-- score needs: Hair deletes cancelled bookings and reuses the row on a rebook,
-- so without it cancellations and rebooked no-shows disappear from the numbers.

CREATE TABLE public.attendance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business text NOT NULL CHECK (business IN ('hair','legal')),
  appointment_id uuid NOT NULL,
  lead_id uuid,
  place_id uuid,
  person_name text,
  phone text,
  -- The booked slot this fact is about (the OLD slot for moves and rebooks).
  appointment_date date,
  appointment_time text,
  kind text NOT NULL CHECK (kind IN ('called','confirmed','no_answer','voicemail','callback','wrong_number','text','moved','cancelled','removed','outcome','rebooked','declined')),
  detail text CHECK (length(detail) <= 2000),
  -- What they had told us before a cancel or rebook wiped the booking's reminder.
  said text CHECK (said IN ('yes_text','yes_phone','text_only')),
  callback_at timestamptz,
  call_sid text,
  actor_id uuid,
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX attendance_events_booking ON public.attendance_events(appointment_id, created_at DESC);
CREATE INDEX attendance_events_day ON public.attendance_events(appointment_date, kind);
GRANT ALL ON public.attendance_events TO service_role;
REVOKE ALL ON public.attendance_events FROM PUBLIC, anon, authenticated;
ALTER TABLE public.attendance_events ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.attendance_hair_said(p_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN confirmation_state='confirmed' AND confirmation_method='sms' THEN 'yes_text'
    WHEN confirmation_state='confirmed' THEN 'yes_phone'
    WHEN confirmation_last_reply_at IS NOT NULL THEN 'text_only' END
  FROM appointment_reminders WHERE appointment_id=p_id LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.attendance_hair_said(uuid) FROM PUBLIC,anon,authenticated;

-- Facts are written by the database itself, so every screen that moves, cancels
-- or marks a booking is covered. A failure here must never block a booking.
CREATE FUNCTION public.log_hair_attendance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE who text; k text; d text;
BEGIN
  BEGIN
    SELECT name INTO who FROM sales_reps WHERE id=auth.uid() OR lower(email)=lower(auth.jwt()->>'email') LIMIT 1;
    IF NEW.outcome IS DISTINCT FROM OLD.outcome THEN
      k:='outcome'; d:=coalesce(NEW.outcome,'cleared');
    ELSIF (NEW.appointment_date,NEW.appointment_time) IS DISTINCT FROM (OLD.appointment_date,OLD.appointment_time) THEN
      k:='moved'; d:=NEW.appointment_date||' '||NEW.appointment_time;
    ELSE RETURN NULL;
    END IF;
    INSERT INTO attendance_events(business,appointment_id,lead_id,place_id,person_name,phone,appointment_date,appointment_time,kind,detail,actor_id,actor_name)
    VALUES('hair',OLD.id,OLD.lead_id,OLD.clinic_id,OLD.patient_name,OLD.patient_phone,OLD.appointment_date,OLD.appointment_time::text,k,d,auth.uid(),who);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'attendance log skipped (%)',SQLSTATE;
  END;
  RETURN NULL;
END $$;
-- The delete is logged BEFORE, while the reminder still points at the booking.
CREATE FUNCTION public.log_hair_attendance_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE who text;
BEGIN
  BEGIN
    SELECT name INTO who FROM sales_reps WHERE id=auth.uid() OR lower(email)=lower(auth.jwt()->>'email') LIMIT 1;
    INSERT INTO attendance_events(business,appointment_id,lead_id,place_id,person_name,phone,appointment_date,appointment_time,said,kind,detail,actor_id,actor_name)
    VALUES('hair',OLD.id,OLD.lead_id,OLD.clinic_id,OLD.patient_name,OLD.patient_phone,OLD.appointment_date,OLD.appointment_time::text,attendance_hair_said(OLD.id),
      CASE WHEN EXISTS(SELECT 1 FROM appointment_reminders r WHERE r.appointment_id=OLD.id AND r.status='cancelled') THEN 'cancelled' ELSE 'removed' END,
      OLD.outcome,auth.uid(),who);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'attendance log skipped (%)',SQLSTATE;
  END;
  RETURN OLD;
END $$;
CREATE TRIGGER zz_log_hair_attendance AFTER UPDATE ON public.clinic_appointments
  FOR EACH ROW EXECUTE FUNCTION public.log_hair_attendance();
CREATE TRIGGER aa_log_hair_attendance_delete BEFORE DELETE ON public.clinic_appointments
  FOR EACH ROW EXECUTE FUNCTION public.log_hair_attendance_delete();

CREATE FUNCTION public.log_legal_attendance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE who text; k text; d text;
BEGIN
  BEGIN
    SELECT name INTO who FROM legal_sales_reps WHERE user_id=auth.uid() LIMIT 1;
    IF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN k:='cancelled'; d:=OLD.outcome;
    ELSIF NEW.outcome IS DISTINCT FROM OLD.outcome THEN k:='outcome'; d:=coalesce(NEW.outcome,'cleared');
    ELSIF (NEW.appointment_date,NEW.appointment_time) IS DISTINCT FROM (OLD.appointment_date,OLD.appointment_time) THEN
      k:='moved'; d:=NEW.appointment_date||' '||NEW.appointment_time;
    ELSE RETURN NULL;
    END IF;
    INSERT INTO attendance_events(business,appointment_id,lead_id,place_id,person_name,phone,appointment_date,appointment_time,kind,detail,actor_id,actor_name)
    VALUES('legal',OLD.id,OLD.lead_id,OLD.firm_id,OLD.client_name,OLD.client_phone,OLD.appointment_date,OLD.appointment_time,k,d,auth.uid(),who);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'attendance log skipped (%)',SQLSTATE;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER zz_log_legal_attendance AFTER UPDATE ON public.legal_firm_appointments
  FOR EACH ROW EXECUTE FUNCTION public.log_legal_attendance();
REVOKE ALL ON FUNCTION public.log_hair_attendance(),public.log_hair_attendance_delete(),public.log_legal_attendance() FROM PUBLIC,anon,authenticated;

-- Calls made or answered on the attendance person's own number. They must not
-- overwrite the sales notes on a lead or take the booking credit off the rep.
ALTER TABLE public.call_records ADD COLUMN IF NOT EXISTS is_attendance boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.is_attendance_line(p_number text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM personal_phone_lines l JOIN sales_reps r ON r.id=l.rep_id
    WHERE l.number=p_number AND r.role<>'admin' AND 'attendance_manager'=ANY(r.allowed_tabs))
$$;
CREATE FUNCTION public.flag_attendance_call() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.from_number IS NOT NULL AND NOT NEW.is_attendance THEN NEW.is_attendance:=is_attendance_line(NEW.from_number); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER flag_attendance_call BEFORE INSERT OR UPDATE OF from_number ON public.call_records
  FOR EACH ROW EXECUTE FUNCTION public.flag_attendance_call();
REVOKE ALL ON FUNCTION public.is_attendance_line(text),public.flag_attendance_call() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.is_attendance_line(text) TO service_role;

CREATE OR REPLACE VIEW public.booking_rep_attribution AS
SELECT a.id AS appointment_id,
       a.lead_id,
       (l.created_at AT TIME ZONE 'Australia/Sydney')::date AS cohort_date,
       (COALESCE(a.booked_at, a.created_at) AT TIME ZONE 'Australia/Sydney')::date AS booked_date,
       COALESCE(cr.rep_id, l.rep_id) AS rep_id,
       CASE WHEN cr.rep_id IS NOT NULL THEN 'call'
            WHEN l.rep_id IS NOT NULL THEN 'lead'
            ELSE 'unresolved' END AS attribution,
       public.lead_location(l.campaign_name, l.raw_payload, l.id) AS location,
       NULLIF(btrim(l.ad_name), '') AS ad_name
FROM public.clinic_appointments a
JOIN public.meta_leads l ON l.id = a.lead_id
LEFT JOIN LATERAL (
  SELECT c.rep_id FROM public.call_records c
  WHERE c.lead_id = a.lead_id AND c.rep_id IS NOT NULL AND NOT c.is_attendance
    AND c.called_at <= COALESCE(a.booked_at, a.created_at)
  ORDER BY c.called_at DESC LIMIT 1
) cr ON true
WHERE NOT public.is_test_lead(a.lead_id);
ALTER VIEW public.booking_rep_attribution SET (security_invoker = true);

-- Reminder calls are not selling: keep their hours out of the cost of a sale.
CREATE OR REPLACE VIEW public.rep_call_days AS
WITH calls AS (
  SELECT COALESCE(c.rep_id, CASE WHEN c.direction = 'inbound' THEN l.rep_id END, public.peter_rep_id()) AS rep_id,
         (c.called_at AT TIME ZONE 'Australia/Sydney')::date AS work_date,
         c.called_at,
         c.called_at + make_interval(secs => COALESCE(c.duration, 0)) AS ended_at
  FROM public.call_records c
  LEFT JOIN public.meta_leads l ON l.id = c.lead_id
  WHERE c.called_at IS NOT NULL AND NOT c.is_attendance
    AND NOT public.is_test_lead(c.lead_id)
),
ordered AS (
  SELECT calls.*,
         max(ended_at) OVER (
           PARTITION BY rep_id, work_date ORDER BY called_at
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
         ) AS prev_end
  FROM calls
  WHERE rep_id IS NOT NULL
),
flagged AS (
  SELECT ordered.*,
         CASE WHEN prev_end IS NULL OR called_at > prev_end + interval '45 minutes' THEN 1 ELSE 0 END AS new_session
  FROM ordered
),
sessions AS (
  SELECT flagged.*,
         sum(new_session) OVER (PARTITION BY rep_id, work_date ORDER BY called_at ROWS UNBOUNDED PRECEDING) AS session_no
  FROM flagged
),
per_session AS (
  SELECT rep_id, work_date, session_no,
         count(*) AS calls,
         min(called_at) AS s_start,
         max(ended_at) AS s_end
  FROM sessions
  GROUP BY 1, 2, 3
)
SELECT rep_id,
       work_date,
       sum(calls)::bigint AS calls,
       min(s_start) AS first_call,
       max(s_end) AS last_call,
       round((sum(GREATEST(extract(epoch FROM (s_end - s_start)), 300)) / 3600.0)::numeric, 2) AS calc_hours
FROM per_session
GROUP BY 1, 2;
ALTER VIEW public.rep_call_days SET (security_invoker = true);
CREATE OR REPLACE VIEW public.rep_day_cohort_calls AS
SELECT COALESCE(c.rep_id, CASE WHEN c.direction = 'inbound' THEN l.rep_id END, public.peter_rep_id()) AS rep_id,
       (c.called_at AT TIME ZONE 'Australia/Sydney')::date AS work_date,
       (l.created_at AT TIME ZONE 'Australia/Sydney')::date AS cohort_date,
       public.lead_location(l.campaign_name, l.raw_payload, l.id) AS location,
       NULLIF(btrim(l.ad_name), '') AS ad_name,
       sum(COALESCE(c.duration, 0))::bigint AS talk_secs,
       count(DISTINCT c.lead_id)::bigint AS leads
FROM public.call_records c
JOIN public.meta_leads l ON l.id = c.lead_id
WHERE c.called_at IS NOT NULL AND NOT c.is_attendance
  AND NOT public.is_test_lead(c.lead_id)
GROUP BY 1, 2, 3, 4, 5;
ALTER VIEW public.rep_day_cohort_calls SET (security_invoker = true);
CREATE OR REPLACE VIEW public.rep_day_key_calls AS
SELECT COALESCE(c.rep_id, CASE WHEN c.direction = 'inbound' THEN l.rep_id END, public.peter_rep_id()) AS rep_id,
       (c.called_at AT TIME ZONE 'Australia/Sydney')::date AS work_date,
       public.lead_location(l.campaign_name, l.raw_payload, l.id) AS location,
       NULLIF(btrim(l.ad_name), '') AS ad_name,
       sum(COALESCE(c.duration, 0))::bigint AS talk_secs,
       count(DISTINCT c.lead_id)::bigint AS leads
FROM public.call_records c
JOIN public.meta_leads l ON l.id = c.lead_id
WHERE c.called_at IS NOT NULL AND NOT c.is_attendance
  AND NOT public.is_test_lead(c.lead_id)
GROUP BY 1, 2, 3, 4;
ALTER VIEW public.rep_day_key_calls SET (security_invoker = true);

-- Service-only actions. The server checks who is asking before calling these.
CREATE FUNCTION public.attendance_record_hair_call(p_id uuid,p_result text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r appointment_reminders;
BEGIN
  IF p_result NOT IN ('confirmed','no_answer','voicemail') OR p_result IS NULL THEN RAISE EXCEPTION 'Invalid call result'; END IF;
  PERFORM 1 FROM clinic_appointments WHERE id=p_id AND outcome IS NULL AND disqualified_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This appointment is no longer active. Refresh.'; END IF;
  SELECT * INTO r FROM appointment_reminders WHERE appointment_id=p_id FOR UPDATE;
  IF NOT FOUND OR r.status<>'confirmed' THEN RAISE EXCEPTION 'This appointment is no longer active. Refresh.'; END IF;
  -- A YES that landed while we were ringing stands.
  IF r.confirmation_state='confirmed' AND p_result<>'confirmed' THEN RETURN; END IF;
  UPDATE appointment_reminders SET confirmation_state=CASE WHEN p_result='confirmed' THEN 'confirmed' ELSE 'needs_call' END,
    confirmation_confirmed_at=CASE WHEN p_result='confirmed' THEN now() ELSE confirmation_confirmed_at END,
    confirmation_method=CASE WHEN p_result='confirmed' THEN 'phone' ELSE confirmation_method END,
    confirmation_reason=CASE WHEN p_result='confirmed' THEN null ELSE coalesce(confirmation_reason,'no_reply') END,
    confirmation_call_result=p_result,confirmation_last_call_at=now(),updated_at=now() WHERE id=r.id;
END $$;

CREATE FUNCTION public.attendance_cancel_hair(p_id uuid,p_date date,p_time text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a clinic_appointments;
BEGIN
  SELECT * INTO a FROM clinic_appointments WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This appointment is already cancelled'; END IF;
  IF a.outcome IS NOT NULL OR a.disqualified_at IS NOT NULL THEN RAISE EXCEPTION 'Only an upcoming appointment can be cancelled'; END IF;
  IF a.appointment_date<>p_date OR a.appointment_time::time<>p_time::time THEN RAISE EXCEPTION 'This appointment changed. Refresh first.'; END IF;
  UPDATE appointment_reminders SET status='cancelled',updated_at=now() WHERE appointment_id=p_id;
  DELETE FROM clinic_appointments WHERE id=p_id;
  UPDATE meta_leads SET booking_date=null,booking_time=null,status='cancelled',updated_at=now() WHERE id=a.lead_id;
END $$;

-- Rebook a Hair no-show in one step: the missed visit stays on the record, the
-- original rep and booking date stay on the row (so no second bonus).
CREATE FUNCTION public.attendance_rebook_hair(
  p_id uuid,p_request uuid,p_actor uuid,p_version text,p_date date,p_time text,p_reason text,p_sms text,p_phone text,
  p_email_subject text,p_email_body text,p_expected_email text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a clinic_appointments; done uuid; who text;
BEGIN
  IF EXISTS(SELECT 1 FROM appointment_reschedules WHERE id=p_request AND appointment_id=p_id) THEN RETURN p_request; END IF;
  SELECT * INTO a FROM clinic_appointments WHERE id=p_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(a.clinic_id::text,0));
  SELECT * INTO a FROM clinic_appointments WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR a.outcome IS DISTINCT FROM 'noshow' OR a.disqualified_at IS NOT NULL THEN RAISE EXCEPTION 'Only a missed appointment can be rebooked here. Refresh.'; END IF;
  IF a.refund_processed_at IS NOT NULL THEN RAISE EXCEPTION 'This deposit was refunded. Ask an administrator to rebook.'; END IF;
  IF md5(booking_schedule_snapshot(p_id)::text) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Appointment or availability changed. Refresh and review the new details.'; END IF;
  SELECT name INTO who FROM sales_reps WHERE id=p_actor;
  INSERT INTO attendance_events(business,appointment_id,lead_id,place_id,person_name,phone,appointment_date,appointment_time,said,kind,detail,actor_id,actor_name)
    VALUES('hair',a.id,a.lead_id,a.clinic_id,a.patient_name,a.patient_phone,a.appointment_date,a.appointment_time::text,attendance_hair_said(a.id),'rebooked',p_date||' '||p_time,p_actor,who);
  UPDATE clinic_appointments SET outcome=null,chase_status=CASE WHEN chase_status IS NULL THEN null ELSE 'rebooked' END WHERE id=p_id;
  UPDATE appointment_reminders SET status='confirmed',updated_at=now() WHERE appointment_id=p_id;
  done:=commit_booking_reschedule_email(p_id,p_request,p_actor,md5(booking_schedule_snapshot(p_id)::text),p_date,p_time,p_reason,p_sms,p_phone,p_email_subject,p_email_body,p_expected_email);
  UPDATE meta_leads SET status='booked_deposit_paid',updated_at=now() WHERE id=a.lead_id AND status IS DISTINCT FROM 'booked_deposit_paid';
  RETURN done;
END $$;

-- Rebook a Legal no-show. Same rules as legal_rebook_client_after_no_show, but
-- the original rep keeps the booking and the row is marked so it earns no bonus.
ALTER TABLE public.legal_firm_appointments ADD COLUMN IF NOT EXISTS rebooked_by_attendance boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.attendance_rebook_legal(p_previous uuid,p_actor uuid,p_actor_name text,p_date date,p_time text,p_reminders jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a legal_firm_appointments; l legal_client_leads; new_id uuid; t time; label text;
BEGIN
  SELECT * INTO a FROM legal_firm_appointments WHERE id=p_previous;
  IF NOT FOUND OR a.firm_id IS NULL THEN RAISE EXCEPTION 'Previous appointment not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(a.firm_id::text,0));
  SELECT * INTO l FROM legal_client_leads WHERE id=a.lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client not found'; END IF;
  SELECT * INTO a FROM legal_firm_appointments WHERE id=p_previous FOR UPDATE;
  t:=p_time::time; label:=lower(to_char(t,'FMHH12:MIam'));
  IF EXISTS(SELECT 1 FROM legal_firm_appointments WHERE rebooked_from=a.id) THEN RAISE EXCEPTION 'This client has already been rebooked. Refresh to see their appointment.'; END IF;
  IF a.status='cancelled' OR a.disqualified_at IS NOT NULL OR NOT (a.outcome IS NOT DISTINCT FROM 'noshow' OR (a.status='no_show' AND a.outcome IS NULL)) THEN
    RAISE EXCEPTION 'Only a missed appointment can be rebooked here. Refresh the client.'; END IF;
  IF EXISTS(SELECT 1 FROM legal_firm_appointments x WHERE x.lead_id=a.lead_id AND x.id<>a.id AND (x.created_at>a.created_at OR (x.status='booked' AND x.outcome IS NULL AND x.disqualified_at IS NULL))) THEN
    RAISE EXCEPTION 'This client has another appointment. Refresh before booking.'; END IF;
  IF (p_date+t) <= (now() AT TIME ZONE 'Australia/Sydney') THEN RAISE EXCEPTION 'Choose a future appointment time'; END IF;
  IF l.deposit_paid_at IS NULL THEN RAISE EXCEPTION 'The client payment needs to be checked before booking'; END IF;
  IF a.refund_status IN ('refunded','pending','processing','manual','failed') THEN RAISE EXCEPTION 'The previous payment has a refund recorded. Ask an administrator to rebook.'; END IF;
  IF nullif(trim(l.ex_partner_full_name),'') IS NULL THEN RAISE EXCEPTION 'The other side''s full name is missing. Ask the sales rep to add it first.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM legal_firms WHERE id=a.firm_id AND is_active) THEN RAISE EXCEPTION 'This firm is no longer active'; END IF;
  INSERT INTO legal_firm_appointments(lead_id,booking_rep_id,firm_id,lawyer_id,appointment_date,appointment_time,consult_mode,status,conflict_status,
    client_name,client_phone,client_email,ex_partner_name,intel_notes,rebooked_from,location_id,rebooked_by_attendance)
  VALUES(l.id,a.booking_rep_id,a.firm_id,a.lawyer_id,p_date,label,a.consult_mode,'booked','pending',
    coalesce(nullif(trim(concat_ws(' ',l.first_name,l.last_name)),''),a.client_name),l.phone,l.email,l.ex_partner_full_name,a.intel_notes,a.id,a.location_id,true) RETURNING id INTO new_id;
  UPDATE legal_client_leads SET booking_date=p_date,booking_time=label WHERE id=l.id;
  UPDATE legal_firm_appointments SET chase_status='rebooked',chase_result_at=now() WHERE id=a.id;
  INSERT INTO legal_firm_appointment_notes(appointment_id,firm_id,author_type,author_name,body) VALUES
    (a.id,a.firm_id,'admin',p_actor_name,format('Client rebooked for %s at %s. Original no-show retained.',p_date,label)),
    (new_id,a.firm_id,'admin',p_actor_name,format('Rebooked after missed appointment on %s at %s.',a.appointment_date,a.appointment_time));
  INSERT INTO legal_appointment_reminders(appointment_id,send_at,kind)
    SELECT new_id,(r->>'send_at')::timestamptz,r->>'kind' FROM jsonb_array_elements(p_reminders) r;
  INSERT INTO attendance_events(business,appointment_id,lead_id,place_id,person_name,phone,appointment_date,appointment_time,kind,detail,actor_id,actor_name)
    VALUES('legal',a.id,a.lead_id,a.firm_id,a.client_name,a.client_phone,a.appointment_date,a.appointment_time,'rebooked',p_date||' '||label,p_actor,p_actor_name);
  RETURN new_id;
END $$;

REVOKE ALL ON FUNCTION public.attendance_record_hair_call(uuid,text),public.attendance_cancel_hair(uuid,date,text),
  public.attendance_rebook_hair(uuid,uuid,uuid,text,date,text,text,text,text,text,text,text),
  public.attendance_rebook_legal(uuid,uuid,text,date,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_record_hair_call(uuid,text),public.attendance_cancel_hair(uuid,date,text),
  public.attendance_rebook_hair(uuid,uuid,uuid,text,date,text,text,text,text,text,text,text),
  public.attendance_rebook_legal(uuid,uuid,text,date,text,jsonb) TO service_role;

-- A visit won back by the attendance person is not a new sale: no second bonus.
CREATE OR REPLACE FUNCTION public.legal_portal_leaderboard_source(p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT (
    public.legal_is_admin_user()
    OR EXISTS (
      SELECT 1 FROM public.legal_sales_reps r
      WHERE r.user_id = auth.uid() AND r.is_active AND r.role IN ('admin', 'rep')
    )
  ) THEN
    RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > interval '400 days' THEN
    RAISE EXCEPTION 'Invalid range' USING ERRCODE = '22023';
  END IF;

  WITH calls AS (
    SELECT c.id, c.rep_id, c.lead_id, c.direction, c.call_status, c.duration_seconds, c.created_at
    FROM public.legal_call_records c
    WHERE c.created_at >= p_from AND c.created_at <= p_to
      AND coalesce(c.direction, 'outbound') <> 'inbound'
  ),
  appts AS (
    SELECT a.id, a.lead_id, a.status, a.created_at
    FROM public.legal_firm_appointments a
    WHERE a.status <> 'cancelled' AND NOT a.rebooked_by_attendance AND a.created_at >= p_from AND a.created_at <= p_to
  ),
  deposits AS (
    SELECT l.id, l.rep_id, l.deposit_paid_at
    FROM public.legal_client_leads l
    WHERE l.deposit_paid_at >= p_from AND l.deposit_paid_at <= p_to
  ),
  lead_ids AS (
    SELECT lead_id AS id FROM calls WHERE lead_id IS NOT NULL
    UNION SELECT lead_id FROM appts WHERE lead_id IS NOT NULL
    UNION SELECT id FROM deposits
  )
  SELECT jsonb_build_object(
    'reps', (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) FROM (
      SELECT id, name, email, role, is_active, created_at FROM public.legal_sales_reps WHERE is_active
    ) r),
    'calls', (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.created_at), '[]'::jsonb) FROM calls c),
    'appts', (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM appts a),
    'deposits', (SELECT coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) FROM deposits d),
    'leads', (SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) FROM (
      SELECT cl.id, cl.rep_id, cl.first_name, cl.last_name
      FROM public.legal_client_leads cl JOIN lead_ids i ON i.id = cl.id
    ) l)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.legal_portal_leaderboard_source(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.legal_portal_leaderboard_source(timestamptz, timestamptz) TO authenticated;
