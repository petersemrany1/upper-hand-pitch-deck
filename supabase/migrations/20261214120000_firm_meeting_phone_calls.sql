-- Firm meetings can be a phone call instead of a Google Meet (Peter, 2026-12-14).
-- A phone call still gets the calendar invite, confirmation email and reminder
-- texts, but no Meet link: the texts say "I'll call you on this number".
alter table public.legal_firm_meetings
  add column if not exists call_type text not null default 'meet',
  add column if not exists call_phone text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'legal_firm_meetings_call_type_check') then
    alter table public.legal_firm_meetings
      add constraint legal_firm_meetings_call_type_check check (call_type in ('meet', 'phone'));
  end if;
end $$;
