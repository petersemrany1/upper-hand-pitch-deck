-- A finished video belongs to one application. A greeting or private voice test cannot be dispatched.
create table public.legal_firm_final_videos (
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.legal_firm_applications(id) on delete cascade,
 first_name text not null, phone_snapshot text not null, template text not null check(template in ('benefits-v1','walkthrough-v1')),
 state text not null default 'preparing' check(state in ('preparing','rendering','review','changes','approved','sending','accepted','sent','delivered','read','failed','unknown','blocked','replaced','sms_pending','sms_sending','sms_sent','sms_delivered')),
 version integer not null default 1, media_path text unique, notes text not null default '',
 review_email_at timestamptz, email_attempt_at timestamptz, email_error text, approved_by uuid, approved_at timestamptz,
 wa_permission boolean not null default false, sms_permission boolean not null default false,
 media_token uuid not null unique default gen_random_uuid(), media_expires_at timestamptz,
 message_sid text unique, sms_id uuid unique, last_error text, next_check_at timestamptz,
 updated_at timestamptz not null default now(), created_at timestamptz not null default now(),
 render_job text, render_phase text, render_input text, render_key uuid not null default gen_random_uuid(),
 unique(application_id,version)
);
create unique index legal_firm_current_final_video on public.legal_firm_final_videos(application_id) where state<>'replaced';
alter table public.legal_firm_final_videos enable row level security;
revoke all on public.legal_firm_final_videos from public,anon,authenticated;
grant select,insert,update on public.legal_firm_final_videos to service_role;
create table public.legal_firm_video_settings (
 singleton boolean primary key default true check(singleton), reviewer uuid, wa_template text,
 benefits_source text, walkthrough_source text, wa_candidate text, wa_status text, wa_check_at timestamptz
);
alter table public.legal_firm_video_settings enable row level security;
revoke all on public.legal_firm_video_settings from public,anon,authenticated;
grant select,insert,update on public.legal_firm_video_settings to service_role;
insert into public.legal_firm_video_settings(singleton,reviewer) values(true,(select id from auth.users where id='d9db9a1a-1c88-4668-9aee-72e2f4c3e66f' limit 1));
alter table public.legal_firm_video_intake add column receipt_check_at timestamptz;
create index legal_firm_video_first_misses on public.legal_firm_application_calls(application_id,created_at) where direction='outbound' and status in ('no-answer','voicemail');

create or replace view public.legal_firm_video_queue with (security_invoker=true) as
select i.application_id,i.enrolled_at,i.walkthrough_status,i.revision,p.first_name,p.next_step,i.clip_id,
 c.first_name as clip_name,c.template,c.state as clip_state,
 calls.missed_calls, calls.first_miss + interval '1 day' as due_at,
 f.id as final_id,f.state as final_state,f.template as final_template,f.version as final_version,
 f.review_email_at,f.email_error,f.last_error as final_error,f.notes as change_request,f.updated_at as final_updated_at
from public.legal_firm_video_intake i join public.legal_firm_video_preparation p using(application_id)
left join public.legal_firm_greeting_clips c on c.id=i.clip_id
left join public.legal_firm_final_videos f on f.application_id=i.application_id and f.state<>'replaced'
cross join lateral (select count(distinct coalesce(x.twilio_call_sid,x.id::text))::int as missed_calls,min(x.created_at) as first_miss
 from public.legal_firm_application_calls x where x.application_id=i.application_id and x.direction='outbound' and x.status in ('no-answer','voicemail')) calls;

create function public.legal_start_final_video(p_app uuid) returns uuid language plpgsql set search_path='' as $$
declare applicant public.legal_firm_applications%rowtype; q record; old public.legal_firm_final_videos%rowtype; result uuid; variant text;
begin
 perform 1 from public.legal_firm_video_intake where application_id=p_app for update;
 select * into strict q from public.legal_firm_video_queue where application_id=p_app;
 if q.next_step not in ('benefits','walkthrough','await_calls') or q.walkthrough_status='unknown' then raise exception 'Check the walkthrough receipt and applicant stage first.'; end if;
 select * into strict applicant from public.legal_firm_applications where id=p_app for share;
 if nullif(trim(applicant.first_name),'') is null or nullif(trim(applicant.phone),'') is null then raise exception 'Add the applicant name and mobile first.'; end if;
 variant:=case q.walkthrough_status when 'received' then 'benefits-v1' else 'walkthrough-v1' end;
 select * into old from public.legal_firm_final_videos where application_id=p_app and state<>'replaced' for update;
 if old.id is not null then
   if old.state not in ('preparing','rendering','review','changes','blocked','approved') or
    (old.first_name=trim(applicant.first_name) and old.phone_snapshot=applicant.phone and old.template=variant) then return old.id; end if;
   update public.legal_firm_final_videos set state='replaced',updated_at=now() where id=old.id;
 end if;
 insert into public.legal_firm_final_videos(application_id,first_name,phone_snapshot,template,version)
 values(p_app,trim(applicant.first_name),applicant.phone,variant,coalesce(old.version,0)+1) returning id into result;
 insert into public.legal_firm_application_notes(application_id,kind,body) values(p_app,'system','Video follow-up · Personalised video queued for preparation.');
 return result;
end $$;

