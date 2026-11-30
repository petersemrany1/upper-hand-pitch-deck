-- An additional recipient for appointment logistics only. Lead phone and general messages stay independent.
create table public.legal_support_contacts (
  lead_id uuid not null references public.legal_client_leads(id),
  revision uuid primary key default gen_random_uuid(),
  active boolean not null default true,
  name text not null check (length(trim(name)) between 1 and 100),
  phone text not null check (phone ~ '^\+614[0-9]{8}$'),
  authorized_by uuid not null,
  authorized_at timestamptz not null default now()
);
create unique index legal_one_active_support_contact on public.legal_support_contacts(lead_id) where active;
create table public.legal_support_dispatches (
  id uuid primary key default gen_random_uuid(), primary_sid text unique,
  appointment_id uuid not null references public.legal_firm_appointments(id),
  booking_version uuid not null, contact_revision uuid not null,
  kind text not null check(kind in ('booking','3d','1d','request','followup')),
  primary_phone text, support_phone text not null, from_phone text not null,
  primary_at timestamptz not null, state text not null default 'pending'
    check(state in ('pending','sending','sent','cancelled','uncertain','failed')),
  claimed_at timestamptz, sent_at timestamptz, support_sid text unique
);
create unique index legal_support_requested_once on public.legal_support_dispatches(appointment_id,booking_version,contact_revision) where primary_sid is null;
create index legal_support_pending on public.legal_support_dispatches(primary_at) where state='pending';
create index legal_support_reply on public.legal_support_dispatches(support_phone,from_phone);
create index legal_support_primary on public.legal_support_dispatches(primary_phone,from_phone);
alter table public.legal_support_contacts enable row level security;
alter table public.legal_support_dispatches enable row level security;
revoke all on public.legal_support_contacts, public.legal_support_dispatches from public,anon,authenticated;
grant select,insert,update on public.legal_support_contacts, public.legal_support_dispatches to service_role;

create function public.legal_queue_support_copy(p_appointment uuid,p_version uuid,p_kind text,p_sid text,
  p_client text,p_line text,p_started timestamptz)
returns void language sql set search_path=public as $$
  insert into legal_support_dispatches(primary_sid,appointment_id,booking_version,contact_revision,kind,
    primary_phone,support_phone,from_phone,primary_at)
  select p_sid,a.id,s.booking_version,c.revision,p_kind,p_client,c.phone,p_line,now()
  from legal_firm_appointments a join legal_appointment_attendance s on s.appointment_id=a.id
  join legal_support_contacts c on c.lead_id=a.lead_id and c.active
  where a.id=p_appointment and s.booking_version=p_version and a.status='booked' and a.outcome is null
    and c.authorized_at<=p_started and c.phone<>p_client and nullif(p_sid,'') is not null
    and p_client is not null and p_line is not null
    and (p_kind<>'booking' or not exists(select 1 from legal_support_dispatches old where old.appointment_id=a.id and old.booking_version=s.booking_version and old.contact_revision=c.revision and old.primary_sid is null))
  on conflict(primary_sid) do nothing
$$;
create function public.legal_queue_support_reminder() returns trigger language plpgsql set search_path=public as $$
begin
  perform legal_queue_support_copy(new.appointment_id,new.booking_version,new.kind,new.twilio_sid,
    new.to_phone,new.from_phone,new.claimed_at);
  return new;
end $$;
create trigger legal_queue_support_reminder after update of state on public.legal_appointment_reminder_jobs
for each row when (new.state='sent' and old.state='sending' and new.kind in ('3d','1d','request','followup'))
execute function public.legal_queue_support_reminder();

create function public.legal_claim_support_copy(p_id uuid) returns boolean language plpgsql set search_path=public as $$
declare d legal_support_dispatches; a legal_firm_appointments; s legal_appointment_attendance;
  c legal_support_contacts; cfg legal_firm_reminder_settings; begins timestamptz;
begin
  select * into d from legal_support_dispatches where id=p_id;
  if not found then return false; end if;
  select * into a from legal_firm_appointments where id=d.appointment_id for update;
  select * into s from legal_appointment_attendance where appointment_id=a.id for update;
  select * into c from legal_support_contacts where lead_id=a.lead_id and active for share;
  select * into cfg from legal_firm_reminder_settings where firm_id=a.firm_id for share;
  select * into d from legal_support_dispatches where id=p_id for update;
  if d.state<>'pending' then return false; end if;
  begins := (a.appointment_date::text || ' ' || a.appointment_time)::timestamp at time zone coalesce(cfg.timezone,'Australia/Sydney');
  if c.revision is distinct from d.contact_revision or c.phone is distinct from d.support_phone
    or s.booking_version is distinct from d.booking_version or a.status<>'booked' or a.outcome is not null
    or begins is null or begins<=now() or d.primary_at<now()-interval '2 hours'
    or s.called_at is not null or s.latest_reply_at is not null or s.status in ('confirmed','review','needs_call')
    or (d.kind<>'booking' and coalesce(cfg.mode,'off')='off')
    or (d.kind in ('request','followup') and cfg.mode<>'confirmation')
    or exists(select 1 from legal_appointment_sms_opt_outs where phone=d.support_phone)
    then update legal_support_dispatches set state='cancelled' where id=p_id; return false;
  end if;
  update legal_support_dispatches set state='sending',claimed_at=now() where id=p_id;
  return true;
