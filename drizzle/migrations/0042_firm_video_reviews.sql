-- A preparation list only. Joining it does not contact the applicant or start a render.
create table if not exists public.legal_firm_video_intake (
  application_id uuid primary key references public.legal_firm_applications(id) on delete cascade,
  enrolled_at timestamptz not null default now(),
  source text not null check (source in ('existing_new', 'new_application')),
  walkthrough_status text not null default 'unknown'
    check (walkthrough_status in ('unknown','received','not_received')),
  completed_at timestamptz
);
alter table public.legal_firm_video_intake enable row level security;
revoke all on public.legal_firm_video_intake from public, anon, authenticated;
grant select, insert, update, delete on public.legal_firm_video_intake to service_role;

create or replace function public.legal_enrol_new_firm_video() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.legal_firm_video_intake(application_id, source)
  values (new.id, 'new_application')
  on conflict (application_id) do nothing;
  return new;
end;
$$;
revoke all on function public.legal_enrol_new_firm_video() from public, anon, authenticated;

-- The trigger and one-time snapshot become visible together. Later stage moves
-- do not enrol an old application or reopen a manually completed one.
create or replace trigger legal_new_firm_video_intake
after insert on public.legal_firm_applications
for each row when (new.stage = 'new')
execute function public.legal_enrol_new_firm_video();

insert into public.legal_firm_video_intake(application_id, source)
select id, 'existing_new' from public.legal_firm_applications where stage = 'new'
on conflict (application_id) do nothing;
-- This list is solely for internal video preparation. An accepted WhatsApp
-- submission or an SMS with a link does not establish receipt of the video.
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
    when calls.attempts < 2 or calls.first_miss > now() - interval '1 day' then 'await_calls'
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
revoke all on public.legal_firm_video_preparation from public, anon, authenticated;
grant select on public.legal_firm_video_preparation to service_role;


create table public.legal_firm_greeting_clips (
  id uuid primary key,
  source_application_id uuid references public.legal_firm_applications(id) on delete set null,
  first_name text not null,
  pronunciation text not null default '',
  template text not null check (template in ('benefits-v1','walkthrough-v1')),
  storage_path text not null unique,
  state text not null default 'review' check (state in ('review','approved','redo')),
  reusable boolean not null default false,
  created_by uuid not null, created_at timestamptz not null default now(),
  reviewed_by uuid, reviewed_at timestamptz,
  feedback text not null default ''
);
create index legal_firm_greeting_matches on public.legal_firm_greeting_clips(lower(trim(first_name)), template)
  where reusable and state='approved';
alter table public.legal_firm_greeting_clips enable row level security;
revoke all on public.legal_firm_greeting_clips from public, anon, authenticated;
grant select,insert,update on public.legal_firm_greeting_clips to service_role;
alter table public.legal_firm_video_intake
  add column clip_id uuid references public.legal_firm_greeting_clips(id),
  add column revision integer not null default 0;
create view public.legal_firm_video_queue with (security_invoker=true) as
select i.application_id, i.enrolled_at, i.walkthrough_status, i.revision,
 p.first_name, p.next_step, i.clip_id, c.first_name as clip_name, c.template, c.state as clip_state
from public.legal_firm_video_intake i
join public.legal_firm_video_preparation p using(application_id)
left join public.legal_firm_greeting_clips c on c.id=i.clip_id;
revoke all on public.legal_firm_video_queue from public,anon,authenticated;
grant select on public.legal_firm_video_queue to service_role;

insert into storage.buckets(id,name,public,allowed_mime_types,file_size_limit)
values ('firm-greeting-reviews','firm-greeting-reviews',false,array['video/mp4'],52428800);

-- All mutations are staff-gated server-side. Row locks and the revision prevent a stale
-- preview, changed stage, or second browser tab from approving a different greeting.
create function public.legal_review_firm_video(
 p_app uuid, p_rev integer, p_action text, p_actor uuid, p_clip uuid default null,
 p_value text default '', p_name text default '', p_template text default '', p_reuse boolean default false
) returns void language plpgsql set search_path='' as $$
declare
 i public.legal_firm_video_intake%rowtype;
 c public.legal_firm_greeting_clips%rowtype;
 applicant_name text; step text; expected_template text; note text; next_clip uuid;
