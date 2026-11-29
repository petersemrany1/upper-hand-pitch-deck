-- Replies to automatic lead texts are now read and understood (AI, with
-- keyword rules as the fallback) before anything is sent back. Only "wants a
-- call" while nobody is free gets an automatic answer; "thanks", questions
-- and anything unclear are left for a person. Both businesses.

ALTER TABLE public.lead_auto_text_replies
  ADD COLUMN IF NOT EXISTS intent text
    CHECK (intent IS NULL OR intent IN ('call_me','thanks','later','question','not_interested','wrong_number','other')),
  ADD COLUMN IF NOT EXISTS intent_source text CHECK (intent_source IS NULL OR intent_source IN ('ai','rules')),
  ADD COLUMN IF NOT EXISTS classified_at timestamptz;
CREATE INDEX IF NOT EXISTS lead_auto_text_replies_unread ON public.lead_auto_text_replies(received_at) WHERE intent IS NULL;

-- Record what a reply meant and act on it (once; later calls change nothing).
--   later                       -> not pushed to the top of the queue (a rep books it)
--   not_interested/wrong_number -> no more automatic texts, not pushed to the top
--   everything else             -> stays at the top of the queue ("call now")
CREATE OR REPLACE FUNCTION public.apply_lead_auto_text_reply_intent(p_provider_id text,p_intent text,p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET lock_timeout='1500ms' AS $$
DECLARE r public.lead_auto_text_replies; t public.lead_auto_texts;
BEGIN
  UPDATE public.lead_auto_text_replies SET intent=p_intent,intent_source=p_source,classified_at=now()
    WHERE provider_id=p_provider_id AND intent IS NULL RETURNING * INTO r;
  IF NOT FOUND THEN RETURN jsonb_build_object('applied',false); END IF;
  SELECT * INTO t FROM public.lead_auto_texts WHERE id=r.auto_text_id;
  IF p_intent IN ('later','not_interested','wrong_number') THEN
    IF r.business='hair' THEN
      UPDATE public.meta_leads SET auto_text_replied_at=NULL WHERE id=r.lead_id AND auto_text_replied_at<=r.received_at;
    ELSE
      UPDATE public.legal_client_leads SET auto_text_replied_at=NULL WHERE id=r.lead_id AND auto_text_replied_at<=r.received_at;
    END IF;
  END IF;
  IF p_intent IN ('not_interested','wrong_number') AND t.phone IS NOT NULL THEN
    INSERT INTO public.lead_auto_text_opt_outs(business,phone,lead_id,provider_id,created_at)
      VALUES(r.business,t.phone,r.lead_id,r.provider_id,r.received_at) ON CONFLICT DO NOTHING;
    UPDATE public.lead_auto_texts SET status='skipped',skip_reason='opted_out',updated_at=now()
      WHERE business=r.business AND phone=t.phone AND status='pending';
  END IF;
  RETURN jsonb_build_object('applied',true,'intent',p_intent,'lead_id',r.lead_id);
END $$;
REVOKE ALL ON FUNCTION public.apply_lead_auto_text_reply_intent(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_lead_auto_text_reply_intent(text,text,text) TO service_role;

-- A friendlier answer for "yes, call me" while nobody is free. Only replaces
-- the original wording; a version someone edited in Settings is kept.
UPDATE public.lead_auto_text_settings
  SET no_rep_reply_body='No worries {first_name}, I''ll get one of the team to give you a call shortly.'
  WHERE (business='hair' AND no_rep_reply_body='Thanks {first_name}! A consultant will call you as soon as one''s free.')
     OR (business='legal' AND no_rep_reply_body='Thanks {first_name}! One of our team will call you as soon as someone''s free.');
