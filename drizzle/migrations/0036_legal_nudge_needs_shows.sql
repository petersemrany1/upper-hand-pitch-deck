-- Legal "one of our team is free right now" text: only when a firm can still
-- take the client. A firm can take them when it serves the client's city (its
-- own city or one of its active offices) and has shows left in its pack
-- (legal_get_firm_pack_balance > 0). A client whose city no firm serves
-- counts any active firm with shows left. The seeded test firm never counts.
CREATE FUNCTION public.legal_lead_shows_available(p_lead_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public SET statement_timeout='3s' AS $$
DECLARE lead_city text; served boolean;
BEGIN
  SELECT nullif(lower(trim(l.city)),'') INTO lead_city FROM public.legal_client_leads l WHERE l.id=p_lead_id;
  served := lead_city IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.legal_firms f
    WHERE f.is_active AND lower(trim(f.firm_name))<>'test family law firm'
      AND (lower(trim(coalesce(f.city,'')))=lead_city OR EXISTS (SELECT 1 FROM public.legal_firm_locations o
        WHERE o.firm_id=f.id AND o.is_active AND lower(trim(coalesce(o.city,'')))=lead_city)));
  RETURN EXISTS (
    SELECT 1 FROM public.legal_firms f
    WHERE f.is_active AND lower(trim(f.firm_name))<>'test family law firm'
      AND (NOT served OR lower(trim(coalesce(f.city,'')))=lead_city OR EXISTS (SELECT 1 FROM public.legal_firm_locations o
        WHERE o.firm_id=f.id AND o.is_active AND lower(trim(coalesce(o.city,'')))=lead_city))
      AND coalesce(public.legal_get_firm_pack_balance(f.id),0) > 0);
END $$;
REVOKE ALL ON FUNCTION public.legal_lead_shows_available(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legal_lead_shows_available(uuid) TO service_role;
