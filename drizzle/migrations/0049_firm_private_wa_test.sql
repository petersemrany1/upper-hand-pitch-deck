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
