-- A Google Meet booked from a firm's closer-call form moves the firm in the
-- same transaction that saves the meeting. Imported calendar events are separate.
create or replace function public.legal_advance_firm_on_closer_booking()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  -- Calendar sync can insert the Google event before the booking request saves it.
  if tg_op = 'UPDATE' and old.source = 'portal' then
    return new;
  end if;

  update public.legal_firm_applications
     set stage = 'zoom_booked'
   where id = new.application_id
     and stage in ('new', 'no_answer', 'follow_up', 'calendly_booked', 'dead');

  if found then
    insert into public.legal_firm_application_notes (application_id, body, kind)
    values (new.application_id, 'Moved to Closer call booked', 'system');
  end if;
  return new;
end;
$$;

drop trigger if exists legal_advance_firm_on_closer_booking on public.legal_firm_meetings;
create trigger legal_advance_firm_on_closer_booking
after insert or update of source on public.legal_firm_meetings
for each row when (new.source = 'portal' and new.status = 'scheduled'
                   and new.application_id is not null and new.google_event_id is not null)
execute function public.legal_advance_firm_on_closer_booking();