end $$;

-- Explicitly sending an existing booking to a newly enrolled contact never texts the client again.
create function public.legal_request_support_confirmation(p_appointment uuid,p_lead uuid,p_revision uuid,p_line text)
returns uuid language plpgsql set search_path=public as $$
declare a legal_firm_appointments; s legal_appointment_attendance; c legal_support_contacts; copy_id uuid;
begin
  select * into strict a from legal_firm_appointments where id=p_appointment and lead_id=p_lead and status='booked' and outcome is null for update;
  select * into strict s from legal_appointment_attendance where appointment_id=a.id for update;
  select * into strict c from legal_support_contacts where lead_id=p_lead and revision=p_revision and active for share;
  select id into copy_id from legal_support_dispatches where appointment_id=a.id and booking_version=s.booking_version
    and contact_revision=c.revision and kind='booking' order by primary_at desc limit 1;
  if found then return copy_id; end if;
  if nullif(p_line,'') is null then raise exception 'Missing booking sender'; end if;
  insert into legal_support_dispatches(appointment_id,booking_version,contact_revision,kind,support_phone,from_phone,primary_at)
    values(a.id,s.booking_version,c.revision,'booking',c.phone,p_line,now()) returning id into copy_id;
  return copy_id;
end $$;
revoke all on function public.legal_request_support_confirmation(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.legal_request_support_confirmation(uuid,uuid,uuid,text) to service_role;

-- A reply must match the sending line, the recipient, and the same booking version.
create view public.legal_appointment_reply_routes with (security_invoker=true) as
  select appointment_id,booking_version,from_phone,to_phone,twilio_sid as sid,
    coalesce(sent_at,claimed_at) as offered_at,false as support,null::uuid as revision
    from public.legal_appointment_reminder_jobs where kind in ('request','followup')
      and state in ('sent','sending','uncertain') and claimed_at>now()-interval '7 days'
  union all select j.appointment_id,j.booking_version,j.from_phone,j.to_phone,j.twilio_sid,j.sent_at,false,c.revision
    from public.legal_appointment_reminder_jobs j join public.legal_firm_appointments a on a.id=j.appointment_id
    join public.legal_support_contacts c on c.lead_id=a.lead_id and c.active
    where j.kind in ('3d','1d') and j.state='sent' and j.sent_at>now()-interval '7 days'
  union all select appointment_id,booking_version,from_phone,primary_phone,primary_sid,primary_at,false,contact_revision
    from public.legal_support_dispatches where primary_sid is not null
  union all select appointment_id,booking_version,from_phone,support_phone,support_sid,sent_at,true,contact_revision
    from public.legal_support_dispatches where state='sent';
revoke all on public.legal_appointment_reply_routes from public,anon,authenticated;
grant select on public.legal_appointment_reply_routes to service_role;

create function public.legal_store_contact_inbound(p_sid text,p_thread uuid,p_lead uuid,p_phone text,
  p_from text,p_to text,p_body text,p_opt_out text) returns boolean language plpgsql set search_path=public as $$
declare r record; existing boolean; choices integer; safe boolean; prior text; yes_reply boolean;
begin
  if nullif(p_sid,'') is null then raise exception 'Missing SMS reference'; end if;
  perform pg_advisory_xact_lock(hashtextextended('legal-inbound:' || p_sid,0));
  select matched_appointment into existing from legal_appointment_sms_receipts where sid=p_sid;
  if found then return existing; end if;
  -- A provider opt-out remains scoped to the person who sent it.
  if coalesce(p_opt_out,'')<>'' or upper(trim(p_body)) in
    ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','REVOKE','OPTOUT','START','UNSTOP')
    then return legal_store_reminder_inbound(p_sid,p_thread,p_lead,p_phone,p_from,p_to,p_body,p_opt_out); end if;

  if not exists(select 1 from legal_appointment_reply_routes t join legal_firm_appointments a on a.id=t.appointment_id
    join legal_appointment_attendance s on s.appointment_id=a.id and s.booking_version=t.booking_version
    join legal_support_contacts c on c.lead_id=a.lead_id and c.active and c.revision=t.revision
    where t.from_phone=p_to and t.to_phone=p_from and a.status='booked' and a.outcome is null
      and a.appointment_date >= (now() at time zone 'Australia/Sydney')::date - 1)
    then return legal_store_reminder_inbound(p_sid,p_thread,p_lead,p_phone,p_from,p_to,p_body,p_opt_out); end if;

  if not exists(select 1 from legal_sms_messages where direction='inbound' and twilio_sid=p_sid) then
    insert into legal_sms_messages(thread_id,lead_id,direction,body,twilio_sid,delivery_status,phone)
      values(p_thread,p_lead,'inbound',p_body,p_sid,'received',p_phone);
  end if;
  insert into legal_appointment_sms_receipts(sid,matched_appointment) values(p_sid,true);
  yes_reply := p_body ~* '^[[:space:]]*(yes|y)[.![:space:]]*$';
  -- Include recent superseded offers in ambiguity detection. An old YES must never confirm a rebooking.
  select count(distinct (t.appointment_id,t.booking_version)) into choices
    from legal_appointment_reply_routes t join legal_firm_appointments a on a.id=t.appointment_id
    where t.from_phone=p_to and t.to_phone=p_from and (t.offered_at>now()-interval '7 days'
      or (a.status='booked' and a.outcome is null and a.appointment_date>=current_date
        and exists(select 1 from legal_appointment_attendance s where s.appointment_id=a.id and s.booking_version=t.booking_version)));
  for r in select t.appointment_id,t.booking_version,max(t.offered_at) as offered_at,bool_or(t.support) as support
    from legal_appointment_reply_routes t join legal_firm_appointments a on a.id=t.appointment_id
    join legal_appointment_attendance s on s.appointment_id=a.id and s.booking_version=t.booking_version
    left join legal_firm_reminder_settings cfg on cfg.firm_id=a.firm_id
    where t.from_phone=p_to and t.to_phone=p_from and a.status='booked' and a.outcome is null
      and (a.appointment_date::text || ' ' || a.appointment_time)::timestamp at time zone coalesce(cfg.timezone,'Australia/Sydney')>now()
      and (t.revision is null or exists(select 1 from legal_support_contacts c where c.lead_id=a.lead_id and c.active and c.revision=t.revision))
    group by t.appointment_id,t.booking_version order by t.appointment_id
  loop
    perform 1 from legal_firm_appointments where id=r.appointment_id and status='booked' and outcome is null for update;
    if not found then continue; end if;
    if r.support then
      perform 1 from legal_support_contacts c join legal_firm_appointments a on a.lead_id=c.lead_id and c.active
        join legal_appointment_reply_routes t on t.appointment_id=a.id and t.revision=c.revision
        where a.id=r.appointment_id and t.booking_version=r.booking_version and t.support and t.to_phone=p_from and t.from_phone=p_to for share of c;
      if not found then continue; end if;
    end if;
    select status into prior from legal_appointment_attendance where appointment_id=r.appointment_id and booking_version=r.booking_version for update;
    if not found then continue; end if;
    safe := yes_reply and choices=1 and not exists(select 1 from legal_appointment_sms_opt_outs where phone=p_from)
      and exists(select 1 from legal_appointment_reply_routes t where t.appointment_id=r.appointment_id and t.booking_version=r.booking_version
        and t.to_phone=p_from and t.from_phone=p_to and nullif(t.sid,'') is not null)
      and not exists(select 1 from legal_sms_messages m where m.direction='outbound'
        and right(regexp_replace(m.phone,'[^0-9]','','g'),9)=right(p_from,9) and m.created_at>=r.offered_at
        and not exists(select 1 from legal_appointment_reply_routes t where t.appointment_id=r.appointment_id and t.booking_version=r.booking_version and t.sid=m.twilio_sid));
    if not (prior='confirmed' and yes_reply) then
      update legal_appointment_attendance set latest_reply=left(p_body,4000),latest_reply_at=now(),
        status=case when safe then 'confirmed' else 'review' end,
        confirmed_at=case when safe then coalesce(confirmed_at,now()) else confirmed_at end,
        reason=case when not safe then 'Appointment reply needs staff review' end
        where appointment_id=r.appointment_id and booking_version=r.booking_version;
    end if;
    insert into legal_appointment_attendance_events(appointment_id,booking_version,kind,detail)
      values(r.appointment_id,r.booking_version,'reply',case when r.support then 'Support contact: ' else 'Client: ' end || left(p_body,4000));
  end loop;
  return true;
end $$;
revoke all on function public.legal_queue_support_copy(uuid,uuid,text,text,text,text,timestamptz),
 public.legal_queue_support_reminder(), public.legal_claim_support_copy(uuid),
 public.legal_store_contact_inbound(text,uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.legal_queue_support_copy(uuid,uuid,text,text,text,text,timestamptz),
 public.legal_claim_support_copy(uuid),public.legal_store_contact_inbound(text,uuid,uuid,text,text,text,text,text) to service_role;

notify pgrst, 'reload schema';
