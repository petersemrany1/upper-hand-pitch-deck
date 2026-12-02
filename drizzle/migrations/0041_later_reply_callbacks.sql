-- "Call me Friday at 2": a reply asking for a later call now books that
-- callback on the lead (the dialler serves it at its time) and, when they
-- named a day or time, texts back to confirm it. Hair and Legal.
--
-- The worker (src/lib/lead-auto-texts.server.ts) reads the time from the
-- reply (src/lib/lead-callback-time.ts) and calls the function below once
-- the reply has been classified as 'later'.

ALTER TABLE public.lead_auto_text_replies
  ADD COLUMN IF NOT EXISTS callback_at timestamptz,
  ADD COLUMN IF NOT EXISTS callback_confirm boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS callback_skip_reason text;

-- Hair leads that are finished or booked keep their status (mirrors
-- src/components/sales-call/status.ts and queue.ts isExcluded).
CREATE OR REPLACE FUNCTION public.hair_lead_callback_closed(p_status text,p_lead_class text,p_booking_date date,p_deposit_paid_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
  SELECT p_deposit_paid_at IS NOT NULL
    OR coalesce(p_lead_class,'') IN ('booked_active','post_consult')
    OR (p_booking_date IS NOT NULL AND p_booking_date >= (now() AT TIME ZONE 'Australia/Sydney')::date)
    OR lower(coalesce(p_status,'')) ~ '(booked|deposit_paid|no_sale|did_not_get_the_sale|did_not_sale|not_interested)'
    OR lower(coalesce(p_status,'')) IN ('on_hold','ineligible','cancelled','no_show','dropped',
         'blacklisted','do_not_call','do_not_contact','wrong_number')
$$;

-- Book the callback a 'later' reply asked for. Once per reply; a newer reply
-- from the same lead wins; booked or finished leads are left alone.
-- p_confirm: they named a day/time, so answer "we'll call you Friday around
-- 2pm" (sent as the lead's reply_ack text, from the number they texted).
CREATE OR REPLACE FUNCTION public.schedule_lead_auto_text_callback(p_provider_id text,p_at timestamptz,p_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET lock_timeout='1500ms' AS $$
DECLARE r public.lead_auto_text_replies; t public.lead_auto_texts; n integer := 0; queued boolean := false; why text;
BEGIN
  IF p_at IS NULL OR p_at < now()-interval '5 minutes' OR p_at > now()+interval '62 days' THEN
    RAISE EXCEPTION 'Callback time out of range';
  END IF;
  SELECT * INTO r FROM public.lead_auto_text_replies WHERE provider_id=p_provider_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('scheduled',false,'reason','no_reply'); END IF;
  IF r.intent IS DISTINCT FROM 'later' THEN RETURN jsonb_build_object('scheduled',false,'reason','not_later'); END IF;
  IF r.callback_at IS NOT NULL OR r.callback_skip_reason IS NOT NULL THEN
    RETURN jsonb_build_object('scheduled',false,'reason','already_done');
  END IF;

  IF EXISTS (SELECT 1 FROM public.lead_auto_text_replies x
             WHERE x.business=r.business AND x.lead_id=r.lead_id AND x.received_at>r.received_at) THEN
    why := 'newer_reply';
  ELSIF r.business='hair' THEN
    UPDATE public.meta_leads SET status='callback_scheduled',callback_scheduled_at=p_at,updated_at=now()
      WHERE id=r.lead_id AND NOT public.hair_lead_callback_closed(status,lead_class,booking_date,deposit_paid_at);
    GET DIAGNOSTICS n = ROW_COUNT;
  ELSE
    UPDATE public.legal_client_leads SET status='callback_scheduled',callback_scheduled_at=p_at,updated_at=now()
      WHERE id=r.lead_id AND NOT public.legal_lead_auto_text_closed(status) AND deposit_paid_at IS NULL
        AND (booking_date IS NULL OR booking_date < (now() AT TIME ZONE 'Australia/Sydney')::date);
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  IF why IS NULL AND n=0 THEN why := 'lead_closed'; END IF;
  IF why IS NOT NULL THEN
    UPDATE public.lead_auto_text_replies SET callback_skip_reason=why WHERE provider_id=r.provider_id;
    RETURN jsonb_build_object('scheduled',false,'reason',why);
  END IF;

  UPDATE public.lead_auto_text_replies SET callback_at=p_at,callback_confirm=coalesce(p_confirm,false)
    WHERE provider_id=r.provider_id;

  IF coalesce(p_confirm,false) THEN
    SELECT * INTO t FROM public.lead_auto_texts WHERE id=r.auto_text_id;
    -- One reply_ack row per lead: an earlier one (skipped, failed or even
    -- sent) is reused; the sent copy stays in the Inbox thread.
    INSERT INTO public.lead_auto_texts(business,lead_id,phone,kind,due_at,from_number)
      VALUES(r.business,r.lead_id,t.phone,'reply_ack',r.received_at+interval '90 seconds',t.from_number)
    ON CONFLICT (business,lead_id,kind) DO UPDATE
      SET status='pending',due_at=excluded.due_at,phone=excluded.phone,from_number=excluded.from_number,
          claim_token=NULL,claimed_at=NULL,attempts=0,wait_reason=NULL,skip_reason=NULL,error=NULL,updated_at=now()
      WHERE public.lead_auto_texts.status<>'sending';
    queued := FOUND;
  END IF;
  RETURN jsonb_build_object('scheduled',true,'lead_id',r.lead_id,'callback_at',p_at,'confirm_queued',queued);
END $$;

REVOKE ALL ON FUNCTION public.hair_lead_callback_closed(text,text,date,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hair_lead_callback_closed(text,text,date,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.schedule_lead_auto_text_callback(text,timestamptz,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_lead_auto_text_callback(text,timestamptz,boolean) TO service_role;
