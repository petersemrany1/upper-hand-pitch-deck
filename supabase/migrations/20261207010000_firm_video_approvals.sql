-- Already applied live (2026-12-10 check), but not recorded in Lovable's migration log,
-- so the runner kept retrying it and blocking every later migration. Skip when
-- public.legal_firm_outreach_templates exists; a fresh database still runs the original SQL below.
DO $guard$
BEGIN
  IF to_regclass('public.legal_firm_outreach_templates') IS NULL THEN
    EXECUTE $migration_body$
-- The old web release and old worker cannot claim a send after this migration.
create or replace function public.legal_claim_firm_wa(p_job uuid,p_variant text) returns text language sql as $$ select null::text $$;
create or replace function public.legal_claim_final_video_send(p_id uuid,p_sms boolean) returns boolean language sql as $$ select false $$;
alter table public.legal_firm_wa_settings add column approval_start timestamptz not null default clock_timestamp();
alter table public.legal_firm_wa_contacts add column form_id text;
alter table public.legal_firm_wa_jobs drop constraint legal_firm_wa_jobs_phase_check, drop constraint legal_firm_wa_jobs_status_check, drop constraint legal_firm_wa_jobs_variant_fkey,
 add constraint legal_firm_wa_jobs_phase_check check(phase in ('application','booking','missed','sms_application','sms_booking','sms_missed')),
 add constraint legal_firm_wa_jobs_status_check check(status in ('queued','held','review','stopped','expired','call','superseded','sending','accepted','sent','delivered','read','failed','unknown')),
 add column notified_key text, add column draft_key text, add column first_name text, add column body text, add column media_url text,
 add column final_id uuid references public.legal_firm_final_videos, add column parent_id uuid references public.legal_firm_wa_jobs,
 add column approved_by uuid, add column approved_at timestamptz, add column permission_note text, add column template_sid text;
create table public.legal_firm_outreach_templates(variant text primary key, sid text, status text not null default 'Preparing',check_at timestamptz not null default now());
alter table public.legal_firm_outreach_templates enable row level security;
revoke all on public.legal_firm_outreach_templates from public,anon,authenticated;
grant select,insert,update on public.legal_firm_outreach_templates to service_role;
insert into public.legal_firm_outreach_templates(variant) values ('after_hours'),('business'),('booked'),('personal_full');
update public.legal_firm_video_settings set benefits_source='storage:Received-Walkthrough-No-Answer-John.mp4',walkthrough_source='storage:No-Walkthrough-No-Answer-Justin.mp4' where singleton;
update public.legal_firm_wa_jobs set status='stopped',reason='Replaced by Peter’s approval workflow' where status in ('queued','held','call');
create or replace view public.legal_firm_video_preparation with (security_invoker=true) as
select a.id as application_id, a.first_name,
  case
    when i.completed_at is not null then 'completed'
    when a.stage not in ('new','no_answer') or a.calendly_start_at is not null
      or a.crm_meeting_at is not null or exists (select 1 from public.legal_firm_meetings m
        where m.application_id=a.id and m.status in ('scheduled','completed')) then 'hold_progressed'
    when exists (select 1 from public.legal_firm_application_messages m
                 where m.application_id=a.id and m.direction='inbound') then 'hold_replied'
    when exists (select 1 from public.legal_firm_application_calls c
                 where c.application_id=a.id and (c.direction='inbound' or c.status='completed')) then 'hold_contact'
    when nullif(btrim(a.first_name),'') is null then 'check_name'
    when calls.attempts < 3 then 'await_calls'
    when i.walkthrough_status='received' then 'benefits'
    when i.walkthrough_status='not_received' then 'walkthrough'
    else 'check_delivery'
  end as next_step
from public.legal_firm_video_intake i
join public.legal_firm_applications a on a.id=i.application_id
cross join lateral (
  select count(distinct coalesce(c.twilio_call_sid, c.id::text)) as attempts, min(c.created_at) as first_miss
  from public.legal_firm_application_calls c
  where c.application_id=a.id and c.direction='outbound' and c.status in ('no-answer','voicemail')
) calls;

