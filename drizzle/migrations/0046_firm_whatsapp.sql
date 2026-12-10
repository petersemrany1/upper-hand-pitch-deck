-- Already applied live (2026-12-10 check), but not recorded in Lovable's migration log,
-- so the runner kept retrying it and blocking every later migration. Skip when
-- public.legal_firm_wa_settings exists; a fresh database still runs the original SQL below.
DO $guard$
BEGIN
  IF to_regclass('public.legal_firm_wa_settings') IS NULL THEN
    EXECUTE $migration_body$
-- Future, authenticated Facebook applications only. Existing applications are never enrolled by a migration.
create table public.legal_firm_wa_settings (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default true, activated_at timestamptz not null default clock_timestamp(),
 opens time, closes time, check ((opens is null)=(closes is null) and opens<closes)
);
insert into public.legal_firm_wa_settings(singleton) values(true);
create table public.legal_firm_wa_templates (
 variant text primary key check(variant in ('after_hours','booked_full','booked_short')),
 sid text, status text not null default 'Preparing', check_at timestamptz not null default now()
);
insert into public.legal_firm_wa_templates(variant) values('after_hours'),('booked_full'),('booked_short');
create table public.legal_firm_wa_contacts (
 application_id uuid primary key references public.legal_firm_applications(id) on delete cascade,
 lead_id text not null unique, phone text not null, applied_at timestamptz not null, state_code text,
 stopped_at timestamptz, call_due_at timestamptz, call_alerted_at timestamptz
);
create table public.legal_firm_wa_jobs (
 id uuid primary key default gen_random_uuid(), application_id uuid not null references public.legal_firm_wa_contacts on delete cascade,
 phase text not null check(phase in ('application','booking')), due_at timestamptz not null, expires_at timestamptz not null,
 status text not null default 'queued' check(status in ('queued','held','stopped','expired','call','superseded','sending','accepted','sent','delivered','read','failed','unknown')),
 variant text references public.legal_firm_wa_templates, reason text, sid text unique,
 claimed_at timestamptz, submitted_at timestamptz, updated_at timestamptz not null default now(),
 check_at timestamptz not null default now(), unique(application_id,phase)
);
create index legal_firm_wa_due on public.legal_firm_wa_jobs(status,due_at);
alter table public.legal_firm_wa_settings enable row level security;
alter table public.legal_firm_wa_templates enable row level security;
alter table public.legal_firm_wa_contacts enable row level security;
alter table public.legal_firm_wa_jobs enable row level security;
revoke all on public.legal_firm_wa_settings,public.legal_firm_wa_templates,public.legal_firm_wa_contacts,public.legal_firm_wa_jobs from public,anon,authenticated;
grant all on public.legal_firm_wa_settings,public.legal_firm_wa_templates,public.legal_firm_wa_contacts,public.legal_firm_wa_jobs to service_role;

create function public.legal_enrol_firm_wa(p_app uuid,p_lead text,p_phone text,p_applied timestamptz,p_state text)
returns text language plpgsql set search_path='' as $$
declare s public.legal_firm_wa_settings%rowtype; a public.legal_firm_applications%rowtype;
begin
 select * into strict s from public.legal_firm_wa_settings where singleton for share;
 if not s.enabled or p_applied is null or p_applied<s.activated_at or p_applied<=now()-interval '10 minutes' or p_applied>now()+interval '1 minute' then return 'outside_window'; end if;
 select * into strict a from public.legal_firm_applications where id=p_app for share;
 if a.lead_id is distinct from p_lead or a.created_at<s.activated_at or right(regexp_replace(a.phone,'[^0-9]','','g'),9) is distinct from right(p_phone,9) then return 'unmatched'; end if;
 insert into public.legal_firm_wa_contacts(application_id,lead_id,phone,applied_at,state_code) values(p_app,p_lead,p_phone,p_applied,p_state) on conflict do nothing;
 insert into public.legal_firm_wa_jobs(application_id,phase,due_at,expires_at)
 values(p_app,'application',p_applied+interval '2 minutes',p_applied+interval '10 minutes') on conflict do nothing;
 return 'enrolled';
end $$;

create function public.legal_queue_booked_wa(p_app uuid) returns void language plpgsql set search_path='' as $$
begin
 if exists(select from public.legal_firm_wa_contacts c,public.legal_firm_wa_settings s where c.application_id=p_app and c.stopped_at is null and s.enabled and c.applied_at>=s.activated_at) then
   update public.legal_firm_wa_jobs set status='superseded',reason='Applicant booked',updated_at=now() where application_id=p_app and phase='application' and status in ('queued','held','call');
   insert into public.legal_firm_wa_jobs(application_id,phase,due_at,expires_at) values(p_app,'booking',now(),now()+interval '10 minutes') on conflict do nothing;
 end if;
