-- Legal Inbox: each person sees only the clients they're involved with.
-- Admins (Hair or Legal) still see everything. Everyone else sees a client if
-- the client is assigned to them, they booked the client in, or they called
-- the client. (Peter's rule: Nina shouldn't see Bec's clients and so on.)
CREATE OR REPLACE FUNCTION public.legal_inbox_scope()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE rep uuid;
BEGIN
  IF public.is_admin_user() OR public.legal_is_admin_user() THEN
    RETURN jsonb_build_object('all',true,'lead_ids','[]'::jsonb);
  END IF;
  rep := public.legal_current_sales_rep_id();
  IF rep IS NULL THEN RETURN jsonb_build_object('all',false,'lead_ids','[]'::jsonb); END IF;
  RETURN jsonb_build_object('all',false,'lead_ids',coalesce((
    SELECT jsonb_agg(DISTINCT s.id) FROM (
      SELECT id FROM public.legal_client_leads WHERE rep_id = rep
      UNION SELECT lead_id FROM public.legal_call_records WHERE rep_id = rep AND lead_id IS NOT NULL
      UNION SELECT lead_id FROM public.legal_firm_appointments WHERE booking_rep_id = rep AND lead_id IS NOT NULL
    ) s(id)),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.legal_inbox_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.legal_inbox_scope() TO authenticated, service_role;
