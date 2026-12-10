-- Already applied live (2026-12-10 check), but not recorded in Lovable's migration log,
-- so the runner kept retrying it and blocking every later migration. Skip when
-- public.legal_firm_watch_links exists; a fresh database still runs the original SQL below.
DO $guard$
BEGIN
  IF to_regclass('public.legal_firm_watch_links') IS NULL THEN
    EXECUTE $migration_body$
create table if not exists public.legal_firm_watch_links (
  token uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.legal_firm_applications(id) on delete cascade,
  media_path text not null,
  label text not null,
  opened_at timestamptz,
  played_at timestamptz,
  duration_ms integer,
  coverage int4multirange not null default '{}',
  watched_ms integer not null default 0,
  created_at timestamptz not null default now(),
  unique (application_id, media_path)
);
alter table public.legal_firm_watch_links enable row level security;
revoke all on public.legal_firm_watch_links from public, anon, authenticated;
grant select, insert, update on public.legal_firm_watch_links to service_role;

create or replace function public.legal_record_firm_playback(
  p_token uuid, p_play boolean, p_duration integer, p_ranges jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  observed_at timestamptz := clock_timestamp();
  coverage_now int4multirange;
  d integer;
  incoming int4multirange;
begin
  select coverage, coalesce(duration_ms, p_duration) into coverage_now, d
    from public.legal_firm_watch_links where token=p_token for update;
  if not found then return; end if;
  if p_play and d between 1 and 7200000 then
    select coalesce(range_agg(int4range(a,b,'[)')), '{}'::int4multirange) into incoming
      from (select greatest(0,(v->>0)::integer) a, least(d,(v->>1)::integer) b
              from jsonb_array_elements(p_ranges) v) r where a<b;
    coverage_now := coverage_now + incoming;
  end if;
  update public.legal_firm_watch_links set opened_at=coalesce(opened_at, observed_at),
    played_at=case when p_play then coalesce(played_at,observed_at) else played_at end,
    duration_ms=case when p_play then d else duration_ms end,
    coverage=coverage_now,
    watched_ms=(select coalesce(sum(upper(r)-lower(r)),0) from unnest(coverage_now) r)
    where token=p_token;
end $$;
revoke all on function public.legal_record_firm_playback(uuid,boolean,integer,jsonb) from public, anon, authenticated;
grant execute on function public.legal_record_firm_playback(uuid,boolean,integer,jsonb) to service_role;

alter table public.legal_firm_outreach_templates add column if not exists template_version text;
update public.legal_firm_outreach_templates set check_at=now()
where variant in ('business','booked','personal_full') and template_version is null;
$migration_body$;
  END IF;
END
$guard$;
