-- Server-only storage. No raw recording, transcript, voice credentials or playback URL.
create table if not exists public.ad_doctor_reviews (
 business text not null check (business in ('hair','legal','partners')),
 kind text not null check (kind in ('pulse','day','week','month','audio','video')),
 reference text not null,
 payload jsonb not null,
 created_at timestamptz not null default now(),
 primary key(business,kind,reference)
);
alter table public.ad_doctor_reviews enable row level security;
revoke all on public.ad_doctor_reviews from public, anon, authenticated;
grant select,insert,update,delete on public.ad_doctor_reviews to service_role;
create index if not exists ad_doctor_recent on public.ad_doctor_reviews(business,kind,created_at desc);
