-- Already applied live (2026-12-10 check), but not recorded in Lovable's migration log,
-- so the runner kept retrying it and blocking every later migration. Skip when
-- public.legal_firm_private_wa_tests exists; a fresh database still runs the original SQL below.
DO $guard$
BEGIN
  IF to_regclass('public.legal_firm_private_wa_tests') IS NULL THEN
    EXECUTE $migration_body$
-- Operator-staged tests never enter the applicant, call or SMS queues.
create table public.legal_firm_private_wa_tests (
 id uuid primary key default gen_random_uuid(), application_id uuid not null references public.legal_firm_applications,
 phone text not null check (phone ~ '^\+614[0-9]{8}$'), first_name text not null, template_sid text not null,
 status text not null default 'ready' check (status in ('ready','sending','accepted','sent','delivered','read','failed','unknown','stopped')),
 approved_by uuid, approved_at timestamptz, sid text unique,
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '24 hours'
);
alter table public.legal_firm_private_wa_tests enable row level security;
revoke all on public.legal_firm_private_wa_tests from public,anon,authenticated;
grant select,insert,update on public.legal_firm_private_wa_tests to service_role;
$migration_body$;
  END IF;
END
$guard$;
