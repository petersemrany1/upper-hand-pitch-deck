-- Closer-call reminders are now: booking text, 3 days before, day before, morning of
-- (Sam, 2026-12-17). Allow the new 'three_days' kind; old kinds stay for history.
alter table public.legal_firm_meeting_reminders
  drop constraint if exists legal_firm_meeting_reminders_kind_check;
alter table public.legal_firm_meeting_reminders
  add constraint legal_firm_meeting_reminders_kind_check
  check (kind in ('booked','three_days','day_before','nudge','morning','hour','ten'));
