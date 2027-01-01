-- Private, report-only service periods. No access from the browser and no
-- payroll actions. Unit ranges keep overlaps out without requiring btree_gist.
CREATE TABLE IF NOT EXISTS public.numbers_pay_periods (
  business text NOT NULL CHECK (business IN ('hair','legal')),
  rep text NOT NULL CHECK (rep IN ('Bec','Nina')),
  period_from date NOT NULL,
  period_to date NOT NULL CHECK (period_to - period_from BETWEEN 0 AND 13),
  sales_hours numeric(7,2) NOT NULL CHECK (sales_hours BETWEEN 0 AND 336),
  training_hours numeric(7,2) NOT NULL DEFAULT 0 CHECK (training_hours BETWEEN 0 AND 336),
  hourly_cents integer NOT NULL CHECK (hourly_cents BETWEEN 1 AND 100000),
  booking_count integer NOT NULL CHECK (booking_count BETWEEN 0 AND 10000),
  bonus_cents integer NOT NULL CHECK (bonus_cents BETWEEN 0 AND 100000000),
  special_date date CHECK (special_date BETWEEN period_from AND period_to),
  special_count integer NOT NULL DEFAULT 0 CHECK (special_count BETWEEN 0 AND booking_count),
  special_cents integer NOT NULL DEFAULT 0 CHECK (special_cents BETWEEN 0 AND bonus_cents),
  CHECK ((special_date IS NULL AND special_count=0 AND special_cents=0) OR
    (special_date IS NOT NULL AND special_count>0 AND special_cents>0)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business,rep,period_from),
  EXCLUDE USING gist (
    daterange(period_from,period_to,'[]') WITH &&,
    (int4range(CASE business WHEN 'hair' THEN 0 ELSE 1 END, CASE business WHEN 'hair' THEN 1 ELSE 2 END)) WITH &&,
    (int4range(CASE rep WHEN 'Bec' THEN 0 ELSE 1 END, CASE rep WHEN 'Bec' THEN 1 ELSE 2 END)) WITH &&
  )
);
ALTER TABLE public.numbers_pay_periods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.numbers_pay_periods FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.numbers_pay_periods TO service_role;