end $$;
create function public.legal_on_firm_wa_booking() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='legal_firm_meetings' then
   if new.status='scheduled' and new.starts_at>now() then perform public.legal_queue_booked_wa(new.application_id); end if;
 elsif (new.calendly_start_at is distinct from old.calendly_start_at and new.calendly_start_at>now())
   or (new.crm_meeting_at is distinct from old.crm_meeting_at and new.crm_meeting_state='scheduled' and new.crm_meeting_at>now()) then perform public.legal_queue_booked_wa(new.id);
 end if;
 return new;
end $$;
create trigger legal_firm_wa_booking after update of calendly_start_at,crm_meeting_at on public.legal_firm_applications for each row execute function public.legal_on_firm_wa_booking();
create trigger legal_firm_wa_meeting after insert or update of starts_at,status on public.legal_firm_meetings for each row execute function public.legal_on_firm_wa_booking();

create function public.legal_control_firm_wa(p_action text,p_app uuid default null) returns void language plpgsql set search_path='' as $$
begin
 perform 1 from public.legal_firm_wa_settings where singleton for update;
 if p_action='resume' then
   update public.legal_firm_wa_settings set enabled=true,activated_at=now() where not enabled;
 elsif p_action='pause' then
   update public.legal_firm_wa_settings set enabled=false;
 elsif p_action='stop' then
   update public.legal_firm_wa_contacts set stopped_at=now(),call_due_at=null where application_id=p_app;
 else raise exception 'Unknown control'; end if;
 if p_action in ('pause','stop') then
   update public.legal_firm_wa_jobs set status='stopped',reason='Stopped in CRM',updated_at=now()
    where status in ('queued','held','call') and (p_action='pause' or application_id=p_app);
 end if;
end $$;
create function public.legal_claim_firm_wa(p_job uuid,p_variant text) returns text language plpgsql set search_path='' as $$
declare s public.legal_firm_wa_settings%rowtype; j public.legal_firm_wa_jobs%rowtype; c public.legal_firm_wa_contacts%rowtype; template text;
begin
 select * into strict s from public.legal_firm_wa_settings where singleton for share;
 select * into j from public.legal_firm_wa_jobs where id=p_job for update;
 if j.id is null or not s.enabled or j.status not in ('queued','held') or j.due_at>now() or j.expires_at<=now() then return null; end if;
 select * into strict c from public.legal_firm_wa_contacts where application_id=j.application_id;
 if c.stopped_at is not null or c.applied_at<s.activated_at then return null; end if;
 if not exists(select from public.legal_firm_applications a where a.id=c.application_id and a.lead_id=c.lead_id and right(regexp_replace(a.phone,'[^0-9]','','g'),9)=right(c.phone,9)
   and (j.phase='booking' or (a.stage in ('new','no_answer') and coalesce(a.calendly_start_at<=now(),true) and not coalesce(a.crm_meeting_state='scheduled' and a.crm_meeting_at>now(),false)))) then return null; end if;
 if j.phase='application' and exists(select from public.legal_firm_meetings where application_id=c.application_id and status='scheduled' and starts_at>now()) then return null; end if;
 if (j.phase='application')<>(p_variant='after_hours') then return null; end if;
 if exists(select from public.legal_firm_application_messages where application_id=c.application_id and direction='inbound')
 or exists(select from public.legal_firm_application_calls where application_id=c.application_id and (direction='inbound' or status='completed')) then return null; end if;
 select sid into template from public.legal_firm_wa_templates where variant=p_variant and status='approved';
 if template is null then return null; end if;
 update public.legal_firm_wa_jobs set status='sending',claimed_at=now(),variant=p_variant,updated_at=now(),reason=null where id=p_job;
 return template;
end $$;
revoke all on function public.legal_enrol_firm_wa(uuid,text,text,timestamptz,text),public.legal_control_firm_wa(text,uuid),public.legal_claim_firm_wa(uuid,text),public.legal_queue_booked_wa(uuid),public.legal_on_firm_wa_booking() from public,anon,authenticated;
grant execute on function public.legal_enrol_firm_wa(uuid,text,text,timestamptz,text),public.legal_control_firm_wa(text,uuid),public.legal_claim_firm_wa(uuid,text),public.legal_queue_booked_wa(uuid) to service_role;
$migration_body$;
  END IF;
END
$guard$;
