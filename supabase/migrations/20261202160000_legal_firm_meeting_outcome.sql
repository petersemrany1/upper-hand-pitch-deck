-- Did the firm actually turn up to the Google Meet? Staff mark it after the meeting.
alter table public.legal_firm_meetings
  add column if not exists outcome text check (outcome in ('showed','no_show')),
  add column if not exists outcome_at timestamptz,
  add column if not exists outcome_by uuid;
