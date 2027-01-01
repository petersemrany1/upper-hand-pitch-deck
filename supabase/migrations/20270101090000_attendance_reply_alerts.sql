-- A separate opt-in from CRM calls. No SMS body, phone or client name is copied.
BEGIN;
CREATE TABLE public.attendance_reply_devices (
  endpoint text PRIMARY KEY CHECK(length(endpoint) <= 4096),
  user_id uuid NOT NULL, session_id uuid NOT NULL,
  p256dh text NOT NULL, auth_key text NOT NULL,
  enabled_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attendance_reply_device_owner ON public.attendance_reply_devices(user_id);
CREATE TABLE public.attendance_reply_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, source text NOT NULL CHECK(source IN ('sms_messages','legal_sms_messages')),
  message_id uuid NOT NULL, booking_keys text[] NOT NULL CHECK(cardinality(booking_keys)>0),
  created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
  UNIQUE(user_id,source,message_id)
);
CREATE INDEX attendance_reply_owner ON public.attendance_reply_alerts(user_id,created_at DESC);
CREATE INDEX attendance_reply_age ON public.attendance_reply_alerts(created_at);
CREATE TABLE public.attendance_reply_push_jobs (
  token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id uuid NOT NULL UNIQUE REFERENCES public.attendance_reply_alerts(id) ON DELETE CASCADE
);
ALTER TABLE public.attendance_reply_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_reply_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_reply_push_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_reply_alerts,public.attendance_reply_devices,public.attendance_reply_push_jobs
  FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.attendance_reply_alerts,public.attendance_reply_devices,public.attendance_reply_push_jobs TO service_role;

-- Same active staff, clinic exclusion and explicit tab check as attendanceActor.
CREATE FUNCTION public.attendance_reply_staff()
RETURNS TABLE(owner_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT u.id FROM auth.users u JOIN public.sales_reps r ON lower(r.email)=lower(u.email)
  WHERE u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())
    AND r.is_active AND r.role IN ('admin','rep')
    AND NOT EXISTS (SELECT FROM public.clinic_portal_users c WHERE c.id=u.id)
  GROUP BY u.id HAVING count(*)=1 AND bool_or(r.role='admin' OR 'attendance_manager'=ANY(r.allowed_tabs))
$$;
REVOKE ALL ON FUNCTION public.attendance_reply_staff() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_reply_staff() TO service_role;

CREATE FUNCTION public.can_read_attendance_replies()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.attendance_reply_staff() WHERE owner_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION public.can_read_attendance_replies() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_read_attendance_replies() TO authenticated;
CREATE POLICY attendance_reply_owner ON public.attendance_reply_alerts FOR SELECT TO authenticated
  USING (user_id=(SELECT auth.uid()) AND (SELECT public.can_read_attendance_replies()));
GRANT SELECT ON public.attendance_reply_alerts TO authenticated;
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_reply_alerts;

CREATE FUNCTION public.attendance_reply_unassign() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND lower(NEW.email)=lower(OLD.email) AND NEW.is_active AND
     (NEW.role='admin' OR (NEW.role='rep' AND 'attendance_manager'=ANY(NEW.allowed_tabs))) THEN RETURN NULL; END IF;
  DELETE FROM public.attendance_reply_devices d USING auth.users u
    WHERE d.user_id=u.id AND lower(u.email)=lower(OLD.email);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.attendance_reply_unassign() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER attendance_reply_unassign AFTER DELETE OR UPDATE OF is_active,role,email,allowed_tabs ON public.sales_reps
  FOR EACH ROW EXECUTE FUNCTION public.attendance_reply_unassign();

-- Personal attendance numbers receive texts for either business. A shared number
-- gets one notice with choices, never an arbitrary first match.
CREATE FUNCTION public.attendance_reply_received() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Australia/Sydney')::date;
  legal boolean := TG_TABLE_NAME='legal_sms_messages';
  mobile text := right(regexp_replace(coalesce(NEW.from_number,''),'[^0-9]','','g'),9);
  matches text[]; alert record; job uuid;
