-- Hair: a patient ringing back who no rep has called yet no longer rings the
-- admins (Peter, 2026-12-17). Nobody is rung: they get the voicemail and go to
-- the top of the dialler queue ("Got back to us — call now") for whoever's next.
-- A rep who called them still gets the call; clinics calling still reach admins.
CREATE OR REPLACE FUNCTION public.resolve_inbound_voice_targets(p_phone text,p_call_sid text,p_to text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout='3500ms' SET lock_timeout='1500ms' AS $$
DECLARE k text:=public.sales_journey_phone(p_phone); c public.call_records; reps uuid[]; lead uuid; personal public.personal_phone_lines;
BEGIN
  SELECT * INTO personal FROM public.personal_phone_lines WHERE number=p_to;
  SELECT * INTO c FROM public.call_records WHERE (personal.id IS NULL OR from_number=personal.number) AND public.sales_journey_phone(phone)=k AND direction='outbound' AND status IS DISTINCT FROM 'blocked' ORDER BY called_at DESC LIMIT 1;
  lead:=c.lead_id;
  IF lead IS NULL AND c.clinic_id IS NULL THEN
    SELECT id INTO lead FROM public.meta_leads WHERE public.sales_journey_phone(phone)=k ORDER BY updated_at DESC LIMIT 1;
  END IF;
  IF lead IS NULL AND c.clinic_id IS NULL THEN
    SELECT id INTO c.clinic_id FROM public.clinics WHERE public.sales_journey_phone(phone)=k LIMIT 1;
  END IF;
  -- The rep who last called them; with no rep, admins only for a clinic.
  SELECT array_agg(id ORDER BY CASE WHEN id=c.rep_id THEN 0 ELSE 1 END,id) INTO reps FROM (
    SELECT id FROM public.sales_reps WHERE is_active
      AND (id=c.rep_id OR (c.rep_id IS NULL AND c.clinic_id IS NOT NULL AND role='admin'))
    ORDER BY CASE WHEN id=c.rep_id THEN 0 ELSE 1 END,id LIMIT 10
  ) r;
  IF personal.id IS NOT NULL THEN
    SELECT array_agg(id) INTO reps FROM sales_reps WHERE id=personal.rep_id AND is_active AND personal.enabled AND EXISTS(SELECT 1 FROM auth.users WHERE id=personal.user_id);
    c.rep_id:=personal.rep_id;
  END IF;
  -- Nobody rung for a patient: queue them for the next call.
  IF coalesce(cardinality(reps),0)=0 AND lead IS NOT NULL THEN
    UPDATE public.meta_leads SET auto_text_replied_at=greatest(coalesce(auto_text_replied_at,'-infinity'::timestamptz),now())
      WHERE id=lead;
  END IF;
  INSERT INTO public.call_records(twilio_call_sid,phone,from_number,direction,status,rep_id,lead_id,clinic_id)
    VALUES(p_call_sid,p_phone,p_to,'inbound',CASE WHEN coalesce(cardinality(reps),0)>0 THEN 'ringing' ELSE 'no-answer' END,coalesce(c.rep_id,reps[1]),lead,c.clinic_id)
    ON CONFLICT(twilio_call_sid) DO NOTHING;
  RETURN jsonb_build_object('rep_ids',coalesce(to_jsonb(reps),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.resolve_inbound_voice_targets(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_inbound_voice_targets(text,text,text) TO service_role;
