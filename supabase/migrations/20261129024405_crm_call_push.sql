CREATE EXTENSION IF NOT EXISTS pg_net;

-- Delivery is opt-in per browser and is independent of the voice connection.
CREATE TABLE IF NOT EXISTS public.crm_call_push_keys (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  private_jwk jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS public.crm_call_push_devices (
  endpoint text PRIMARY KEY CHECK (length(endpoint) <= 4096),
  user_id uuid NOT NULL,
  session_id uuid NOT NULL,
  p256dh text NOT NULL,
  auth_key text NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_call_push_devices_owner ON public.crm_call_push_devices(user_id);
CREATE TABLE IF NOT EXISTS public.crm_call_push_jobs (
  token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_sid text NOT NULL,
  business text NOT NULL CHECK (business IN ('hair','legal')),
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  UNIQUE (business, call_sid, user_id)
);
CREATE INDEX IF NOT EXISTS crm_call_push_jobs_age ON public.crm_call_push_jobs(created_at);
ALTER TABLE public.crm_call_push_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_call_push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_call_push_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_call_push_keys, public.crm_call_push_devices, public.crm_call_push_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.crm_call_push_keys, public.crm_call_push_devices, public.crm_call_push_jobs TO service_role;

CREATE OR REPLACE FUNCTION public.queue_crm_call_push(p_business text,p_sid text,p_users uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE job uuid;
BEGIN
  IF p_sid IS NULL OR p_sid !~ '^CA[0-9A-Fa-f]{32}$' OR coalesce(cardinality(p_users),0)=0 THEN RETURN; END IF;
  DELETE FROM crm_call_push_jobs WHERE created_at < now() - interval '2 days';
  FOR job IN
    INSERT INTO crm_call_push_jobs(business,call_sid,user_id)
    SELECT DISTINCT p_business,p_sid,d.user_id FROM crm_call_push_devices d
    JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
    WHERE d.user_id=ANY(p_users) AND (s.not_after IS NULL OR s.not_after>now())
    ON CONFLICT(business,call_sid,user_id) DO NOTHING RETURNING token
  LOOP
    PERFORM net.http_post(url:='https://hairtransplantgroup.lovable.app/api/crm-call-push',
      body:=jsonb_build_object('token',job),timeout_milliseconds:=10000);
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  -- An unavailable notification service must never change who gets the actual call.
  RAISE WARNING 'Could not queue CRM call push (%)',SQLSTATE;
END $$;
REVOKE ALL ON FUNCTION public.queue_crm_call_push(text,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_crm_call_push(text,text,uuid[]) TO service_role;

-- Keep the original resolver as the single source of truth for voice recipients.
DO $install$
BEGIN
  IF to_regprocedure('public.resolve_inbound_voice_targets(text,text,text)') IS NULL THEN
    ALTER FUNCTION public.resolve_inbound_voice(text,text,text) RENAME TO resolve_inbound_voice_targets;
  END IF;
END $install$;
CREATE OR REPLACE FUNCTION public.resolve_inbound_voice(p_phone text,p_call_sid text,p_to text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE targets jsonb; recipients uuid[];
BEGIN
  targets:=public.resolve_inbound_voice_targets(p_phone,p_call_sid,p_to);
  BEGIN
    IF EXISTS(SELECT 1 FROM call_records WHERE twilio_call_sid=p_call_sid AND direction='inbound' AND clinic_id IS NOT NULL)
       AND EXISTS(SELECT 1 FROM crm_call_push_devices) THEN
      SELECT array_agg(DISTINCT u.id) INTO recipients FROM jsonb_array_elements_text(targets->'rep_ids') v(rep)
        JOIN sales_reps r ON r.id=v.rep::uuid AND r.is_active
        JOIN LATERAL (SELECT a.id FROM auth.users a WHERE a.id=r.id OR lower(a.email)=lower(r.email)
          ORDER BY (a.id=r.id) DESC,a.id LIMIT 1) u ON true;
      PERFORM public.queue_crm_call_push('hair',p_call_sid,recipients);
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Clinic call push unavailable (%)',SQLSTATE;
  END;
  RETURN targets;
END $$;
REVOKE ALL ON FUNCTION public.resolve_inbound_voice(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_inbound_voice(text,text,text) TO service_role;

-- Exact authorised callback accounts. A subscribed phone can receive an alert
-- with its browser closed. An active, busy receiver keeps its normal quiet state.
CREATE OR REPLACE FUNCTION public.queue_firm_crm_call_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE recipients uuid[];
BEGIN
  SELECT array_agg(s.owner_id) INTO recipients FROM legal_firm_callback_settings s
    JOIN legal_sales_reps r ON r.user_id=s.owner_id AND r.is_active
    WHERE s.enabled AND (r.role='admin' OR (r.can_manage_firm_pipeline AND '/firms'=ANY(r.portal_pages)))
      AND (s.available OR s.session_id IS NULL OR s.session_expires_at IS NULL OR s.session_expires_at<=now());
  PERFORM public.queue_crm_call_push('legal',NEW.twilio_call_sid,recipients);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Firm call push unavailable (%)',SQLSTATE; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.queue_firm_crm_call_push() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER notify_crm_firm_call AFTER INSERT ON public.legal_firm_application_calls
  FOR EACH ROW WHEN (NEW.direction='inbound' AND NEW.application_id IS NOT NULL)
  EXECUTE FUNCTION public.queue_firm_crm_call_push();

CREATE OR REPLACE FUNCTION public.crm_call_push_active_devices(p_owner uuid) RETURNS TABLE(endpoint text,p256dh text,auth_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT d.endpoint,d.p256dh,d.auth_key FROM crm_call_push_devices d
  JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
  WHERE d.user_id=p_owner AND (s.not_after IS NULL OR s.not_after>now());
$$;
REVOKE ALL ON FUNCTION public.crm_call_push_active_devices(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_call_push_active_devices(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.crm_call_push_is_staff(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM auth.users u JOIN sales_reps r ON r.id=u.id OR lower(r.email)=lower(u.email)
    WHERE u.id=p_user AND r.is_active)
    OR EXISTS(SELECT 1 FROM legal_sales_reps WHERE user_id=p_user AND is_active
      AND (role='admin' OR (can_manage_firm_pipeline AND '/firms'=ANY(portal_pages))));
$$;
REVOKE ALL ON FUNCTION public.crm_call_push_is_staff(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_call_push_is_staff(uuid) TO service_role;