BEGIN
  IF NEW.direction IS DISTINCT FROM 'inbound' OR NEW.created_at<now()-interval '15 minutes'
     OR (legal AND NEW.lead_id IS NULL) OR (NOT legal AND mobile !~ '^4[0-9]{8}$') THEN RETURN NULL; END IF;
  WITH candidates AS (
    SELECT 'hair:'||h.id AS k, h.appointment_date AS day, h.outcome='noshow' AS missed
    FROM public.clinic_appointments h
    WHERE NOT legal AND h.appointment_date BETWEEN today-28 AND today+14
      AND h.disqualified_at IS NULL AND coalesce(h.outcome,'') IN ('','noshow')
      AND coalesce(h.patient_name,'') !~* 'test|demo'
      AND (h.outcome IS DISTINCT FROM 'noshow' OR h.refund_processed_at IS NULL)
      AND coalesce(h.booked_at,h.created_at)<=NEW.created_at
      AND right(regexp_replace(h.patient_phone,'[^0-9]','','g'),9)=mobile
    UNION ALL
    SELECT 'legal:'||a.id, a.appointment_date, a.outcome='noshow' OR a.status IN ('cancelled','no_show')
    FROM public.legal_firm_appointments a
    WHERE a.appointment_date BETWEEN today-28 AND today+14 AND a.disqualified_at IS NULL
      AND coalesce(a.outcome,'') IN ('','noshow') AND a.created_at<=NEW.created_at
      AND a.firm_id<>'7102a000-7729-4141-965c-8ba2d946d3e5'
      AND coalesce(a.client_name,'') !~* '\m(test|demo)\M'
      AND (a.outcome IS DISTINCT FROM 'noshow' OR a.refund_processed_at IS NULL)
      AND (a.status IS DISTINCT FROM 'cancelled' OR a.updated_at>now()-interval '14 days')
      AND ((legal AND a.lead_id=NEW.lead_id) OR
           (NOT legal AND right(regexp_replace(a.client_phone,'[^0-9]','','g'),9)=mobile))
    UNION ALL
    SELECT 'hair:'||e.appointment_id, e.appointment_date, true
    FROM public.attendance_events e
    WHERE NOT legal AND e.business='hair' AND e.kind='cancelled' AND e.created_at>now()-interval '14 days'
      AND e.appointment_date BETWEEN today-30 AND today+14 AND e.person_name !~* 'test|demo'
      AND right(regexp_replace(e.phone,'[^0-9]','','g'),9)=mobile
      AND NOT EXISTS (SELECT FROM public.clinic_appointments h WHERE h.lead_id=e.lead_id)
  )
  SELECT array_agg(DISTINCT k ORDER BY k) INTO matches FROM candidates WHERE day>=today OR missed;
  IF matches IS NULL THEN RETURN NULL; END IF;
  DELETE FROM public.attendance_reply_alerts WHERE created_at<now()-interval '30 days';
  FOR alert IN
    INSERT INTO public.attendance_reply_alerts(user_id,source,message_id,booking_keys)
    SELECT owner_id,TG_TABLE_NAME,NEW.id,matches FROM public.attendance_reply_staff()
    ON CONFLICT DO NOTHING RETURNING id,user_id
  LOOP
    IF EXISTS(SELECT FROM public.attendance_reply_devices WHERE user_id=alert.user_id) THEN
      BEGIN
        INSERT INTO public.attendance_reply_push_jobs(alert_id) VALUES(alert.id) RETURNING token INTO job;
        PERFORM net.http_post(url:='https://hairtransplantgroup.lovable.app/api/attendance-reply-push',
          body:=jsonb_build_object('token',job),timeout_milliseconds:=15000);
      EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Attendance push unavailable (%)',SQLSTATE;
      END;
    END IF;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Receipt, confirmation and opt-out must succeed independently of notifications.
  RAISE WARNING 'Attendance reply alert unavailable (%)',SQLSTATE;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.attendance_reply_received() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER attendance_hair_inbound AFTER INSERT ON public.sms_messages
  FOR EACH ROW WHEN (NEW.direction='inbound') EXECUTE FUNCTION public.attendance_reply_received();
CREATE TRIGGER attendance_legal_inbound AFTER INSERT ON public.legal_sms_messages
  FOR EACH ROW WHEN (NEW.direction='inbound') EXECUTE FUNCTION public.attendance_reply_received();

