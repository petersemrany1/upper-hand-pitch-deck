-- Automatic lead texts for Legal, and "the number that texts is the number
-- that calls" for both businesses. Legal ships switched OFF.
--
-- Legal: same three texts as Hair (intro, nudge after N unanswered calls
-- while a rep is free, one "thanks, we'll call you" reply), with discreet
-- wording that never names family law. Legal leads, calls and texts live in
-- the legal_ tables; the queue (lead_auto_texts) is shared, keyed by business.
--
-- Same number, Legal: Legal used to pick the least-used pool number on every
-- call and text. legal_caller_id_for() gives each client phone one sticky
-- number (legal_voice_destination_routes) used by calls, manual texts and the
-- automatic texts alike.
--
-- Same number, Hair: once a lead has been sent an automatic text, every call
-- to them uses that number, even when a rep has a personal line or the number
-- reached its rolling daily call budget (claim_outbound_call). The texts
-- themselves always reuse the lead's existing caller number.

-- ───────────────────────── Settings ─────────────────────────

INSERT INTO public.lead_auto_text_settings(business,enabled,intro_body,nudge_body,no_rep_reply_body) VALUES (
  'legal', false,
  'Hi {first_name}, it''s Legal Group. Thanks for your enquiry! One of our team will call you shortly from this number - save it so you know it''s us.',
  'Hi {first_name}, it''s Legal Group. One of our team is free right now - want a quick call? Not keen? Just reply NO.',
  'Thanks {first_name}! One of our team will call you as soon as someone''s free.'
) ON CONFLICT (business) DO NOTHING;

-- ───────────────────────── Legal: sticky caller number ─────────────────────────

-- phone: sales_journey_phone() key, e.g. 61412345678.
CREATE TABLE public.legal_voice_destination_routes (
  phone text PRIMARY KEY,
  caller_id text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.legal_voice_destination_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legal_voice_destination_routes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.legal_voice_destination_routes TO service_role;

-- The number that calls and texts this client. Keeps the client's number
-- while it is active; otherwise the least recently used active number (AU
-- mobiles first, so it can also text), remembered for next time.
-- p_exclude: a retry after a routing failure takes another number for this
-- one call without changing the remembered one.
CREATE FUNCTION public.legal_caller_id_for(p_phone text,p_exclude text DEFAULT NULL,p_count boolean DEFAULT true)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout='3500ms' SET lock_timeout='1500ms' AS $$
DECLARE k text := public.sales_journey_phone(p_phone); caller text;
BEGIN
  IF k IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('legal-voice-phone:'||k,0));
  SELECT r.caller_id INTO caller FROM public.legal_voice_destination_routes r
    JOIN public.legal_phone_numbers n ON n.number=r.caller_id AND n.status='active'
    WHERE r.phone=k AND r.caller_id IS DISTINCT FROM p_exclude;
  IF caller IS NULL THEN
    SELECT n.number INTO caller FROM public.legal_phone_numbers n
      WHERE n.status='active' AND n.number IS DISTINCT FROM p_exclude
      ORDER BY (n.number ~ '^\+614[0-9]{8}$') DESC,n.last_used_at NULLS FIRST,md5(k||n.number),n.number LIMIT 1;
    IF caller IS NOT NULL AND p_exclude IS NULL THEN
      INSERT INTO public.legal_voice_destination_routes(phone,caller_id) VALUES(k,caller)
      ON CONFLICT(phone) DO UPDATE SET caller_id=excluded.caller_id,updated_at=now();
    END IF;
  END IF;
  IF caller IS NOT NULL THEN
    UPDATE public.legal_phone_numbers SET last_used_at=now(),
      call_count=call_count+CASE WHEN p_count THEN 1 ELSE 0 END WHERE number=caller;
  END IF;
  RETURN caller;
END $$;

-- ───────────────────────── Legal: columns ─────────────────────────

-- "Replied to text — call now": legal_claim_sales_lead() serves the client
-- first while this is later than their last dial.
ALTER TABLE public.legal_client_leads ADD COLUMN auto_text_replied_at timestamptz;
CREATE INDEX legal_client_leads_auto_text_replied ON public.legal_client_leads(auto_text_replied_at) WHERE auto_text_replied_at IS NOT NULL;

ALTER TABLE public.legal_sms_messages ADD COLUMN auto_text_kind text
  CHECK (auto_text_kind IS NULL OR auto_text_kind IN ('intro','nudge','reply_ack'));
ALTER TABLE public.legal_sms_messages ADD COLUMN from_number text;

-- Heartbeat of an open Legal Sales Call page: its queue asks for or renews a
-- client every 15 seconds.
ALTER TABLE public.legal_rep_sessions ADD COLUMN last_seen_at timestamptz;

CREATE FUNCTION public.legal_touch_rep_session() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE public.legal_rep_sessions SET last_seen_at=now()
    WHERE id=NEW.session_id AND ended_at IS NULL AND last_seen_at IS DISTINCT FROM now();
  RETURN NEW;
END $$;
CREATE TRIGGER legal_touch_rep_session AFTER INSERT OR UPDATE ON public.legal_sales_lead_claims
FOR EACH ROW EXECUTE FUNCTION public.legal_touch_rep_session();

