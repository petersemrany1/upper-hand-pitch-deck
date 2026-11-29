-- Automatic lead texts (Hair). Ships switched OFF (enabled = false).
--
--   intro     "expect our call" — queued by a trigger when a lead arrives
--   nudge     "a consultant is free right now" — queued by the worker after
--             N unanswered calls, sent only while a rep is free
--   reply_ack "thanks, we'll call you" — queued when a lead replies to an
--             automatic text and no rep is free
--
-- Every text is sent from the pool number that will call the lead: the
-- worker reserves it with reserve_lead_text_number(), which writes the same
-- sticky voice_destination_routes row claim_outbound_call() reads first.
-- The worker (/api/public/cron/lead-auto-texts) re-checks every rule at
-- send time; see src/lib/lead-auto-texts.ts.
--
-- `business` keys settings, queue, replies and opt-outs so Legal can get its
-- own wording later. Only 'hair' is seeded and wired; lead_id refers to
-- meta_leads for 'hair' (no FK so a Legal lead table can share the queue).

CREATE TABLE public.lead_auto_text_settings (
  business text PRIMARY KEY CHECK (business IN ('hair','legal')),
  enabled boolean NOT NULL DEFAULT false,
  intro_enabled boolean NOT NULL DEFAULT true,
  nudge_enabled boolean NOT NULL DEFAULT true,
  nudge_after_missed integer NOT NULL DEFAULT 4 CHECK (nudge_after_missed BETWEEN 1 AND 20),
  intro_body text NOT NULL CHECK (length(btrim(intro_body)) BETWEEN 1 AND 480),
  nudge_body text NOT NULL CHECK (length(btrim(nudge_body)) BETWEEN 1 AND 480),
  no_rep_reply_body text NOT NULL CHECK (length(btrim(no_rep_reply_body)) BETWEEN 1 AND 480),
  vcard_enabled boolean NOT NULL DEFAULT false,
  send_from_hour smallint NOT NULL DEFAULT 8 CHECK (send_from_hour BETWEEN 0 AND 23),
  send_until_hour smallint NOT NULL DEFAULT 20 CHECK (send_until_hour BETWEEN 1 AND 24),
  timezone text NOT NULL DEFAULT 'Australia/Sydney',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CHECK (send_until_hour > send_from_hour)
);

INSERT INTO public.lead_auto_text_settings(business,enabled,intro_body,nudge_body,no_rep_reply_body) VALUES (
  'hair', false,
  'Hi {first_name}, it''s Hair Transplant Group. Thanks for your enquiry! A consultant will call you shortly from this number - save it so you know it''s us.',
  'Hey {first_name}, it''s Hair Transplant Group. A consultant is free right now - want them to give you a quick call? Not keen? Just reply NO.',
  'Thanks {first_name}! A consultant will call you as soon as one''s free.'
) ON CONFLICT (business) DO NOTHING;

CREATE FUNCTION public.lead_auto_text_settings_touch() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := coalesce(auth.uid(), NEW.updated_by);
  NEW.business := OLD.business;
  RETURN NEW;
END $$;
CREATE TRIGGER lead_auto_text_settings_touch BEFORE UPDATE ON public.lead_auto_text_settings
FOR EACH ROW EXECUTE FUNCTION public.lead_auto_text_settings_touch();

ALTER TABLE public.lead_auto_text_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_auto_text_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.lead_auto_text_settings TO authenticated;
GRANT ALL ON public.lead_auto_text_settings TO service_role;
CREATE POLICY lead_auto_text_settings_admin_read ON public.lead_auto_text_settings FOR SELECT TO authenticated
  USING (coalesce(public.is_admin_user() OR public.has_sales_role(ARRAY['admin']), false));
CREATE POLICY lead_auto_text_settings_admin_write ON public.lead_auto_text_settings FOR UPDATE TO authenticated
  USING (coalesce(public.is_admin_user() OR public.has_sales_role(ARRAY['admin']), false))
  WITH CHECK (coalesce(public.is_admin_user() OR public.has_sales_role(ARRAY['admin']), false));