create function public.legal_decide_final_video(p_app uuid,p_video uuid,p_actor uuid,p_approve boolean,p_notes text,p_wa boolean,p_sms boolean)
returns void language plpgsql set search_path='' as $$
declare f public.legal_firm_final_videos%rowtype; q record; dst text;
begin
 perform 1 from public.legal_firm_video_intake where application_id=p_app for update;
 select * into strict f from public.legal_firm_final_videos where id=p_video and application_id=p_app for update;
 if not exists(select 1 from public.legal_firm_video_settings where reviewer=p_actor) then raise exception 'Only the designated reviewer can decide.'; end if;
 if f.state<>'review' or f.media_path is null then raise exception 'This version is no longer waiting for review.'; end if;
 select * into strict q from public.legal_firm_video_queue where application_id=p_app;
 select phone into dst from public.legal_firm_applications where id=p_app for share;
 if q.next_step not in ('await_calls','benefits','walkthrough') or f.first_name is distinct from trim(q.first_name) or dst is distinct from f.phone_snapshot or f.template is distinct from (case q.walkthrough_status when 'received' then 'benefits-v1' when 'not_received' then 'walkthrough-v1' end) then raise exception 'This applicant changed. Refresh the record.'; end if;
 if p_approve then
  if not p_wa then raise exception 'Confirm WhatsApp permission before authorising delivery.'; end if;
  update public.legal_firm_final_videos set state='approved',approved_at=now(),approved_by=p_actor,wa_permission=p_wa,sms_permission=p_sms,updated_at=now() where id=f.id;
 else
  if nullif(trim(p_notes),'') is null then raise exception 'Tell the editor what to change.'; end if;
  update public.legal_firm_final_videos set state='replaced',updated_at=now() where id=f.id;
  insert into public.legal_firm_final_videos(application_id,first_name,phone_snapshot,template,version,state,notes)
    values(p_app,f.first_name,f.phone_snapshot,f.template,f.version+1,'changes',left(trim(p_notes),600));
 end if;
 insert into public.legal_firm_application_notes(application_id,kind,body) values(p_app,'system','Video follow-up · Version '||f.version||case when p_approve then ' approved for this applicant.' else ' returned for changes. '||left(trim(p_notes),600) end);
end $$;

create function public.legal_claim_final_video_send(p_id uuid,p_sms boolean) returns boolean language plpgsql set search_path='' as $$
declare f public.legal_firm_final_videos%rowtype; q record; dst text;
begin
 select * into strict f from public.legal_firm_final_videos where id=p_id for update;
 if f.state<>(case when p_sms then 'sms_pending' else 'approved' end) then return false; end if;
 select * into strict q from public.legal_firm_video_queue where application_id=f.application_id;
 select phone into dst from public.legal_firm_applications where id=f.application_id for share;
 if q.next_step not in ('benefits','walkthrough') or f.approved_at is null or not f.wa_permission or (p_sms and not f.sms_permission)
  or f.first_name is distinct from trim(q.first_name) or dst is distinct from f.phone_snapshot or f.template is distinct from (case q.walkthrough_status when 'received' then 'benefits-v1' when 'not_received' then 'walkthrough-v1' end) then return false; end if;
 update public.legal_firm_final_videos set state=case when p_sms then 'sms_sending' else 'sending' end,updated_at=now(),media_expires_at=now()+interval '30 days',sms_id=case when p_sms then coalesce(sms_id,gen_random_uuid()) else sms_id end where id=f.id;
 return true;
end $$;
revoke all on function public.legal_start_final_video(uuid),public.legal_decide_final_video(uuid,uuid,uuid,boolean,text,boolean,boolean),public.legal_claim_final_video_send(uuid,boolean) from public,anon,authenticated;
grant execute on function public.legal_start_final_video(uuid),public.legal_decide_final_video(uuid,uuid,uuid,boolean,text,boolean,boolean),public.legal_claim_final_video_send(uuid,boolean) to service_role;

-- Keep each meaningful delivery change in the applicant's existing activity history.
create function public.legal_final_video_note() returns trigger language plpgsql set search_path='' as $$
declare label text;
begin
 if new.state=old.state then return new; end if;
 label:=case new.state
  when 'review' then 'Ready for Peter to review.'
  when 'rendering' then 'Personalised video is being created.'
  when 'accepted' then 'WhatsApp accepted the video. Delivery confirmation is pending.'
  when 'sent' then 'WhatsApp reports sent.'
  when 'delivered' then 'WhatsApp confirmed delivery.'
  when 'read' then 'WhatsApp reported read.'
  when 'sms_pending' then 'Mobile unavailable on WhatsApp. One SMS link queued.'
  when 'sms_sent' then 'SMS video link sent.'
  when 'sms_delivered' then 'SMS video link delivered.'
  when 'failed' then 'Delivery failed. '||coalesce(new.last_error,'Check the provider.')
  when 'unknown' then 'Delivery unconfirmed. Check the provider before resending.'
  else null end;
 if label is not null then
  insert into public.legal_firm_application_notes(application_id,kind,body)
  values(new.application_id,'system','Video follow-up · Version '||new.version||' · '||label);
 end if;
 return new;
end $$;
revoke all on function public.legal_final_video_note() from public,anon,authenticated;
create trigger legal_final_video_history after update of state on public.legal_firm_final_videos
for each row execute function public.legal_final_video_note();
