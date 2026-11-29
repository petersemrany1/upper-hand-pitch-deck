-- "Consultant free" text: no backfill. Only leads marked no answer, and only
-- unanswered calls made from 29 Nov 2026 (Sydney) count toward the threshold,
-- so older leads with a long history of missed calls are never texted.
CREATE OR REPLACE FUNCTION public.lead_auto_text_nudge_candidates(p_business text DEFAULT 'hair',p_limit integer DEFAULT 300)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public SET statement_timeout='8s' AS $$
DECLARE s public.lead_auto_text_settings; out jsonb; since constant timestamptz := '2026-11-28 13:00:00+00';
BEGIN
  SELECT * INTO s FROM public.lead_auto_text_settings WHERE business=p_business;
  IF NOT FOUND OR NOT s.enabled OR NOT s.nudge_enabled OR p_business<>'hair' THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO out FROM (
    SELECT l.id AS lead_id, public.sales_journey_phone(l.phone) AS phone,
      (SELECT jsonb_agg(jsonb_build_object('direction',c.direction,'status',c.status,'called_at',c.called_at,
         'duration',coalesce(c.duration_seconds,c.duration)) ORDER BY c.called_at)
       FROM public.call_records c WHERE c.lead_id=l.id AND c.called_at>=since) AS calls
    FROM (SELECT DISTINCT lead_id FROM public.call_records
          WHERE called_at >= greatest(now()-interval '3 days',since) AND lead_id IS NOT NULL AND direction='outbound'
            AND status IS DISTINCT FROM 'blocked') recent
    JOIN public.meta_leads l ON l.id=recent.lead_id
    WHERE public.sales_journey_phone(l.phone) ~ '^614[0-9]{8}$'
      AND (lower(coalesce(l.status,'')) LIKE '%no_answer%' OR lower(coalesce(l.status,''))='contacted'
           OR lower(coalesce(l.status,'')) LIKE '%no answer%')
      AND NOT EXISTS (SELECT 1 FROM public.lead_auto_texts t WHERE t.business=p_business AND t.lead_id=l.id AND t.kind='nudge')
      AND (SELECT count(*) FROM public.call_records c WHERE c.lead_id=l.id AND c.direction='outbound'
            AND c.called_at>=since AND c.status IS DISTINCT FROM 'blocked') >= s.nudge_after_missed
    LIMIT p_limit
  ) x;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.lead_auto_text_nudge_candidates(text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lead_auto_text_nudge_candidates(text,integer) TO service_role;