CREATE TABLE public.lead_auto_texts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business text NOT NULL DEFAULT 'hair' REFERENCES public.lead_auto_text_settings(business),
  lead_id uuid NOT NULL,
  -- sales_journey_phone() key, e.g. 61412345678
  phone text NOT NULL CHECK (phone ~ '^[0-9]{8,15}$'),
  kind text NOT NULL CHECK (kind IN ('intro','nudge','reply_ack')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','skipped','failed')),
  due_at timestamptz NOT NULL DEFAULT now(),
  claim_token uuid,
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  wait_reason text,
  from_number text,
  body text,
  with_contact_card boolean NOT NULL DEFAULT false,
  twilio_sid text UNIQUE,
  sms_message_id uuid,
  sent_at timestamptz,
  skip_reason text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business, lead_id, kind)
);
CREATE INDEX lead_auto_texts_due ON public.lead_auto_texts(due_at) WHERE status IN ('pending','sending');
CREATE INDEX lead_auto_texts_phone_sent ON public.lead_auto_texts(phone, sent_at DESC) WHERE status='sent';
CREATE INDEX lead_auto_texts_from_claimed ON public.lead_auto_texts(from_number, claimed_at) WHERE kind='intro';
CREATE INDEX lead_auto_texts_lead ON public.lead_auto_texts(lead_id);

ALTER TABLE public.lead_auto_texts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_auto_texts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lead_auto_texts TO authenticated;
GRANT ALL ON public.lead_auto_texts TO service_role;
CREATE POLICY lead_auto_texts_admin_read ON public.lead_auto_texts FOR SELECT TO authenticated
  USING (coalesce(public.is_admin_user() OR public.has_sales_role(ARRAY['admin']), false));

-- "Never text again": phone-level, so a repeat enquiry stays opted out.
CREATE TABLE public.lead_auto_text_opt_outs (
  business text NOT NULL REFERENCES public.lead_auto_text_settings(business),
  phone text NOT NULL,
  lead_id uuid,
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business, phone)
);
ALTER TABLE public.lead_auto_text_opt_outs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_auto_text_opt_outs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lead_auto_text_opt_outs TO authenticated;
GRANT ALL ON public.lead_auto_text_opt_outs TO service_role;
CREATE POLICY lead_auto_text_opt_outs_admin_read ON public.lead_auto_text_opt_outs FOR SELECT TO authenticated
  USING (coalesce(public.is_admin_user() OR public.has_sales_role(ARRAY['admin']), false));

-- One receipt per inbound message: Twilio retries never double-process.
CREATE TABLE public.lead_auto_text_replies (
  provider_id text PRIMARY KEY,
  business text NOT NULL REFERENCES public.lead_auto_text_settings(business),
  lead_id uuid NOT NULL,
  auto_text_id uuid NOT NULL REFERENCES public.lead_auto_texts(id) ON DELETE CASCADE,
  opted_out boolean NOT NULL,
  body text,
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lead_auto_text_replies_received ON public.lead_auto_text_replies(received_at);
ALTER TABLE public.lead_auto_text_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_auto_text_replies FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lead_auto_text_replies TO authenticated;
GRANT ALL ON public.lead_auto_text_replies TO service_role;
CREATE POLICY lead_auto_text_replies_admin_read ON public.lead_auto_text_replies FOR SELECT TO authenticated
  USING (coalesce(public.is_admin_user() OR public.has_sales_role(ARRAY['admin']), false));

-- "Replied to text — call now": the dialler puts the lead at the very top
-- while this is later than their last dial (src/components/sales-call/queue.ts).
ALTER TABLE public.meta_leads ADD COLUMN auto_text_replied_at timestamptz;
CREATE INDEX meta_leads_auto_text_replied ON public.meta_leads(auto_text_replied_at) WHERE auto_text_replied_at IS NOT NULL;

-- Inbox marker for automated outbound texts.
ALTER TABLE public.sms_messages ADD COLUMN auto_text_kind text
  CHECK (auto_text_kind IS NULL OR auto_text_kind IN ('intro','nudge','reply_ack'));

-- ───────────────────────── Helpers ─────────────────────────

-- p_at if it falls inside the sending window, else the next opening (DST-safe:
-- the opening is a local wall-clock time converted back through the zone).
CREATE FUNCTION public.lead_auto_text_next_send(p_at timestamptz,p_from integer,p_until integer,p_tz text)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=public AS $$
  SELECT CASE
    WHEN extract(hour FROM local) >= p_from AND extract(hour FROM local) < p_until THEN p_at
    WHEN extract(hour FROM local) < p_from THEN (date_trunc('day',local) + make_interval(hours => p_from)) AT TIME ZONE p_tz
    ELSE (date_trunc('day',local) + interval '1 day' + make_interval(hours => p_from)) AT TIME ZONE p_tz
  END FROM (SELECT p_at AT TIME ZONE p_tz AS local) x
$$;

-- A rep is "free" when their Sales Call session is open, its heartbeat
-- (every 60s from SalesCallPortal) is fresh, and they have no live call.
-- Breaks are only tracked in the browser, so a rep on a break counts as free.
CREATE FUNCTION public.lead_auto_text_rep_free() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.rep_sessions s JOIN public.sales_reps r ON r.id=s.rep_id AND r.is_active
    WHERE s.ended_at IS NULL AND s.last_seen_at >= now()-interval '3 minutes'
      AND NOT EXISTS (SELECT 1 FROM public.call_records c WHERE c.rep_id=s.rep_id
        AND c.status IN ('initiated','queued','ringing','in-progress','answered')
        AND c.called_at >= now()-interval '2 hours')
  )