create or replace function public.legal_control_firm_wa(p_action text,p_app uuid default null) returns void language plpgsql set search_path='' as $$
begin
 perform 1 from public.legal_firm_wa_settings where singleton for update;
 if p_action='resume' then update public.legal_firm_wa_settings set enabled=true where singleton;
 elsif p_action='pause' then update public.legal_firm_wa_settings set enabled=false where singleton;
 elsif p_action='stop' then update public.legal_firm_wa_contacts set stopped_at=now(),call_due_at=null where application_id=p_app;
 else raise exception 'Unknown control'; end if;
 if p_action='stop' then update public.legal_firm_wa_jobs set status='stopped',reason='Stopped in CRM',updated_at=now()
 where application_id=p_app and status in ('queued','held','review','call'); end if;
end $$;
create function public.legal_draft_firm_application() returns trigger language plpgsql security definer set search_path='' as $$
declare payload jsonb:=new.raw_payload::jsonb; form text:=payload->>'form_id'; s public.legal_firm_wa_settings%rowtype; mobile text; applied timestamptz;
begin
 if new.stage<>'new' or form is null or form not in ('2025049588173008','1742897453674050','1878354043168698') or new.lead_id is null or new.lead_id !~ '^[0-9]{5,25}$' then return new; end if;
 if form='1878354043168698' and (coalesce(payload->>'wa_checkbox_checked','') not in ('1','true') or payload->>'page_id' is distinct from '1209516142251694') then return new; end if;
 select * into strict s from public.legal_firm_wa_settings where singleton;
 applied:=new.created_at;
 if nullif(payload->>'meta_created_at','') is not null then
   begin applied:=(payload->>'meta_created_at')::timestamptz; exception when others then return new; end;
 end if;
 if applied<s.approval_start or applied<now()-interval '10 minutes' or applied>now()+interval '1 minute' then return new; end if;
 mobile:=regexp_replace(coalesce(new.phone,''),'[^0-9]','','g');
 if mobile !~ '^(61|0)4[0-9]{8}$' then return new; end if;
 insert into public.legal_firm_wa_contacts(application_id,lead_id,phone,applied_at,form_id,state_code)
 values(new.id,new.lead_id,'+61'||right(mobile,9),applied,form,nullif(upper(coalesce(payload->>'state_code',payload->>'state')),'')) on conflict do nothing;
 if found then insert into public.legal_firm_wa_jobs(application_id,phase,due_at,expires_at) values(new.id,'application',applied,'infinity') on conflict do nothing; end if;
 return new;
end $$;
revoke all on function public.legal_draft_firm_application() from public,anon,authenticated;
create trigger legal_draft_firm_application after insert on public.legal_firm_applications for each row execute function public.legal_draft_firm_application();
create or replace function public.legal_queue_booked_wa(p_app uuid) returns void language plpgsql set search_path='' as $$
begin
 if not exists(select from public.legal_firm_wa_contacts where application_id=p_app and form_id is not null and stopped_at is null) then return; end if;
 update public.legal_firm_wa_jobs set status='superseded',reason='Applicant booked',updated_at=now() where application_id=p_app and phase not in ('booking','sms_booking') and status in ('queued','held','review','call');
 insert into public.legal_firm_wa_jobs(application_id,phase,due_at,expires_at) values(p_app,'booking',now(),'infinity') on conflict do nothing;
end $$;
create function public.legal_draft_missed_video() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.direction='outbound' and new.status in ('no-answer','voicemail') and exists(select from public.legal_firm_wa_contacts where application_id=new.application_id and form_id is not null and stopped_at is null)
 and (select count(distinct coalesce(twilio_call_sid,id::text)) from public.legal_firm_application_calls where application_id=new.application_id and direction='outbound' and status in ('no-answer','voicemail'))>=3 then
 insert into public.legal_firm_wa_jobs(application_id,phase,due_at,expires_at) values(new.application_id,'missed',now(),'infinity') on conflict do nothing;
 update public.legal_firm_wa_jobs set status='superseded',reason='Three unanswered calls' where application_id=new.application_id and phase in ('application','sms_application') and status in ('queued','review','held','call');
 end if;
 return new;
