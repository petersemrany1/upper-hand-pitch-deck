-- Private review history only. No triggers, outgoing notifications or rep access.
create table if not exists public.sales_director_reviews (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  business text not null check (business in ('hair','legal')),
  rep_id uuid not null,
  call_id uuid not null,
  lead_id uuid not null,
  skill text not null,
  action text not null check (action in ('approve','reject','correct','coached','applied','missed','no_opportunity','unclear','qualify','exclude','reset')),
  note text not null default '' check (length(note) <= 1600)
);
alter table public.sales_director_reviews enable row level security;
revoke all on public.sales_director_reviews from public, anon, authenticated, service_role;
grant select,insert on public.sales_director_reviews to service_role;
create index if not exists sales_director_reviews_lookup on public.sales_director_reviews(business,rep_id,created_at desc,id);