$$;

-- Same do-not-call rule as claim_outbound_call().
CREATE FUNCTION public.lead_auto_text_do_not_contact(p_phone_key text,p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM public.lead_blacklist WHERE public.sales_journey_phone(phone)=p_phone_key)
    OR (p_email IS NOT NULL AND EXISTS(SELECT 1 FROM public.lead_blacklist WHERE lower(email)=lower(p_email)))
    OR EXISTS(SELECT 1 FROM public.meta_leads l WHERE public.sales_journey_phone(l.phone)=p_phone_key AND
       (l.status IN('blacklisted','do_not_call','do_not_contact','wrong_number')
        OR EXISTS(SELECT 1 FROM public.lead_blacklist b WHERE lower(b.email)=lower(l.email))))
$$;

-- ───────────────────────── Intro queue (trigger) ─────────────────────────

-- Never blocks or fails the lead insert. Only queues while switched on, so
-- turning the feature on later never sends a backlog of old enquiries.
CREATE FUNCTION public.queue_lead_intro_text() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.lead_auto_text_settings; k text;
BEGIN
  BEGIN
    SELECT * INTO s FROM public.lead_auto_text_settings WHERE business='hair';
    IF NOT FOUND OR NOT s.enabled OR NOT s.intro_enabled THEN RETURN NEW; END IF;
    k := public.sales_journey_phone(NEW.phone);
    IF k IS NULL OR k !~ '^614[0-9]{8}$' THEN RETURN NEW; END IF;
    INSERT INTO public.lead_auto_texts(business,lead_id,phone,kind,due_at)
    VALUES ('hair',NEW.id,k,'intro',public.lead_auto_text_next_send(now(),s.send_from_hour,s.send_until_hour,s.timezone))
    ON CONFLICT (business,lead_id,kind) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'queue_lead_intro_text skipped lead %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER queue_lead_intro_text AFTER INSERT ON public.meta_leads
FOR EACH ROW EXECUTE FUNCTION public.queue_lead_intro_text();

-- ───────────────────────── Nudge candidates ─────────────────────────

