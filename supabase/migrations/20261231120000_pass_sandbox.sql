-- Provision specific test recipients privately. No client or service-role writes.
create table if not exists public.booking_pass_test_recipients (
 service text not null check (service in ('hair','legal')),
 lead_id uuid not null,
 phone_hash text not null check (length(phone_hash)=64),
 primary key (service, lead_id)
);
alter table public.booking_pass_test_recipients enable row level security;
revoke all on public.booking_pass_test_recipients from public, anon, authenticated, service_role;
grant select on public.booking_pass_test_recipients to service_role;
