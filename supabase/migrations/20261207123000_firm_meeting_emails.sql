-- Already applied live (2026-12-10 check), but not recorded in Lovable's migration log,
-- so the runner kept retrying it and blocking every later migration. Skip when
-- public.legal_firm_meeting_emails exists; a fresh database still runs the original SQL below.
DO $guard$
BEGIN
  IF to_regclass('public.legal_firm_meeting_emails') IS NULL THEN
    EXECUTE $migration_body$
-- Only bookings saved after deployment enrol. Google imports have no guest list here.
alter table public.legal_firm_meetings add column if not exists booking_email_guests text[];
create table if not exists public.legal_firm_meeting_emails (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.legal_firm_meetings(id) on delete cascade,
  recipient text not null,
  starts_at timestamptz not null,
  state text not null default 'queued' check (state in ('queued','sending','sent','review','cancelled')),
  next_attempt_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz,
  receipt text,
  error text,
  mail jsonb,
  unique (meeting_id, recipient, starts_at)
);
alter table public.legal_firm_meeting_emails enable row level security;
revoke all on public.legal_firm_meeting_emails from public, anon, authenticated;
grant select,insert,update,delete on public.legal_firm_meeting_emails to service_role;
create index if not exists legal_firm_meeting_emails_due on public.legal_firm_meeting_emails(next_attempt_at)
  where state in ('queued','sending');
create or replace function public.legal_queue_meeting_emails() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.source = 'portal' and new.booking_email_guests is not null then
    if tg_op = 'UPDATE' then
      update public.legal_firm_meeting_emails set state = 'cancelled'
      where meeting_id = new.id and state in ('queued','sending')
        and (new.status <> 'scheduled' or starts_at <> new.starts_at);
    end if;
    if new.status = 'scheduled' and new.starts_at > now()
       and (tg_op = 'INSERT' or old.booking_email_guests is null) then
      insert into public.legal_firm_meeting_emails(meeting_id, recipient, starts_at)
      select new.id, lower(trim(guest)), new.starts_at from unnest(new.booking_email_guests) guest
      where trim(guest) <> '' on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists legal_queue_meeting_emails on public.legal_firm_meetings;
create trigger legal_queue_meeting_emails after insert or update of starts_at, status, booking_email_guests
on public.legal_firm_meetings for each row execute function public.legal_queue_meeting_emails();
$migration_body$;
  END IF;
END
$guard$;