-- Leads dialled recently at least p_min times with no nudge yet. The worker
-- counts the unanswered ones precisely (countMissedCalls) before queueing.
CREATE FUNCTION public.lead_auto_text_nudge_candidates(p_business text DEFAULT 'hair',p_limit integer DEFAULT 300)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public SET statement_timeout='8s' AS $$
DECLARE s public.lead_auto_text_settings; out jsonb;
BEGIN
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business=p_business;
  IF NOT FOUND OR NOT s.enabled OR NOT s.nudge_enabled OR p_business<>'hair' THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO out FROM (
    SELECT l.id AS lead_id, public.sales_journey_phone(l.phone) AS phone,
      (SELECT jsonb_agg(jsonb_build_object('direction',c.direction,'status',c.status,'called_at',c.called_at,
          'duration',coalesce(c.duration_seconds,c.duration)) ORDER BY c.called_at)
       FROM public.call_records c WHERE c.lead_id=l.id) AS calls
    FROM (SELECT DISTINCT lead_id FROM public.call_records
          WHERE called_at >= now()-interval '3 days' AND lead_id IS NOT NULL AND direction='outbound'
            AND status IS DISTINCT FROM 'blocked') recent
    JOIN public.meta_leads l ON l.id=recent.lead_id
    WHERE public.sales_journey_phone(l.phone) ~ '^614[0-9]{8}$'
      AND NOT EXISTS (SELECT 1 FROM public.lead_auto_texts t WHERE t.business=p_business AND t.lead_id=l.id AND t.kind='nudge')
      AND (SELECT count(*) FROM public.call_records c WHERE c.lead_id=l.id AND c.direction='outbound'
            AND c.status IS DISTINCT FROM 'blocked') >= s.nudge_after_missed
    LIMIT p_limit
  ) x;
  RETURN out;
END $$;

-- ───────────────────────── Claim / context / finish ─────────────────────────

-- Atomic claim: serialized, at most one row per lead at a time, so two
-- overlapping runs (or a retried request) can never double send.
CREATE FUNCTION public.claim_lead_auto_texts(p_limit integer DEFAULT 20)
RETURNS SETOF public.lead_auto_texts
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET lock_timeout='3s' AS $$
DECLARE token uuid := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('lead-auto-text-claim',0));
  -- Twilio may have accepted a send whose worker died before recording it:
  -- never retry those (a duplicate text is worse than a missing one).
  UPDATE public.lead_auto_texts SET status='failed', updated_at=now(),
    error=coalesce(error,'Interrupted while sending; not retried to avoid a duplicate text')
  WHERE status='sending' AND claimed_at < now()-interval '10 minutes';
  RETURN QUERY
  WITH due AS (
    SELECT id FROM (
      SELECT DISTINCT ON (t.business,t.lead_id) t.id,t.due_at
      FROM public.lead_auto_texts t
      JOIN public.lead_auto_text_settings s ON s.business=t.business AND s.enabled
      WHERE t.status='pending' AND t.due_at<=now()
        AND NOT EXISTS (SELECT 1 FROM public.lead_auto_texts o WHERE o.business=t.business AND o.lead_id=t.lead_id AND o.status='sending')
      ORDER BY t.business,t.lead_id,(t.kind='reply_ack') DESC,t.due_at
    ) per_lead ORDER BY due_at LIMIT greatest(1,least(p_limit,50))
  )
  UPDATE public.lead_auto_texts t SET status='sending',claim_token=token,claimed_at=now(),
    attempts=t.attempts+1,updated_at=now()
  FROM due WHERE t.id=due.id
  RETURNING t.*;
END $$;

