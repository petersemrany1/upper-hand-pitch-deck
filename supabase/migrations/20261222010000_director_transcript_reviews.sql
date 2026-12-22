-- Service-only job queue and redacted results. No raw transcripts, no CRM writes.
create table if not exists public.sales_director_hair_reviews (
 call_id uuid primary key references public.call_records(id) on delete cascade,
 rep_id uuid not null,
 lead_id uuid not null,
 state text not null default 'queued' check (state in ('queued','running','ready','error','skipped')),
 ticket uuid unique,
 updated_at timestamptz not null default now(),
 attempts integer not null default 0,
 version integer not null default 1,
 source_hash text,
 result jsonb,
 input_tokens integer,
 output_tokens integer
);
alter table public.sales_director_hair_reviews enable row level security;
revoke all on public.sales_director_hair_reviews from public, anon, authenticated, service_role;
grant select,insert,update on public.sales_director_hair_reviews to service_role;
