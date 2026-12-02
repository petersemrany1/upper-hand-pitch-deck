-- Own number everywhere except the Sales Call (Peter, 2026-12-02).
-- The Sales Call passes p_sales_call=true and keeps the rotating pool (after
-- the number a lead was texted from). Every other call (clinic CRM, inbox,
-- lead pages) goes out on the caller's personal_phone_lines number; callers
-- without one yet keep the pool so nobody is blocked.
-- The old 5-argument version is dropped so named calls are not ambiguous;
-- calls without p_sales_call still work through the default.
DROP FUNCTION IF EXISTS public.claim_outbound_call(text,text,uuid,uuid,uuid);
CREATE FUNCTION public.claim_outbound_call(p_call_sid text,p_phone text,p_rep_id uuid,p_lead_id uuid DEFAULT NULL,p_clinic_id uuid DEFAULT NULL,p_sales_call boolean DEFAULT false)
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
  SELECT * INTO personal FROM public.personal_phone_lines WHERE rep_id=p_rep_id;
  -- Outside the Sales Call every call goes out on the caller's own number.
  IF why='allowed' AND NOT p_sales_call AND personal.id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('personal-voice:'||personal.id::text,0));
    IF NOT personal.enabled OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=personal.user_id) THEN why:='personal_line_unavailable';
    ELSIF (SELECT count(*) FROM call_records WHERE from_number=personal.number AND direction='outbound' AND status IS DISTINCT FROM 'blocked' AND called_at>=now()-interval '24 hours') >= personal.outbound_daily_limit THEN why:='personal_line_daily_limit';
    ELSE caller:=personal.number;
    END IF;
  END IF;
  -- Texted: the number the lead was told to expect a call from.
  IF why='allowed' AND caller IS NULL THEN
    SELECT r.caller_id INTO caller FROM public.voice_destination_routes r
      JOIN public.phone_numbers n ON n.number=r.caller_id AND n.status='active'
      WHERE r.phone=k AND EXISTS(SELECT 1 FROM public.lead_auto_texts x
        WHERE x.business='hair' AND x.phone=k AND x.status='sent' AND x.from_number=r.caller_id);
  END IF;
  -- The Sales Call (and anyone without their own number yet) uses the rotating pool.
  IF why='allowed' AND caller IS NULL THEN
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
REVOKE ALL ON FUNCTION public.claim_outbound_call(text,text,uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_outbound_call(text,text,uuid,uuid,uuid,boolean) TO service_role;