-- ───────────────────────── Legal: helpers ─────────────────────────

CREATE FUNCTION public.legal_lead_auto_text_rep_free() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.legal_rep_sessions s JOIN public.legal_sales_reps r ON r.id=s.rep_id AND r.is_active
    WHERE s.ended_at IS NULL AND s.last_seen_at >= now()-interval '3 minutes'
      AND NOT EXISTS (SELECT 1 FROM public.legal_call_records c WHERE c.rep_id=s.rep_id
        AND lower(coalesce(c.call_status,'')) IN ('initiated','queued','ringing','in-progress','answered')
        AND c.created_at >= now()-interval '2 hours')
  )
$$;

-- Statuses the Legal queue never serves (legal_claim_sales_lead).
CREATE FUNCTION public.legal_lead_auto_text_closed(p_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT coalesce(p_status,'') IN ('not_interested','booked_deposit_paid','had_convo_no_sale','did_not_qualify','cancelled','no_show','dropped')
$$;

CREATE FUNCTION public.legal_is_test_client(p_first text,p_last text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT (coalesce(p_first,'')||' '||coalesce(p_last,'')) ~* '(^|[^a-z])(test|demo)([^a-z]|$)'
$$;

-- ───────────────────────── Legal: intro queue (trigger) ─────────────────────────

CREATE FUNCTION public.legal_queue_lead_intro_text() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.lead_auto_text_settings; k text;
BEGIN
  BEGIN
    SELECT * INTO s FROM public.lead_auto_text_settings WHERE business='legal';
    IF NOT FOUND OR NOT s.enabled OR NOT s.intro_enabled THEN RETURN NEW; END IF;
    k := public.sales_journey_phone(NEW.phone);
    IF k IS NULL OR k !~ '^614[0-9]{8}$' THEN RETURN NEW; END IF;
    INSERT INTO public.lead_auto_texts(business,lead_id,phone,kind,due_at)
    VALUES ('legal',NEW.id,k,'intro',public.lead_auto_text_next_send(now(),s.send_from_hour,s.send_until_hour,s.timezone))
    ON CONFLICT (business,lead_id,kind) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'legal_queue_lead_intro_text skipped lead %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER legal_queue_lead_intro_text AFTER INSERT ON public.legal_client_leads
FOR EACH ROW EXECUTE FUNCTION public.legal_queue_lead_intro_text();

-- ───────────────────────── Legal: nudge candidates ─────────────────────────

-- Same as Hair's: no backfill. Only clients marked no_answer, and only dials
-- from 30 Nov 2026 (Sydney) count. Dials are outbound records with a Twilio
-- call id (outcome-only rows are not calls).
CREATE FUNCTION public.legal_lead_auto_text_nudge_candidates(p_limit integer DEFAULT 300)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public SET statement_timeout='8s' AS $$
DECLARE s public.lead_auto_text_settings; out jsonb; since constant timestamptz := '2026-11-29 13:00:00+00';
BEGIN
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business='legal';
  IF NOT FOUND OR NOT s.enabled OR NOT s.nudge_enabled THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO out FROM (
    SELECT l.id AS lead_id, public.sales_journey_phone(l.phone) AS phone,
      (SELECT jsonb_agg(jsonb_build_object('direction',c.direction,'status',c.call_status,'called_at',c.created_at,
         'duration',c.duration_seconds) ORDER BY c.created_at)
       FROM public.legal_call_records c WHERE c.lead_id=l.id AND c.created_at>=since AND c.twilio_call_sid IS NOT NULL) AS calls
    FROM (SELECT DISTINCT lead_id FROM public.legal_call_records
          WHERE created_at >= greatest(now()-interval '3 days',since) AND lead_id IS NOT NULL
            AND direction='outbound' AND twilio_call_sid IS NOT NULL) recent
    JOIN public.legal_client_leads l ON l.id=recent.lead_id
    WHERE public.sales_journey_phone(l.phone) ~ '^614[0-9]{8}$'
      AND l.status='no_answer'
      AND NOT EXISTS (SELECT 1 FROM public.lead_auto_texts t WHERE t.business='legal' AND t.lead_id=l.id AND t.kind='nudge')
      AND (SELECT count(*) FROM public.legal_call_records c WHERE c.lead_id=l.id AND c.direction='outbound'
            AND c.created_at>=since AND c.twilio_call_sid IS NOT NULL) >= s.nudge_after_missed
    LIMIT p_limit
  ) x;
  RETURN out;
END $$;

-- ───────────────────────── Legal: context / number ─────────────────────────

CREATE FUNCTION public.legal_lead_auto_text_context(p_id uuid,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.lead_auto_texts; l public.legal_client_leads; s public.lead_auto_text_settings; day_start timestamptz;
BEGIN
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=p_id AND claim_token=p_token AND status='sending' AND business='legal';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business='legal';
  SELECT * INTO l FROM public.legal_client_leads WHERE id=t.lead_id;
  day_start := date_trunc('day', now() AT TIME ZONE s.timezone) AT TIME ZONE s.timezone;
  RETURN jsonb_build_object(
    'settings', to_jsonb(s),
    'lead', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id',l.id,'first_name',l.first_name,'last_name',l.last_name,'phone',l.phone,'status',l.status,
      'created_at',l.created_at,'callback_scheduled_at',l.callback_scheduled_at,'booking_date',l.booking_date) END,
    'lead_state', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object(
      'status',l.status,
      'excluded',public.legal_lead_auto_text_closed(l.status) OR l.deposit_paid_at IS NOT NULL,
      'callback_booked',l.status='callback_scheduled' AND l.callback_scheduled_at IS NOT NULL AND l.callback_scheduled_at>now()) END,
    'is_test_lead', CASE WHEN l.id IS NULL THEN false ELSE public.legal_is_test_client(l.first_name,l.last_name) END,
    'do_not_contact', EXISTS(SELECT 1 FROM public.legal_phone_suppressions p WHERE p.phone_tail=right(t.phone,9)),
    'auto_text_opted_out', EXISTS(SELECT 1 FROM public.lead_auto_text_opt_outs o WHERE o.business='legal' AND o.phone=t.phone),
    'sms_opted_out', EXISTS(SELECT 1 FROM public.legal_appointment_sms_opt_outs o
      WHERE right(regexp_replace(o.phone,'[^0-9]','','g'),9)=right(t.phone,9)),
    'recent_intro_to_phone', EXISTS(SELECT 1 FROM public.lead_auto_texts o WHERE o.business='legal' AND o.phone=t.phone
      AND o.kind='intro' AND o.id<>t.id AND o.status IN ('sending','sent')
      AND coalesce(o.sent_at,o.claimed_at) >= now()-interval '30 days'),
    'auto_texts_sent_today', (SELECT count(*) FROM public.lead_auto_texts o WHERE o.business='legal'
      AND (o.lead_id=t.lead_id OR o.phone=t.phone) AND o.id<>t.id AND o.kind IN ('intro','nudge')
      AND o.status='sent' AND o.sent_at>=day_start),
    'calls', coalesce((SELECT jsonb_agg(jsonb_build_object('direction',c.direction,'status',c.call_status,'called_at',c.created_at,
       'duration',c.duration_seconds) ORDER BY c.created_at)
      FROM (SELECT * FROM public.legal_call_records c WHERE c.lead_id=t.lead_id AND c.twilio_call_sid IS NOT NULL
            ORDER BY c.created_at DESC LIMIT 300) c),'[]'::jsonb),
    'rep_free', public.legal_lead_auto_text_rep_free()
  );
END $$;

-- The client's own caller number (legal_caller_id_for), so the calls that
-- follow come from the number that texted. Only AU mobiles can text: a
-- client whose number can't text is moved to one that can, for calls too.
CREATE FUNCTION public.legal_reserve_lead_text_number(p_id uuid,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout='3500ms' SET lock_timeout='1500ms' AS $$
DECLARE t public.lead_auto_texts; caller text;
BEGIN
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=p_id AND claim_token=p_token AND status='sending' AND business='legal';
  IF NOT FOUND THEN RAISE EXCEPTION 'Automatic text claim lost'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('legal-voice-phone:'||t.phone,0));
  IF t.kind='reply_ack' THEN
    -- Answer from the number they texted, or not at all.
    SELECT number INTO caller FROM public.legal_phone_numbers WHERE number=t.from_number AND status='active';
  ELSE
    SELECT r.caller_id INTO caller FROM public.legal_voice_destination_routes r
      JOIN public.legal_phone_numbers n ON n.number=r.caller_id AND n.status='active'
      WHERE r.phone=t.phone AND r.caller_id ~ '^\+614[0-9]{8}$';
    IF caller IS NULL THEN
      SELECT n.number INTO caller FROM public.legal_phone_numbers n
        WHERE n.status='active' AND n.number ~ '^\+614[0-9]{8}$'
        ORDER BY n.last_used_at NULLS FIRST,md5(t.phone||n.number),n.number LIMIT 1;
      IF caller IS NOT NULL THEN
        INSERT INTO public.legal_voice_destination_routes(phone,caller_id) VALUES(t.phone,caller)
        ON CONFLICT(phone) DO UPDATE SET caller_id=excluded.caller_id,updated_at=now();
        UPDATE public.legal_phone_numbers SET last_used_at=now() WHERE number=caller;
      END IF;
    END IF;
  END IF;
  IF caller IS NULL THEN RETURN NULL; END IF;
  UPDATE public.lead_auto_texts SET from_number=caller,updated_at=now() WHERE id=t.id;
  RETURN jsonb_build_object('number',caller,'mms_enabled',false);
END $$;

-- ───────────────────────── Shared: finish + replies ─────────────────────────

-- Hair: unchanged. Legal: the text lands in the client's Legal Inbox thread.
CREATE OR REPLACE FUNCTION public.finish_lead_auto_text(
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
    UPDATE public.lead_auto_texts SET status='pending',claim_token=NULL,due_at=coalesce(p_due_at,now()+interval '1 minute'),
      wait_reason=p_reason,updated_at=now() WHERE id=t.id;
  ELSIF p_status='skipped' THEN
    UPDATE public.lead_auto_texts SET status='skipped',skip_reason=p_reason,updated_at=now() WHERE id=t.id;
  ELSIF p_status='failed' THEN
    UPDATE public.lead_auto_texts SET status='failed',error=left(p_error,1000),updated_at=now() WHERE id=t.id;
  ELSIF p_status='sent' THEN
    IF t.from_number IS NULL OR p_sid IS NULL THEN RAISE EXCEPTION 'A sent text needs its number and provider id'; END IF;
    IF t.business='legal' THEN
      SELECT id INTO thread FROM public.legal_sms_threads
        WHERE right(regexp_replace(phone,'[^0-9]','','g'),9)=right(t.phone,9) ORDER BY created_at DESC LIMIT 1;
      IF thread IS NULL THEN
        INSERT INTO public.legal_sms_threads(lead_id,phone,last_message_at) VALUES(t.lead_id,'+'||t.phone,now()) RETURNING id INTO thread;
      ELSE
        UPDATE public.legal_sms_threads SET last_message_at=now() WHERE id=thread;
      END IF;
      INSERT INTO public.legal_sms_messages(thread_id,lead_id,direction,body,twilio_sid,delivery_status,phone,auto_text_kind,from_number)
      VALUES(thread,t.lead_id,'outbound',p_body,p_sid,coalesce(p_provider_status,'queued'),'+'||t.phone,t.kind,t.from_number)
      RETURNING id INTO msg;
    ELSE
      thread := public.ensure_sms_thread('+'||t.phone,t.from_number);
      INSERT INTO public.sms_messages(thread_id,lead_id,direction,body,media_urls,twilio_message_sid,status,from_number,to_number,phone,sent_at,auto_text_kind)
      VALUES(thread,t.lead_id,'outbound',p_body,'[]'::jsonb,p_sid,coalesce(p_provider_status,'queued'),
        t.from_number,'+'||t.phone,'+'||t.phone,now(),t.kind)
      ON CONFLICT DO NOTHING RETURNING id INTO msg;
    END IF;
    UPDATE public.lead_auto_texts SET status='sent',sent_at=now(),twilio_sid=p_sid,body=p_body,
      with_contact_card=coalesce(p_contact_card,false),sms_message_id=msg,wait_reason=NULL,updated_at=now() WHERE id=t.id;
  ELSE RAISE EXCEPTION 'Invalid automatic text status %',p_status;
  END IF;
  RETURN true;
END $$;

-- Hair (sms-inbound) and Legal (twilio-sms-inbound) both call this. A reply
-- matches the automatic text sent to that phone from the number it reached.
CREATE OR REPLACE FUNCTION public.record_lead_auto_text_reply(p_sid text,p_from text,p_to text,p_body text,p_opt_out boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET lock_timeout='1500ms' AS $$
DECLARE k text := public.sales_journey_phone(p_from); here text := public.sales_journey_phone(p_to);
  t public.lead_auto_texts; s public.lead_auto_text_settings; received timestamptz; queued boolean := false; free boolean;
BEGIN
  IF coalesce(p_sid,'')='' OR k IS NULL OR here IS NULL THEN RETURN jsonb_build_object('matched',false); END IF;
  SELECT * INTO t FROM public.lead_auto_texts x
    WHERE x.phone=k AND x.status='sent' AND public.sales_journey_phone(x.from_number)=here
      AND x.sent_at<=now() AND x.sent_at>=now()-interval '7 days'
    ORDER BY x.sent_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('matched',false); END IF;
  IF t.business='legal' THEN
    SELECT m.created_at INTO received FROM public.legal_sms_messages m WHERE m.twilio_sid=p_sid AND m.direction='inbound' LIMIT 1;
  ELSE
    SELECT m.created_at INTO received FROM public.sms_messages m WHERE m.twilio_message_sid=p_sid AND m.direction='inbound' LIMIT 1;
  END IF;
  received := greatest(coalesce(received, now()), t.sent_at);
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
    free := public.lead_auto_text_rep_free();
  ELSE
    UPDATE public.legal_client_leads SET auto_text_replied_at=greatest(coalesce(auto_text_replied_at,'-infinity'::timestamptz),received)
      WHERE id=t.lead_id;
    free := public.legal_lead_auto_text_rep_free();
  END IF;
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business=t.business;
  IF s.enabled AND NOT free
     AND NOT EXISTS(SELECT 1 FROM public.lead_auto_text_opt_outs o WHERE o.business=t.business AND o.phone=k) THEN
    INSERT INTO public.lead_auto_texts(business,lead_id,phone,kind,due_at,from_number)
      VALUES(t.business,t.lead_id,k,'reply_ack',now(),t.from_number)
      ON CONFLICT (business,lead_id,kind) DO NOTHING;
    queued := FOUND;
  END IF;
  RETURN jsonb_build_object('matched',true,'opted_out',false,'lead_id',t.lead_id,'ack_queued',queued);
END $$;

-- ───────────────────────── Hair: texts keep the caller number ─────────────────────────

-- As before, except a lead's existing caller number is reused for its texts
-- even when that number reached its daily call budget: the text must come
-- from the number that has been (and will be) calling them.
CREATE OR REPLACE FUNCTION public.reserve_lead_text_number(p_id uuid,p_token uuid,p_mms boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout='3500ms' SET lock_timeout='1500ms' AS $$
DECLARE t public.lead_auto_texts; caller text; mms boolean;
BEGIN
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=p_id AND claim_token=p_token AND status='sending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Automatic text claim lost'; END IF;
  -- Same lock order as claim_outbound_call(): contact, then pool.
  PERFORM pg_advisory_xact_lock(hashtextextended('voice-phone:'||t.phone,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('voice-number-pool',0));
  IF t.kind='reply_ack' THEN
    SELECT number,pool.mms INTO caller,mms FROM public.lead_auto_text_pool() pool WHERE number=t.from_number;
  ELSE
    SELECT r.caller_id,pool.mms INTO caller,mms FROM public.voice_destination_routes r
      JOIN public.lead_auto_text_pool() pool ON pool.number=r.caller_id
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

-- ───────────────────────── Hair: calls use the texted number ─────────────────────────

-- Unchanged from 20261127002548_personal_phone_lines.sql except the
-- "texted" step: a lead that was sent an automatic text is always called from
-- that number while it is active — ahead of a rep's personal line and the
-- number's rolling daily budget.
CREATE OR REPLACE FUNCTION public.claim_outbound_call(p_call_sid text,p_phone text,p_rep_id uuid,p_lead_id uuid DEFAULT NULL,p_clinic_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout='3500ms' SET lock_timeout='1500ms' AS $$
DECLARE k text := public.sales_journey_phone(p_phone); d public.voice_dial_decisions;
  caller text; personal public.personal_phone_lines;
  why text := 'allowed'; retry timestamptz; actual_lead uuid := p_lead_id;
BEGIN
  IF regexp_replace(coalesce(p_phone,''),'[^0-9]','','g') ~ '^(1[38]00[0-9]{6}|13[0-9]{4})$' THEN
    k:='61'||regexp_replace(p_phone,'[^0-9]','','g');
  END IF;
  IF k IS NULL OR p_call_sid !~ '^CA[0-9a-fA-F]{32}$' OR p_call_sid IS NULL THEN RAISE EXCEPTION 'Invalid call reservation'; END IF;
  -- Lock order is always CallSid then contact, across reps, devices and webhook retries.
  PERFORM pg_advisory_xact_lock(hashtextextended('voice-sid:'||p_call_sid,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('voice-phone:'||k,0));
  SELECT * INTO d FROM public.voice_dial_decisions WHERE call_sid=p_call_sid;
  IF FOUND THEN
    IF d.phone<>k THEN RAISE EXCEPTION 'CallSid destination mismatch'; END IF;
    IF d.allowed AND NOT EXISTS(SELECT 1 FROM public.phone_numbers WHERE number=d.caller_id AND status='active') AND NOT EXISTS(SELECT 1 FROM public.personal_phone_lines WHERE number=d.caller_id AND rep_id=p_rep_id AND enabled AND EXISTS(SELECT 1 FROM auth.users WHERE id=personal_phone_lines.user_id) AND EXISTS(SELECT 1 FROM sales_reps WHERE id=p_rep_id AND is_active)) THEN
      RETURN jsonb_build_object('allowed',false,'reason','no_active_number');
    END IF;
    RETURN jsonb_build_object('allowed',d.allowed,'reason',d.reason,'caller_id',d.caller_id,'retry_at',d.retry_at,'phone',d.phone);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sales_reps WHERE id=p_rep_id AND is_active) THEN
    why := 'unknown_rep';
  ELSIF EXISTS(SELECT 1 FROM public.lead_blacklist WHERE public.sales_journey_phone(phone)=k)
     OR EXISTS(SELECT 1 FROM public.meta_leads l WHERE public.sales_journey_phone(l.phone)=k AND
       (l.status IN('blacklisted','do_not_call','do_not_contact','wrong_number') OR EXISTS(SELECT 1 FROM public.lead_blacklist b WHERE lower(b.email)=lower(l.email)))) THEN
    why := 'do_not_call';
  END IF;
  IF actual_lead IS NULL AND p_clinic_id IS NULL THEN
    SELECT id INTO actual_lead FROM public.meta_leads WHERE public.sales_journey_phone(phone)=k ORDER BY updated_at DESC LIMIT 1;
  END IF;
  -- Texted: the number the lead was told to expect a call from.
  IF why='allowed' THEN
    SELECT r.caller_id INTO caller FROM public.voice_destination_routes r
      JOIN public.phone_numbers n ON n.number=r.caller_id AND n.status='active'
      WHERE r.phone=k AND EXISTS(SELECT 1 FROM public.lead_auto_texts x
        WHERE x.business='hair' AND x.phone=k AND x.status='sent' AND x.from_number=r.caller_id);
  END IF;
  SELECT * INTO personal FROM public.personal_phone_lines WHERE rep_id=p_rep_id;
  IF why='allowed' AND caller IS NULL AND personal.id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('personal-voice:'||personal.id::text,0));
    IF NOT personal.enabled OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=personal.user_id) THEN why:='personal_line_unavailable';
    ELSIF (SELECT count(*) FROM call_records WHERE from_number=personal.number AND direction='outbound' AND status IS DISTINCT FROM 'blocked' AND called_at>=now()-interval '24 hours') >= personal.outbound_daily_limit THEN why:='personal_line_daily_limit';
    ELSE caller:=personal.number;
    END IF;
  END IF;
  IF why='allowed' AND caller IS NULL AND personal.id IS NULL THEN
    -- Serialize only the short pool reservation, so concurrent reps cannot
    -- exhaust one number while other healthy numbers sit unused.
    PERFORM pg_advisory_xact_lock(hashtextextended('voice-number-pool',0));
    -- Preserve a familiar caller ID until it retires or reaches its rolling
    -- daily budget; then automatically rotate to the least-used eligible DID.
    SELECT r.caller_id INTO caller FROM public.voice_destination_routes r JOIN public.phone_numbers n ON n.number=r.caller_id AND n.status='active' WHERE r.phone=k AND (SELECT count(*) FROM public.call_records c WHERE c.from_number=n.number AND c.direction='outbound' AND c.status IS DISTINCT FROM 'blocked' AND c.called_at>=now()-interval '24 hours')<n.outbound_daily_limit;
    IF caller IS NULL THEN
      SELECT c.from_number INTO caller FROM public.call_records c JOIN public.phone_numbers n ON n.number=c.from_number AND n.status='active'
      WHERE public.sales_journey_phone(c.phone)=k AND coalesce(c.direction,'outbound')='outbound' AND (SELECT count(*) FROM public.call_records usage WHERE usage.from_number=n.number AND usage.direction='outbound' AND usage.status IS DISTINCT FROM 'blocked' AND usage.called_at>=now()-interval '24 hours')<n.outbound_daily_limit ORDER BY c.called_at DESC LIMIT 1;
    END IF;
    IF caller IS NULL THEN
      SELECT n.number INTO caller FROM public.phone_numbers n
        CROSS JOIN LATERAL (SELECT count(*) used FROM public.call_records c WHERE c.from_number=n.number AND c.direction='outbound' AND c.status IS DISTINCT FROM 'blocked' AND c.called_at>=now()-interval '24 hours') usage
        WHERE n.status='active' AND usage.used<n.outbound_daily_limit
        ORDER BY usage.used,n.last_used_at NULLS FIRST,md5(k||n.number),n.number LIMIT 1;
    END IF;
    IF caller IS NULL THEN why:='no_eligible_number';
    ELSE
      INSERT INTO public.voice_destination_routes(phone,caller_id) VALUES(k,caller) ON CONFLICT(phone) DO UPDATE SET caller_id=excluded.caller_id,updated_at=now();
    END IF;
  END IF;
  INSERT INTO public.voice_dial_decisions(call_sid,phone,caller_id,allowed,reason,retry_at)
    VALUES(p_call_sid,k,caller,why='allowed',why,retry);
  INSERT INTO public.call_records(twilio_call_sid,phone,from_number,rep_id,lead_id,clinic_id,direction,status)
    VALUES(p_call_sid,'+'||k,caller,p_rep_id,actual_lead,p_clinic_id,'outbound',CASE WHEN why='allowed' THEN 'initiated' ELSE 'blocked' END)
    ON CONFLICT(twilio_call_sid) DO UPDATE SET phone=excluded.phone,from_number=excluded.from_number,
      rep_id=excluded.rep_id,lead_id=coalesce(excluded.lead_id,call_records.lead_id),clinic_id=excluded.clinic_id,status=excluded.status;
  IF why='allowed' THEN UPDATE public.phone_numbers SET last_used_at=now(),call_count=call_count+1 WHERE number=caller; END IF;
  RETURN jsonb_build_object('allowed',why='allowed','reason',why,'caller_id',caller,'retry_at',retry,'phone',k);
END $$;
REVOKE ALL ON FUNCTION public.claim_outbound_call(text,text,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_outbound_call(text,text,uuid,uuid,uuid) TO service_role;

-- ───────────────────────── Legal queue: replies first ─────────────────────────

-- Unchanged from the moved Legal schema except: the page's heartbeat is
-- recorded, and a client who replied to an automatic text after their last
-- dial is served first (even when today's dial cap would hold them back).
CREATE OR REPLACE FUNCTION public.legal_claim_sales_lead(p_session_id uuid, p_previous_lead_id uuid DEFAULT NULL::uuid, p_preferred_lead_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- no_answer_four_hour_retry; auto_text_replies_first
DECLARE
  rep uuid := public.legal_sales_queue_rep(p_session_id);
  current_lead uuid;
  chosen uuid;
  today date := (now() AT TIME ZONE 'Australia/Sydney')::date;
BEGIN
  UPDATE public.legal_rep_sessions SET last_seen_at = now() WHERE id = p_session_id AND ended_at IS NULL;
  SELECT c.lead_id INTO current_lead FROM public.legal_sales_lead_claims c
    JOIN public.legal_client_leads l ON l.id = c.lead_id AND l.rep_id = rep
    WHERE c.session_id = p_session_id FOR UPDATE OF l;
    -- A previously reserved city may have filled up since the last request.
  IF current_lead IS NOT NULL AND NOT (SELECT public.legal_sales_queue_city_has_capacity(city) FROM public.legal_client_leads WHERE id=current_lead) THEN
    DELETE FROM public.legal_sales_lead_claims WHERE session_id=p_session_id;
    current_lead:=NULL;
  END IF;
-- A refresh resumes the current client. A repeated Next request cannot skip
  -- the client already selected by the first request.
  IF current_lead IS NOT NULL AND (
    (p_previous_lead_id IS NULL AND (p_preferred_lead_id IS NULL OR p_preferred_lead_id = current_lead))
    OR (p_previous_lead_id IS NOT NULL AND current_lead <> p_previous_lead_id)
  ) THEN
    UPDATE public.legal_sales_lead_claims SET expires_at = now() + interval '15 minutes'
      WHERE session_id = p_session_id;
    RETURN current_lead;
  END IF;

  -- Enabled callers can explicitly open a client assigned to any advisor.
  -- It still cannot take a client away from another active caller.
  IF p_preferred_lead_id IS NOT NULL THEN
    SELECT l.id INTO chosen FROM public.legal_client_leads l
    WHERE l.id = p_preferred_lead_id AND (l.rep_id = rep OR public.legal_is_admin_user() OR (l.rep_id IS NOT NULL AND public.legal_can_view_team_clients()))
      AND NOT EXISTS (SELECT 1 FROM public.legal_sales_lead_claims c
        JOIN public.legal_rep_sessions s ON s.id = c.session_id
        WHERE c.lead_id = l.id AND c.session_id <> p_session_id
          AND c.expires_at > now() AND s.ended_at IS NULL)
    FOR UPDATE OF l SKIP LOCKED;
    IF chosen IS NULL THEN RAISE EXCEPTION 'This client is unavailable or with another caller'; END IF;
    IF NOT (SELECT public.legal_sales_queue_city_has_capacity(city) FROM public.legal_client_leads WHERE id=chosen) THEN
      RAISE EXCEPTION 'Sydney calls are paused: no booking capacity is available.';
    END IF;
  END IF;

  IF current_lead IS NOT NULL THEN
    INSERT INTO public.legal_sales_session_visits(session_id, lead_id, visited_at)
      VALUES (p_session_id, current_lead, now())
      ON CONFLICT (session_id, lead_id) DO UPDATE SET visited_at = excluded.visited_at;
  END IF;
  DELETE FROM public.legal_sales_lead_claims WHERE session_id = p_session_id;

  IF p_preferred_lead_id IS NULL THEN
    SELECT l.id INTO chosen FROM public.legal_client_leads l
    LEFT JOIN LATERAL (
      SELECT count(DISTINCT coalesce(c.twilio_call_sid, c.id::text)) FILTER (
          WHERE (c.created_at AT TIME ZONE 'Australia/Sydney')::date = today) AS attempts_today,
        count(DISTINCT (c.created_at AT TIME ZONE 'Australia/Sydney')::date) AS call_days,
        (array_agg(lower(coalesce(c.call_status, '')) ORDER BY c.created_at DESC, c.id))[1] AS last_status
      FROM public.legal_call_records c WHERE c.lead_id = l.id
        AND (c.direction IS NULL OR c.direction = 'outbound')
        AND lower(coalesce(c.call_status, '')) NOT IN ('failed','canceled','cancelled','initiated','skipped')
    ) a ON true
    -- A call made before this queue/session existed still counts as worked today.
    -- Include initiated/failed/cancelled dials: moving on must not recycle them
    -- merely because a final telephony status has not arrived. Explicit redials
    -- on the current client remain available.
    LEFT JOIN LATERAL (
      SELECT max(c.created_at) AS last_dial_today
      FROM public.legal_call_records c WHERE c.lead_id = l.id
        AND (c.direction IS NULL OR c.direction = 'outbound')
        AND lower(coalesce(c.call_status, '')) <> 'skipped'
        AND (c.created_at AT TIME ZONE 'Australia/Sydney')::date = today
    ) worked ON true
    -- Replied to an automatic text since we last dialled them.
    LEFT JOIN LATERAL (
      SELECT l.auto_text_replied_at IS NOT NULL AND l.auto_text_replied_at > coalesce((
        SELECT max(c.created_at) FROM public.legal_call_records c WHERE c.lead_id = l.id
          AND (c.direction IS NULL OR c.direction = 'outbound')
          AND lower(coalesce(c.call_status, '')) <> 'skipped'), '-infinity'::timestamptz) AS yes
    ) replied ON true
    WHERE public.legal_sales_queue_city_has_capacity(l.city) AND NOT (l.status = 'callback_scheduled' AND l.callback_scheduled_at IS NOT NULL AND l.callback_scheduled_at > now())
      AND (
        lower(regexp_replace(trim(coalesce(l.first_name,'') || ' ' || coalesce(l.last_name,'')), '\s+', ' ', 'g')) IN ('peter test','peter test 2')
        OR (
          l.status NOT IN ('not_interested','booked_deposit_paid','had_convo_no_sale','did_not_qualify','cancelled','no_show','dropped')
          AND NOT EXISTS (SELECT 1 FROM public.legal_app_settings s,
            LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(s.value) = 'array' THEN s.value ELSE '[]'::jsonb END) AS cities(city_name)
            WHERE s.key = 'paused_cities' AND lower(trim(cities.city_name)) = lower(trim(l.city)))
          AND NOT EXISTS (SELECT 1 FROM public.legal_app_settings s
            WHERE s.key = 'focus_cities' AND jsonb_typeof(s.value) = 'array' AND s.value <> '[]'::jsonb
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(s.value) AS cities(city_name) WHERE lower(trim(cities.city_name)) = lower(trim(l.city))))
          AND (
            replied.yes OR
            worked.last_dial_today IS NULL OR (l.status = 'no_answer' AND worked.last_dial_today <= now() - interval '4 hours')
            OR (l.status = 'callback_scheduled' AND l.callback_scheduled_at > worked.last_dial_today
              AND l.callback_scheduled_at <= now())
            OR EXISTS (SELECT 1 FROM public.legal_call_records c WHERE c.lead_id = l.id
              AND c.direction = 'inbound' AND c.created_at > worked.last_dial_today)
          )
          AND (replied.yes OR (l.status = 'no_answer' AND worked.last_dial_today <= now() - interval '4 hours') OR a.attempts_today < CASE WHEN (l.created_at AT TIME ZONE 'Australia/Sydney')::date >= today - 6 THEN 3 ELSE 1 END)
          AND (replied.yes OR NOT (a.call_days > 21 AND (l.status = 'no_answer' OR a.last_status IN ('no-answer','no_answer','noanswer','busy','voicemail','missed'))))
        )
      )
      AND NOT EXISTS (SELECT 1 FROM public.legal_sales_lead_claims c
        JOIN public.legal_rep_sessions s ON s.id = c.session_id
        WHERE c.lead_id = l.id AND c.expires_at > now() AND s.ended_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM public.legal_sales_session_visits v
        WHERE v.session_id = p_session_id AND v.lead_id = l.id AND NOT (coalesce((l.status = 'no_answer' AND worked.last_dial_today <= now() - interval '4 hours'), false) AND v.visited_at <= now() - interval '4 hours')
          AND NOT (l.status = 'callback_scheduled' AND l.callback_scheduled_at IS NOT NULL AND l.callback_scheduled_at > v.visited_at AND l.callback_scheduled_at <= now())
          AND NOT (replied.yes AND l.auto_text_replied_at > v.visited_at)
          AND NOT EXISTS (SELECT 1 FROM public.legal_call_records c WHERE c.lead_id = l.id
            AND c.direction = 'inbound' AND c.created_at > v.visited_at))
    ORDER BY CASE WHEN replied.yes THEN 0 ELSE 1 END, CASE WHEN replied.yes THEN l.auto_text_replied_at END,
      CASE WHEN (l.status = 'no_answer' AND worked.last_dial_today <= now() - interval '4 hours') THEN 1 ELSE 0 END, CASE WHEN (l.status = 'no_answer' AND worked.last_dial_today <= now() - interval '4 hours') THEN worked.last_dial_today END, l.created_at DESC, l.id
    LIMIT 1 FOR UPDATE OF l SKIP LOCKED;
  END IF;

  IF chosen IS NULL THEN RETURN NULL; END IF;
  -- All claim/renew paths lock the lead first, so expired reservations can be
  -- reclaimed without racing another caller's renewal.
  DELETE FROM public.legal_sales_lead_claims WHERE lead_id = chosen;
  INSERT INTO public.legal_sales_lead_claims(lead_id, session_id, expires_at)
    VALUES (chosen, p_session_id, now() + interval '15 minutes');
  UPDATE public.legal_client_leads SET rep_id = rep WHERE id = chosen;
  RETURN chosen;
END $function$;
REVOKE ALL ON FUNCTION public.legal_claim_sales_lead(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legal_claim_sales_lead(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.legal_claim_sales_lead(uuid, uuid, uuid) TO service_role;

-- ───────────────────────── Grants ─────────────────────────

REVOKE ALL ON FUNCTION public.legal_caller_id_for(text,text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.legal_touch_rep_session() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.legal_lead_auto_text_rep_free() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.legal_queue_lead_intro_text() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.legal_lead_auto_text_nudge_candidates(integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.legal_lead_auto_text_context(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.legal_reserve_lead_text_number(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_lead_auto_text(uuid,uuid,text,timestamptz,text,text,text,text,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_lead_auto_text_reply(text,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.reserve_lead_text_number(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.legal_caller_id_for(text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.legal_lead_auto_text_rep_free() TO service_role;
GRANT EXECUTE ON FUNCTION public.legal_lead_auto_text_nudge_candidates(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.legal_lead_auto_text_context(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.legal_reserve_lead_text_number(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_lead_auto_text(uuid,uuid,text,timestamptz,text,text,text,text,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_lead_auto_text_reply(text,text,text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_lead_text_number(uuid,uuid,boolean) TO service_role;
