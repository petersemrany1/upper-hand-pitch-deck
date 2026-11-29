begin;

alter table public.legal_firm_applications
  add column if not exists crm_owner_id uuid references public.legal_sales_reps(id) on delete set null,
  add column if not exists crm_meeting_state text check (crm_meeting_state in ('scheduled','completed','cancelled')),
  add column if not exists crm_meeting_at timestamptz,
  add column if not exists crm_meeting_zone text,
  add column if not exists crm_pin_id uuid,
  drop constraint if exists crm_scheduled_time,
  add constraint crm_scheduled_time check (crm_meeting_state is distinct from 'scheduled' or (crm_meeting_at is not null and crm_meeting_zone is not null));

create unique index if not exists legal_firm_notes_application_note on public.legal_firm_application_notes(application_id,id);
alter table public.legal_firm_applications drop constraint if exists legal_crm_pin_same_firm, add constraint legal_crm_pin_same_firm
  foreign key (id,crm_pin_id) references public.legal_firm_application_notes(application_id,id) deferrable initially deferred;

create table if not exists public.legal_crm_firm_tasks (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.legal_firm_applications(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  assignee_id uuid references public.legal_sales_reps(id) on delete set null,
  due_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists legal_crm_firm_task_due on public.legal_crm_firm_tasks(application_id,due_at,id) where completed_at is null;
alter table public.legal_crm_firm_tasks enable row level security;
revoke all on public.legal_crm_firm_tasks from public, anon, authenticated;
grant select, insert, update on public.legal_crm_firm_tasks to authenticated;
grant all on public.legal_crm_firm_tasks to service_role;
drop policy if exists "Read visible firm tasks" on public.legal_crm_firm_tasks;
create policy "Read visible firm tasks" on public.legal_crm_firm_tasks for select to authenticated
  using (exists (select 1 from public.legal_firm_applications a where a.id=application_id));
drop policy if exists "Create managed firm tasks" on public.legal_crm_firm_tasks;
create policy "Create managed firm tasks" on public.legal_crm_firm_tasks for insert to authenticated
  with check (public.legal_can_manage_firm_pipeline() and exists (select 1 from public.legal_firm_applications a where a.id=application_id));
drop policy if exists "Update managed firm tasks" on public.legal_crm_firm_tasks;
create policy "Update managed firm tasks" on public.legal_crm_firm_tasks for update to authenticated
  using (public.legal_can_manage_firm_pipeline() and exists (select 1 from public.legal_firm_applications a where a.id=application_id))
  with check (public.legal_can_manage_firm_pipeline() and exists (select 1 from public.legal_firm_applications a where a.id=application_id));

create or replace function public.legal_crm_firm_team() returns table(id uuid,name text,is_active boolean)
language sql stable security definer set search_path='' as $$
  select r.id,r.name,r.is_active from public.legal_sales_reps r
  where public.legal_can_access_portal_page('/firms') and nullif(trim(r.name),'') is not null order by r.name,r.id
$$;
revoke all on function public.legal_crm_firm_team() from public, anon;
grant execute on function public.legal_crm_firm_team() to authenticated, service_role;

create or replace view public.legal_crm_firm_overview with (security_invoker=true) as
with team as materialized (select * from public.legal_crm_firm_team())
select a.id,a.first_name,a.last_name,a.email,a.phone,a.firm_name,a.city,a.stage,a.ad_name,a.adset_name,a.campaign_name,a.lead_id,a.created_at,
  a.calendly_event_uri,a.calendly_start_at,a.calendly_end_at,true as crm_ready,
  a.crm_owner_id,owner.name as crm_owner_name,a.crm_meeting_at,a.crm_meeting_zone,a.crm_meeting_state,
  a.crm_pin_id,left(n.body,320) as crm_pin_preview,
  t.id as crm_task_id,t.title as crm_task_title,t.due_at as crm_task_due,assignee.name as crm_task_owner
from public.legal_firm_applications a
left join team owner on owner.id=a.crm_owner_id
left join public.legal_firm_application_notes n on n.id=a.crm_pin_id and n.application_id=a.id
left join lateral (select task.* from public.legal_crm_firm_tasks task where task.application_id=a.id and task.completed_at is null order by task.due_at,task.id limit 1) t on true
left join team assignee on assignee.id=t.assignee_id;
revoke all on public.legal_crm_firm_overview from public,anon,authenticated;
grant select on public.legal_crm_firm_overview to authenticated,service_role;

-- A note and its pin are one change. A retry reuses the original note ID.
create or replace function public.legal_crm_save_firm_note(p_firm uuid,p_id uuid,p_body text,p_pin boolean,p_previous uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare current_pin uuid;
begin
  if not public.legal_can_manage_firm_pipeline() then raise exception 'Firm management access required'; end if;
  if length(trim(p_body)) not between 1 and 12000 or p_body is null then raise exception 'Enter a note (up to 12,000 characters)'; end if;
  select crm_pin_id into strict current_pin from public.legal_firm_applications where id=p_firm for update;
  if exists (select 1 from public.legal_firm_application_notes where id=p_id and application_id=p_firm and body=trim(p_body)) then return; end if;
  if p_pin and current_pin is distinct from p_previous then raise exception 'The pinned note changed. Reopen the editor to see the latest note.'; end if;
  insert into public.legal_firm_application_notes(id,application_id,body,kind) values(p_id,p_firm,trim(p_body),'user');
  if p_pin then update public.legal_firm_applications set crm_pin_id=p_id where id=p_firm; end if;
end; $$;
revoke all on function public.legal_crm_save_firm_note(uuid,uuid,text,boolean,uuid) from public,anon;
grant execute on function public.legal_crm_save_firm_note(uuid,uuid,text,boolean,uuid) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