end $$;
revoke all on function public.legal_draft_missed_video() from public,anon,authenticated;
create trigger legal_draft_missed_video after insert or update of status on public.legal_firm_application_calls for each row execute function public.legal_draft_missed_video();
create function public.legal_draft_firm_sms() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.parent_id is null and new.approved_at is not null and new.submitted_at is not null and new.sid is not null and new.status in ('accepted','sent','delivered','read') then
 insert into public.legal_firm_wa_jobs(application_id,phase,parent_id,due_at,expires_at)
 values(new.application_id,'sms_'||new.phase,new.id,new.submitted_at+interval '4 hours','infinity') on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function public.legal_draft_firm_sms() from public,anon,authenticated;
create trigger legal_draft_firm_sms after update of status on public.legal_firm_wa_jobs for each row execute function public.legal_draft_firm_sms();

create function public.legal_approve_outreach(p_id uuid,p_app uuid,p_key text,p_actor uuid,p_permission text) returns boolean language plpgsql set search_path='' as $$
declare j public.legal_firm_wa_jobs%rowtype; a public.legal_firm_applications%rowtype; c public.legal_firm_wa_contacts%rowtype; since_time timestamptz;
begin
 if not exists(select from public.legal_firm_video_settings where singleton and reviewer=p_actor) then raise exception 'Only Peter can approve an applicant message'; end if;
 if nullif(trim(p_permission),'') is null then raise exception 'Record the applicant’s permission for this channel'; end if;
 perform 1 from public.legal_firm_wa_settings where singleton and enabled for share; if not found then return false; end if;
 select * into a from public.legal_firm_applications where id=p_app for share;
 select * into c from public.legal_firm_wa_contacts where application_id=p_app and stopped_at is null and form_id is not null for share;
 select * into j from public.legal_firm_wa_jobs where id=p_id and application_id=p_app and status='review' for update;
 if j.id is null or a.id is null or c.application_id is null or j.draft_key is distinct from p_key or j.due_at>now() or j.expires_at<=now() or trim(a.first_name) is distinct from j.first_name
 or right(regexp_replace(a.phone,'[^0-9]','','g'),9) is distinct from right(c.phone,9) then return false; end if;
 since_time:=case when j.parent_id is not null then (select submitted_at from public.legal_firm_wa_jobs where id=j.parent_id) when j.variant='booked' then j.due_at else c.applied_at end;
 if since_time is null then return false; end if;
 if exists(select from public.legal_firm_application_messages where application_id=p_app and direction='inbound' and created_at>=since_time)
 or exists(select from public.legal_firm_application_calls where application_id=p_app and (direction='inbound' or status='completed') and created_at>=since_time)
 or (j.variant='business' and j.parent_id is null and exists(select from public.legal_firm_application_calls where application_id=p_app and direction='outbound' and created_at>=c.applied_at)) then return false; end if;
 if j.variant<>'booked' and (a.stage not in ('new','no_answer') or a.calendly_start_at>now() or (a.crm_meeting_state='scheduled' and a.crm_meeting_at>now()) or exists(select from public.legal_firm_meetings where application_id=p_app and status='scheduled' and starts_at>now())) then return false; end if;
 if j.phase='missed' and (select count(distinct coalesce(twilio_call_sid,id::text)) from public.legal_firm_application_calls where application_id=p_app and direction='outbound' and status in ('no-answer','voicemail'))<3 then return false; end if;
 if j.final_id is not null and not exists(select from public.legal_firm_final_videos f where f.id=j.final_id and f.application_id=p_app and f.first_name=j.first_name and f.state='review' and f.render_phase='opening_approved' and f.media_path is not null and f.template=case j.variant when 'personal_short' then 'benefits-v1' else 'walkthrough-v1' end) then return false; end if;
 update public.legal_firm_wa_jobs set status='sending',claimed_at=now(),approved_by=p_actor,approved_at=now(),permission_note=left(p_permission,400),updated_at=now() where id=j.id;
 if j.final_id is not null then update public.legal_firm_final_videos set media_expires_at=now()+interval '30 days' where id=j.final_id; end if;
 return true;
end $$;
revoke all on function public.legal_approve_outreach(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.legal_approve_outreach(uuid,uuid,text,uuid,text) to service_role;
$migration_body$;
  END IF;
END
$guard$;
