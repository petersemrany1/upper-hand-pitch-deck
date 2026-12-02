-- Firm Google Meet meetings + reminder texts (Peter, 2026-12-02).
-- Meetings come from two places: booked in the portal (creates the Google
-- Calendar event with a Meet link) or found in a connected Google Calendar.
-- Server code (service role) is the only reader/writer; staff use server functions.

create table public.legal_google_calendar_connections (
  user_id uuid primary key,
  google_email text not null,
  google_name text,
  refresh_token text not null,
  access_token text,
  access_expires_at timestamptz,
  calendar_id text not null default 'primary',
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text
);

create table public.legal_firm_meetings (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  application_id uuid references public.legal_firm_applications(id) on delete set null,
  google_event_id text,
  source text not null default 'portal' check (source in ('portal','google')),
  title text not null check (length(trim(title)) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  zone text not null default 'Australia/Sydney',
  contact_name text,
  contact_email text,
  meet_url text,
  status text not null default 'scheduled' check (status in ('scheduled','cancelled','completed')),
  version integer not null default 1,
  version_changed_at timestamptz not null default now(),
  page_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  video_url text,
  page_views integer not null default 0,
  video_plays integer not null default 0,
  last_viewed_at timestamptz,
  reminders_paused boolean not null default false,
  confirmed_at timestamptz,
  latest_reply text,
  latest_reply_at timestamptz,
  needs_call boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create unique index legal_firm_meetings_event on public.legal_firm_meetings(owner_user_id, google_event_id)
  where google_event_id is not null;
create index legal_firm_meetings_app on public.legal_firm_meetings(application_id, starts_at);
create index legal_firm_meetings_upcoming on public.legal_firm_meetings(starts_at) where status = 'scheduled';

create table public.legal_firm_meeting_reminders (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.legal_firm_meetings(id) on delete cascade,
  version integer not null,
  kind text not null check (kind in ('booked','day_before','nudge','morning','hour','ten')),
  due_at timestamptz not null,
  state text not null default 'pending'
    check (state in ('pending','sending','sent','failed','skipped','cancelled')),
  message_id uuid,
  body text,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (meeting_id, version, kind)
);
create index legal_firm_meeting_reminders_due on public.legal_firm_meeting_reminders(due_at) where state = 'pending';

grant select, insert, update, delete on public.legal_google_calendar_connections,
  public.legal_firm_meetings, public.legal_firm_meeting_reminders to service_role;
revoke all on public.legal_google_calendar_connections, public.legal_firm_meetings,
  public.legal_firm_meeting_reminders from public, anon, authenticated;
alter table public.legal_google_calendar_connections enable row level security;
alter table public.legal_firm_meetings enable row level security;
alter table public.legal_firm_meeting_reminders enable row level security;

-- One reminder can only be claimed once, even if two cron runs overlap.
create function public.legal_claim_firm_meeting_reminder(p_id uuid) returns boolean
language sql security definer set search_path = public as $$
  update legal_firm_meeting_reminders set state = 'sending'
  where id = p_id and state = 'pending'
  returning true
$$;
revoke all on function public.legal_claim_firm_meeting_reminder(uuid) from public, anon, authenticated;
grant execute on function public.legal_claim_firm_meeting_reminder(uuid) to service_role;
