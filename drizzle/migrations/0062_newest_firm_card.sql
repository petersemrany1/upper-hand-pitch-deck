-- A firm that applies again gets a second card with the same mobile. Texts and
-- replies used to stop, because the number matched two cards. The newest card
-- now takes them (Peter, 2026-12-28). legal_match_firm_application stays as it
-- is: it still answers only when one card has the number.
CREATE OR REPLACE FUNCTION public.legal_newest_firm_application(p_phone text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ SELECT id FROM public.legal_firm_applications WHERE public.legal_firm_phone_key(phone)=public.legal_firm_phone_key(p_phone) ORDER BY created_at DESC NULLS LAST, id DESC LIMIT 1; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.legal_newest_firm_application(text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.legal_newest_firm_application(text) TO service_role;
--> statement-breakpoint
-- Same trigger function as before; only the way it picks the card changes.
CREATE OR REPLACE FUNCTION public.legal_mirror_firm_sms()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE app_id uuid; BEGIN app_id:=public.legal_newest_firm_application(NEW.phone); IF app_id IS NOT NULL AND length(coalesce(NEW.body,''))>=1 THEN
IF TG_OP='UPDATE' THEN PERFORM public.legal_update_firm_sms_status(NULL,NEW.twilio_sid,NEW.delivery_status,NULL); RETURN NEW; END IF;
INSERT INTO public.legal_firm_application_messages(application_id,direction,phone,body,status,twilio_sid,source_sms_id,created_at,reviewed_at) VALUES(app_id,NEW.direction,public.legal_firm_phone_key(NEW.phone),NEW.body,coalesce(NEW.delivery_status,'unknown'),NEW.twilio_sid,NEW.id,NEW.created_at,CASE WHEN TG_OP='INSERT' THEN NULL ELSE now() END) ON CONFLICT DO NOTHING; END IF; RETURN NEW; END $function$;