-- Atomic one-time claim. Recheck current assignment, sign-in and device at dispatch.
CREATE FUNCTION public.claim_attendance_reply_push(p_token uuid)
RETURNS TABLE(alert_id uuid,owner_id uuid,endpoint text,p256dh text,auth_key text,session_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  WITH claimed AS (
    DELETE FROM public.attendance_reply_push_jobs j WHERE j.token=p_token RETURNING j.alert_id
  )
  SELECT a.id,d.user_id,d.endpoint,d.p256dh,d.auth_key,d.session_id
    FROM claimed c JOIN public.attendance_reply_alerts a ON a.id=c.alert_id
    JOIN public.attendance_reply_staff() staff ON staff.owner_id=a.user_id
    JOIN public.attendance_reply_devices d ON d.user_id=a.user_id AND d.enabled_at<=a.created_at
    JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=a.user_id
    WHERE a.read_at IS NULL AND a.created_at>now()-interval '5 minutes'
      AND (s.not_after IS NULL OR s.not_after>now());
$$;
REVOKE ALL ON FUNCTION public.claim_attendance_reply_push(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_attendance_reply_push(uuid) TO service_role;

-- CRM conversations belong to clinics and firms, never to the appointment feed.
-- Existing devices remain calls-only until their owner opts in to replies.
ALTER TABLE public.crm_call_push_devices ADD COLUMN reply_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.crm_call_push_jobs
  ADD COLUMN alert_kind text NOT NULL DEFAULT 'call' CHECK(alert_kind IN ('call','reply','test')),
  ADD COLUMN conversation_id uuid,
  ADD COLUMN push_result text;

CREATE FUNCTION public.crm_alert_destinations(p_kind text,p_business text,p_owner uuid DEFAULT NULL)
RETURNS TABLE(owner_id uuid,endpoint text,p256dh text,auth_key text,session_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT d.user_id,d.endpoint,d.p256dh,d.auth_key,d.session_id
  FROM public.crm_call_push_devices d JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
  JOIN auth.users u ON u.id=d.user_id
  WHERE (p_owner IS NULL OR d.user_id=p_owner) AND (s.not_after IS NULL OR s.not_after>now())
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())
    AND public.crm_call_push_is_staff(d.user_id)
    AND (p_kind IN ('call','test') OR (p_kind='reply' AND d.reply_enabled AND (
      (p_business='hair' AND EXISTS (SELECT FROM public.sales_reps r WHERE lower(r.email)=lower(u.email)
        AND r.is_active AND r.role='admin'))
      OR (p_business='legal' AND EXISTS (SELECT FROM public.legal_sales_reps r
        JOIN public.legal_firm_callback_settings f ON f.owner_id=r.user_id AND f.enabled
        WHERE r.user_id=d.user_id AND r.is_active AND (r.role='admin' OR (r.can_manage_firm_pipeline AND '/firms'=ANY(r.portal_pages)))))
    )));
$$;
REVOKE ALL ON FUNCTION public.crm_alert_destinations(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_alert_destinations(text,text,uuid) TO service_role;

CREATE FUNCTION public.crm_notify_inbound_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE biz text; conversation uuid; job uuid;
BEGIN
  IF NEW.direction IS DISTINCT FROM 'inbound' OR NEW.created_at<now()-interval '15 minutes' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='legal_firm_application_messages' THEN
    biz:='legal'; conversation:=NEW.application_id;
  ELSE
    biz:='hair';
    IF NEW.lead_id IS NOT NULL THEN RETURN NULL; END IF;
    SELECT t.id INTO conversation FROM public.sms_threads t WHERE t.id=NEW.thread_id
      AND (t.clinic_id IS NOT NULL OR EXISTS (SELECT FROM public.clinics c
        WHERE public.sales_journey_phone(c.phone)=public.sales_journey_phone(NEW.from_number)
          AND length(public.sales_journey_phone(NEW.from_number))>=9));
  END IF;
  IF conversation IS NULL THEN RETURN NULL; END IF;
  FOR job IN
    INSERT INTO public.crm_call_push_jobs(call_sid,business,user_id,alert_kind,conversation_id)
    SELECT DISTINCT 'SM'||replace(NEW.id::text,'-',''),biz,d.owner_id,'reply',conversation
      FROM public.crm_alert_destinations('reply',biz) d
    ON CONFLICT DO NOTHING RETURNING token
  LOOP
    PERFORM net.http_post(url:='https://hairtransplantgroup.lovable.app/api/crm-call-push',
      body:=jsonb_build_object('token',job),timeout_milliseconds:=15000);
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'CRM reply alert unavailable (%)',SQLSTATE; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.crm_notify_inbound_reply() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER crm_clinic_sms_alert AFTER INSERT ON public.sms_messages FOR EACH ROW
  WHEN(NEW.direction='inbound') EXECUTE FUNCTION public.crm_notify_inbound_reply();
CREATE TRIGGER crm_firm_sms_alert AFTER INSERT ON public.legal_firm_application_messages FOR EACH ROW
  WHEN(NEW.direction='inbound') EXECUTE FUNCTION public.crm_notify_inbound_reply();
COMMIT;
