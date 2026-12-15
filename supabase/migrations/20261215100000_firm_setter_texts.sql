-- Setter (discovery) calls booked on Calendly get reminder texts like the closer
-- call: 3 days before, day before (reply YES), follow-up, morning of, 30 min before.
-- Firms that enquire and don't book get one text + one email with the Calendly
-- link 5 minutes later. (Peter, 2026-12-15.)
create table if not exists public.legal_firm_setter_texts (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.legal_firm_applications(id) on delete cascade,
  -- 'enquiry', or the Calendly event uri @ start time (a moved booking is a new run).
  event_key text not null,
  kind text not null check (kind in ('enquiry_text','enquiry_email','three_days','day_before','nudge','morning','thirty')),
  due_at timestamptz not null,
  starts_at timestamptz,
  zone text not null default 'Australia/Sydney',
  how jsonb,
  host_name text,
  state text not null default 'pending'
    check (state in ('pending','sending','sent','failed','skipped','cancelled')),
  body text,
  message_id uuid,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (application_id, event_key, kind)
);
create index if not exists legal_firm_setter_texts_due on public.legal_firm_setter_texts(due_at) where state = 'pending';

grant select, insert, update, delete on public.legal_firm_setter_texts to service_role;
revoke all on public.legal_firm_setter_texts from public, anon, authenticated;
alter table public.legal_firm_setter_texts enable row level security;

-- One text can only be claimed once, even if two cron runs overlap.
create or replace function public.legal_claim_firm_setter_text(p_id uuid) returns boolean
language sql security definer set search_path = public as $$
  update legal_firm_setter_texts set state = 'sending'
  where id = p_id and state = 'pending'
  returning true
$$;
revoke all on function public.legal_claim_firm_setter_text(uuid) from public, anon, authenticated;
grant execute on function public.legal_claim_firm_setter_text(uuid) to service_role;