-- Everything the send-time rules need, read under the claim.
CREATE FUNCTION public.lead_auto_text_context(p_id uuid,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.lead_auto_texts; l public.meta_leads; s public.lead_auto_text_settings; day_start timestamptz;
BEGIN
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=p_id AND claim_token=p_token AND status='sending';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business=t.business;
  IF t.business='hair' THEN SELECT * INTO l FROM public.meta_leads WHERE id=t.lead_id; END IF;
  day_start := date_trunc('day', now() AT TIME ZONE s.timezone) AT TIME ZONE s.timezone;
  RETURN jsonb_build_object(
    'settings', to_jsonb(s),
    'lead', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id',l.id,'first_name',l.first_name,'last_name',l.last_name,'phone',l.phone,'status',l.status,
      'created_at',l.created_at,'callback_scheduled_at',l.callback_scheduled_at,'booking_date',l.booking_date,
      'lead_class',l.lead_class) END,
    'is_test_lead', CASE WHEN l.id IS NULL THEN false ELSE public.is_test_lead(l.id) END,
    'do_not_contact', public.lead_auto_text_do_not_contact(t.phone,l.email),
    'auto_text_opted_out', EXISTS(SELECT 1 FROM public.lead_auto_text_opt_outs o WHERE o.business=t.business AND o.phone=t.phone),
    'sms_opted_out', EXISTS(SELECT 1 FROM public.patient_sms_opt_outs o WHERE o.phone='+'||t.phone),
    'recent_intro_to_phone', EXISTS(SELECT 1 FROM public.lead_auto_texts o WHERE o.business=t.business AND o.phone=t.phone
      AND o.kind='intro' AND o.id<>t.id AND o.status IN ('sending','sent')
      AND coalesce(o.sent_at,o.claimed_at) >= now()-interval '30 days'),
    'auto_texts_sent_today', (SELECT count(*) FROM public.lead_auto_texts o WHERE o.business=t.business
      AND (o.lead_id=t.lead_id OR o.phone=t.phone) AND o.id<>t.id AND o.kind IN ('intro','nudge')
      AND o.status='sent' AND o.sent_at>=day_start),
    'calls', coalesce((SELECT jsonb_agg(jsonb_build_object('direction',c.direction,'status',c.status,'called_at',c.called_at,
       'duration',coalesce(c.duration_seconds,c.duration)) ORDER BY c.called_at)
      FROM (SELECT * FROM public.call_records c WHERE c.lead_id=t.lead_id
              OR (c.clinic_id IS NULL AND public.sales_journey_phone(c.phone)=t.phone)
            ORDER BY c.called_at DESC LIMIT 300) c),'[]'::jsonb),
    'rep_free', public.lead_auto_text_rep_free()
  );
END $$;

