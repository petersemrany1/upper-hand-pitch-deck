create table if not exists public.sales_director_scripts (
 call_id uuid primary key references public.call_records(id) on delete cascade,
 rep_id uuid not null, lead_id uuid not null,
 state text not null default 'queued' check (state in ('queued','running','ready','error','skipped')),
 ticket uuid unique, updated_at timestamptz not null default now(),
 attempts integer not null default 1, source_hash text, result jsonb, turns jsonb,
 mode text, seconds int, failure text, input_tokens int, output_tokens int
);
alter table public.sales_director_scripts enable row level security;
revoke all on public.sales_director_scripts from public, anon, authenticated, service_role;
grant select,insert,update on public.sales_director_scripts to service_role;