begin
 select * into strict i from public.legal_firm_video_intake where application_id=p_app for update;
 if i.revision<>p_rev then raise exception 'This video changed. Refresh and review the latest version.'; end if;
 select btrim(first_name) into applicant_name from public.legal_firm_applications where id=p_app for share;
 select next_step into step from public.legal_firm_video_preparation where application_id=p_app;
 if step='completed' then raise exception 'This video follow-up is already closed.'; end if;
 next_clip:=i.clip_id;
 expected_template:=case i.walkthrough_status when 'received' then 'benefits-v1' when 'not_received' then 'walkthrough-v1' end;
 if p_action in ('delivery','provider_received') then
   if p_value not in ('received','not_received','unknown') or (p_action='provider_received' and p_value<>'received') then raise exception 'Unknown delivery status.'; end if;
   if i.walkthrough_status=p_value then return; end if;
   update public.legal_firm_video_intake set walkthrough_status=p_value where application_id=p_app;
   next_clip:=null;
   note:=case when p_action='provider_received' then 'WhatsApp delivery confirmed by Twilio.' else 'Walkthrough receipt marked '||replace(p_value,'_',' ')||'.' end;
 elsif p_action='handled' then
   update public.legal_firm_video_intake set completed_at=now() where application_id=p_app;
   note:='Marked already handled.';
 else
   if step not in ('await_calls','benefits','walkthrough') or expected_template is null or nullif(applicant_name,'') is null then
     raise exception 'This applicant is on hold or the walkthrough receipt needs checking.';
   end if;
   if p_action='attach' then
     if p_clip is null or applicant_name is distinct from p_name or p_template is distinct from expected_template then raise exception 'Name or intro changed. Refresh before attaching this clip.'; end if;
     insert into public.legal_firm_greeting_clips(id,source_application_id,first_name,pronunciation,template,storage_path,created_by)
       values(p_clip,p_app,applicant_name,left(trim(p_value),120),expected_template,p_app::text||'/'||p_clip::text||'.mp4',p_actor);
     next_clip:=p_clip; note:='New greeting ready for review.';
   elsif p_action in ('approve','redo','reuse') then
     select * into strict c from public.legal_firm_greeting_clips where id=p_clip for update;
     if lower(trim(c.first_name)) is distinct from lower(applicant_name) or c.template<>expected_template then raise exception 'The name or intro no longer matches.'; end if;
     if p_action='reuse' then
       if c.state<>'approved' or not c.reusable then raise exception 'This greeting is not approved for reuse.'; end if;
       next_clip:=p_clip; note:='Approved greeting selected. Pronunciation confirmed for this applicant.';
     else
       if i.clip_id is distinct from p_clip or c.state<>'review' or c.source_application_id is distinct from p_app then raise exception 'This version is no longer awaiting review.'; end if;
       if p_action='redo' and nullif(trim(p_value),'') is null then raise exception 'Describe the change needed.'; end if;
       update public.legal_firm_greeting_clips set state=case when p_action='approve' then 'approved' else 'redo' end,
         reviewed_by=p_actor, reviewed_at=now(), feedback=case when p_action='redo' then left(trim(p_value),300) else '' end,
         reusable=(p_action='approve' and p_reuse) where id=p_clip;
       note:=case when p_action='approve' then 'Greeting approved.' else 'New take requested. '||left(trim(p_value),300) end;
     end if;
   else raise exception 'Unknown review action.'; end if;
 end if;
 update public.legal_firm_video_intake set clip_id=next_clip,revision=revision+1 where application_id=p_app;
 insert into public.legal_firm_application_notes(application_id,kind,body)
   values(p_app,'system','Video follow-up · '||note);
end;
$$;
revoke all on function public.legal_review_firm_video(uuid,integer,text,uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.legal_review_firm_video(uuid,integer,text,uuid,uuid,text,text,text,boolean) to service_role;

-- Voice comparisons are staff-only and never eligible for applicant delivery.
create table public.legal_firm_voice_checks (
 id uuid primary key, title text not null, storage_path text not null unique,
 created_by uuid not null, created_at timestamptz not null default now(),
 decision text check(decision in ('keep_testing','approved')),
 reviewed_by uuid, reviewed_at timestamptz
);
alter table public.legal_firm_voice_checks enable row level security;
revoke all on public.legal_firm_voice_checks from public,anon,authenticated;
grant select,insert,update on public.legal_firm_voice_checks to service_role;
