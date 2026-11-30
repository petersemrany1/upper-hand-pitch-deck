-- Persist the authenticated author of new manually sent Legal client messages.
ALTER TABLE public.legal_sms_messages ADD COLUMN IF NOT EXISTS sender_user_id uuid;
CREATE INDEX IF NOT EXISTS legal_sms_author_thread ON public.legal_sms_messages(sender_user_id,thread_id) WHERE sender_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS legal_firm_sms_author_application ON public.legal_firm_application_messages(created_by,application_id) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS legal_firm_sms_source ON public.legal_firm_application_messages(source_sms_id) WHERE source_sms_id IS NOT NULL;

DO $policies$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='legal_sms_messages' AND policyname='inbox_sender_is_self') THEN
    CREATE POLICY inbox_sender_is_self ON public.legal_sms_messages AS RESTRICTIVE FOR INSERT TO authenticated
      WITH CHECK (sender_user_id IS NULL OR sender_user_id=(SELECT auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='legal_sms_messages' AND policyname='inbox_sender_update_is_self') THEN
    CREATE POLICY inbox_sender_update_is_self ON public.legal_sms_messages AS RESTRICTIVE FOR UPDATE TO authenticated
      USING (sender_user_id IS NULL OR sender_user_id=(SELECT auth.uid()))
      WITH CHECK (sender_user_id IS NULL OR sender_user_id=(SELECT auth.uid()));
  END IF;
END $policies$;