-- Pool numbers that can text: active, not being released, AU mobile, owned.
-- used = dials in the rolling 24h (claim_outbound_call's budget);
-- texted = intros reserved on it in the last 24h (their calls are coming).
CREATE FUNCTION public.lead_auto_text_pool()
RETURNS TABLE(number text,mms boolean,used bigint,texted bigint,lim integer,last_used timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT n.number, n.mms_enabled,
    (SELECT count(*) FROM public.call_records c WHERE c.from_number=n.number AND c.direction='outbound'
       AND c.status IS DISTINCT FROM 'blocked' AND c.called_at>=now()-interval '24 hours'),
    (SELECT count(*) FROM public.lead_auto_texts x WHERE x.from_number=n.number AND x.kind='intro'
      AND x.status IN ('sending','sent') AND x.claimed_at>=now()-interval '24 hours'),
    n.outbound_daily_limit, n.last_used_at
  FROM public.phone_numbers n
  WHERE n.status='active' AND n.released_at IS NULL AND n.release_started_at IS NULL
    AND n.number ~ '^\+614[0-9]{8}$' AND n.twilio_sid IS NOT NULL
$$;

-- The number that will call this lead, chosen exactly like the pool path of
-- claim_outbound_call() (sticky route → last caller ID → least used), limited
-- to numbers that can text. The route is written here, so the next call uses
-- the same number. Texts reserved in the last 24h count toward a number's
-- load so a burst of new leads spreads across the pool.
CREATE FUNCTION public.reserve_lead_text_number(p_id uuid,p_token uuid,p_mms boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout='3500ms' SET lock_timeout='1500ms' AS $$
DECLARE t public.lead_auto_texts; caller text; mms boolean;
BEGIN
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=p_id AND claim_token=p_token AND status='sending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Automatic text claim lost'; END IF;
  -- Same lock order as claim_outbound_call(): contact, then pool.
  PERFORM pg_advisory_xact_lock(hashtextextended('voice-phone:'||t.phone,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('voice-number-pool',0));
  IF t.kind='reply_ack' THEN
    -- Answer from the number they texted, or not at all.
    SELECT number,pool.mms INTO caller,mms FROM public.lead_auto_text_pool() pool WHERE number=t.from_number;
  ELSE
    SELECT r.caller_id,pool.mms INTO caller,mms FROM public.voice_destination_routes r
      JOIN public.lead_auto_text_pool() pool ON pool.number=r.caller_id AND pool.used<pool.lim
      WHERE r.phone=t.phone;
    IF caller IS NULL THEN
      SELECT c.from_number,pool.mms INTO caller,mms FROM public.call_records c
        JOIN public.lead_auto_text_pool() pool ON pool.number=c.from_number AND pool.used<pool.lim
        WHERE public.sales_journey_phone(c.phone)=t.phone AND coalesce(c.direction,'outbound')='outbound'
        ORDER BY c.called_at DESC LIMIT 1;
    END IF;
    IF caller IS NULL THEN
      SELECT number,pool.mms INTO caller,mms FROM public.lead_auto_text_pool() pool
        WHERE pool.used+pool.texted<pool.lim
        ORDER BY (p_mms AND pool.mms) DESC,pool.used+pool.texted,pool.last_used NULLS FIRST,md5(t.phone||number),number LIMIT 1;
    END IF;
    IF caller IS NOT NULL THEN
      INSERT INTO public.voice_destination_routes(phone,caller_id) VALUES(t.phone,caller)
      ON CONFLICT(phone) DO UPDATE SET caller_id=excluded.caller_id,updated_at=now();
    END IF;
  END IF;
  IF caller IS NULL THEN RETURN NULL; END IF;
  UPDATE public.lead_auto_texts SET from_number=caller,updated_at=now() WHERE id=t.id;
  RETURN jsonb_build_object('number',caller,'mms_enabled',coalesce(mms,false));
END $$;

-- Record the outcome under the claim. A sent text lands in the same Inbox
-- conversation as manual texts, marked with auto_text_kind.
CREATE FUNCTION public.finish_lead_auto_text(
  p_id uuid,p_token uuid,p_status text,p_due_at timestamptz DEFAULT NULL,p_reason text DEFAULT NULL,
  p_error text DEFAULT NULL,p_sid text DEFAULT NULL,p_body text DEFAULT NULL,p_contact_card boolean DEFAULT false,
  p_provider_status text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.lead_auto_texts; thread uuid; msg uuid;
BEGIN
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=p_id AND claim_token=p_token AND status='sending' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_status='pending' THEN
    UPDATE public.lead_auto_texts SET status='pending',claim_token=NULL, due_at=coalesce(p_due_at,now()+interval '1 minute'),
      wait_reason=p_reason,updated_at=now() WHERE id=t.id;
  ELSIF p_status='skipped' THEN
    UPDATE public.lead_auto_texts SET status='skipped',skip_reason=p_reason,updated_at=now() WHERE id=t.id;
  ELSIF p_status='failed' THEN
    UPDATE public.lead_auto_texts SET status='failed',error=left(p_error,1000),updated_at=now() WHERE id=t.id;
  ELSIF p_status='sent' THEN
    IF t.from_number IS NULL OR p_sid IS NULL THEN RAISE EXCEPTION 'A sent text needs its number and provider id'; END IF;
    thread := public.ensure_sms_thread('+'||t.phone,t.from_number);
    INSERT INTO public.sms_messages(thread_id,lead_id,direction,body,media_urls,twilio_message_sid,status,from_number,to_number,phone,sent_at,auto_text_kind)
    VALUES(thread,CASE WHEN t.business='hair' THEN t.lead_id END,'outbound',p_body,'[]'::jsonb,p_sid,coalesce(p_provider_status,'queued'),
      t.from_number,'+'||t.phone,'+'||t.phone,now(),t.kind)
    ON CONFLICT DO NOTHING RETURNING id INTO msg;
    UPDATE public.lead_auto_texts SET status='sent',sent_at=now(),twilio_sid=p_sid,body=p_body,
      with_contact_card=coalesce(p_contact_card,false),sms_message_id=msg,wait_reason=NULL,updated_at=now() WHERE id=t.id;
  ELSE RAISE EXCEPTION 'Invalid automatic text status %',p_status;
  END IF;
  RETURN true;
END $$;

-- ───────────────────────── Replies (sms-inbound) ─────────────────────────

-- Runs alongside consume_appointment_confirmation_reply(). Only replies to
-- an automatic text (same contact, to the number that sent it, within 7
-- days) are handled. Opt-outs stop automatic texts forever without touching
-- call status. Any other reply marks the lead "replied — call now" and, if
-- no rep is free, queues one "thanks, we'll call you" answer.
CREATE FUNCTION public.record_lead_auto_text_reply(p_sid text,p_from text,p_to text,p_body text,p_opt_out boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET lock_timeout='1500ms' AS $$
DECLARE k text := public.sales_journey_phone(p_from); here text := public.sales_journey_phone(p_to);
  t public.lead_auto_texts; s public.lead_auto_text_settings; received timestamptz; queued boolean := false;
BEGIN
  IF coalesce(p_sid,'')='' OR k IS NULL OR here IS NULL THEN RETURN jsonb_build_object('matched',false); END IF;
  SELECT m.created_at INTO received FROM public.sms_messages m
    WHERE m.twilio_message_sid=p_sid AND m.direction='inbound' LIMIT 1;
  received := coalesce(received, now());
  SELECT * INTO t FROM public.lead_auto_texts x
    WHERE x.phone=k AND x.status='sent' AND public.sales_journey_phone(x.from_number)=here
      AND x.sent_at<=received AND x.sent_at>=received-interval '7 days'
    ORDER BY x.sent_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('matched',false); END IF;
  INSERT INTO public.lead_auto_text_replies(provider_id,business,lead_id,auto_text_id,opted_out,body,received_at)
    VALUES(p_sid,t.business,t.lead_id,t.id,coalesce(p_opt_out,false),left(p_body,2000),received)
    ON CONFLICT (provider_id) DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('matched',true,'duplicate',true); END IF;

  IF coalesce(p_opt_out,false) THEN
    INSERT INTO public.lead_auto_text_opt_outs(business,phone,lead_id,provider_id,created_at)
      VALUES(t.business,k,t.lead_id,p_sid,received) ON CONFLICT DO NOTHING;
    UPDATE public.lead_auto_texts SET status='skipped',skip_reason='opted_out',updated_at=now()
      WHERE business=t.business AND phone=k AND status='pending';
    RETURN jsonb_build_object('matched',true,'opted_out',true,'lead_id',t.lead_id);
  END IF;

  IF t.business='hair' THEN
    UPDATE public.meta_leads SET auto_text_replied_at=greatest(coalesce(auto_text_replied_at,'-infinity'::timestamptz),received)
      WHERE id=t.lead_id;
  END IF;
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business=t.business;
  IF s.enabled AND NOT public.lead_auto_text_rep_free()
     AND NOT EXISTS(SELECT 1 FROM public.lead_auto_text_opt_outs o WHERE o.business=t.business AND o.phone=k) THEN
    INSERT INTO public.lead_auto_texts(business,lead_id,phone,kind,due_at,from_number)
      VALUES(t.business,t.lead_id,k,'reply_ack',now(),t.from_number)
      ON CONFLICT (business,lead_id,kind) DO NOTHING;
    queued := FOUND;
  END IF;
  RETURN jsonb_build_object('matched',true,'opted_out',false,'lead_id',t.lead_id,'ack_queued',queued);
END $$;

REVOKE ALL ON FUNCTION public.lead_auto_text_next_send(timestamptz,integer,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_next_send(timestamptz,integer,integer,text) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.lead_auto_text_settings_touch() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.queue_lead_intro_text() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.lead_auto_text_rep_free() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.lead_auto_text_pool() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.lead_auto_text_do_not_contact(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.lead_auto_text_nudge_candidates(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_lead_auto_texts(integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.lead_auto_text_context(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.reserve_lead_text_number(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_lead_auto_text(uuid,uuid,text,timestamptz,text,text,text,text,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_lead_auto_text_reply(text,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_rep_free() TO service_role;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_pool() TO service_role;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_do_not_contact(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_nudge_candidates(text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_lead_auto_texts(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_context(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_lead_text_number(uuid,uuid,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_lead_auto_text(uuid,uuid,text,timestamptz,text,text,text,text,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_lead_auto_text_reply(text,text,text,text,boolean) TO service_role;
