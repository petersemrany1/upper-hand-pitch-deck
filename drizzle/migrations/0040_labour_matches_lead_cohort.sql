-- Numbers page: labour now covers the same leads as the bookings it is divided by.
--
-- Before: hours were cut by the day the call was made, while bookings, shows,
-- spend and bonuses are cut by the day the lead arrived. So "This month" on the
-- 2nd charged every hour worked on the 1st-2nd (almost all of it chasing last
-- month's leads) against the one booking from this month's leads: $414 of
-- labour and 13.7 h per booking, when only 1.9 h had gone on those leads.
-- Over November it charged 95.5 h, of which ~75 h went on November's leads.
--
-- After: each rep-day's hours are still split across the leads called that day
-- (by talk time, else by leads), but each share is now counted in the window
-- of the lead's arrival day, whenever the call happened. Time on rep-days with
-- no lead call at all ("(unallocated)") stays on the day it was worked.
-- Over all time the total hours are unchanged.

CREATE OR REPLACE VIEW public.rep_day_cohort_calls AS
SELECT COALESCE(c.rep_id, CASE WHEN c.direction = 'inbound' THEN l.rep_id END, public.peter_rep_id()) AS rep_id,
       (c.called_at AT TIME ZONE 'Australia/Sydney')::date AS work_date,
       (l.created_at AT TIME ZONE 'Australia/Sydney')::date AS cohort_date,
       public.lead_location(l.campaign_name, l.raw_payload, l.id) AS location,
       NULLIF(btrim(l.ad_name), '') AS ad_name,
       sum(COALESCE(c.duration, 0))::bigint AS talk_secs,
       count(DISTINCT c.lead_id)::bigint AS leads
FROM public.call_records c
JOIN public.meta_leads l ON l.id = c.lead_id
WHERE c.called_at IS NOT NULL
  AND NOT public.is_test_lead(c.lead_id)
GROUP BY 1, 2, 3, 4, 5;
ALTER VIEW public.rep_day_cohort_calls SET (security_invoker = true);
GRANT SELECT ON public.rep_day_cohort_calls TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.labour_by_key(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_mode text DEFAULT 'location'::text, p_rep uuid DEFAULT NULL::uuid)
RETURNS TABLE(key text, hours numeric, hourly_cost numeric, hours_missing_rate numeric, hours_fallback numeric, bookings bigint, bonus_cost numeric, bonus_missing_rate bigint)
LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  WITH days AS (
    -- A lead that arrived on or after p_from can only be called on or after
    -- p_from, so earlier rep-days can never hold time on the window's leads.
    SELECT rc.rep_id, rc.work_date,
           COALESCE(o.hours, rc.calc_hours) AS hours,
           rr.hourly_rate
    FROM public.rep_call_days rc
    LEFT JOIN public.rep_hour_overrides o ON o.rep_id = rc.rep_id AND o.work_date = rc.work_date
    LEFT JOIN LATERAL public.rep_rate_for(rc.rep_id, rc.work_date) rr ON true
    WHERE (p_from IS NULL OR rc.work_date >= p_from)
      AND (p_rep IS NULL OR rc.rep_id = p_rep)
  ),
  parts AS (
    -- Every lead called on those rep-days, whatever its arrival day, so each
    -- day's hours are shared out over everything worked on that day.
    SELECT k.rep_id, k.work_date, k.cohort_date,
           COALESCE(CASE WHEN p_mode = 'ad' THEN k.ad_name ELSE k.location END, 'Website') AS key,
           sum(k.talk_secs) AS talk_secs, sum(k.leads) AS leads
    FROM public.rep_day_cohort_calls k
    WHERE (p_from IS NULL OR k.work_date >= p_from)
      AND (p_rep IS NULL OR k.rep_id = p_rep)
    GROUP BY 1, 2, 3, 4
  ),
  w AS (
    SELECT p.rep_id, p.work_date, p.cohort_date, p.key,
           CASE WHEN sum(p.talk_secs) OVER (PARTITION BY p.rep_id, p.work_date) > 0
                THEN p.talk_secs::numeric / sum(p.talk_secs) OVER (PARTITION BY p.rep_id, p.work_date)
                ELSE p.leads::numeric / NULLIF(sum(p.leads) OVER (PARTITION BY p.rep_id, p.work_date), 0)
           END AS wt,
           (sum(p.talk_secs) OVER (PARTITION BY p.rep_id, p.work_date) = 0) AS is_fallback
    FROM parts p
  ),
  alloc AS (
    -- Keep only the shares spent on leads that arrived in the window.
    SELECT w.key, d.hours * w.wt AS hours, d.hourly_rate,
           CASE WHEN w.is_fallback THEN d.hours * w.wt ELSE 0 END AS fb
    FROM w JOIN days d ON d.rep_id = w.rep_id AND d.work_date = w.work_date
    WHERE w.wt IS NOT NULL
      AND (p_from IS NULL OR w.cohort_date >= p_from)
      AND (p_to IS NULL OR w.cohort_date <= p_to)
  ),
  lab AS (
    SELECT a.key, sum(a.hours) AS hours,
           sum(CASE WHEN a.hourly_rate IS NOT NULL THEN a.hours * a.hourly_rate ELSE 0 END) AS hourly_cost,
           sum(CASE WHEN a.hourly_rate IS NULL THEN a.hours ELSE 0 END) AS hours_missing_rate,
           sum(a.fb) AS hours_fallback
    FROM alloc a GROUP BY 1
  ),
  un AS (
    -- Rep-days with no lead call at all have no arrival day; they stay on the
    -- day they were worked.
    SELECT '(unallocated)'::text AS key, sum(d.hours) AS hours,
           sum(CASE WHEN d.hourly_rate IS NOT NULL THEN d.hours * d.hourly_rate ELSE 0 END) AS hourly_cost,
           sum(CASE WHEN d.hourly_rate IS NULL THEN d.hours ELSE 0 END) AS hours_missing_rate,
           0::numeric AS hours_fallback
    FROM days d
    WHERE (p_to IS NULL OR d.work_date <= p_to)
      AND NOT EXISTS (SELECT 1 FROM parts p WHERE p.rep_id = d.rep_id AND p.work_date = d.work_date)
    HAVING sum(d.hours) > 0
  ),
  lab_all AS (SELECT * FROM lab UNION ALL SELECT * FROM un),
  bkeys AS (
    SELECT COALESCE(CASE WHEN p_mode = 'ad' THEN a.ad_name ELSE a.location END, 'Website') AS key,
           a.rep_id, a.cohort_date
    FROM public.booking_rep_attribution a
    WHERE (p_from IS NULL OR a.cohort_date >= p_from)
      AND (p_to IS NULL OR a.cohort_date <= p_to)
      AND (p_rep IS NULL OR a.rep_id = p_rep)
  ),
  bon AS (
    SELECT b.key, count(*)::bigint AS bookings,
           sum(COALESCE(rr.booking_bonus, 0)) AS bonus_cost,
           count(*) FILTER (WHERE rr.booking_bonus IS NULL)::bigint AS bonus_missing_rate
    FROM bkeys b
    LEFT JOIN LATERAL public.rep_rate_for(b.rep_id, b.cohort_date) rr ON true
    GROUP BY 1
  )
  SELECT COALESCE(l.key, b.key),
         COALESCE(l.hours, 0), COALESCE(l.hourly_cost, 0), COALESCE(l.hours_missing_rate, 0),
         COALESCE(l.hours_fallback, 0), COALESCE(b.bookings, 0), COALESCE(b.bonus_cost, 0),
         COALESCE(b.bonus_missing_rate, 0)
  FROM lab_all l
  FULL OUTER JOIN bon b ON lower(b.key) = lower(l.key)
$function$;
GRANT EXECUTE ON FUNCTION public.labour_by_key(date, date, text, uuid) TO authenticated, service_role;
