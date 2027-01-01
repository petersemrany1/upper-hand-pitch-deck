-- Private owner preview. No trigger writes to operational records.
-- Activated on first authorised request only after private release.
create table if not exists public.sales_manager_report (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null default now(),
  as_of timestamptz, report jsonb, features jsonb, lease uuid, leased_at timestamptz
);
create table if not exists public.sales_manager_feedback (
  id uuid primary key default gen_random_uuid(),
  business text not null check (business in ('hair','legal')),
  created_at timestamptz not null default now(),
  decision jsonb not null, message jsonb not null
);
create index if not exists sales_manager_feedback_business_created on public.sales_manager_feedback(business,created_at desc);
create table if not exists public.sales_manager_weeks (
  week date primary key, metrics jsonb not null
);
create table if not exists public.sales_manager_jobs (
  ticket uuid primary key default gen_random_uuid(),
  created_at timestamptz default now() not null
);
alter table public.sales_manager_report enable row level security;
alter table public.sales_manager_feedback enable row level security;
alter table public.sales_manager_weeks enable row level security;
alter table public.sales_manager_jobs enable row level security;
revoke all on public.sales_manager_report, public.sales_manager_feedback,
 public.sales_manager_weeks, public.sales_manager_jobs from public, anon, authenticated;
grant select,insert,update,delete on public.sales_manager_report, public.sales_manager_feedback,
 public.sales_manager_weeks, public.sales_manager_jobs to service_role;

create or replace function public.sales_manager_snapshot(p_from timestamptz, p_until timestamptz)
returns table(biz text, part text, batch bigint, qty bigint, packet text)
language sql stable security invoker set search_path = public, pg_temp as $manager$
with bounds as (
  select p_from lo, p_until hi
), businesses(biz) as (values ('hair'),('legal')),
reps as (
  select biz,id,first || case when count(*) over (partition by biz,first)>1
      then ' #'||row_number() over(partition by biz,first order by id) else '' end as rep
  from (
    select 'hair' biz,id,split_part(trim(name),' ',1) first from sales_reps
    union all
    select 'legal',id,split_part(trim(name),' ',1) from legal_sales_reps
  ) names
), people as (
  select 'hair' biz,id,created_at,lead_class as kind,previous_lead_id,first_name,last_name,
         deposit_paid_at paid,deposit_amount amount,
         coalesce(nullif(square_payment_id,''),nullif(stripe_payment_intent_id,'')) pay,false demo,status::text,callback_scheduled_at
  from meta_leads,bounds where created_at < hi
  union all
  select 'legal',id,created_at,case when previous_lead_id is null then 'new' else 'returning' end,
         previous_lead_id,first_name,last_name,deposit_paid_at,deposit_amount,nullif(stripe_payment_intent_id,''),
         coalesce(firm_id::text='7102a000-7729-4141-965c-8ba2d946d3e5',false),status::text,callback_scheduled_at
  from legal_client_leads,bounds where created_at < hi
), leads as (
  select biz,id,first_name,status,callback_scheduled_at,row_number() over(partition by biz order by id) k,created_at,kind,previous_lead_id,
         (demo or concat_ws(' ',first_name,last_name)~* '\m(test|demo)\M'
           or (lower(trim(first_name))='peter' and lower(trim(last_name)) like 'test%')) is true dummy,
         case when paid < hi then paid end paid,amount>0 positive,pay,
         count(*) over(partition by biz,pay) copies
  from people,bounds
), contacts as (
  select 'hair' biz,c.id,c.lead_id,c.rep_id,c.called_at ts,c.direction dr,c.status st,c.outcome o,
         c.duration d,c.duration_seconds s,c.voice_destination_sid is not null child,
         c.recording_sid is not null rec,c.is_attendance att,c.clinic_id is not null clinic,
         c.twilio_call_sid sid,coalesce(c.call_analysis->>'transcript','') transcript
  from call_records c,bounds where called_at>=lo and called_at<hi
  union all
  select 'legal',c.id,c.lead_id,c.rep_id,c.created_at,c.direction,c.call_status,null,
         null,c.duration_seconds,false,c.recording_sid is not null,false,false,c.twilio_call_sid,
         coalesce(nullif(trim(c.transcript),''),c.call_analysis->>'transcript','')
  from legal_call_records c,bounds
  where c.created_at>=lo and c.created_at<hi and c.call_status is distinct from 'skipped'
    and (c.twilio_call_sid is not null or c.duration_seconds is not null or c.recording_sid is not null)
), calls as (
  select c.biz,c.id,c.rep_id,row_number() over(partition by c.biz order by c.ts,c.id) n,l.k,r.rep,
         round(extract(epoch from c.ts)*1000) ts,dr,st,o,d,s,child,rec,att,clinic,
         count(*) over(partition by c.biz,coalesce(c.sid,c.id::text)) copies,
         length(transcript) chars,lower(left(transcript,1000)) t,
         md5(concat_ws('|',c.lead_id,c.ts,c.d,c.s,c.o,c.transcript,sc.updated_at)) revision
  from contacts c left join leads l on l.biz=c.biz and l.id=c.lead_id
  left join reps r on r.biz=c.biz and r.id=c.rep_id
  left join sales_director_scripts sc on c.biz='hair' and sc.call_id=c.id
), appointments as (
  select 'hair' biz,a.lead_id,a.booked_at booked,r.rep,
         coalesce(nullif(a.square_payment_id,''),nullif(a.stripe_payment_intent_id,'')) pay,
         a.disqualified_at is not null disq,a.deposit_amount>0 positive,a.outcome::text outcome,false conflict_flag
  from clinic_appointments a left join reps r on r.biz='hair' and r.id=a.booking_rep_id
  cross join bounds where a.booked_at<hi
  union all
  select 'legal',a.lead_id,a.created_at,r.rep,l.pay,a.disqualified_at is not null,l.positive,coalesce(a.outcome::text,a.status::text),a.conflict_flagged_at is not null and a.conflict_resolved_at is null
  from legal_firm_appointments a join leads l on l.biz='legal' and l.id=a.lead_id
  left join reps r on r.biz='legal' and r.id=a.booking_rep_id
  cross join bounds where a.created_at<hi and a.rebooked_by_attendance is not true
    and a.rebooked_from is null and a.firm_id::text is distinct from '7102a000-7729-4141-965c-8ba2d946d3e5'
), matches as (
  select biz,pay,count(*) num from appointments where pay is not null group by biz,pay
), historical as (
  select l.id,min(ar.booked_at) bt,min(e.earned_at) et,
      case when count(distinct e.rep_id) filter(where e.verified)=1 then max(r.rep) filter(where e.verified) end actor
  from leads l join appointment_reminders ar on ar.lead_id=l.id
  join rep_booking_earnings e on e.lead_id=l.id left join reps r on r.biz='hair' and r.id=e.rep_id
  cross join bounds where l.biz='hair' and l.paid is not null and ar.booked_at<hi and e.earned_at<hi
  group by l.id
), ledger as (
  select l.biz,l.k,l.created_at,l.kind,
    json_build_object('id',l.id,'name',split_part(l.first_name,' ',1),'status',l.status,
      'due',round(extract(epoch from l.callback_scheduled_at)*1000),'disqualified',a.disq,'outcome',a.outcome,'conflict',a.conflict_flag,
      'stop',exists(select from lead_auto_text_opt_outs oo where oo.business=l.biz and oo.lead_id=l.id),
      'review',(select v.action from sales_director_reviews v where v.business=l.biz
                and v.lead_id=l.id and v.action in ('qualify','exclude','reset')
                order by v.created_at desc, v.id desc limit 1)) extra,l.dummy,prev.k prev,l.paid,
    case when a.booked is not null then json_build_array(round(extract(epoch from a.booked)*1000),
      a.rep,case when a.pay=l.pay then l.k end,a.positive) end ap,
    json_build_array(round(extract(epoch from h.bt)*1000),round(extract(epoch from h.et)*1000),null,
      h.actor,h.actor is not null,l.positive,l.pay is not null,l.copies,coalesce(m.num,0)) proof
  from leads l left join leads prev on prev.biz=l.biz and prev.id=l.previous_lead_id
  left join appointments a on a.biz=l.biz and a.lead_id=l.id
  left join matches m on m.biz=l.biz and m.pay=l.pay
  left join historical h on l.biz='hair' and h.id=l.id
  cross join bounds
  where l.created_at>=lo or l.paid>=lo or (l.biz,l.k) in (select biz,k from calls where k is not null)
), items as (
  select biz,'lead' part,k n,json_build_array(k,round(extract(epoch from created_at)*1000),kind,dummy,prev,
      round(extract(epoch from paid)*1000),case when ap is null then json_build_array() else json_build_array(ap) end,proof,extra) item
  from ledger
  union all
  select biz,'call',n,json_build_array(n,k,rep,ts,dr,st,o,d,s,child,rec,att,clinic,copies,chars,
    (select string_agg(m[1],' ' order by i) from regexp_matches(left(t,850),
'\m(record your name|name and reason|reason for calling|why you are calling|stay on the line|please hold|screening|see if|available|additional message|sorry|phone|mobile|not available|unavailable|unable|cannot|at the tone|tone|beep|after the|forwarded|diverted|message|voicemail|voice mail|mailbox|answered|switched off|disconnected|out of service|not in service|not connected|number you|reached|try again|call again|please|leave|record|send|press|busy|text|sms|seconds|telephone|answer|take your call|speaking|hello|hi|hey|good morning|good afternoon|how are you|is that|hair transplant|legal group|family law|legal team|lawyer|enquiry|inquiry|calling from|following up|call me back|call you back|who is this|not interested|driving|work|yes|yep|yeah|nah|no|sure|okay|ok|thanks|thank you|good|right|mate|alright|bye|cheers|later|tomorrow|today|now|time|just|can you|can i|you there|ring me|missed call|can hear|hear you|no worries)\M','g') with ordinality a(m,i)),
    left(t,210)~'(record your name|name and (the )?reason|see if this person|stay on the line|please (say|state|tell).{0,30}name|who.s calling.{0,30}why|call screening|tell me.{0,35}calling|please hold.{0,20}(line|connect|try)|name and why|why you.re calling)',
t~'(leave (a |your |me |us |an )?(short |brief |voice |additional )?(message|name|number)|after (the )?(tone|beep)|voice ?mail|message ?(bank|box)|not available|is unavailable|can.t (take|answer)|cannot (take|answer)|unable to (take|answer)|forwarded|no message|a message|at the tone|not taking calls|not (in service|connected)|switch(ed)? off|try again later|to send a text|please record|you.ve (called|reached)|you have reached|person you (are|have)|the mobile (phone|number)|called is busy|call cannot|telstra|optus|vodafone|you.re through to|away from (my|the) phone|mailbox|call back later|please call again|no one is|can.t (get|come) to (the|my) phone|diverted|after the signal|not answering|message2text|message to text|answering (service|machine))',
t~'(how (are|re) (you|ya)|is that .{1,24}\?|who.s (this|calling)|can you (call|ring)|can.t talk|i.m (busy|at work|working|driving|good)|sorry mate|not interested|you.ve (got|reached) the wrong|wrong number|can.t hear|i can hear|can you hear|call (me|you) back|who (are you|is this)|how.s it going|good thanks|hey mate|hello.{0,30}(hi |hey |hello)|speaking.{0,20}(hi |hey )|sorry who|yeah.{1,18}(yeah|hello|hi ))',
t~'(hair (transplant|group)|legal (team|group)|family law|lawyer|nina|bec[ck]? |enquir|inquir|it.s .{1,16} from|calling (about|in regards|regarding|from)|following up)',
length(t)>0 and count(*) over(partition by biz,t)>=3,id,rep_id,revision
  ) from calls
), chunks as (
  select biz,part,(n-1)/80 batch,count(*) qty,json_agg(item order by n)::text packet
  from items group by 1,2,3
  union all
  select b.biz,'totals',0,1,json_build_array(
      (select count(*) from contacts c where c.biz=b.biz),
      (select count(distinct k) from ledger l where l.biz=b.biz),
      (select count(*) from leads l where l.biz=b.biz and l.paid>=lo))::text
  from businesses b cross join bounds
)
select biz,part,batch,qty,packet from chunks order by biz,part,batch
$manager$;
revoke all on function public.sales_manager_snapshot(timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.sales_manager_snapshot(timestamptz,timestamptz) to service_role;

-- Issue an expiring, single-use ticket on new activity or the first check of a Sydney day.
-- A payment may arrive after an earlier conversation. Refresh both streams together.
select cron.schedule('private-sales-manager','* * * * *',$work$
  delete from public.sales_manager_jobs where created_at < now() - interval '5 minutes';
  with jobs as (
    insert into public.sales_manager_jobs (created_at)
    select now() from public.sales_manager_report r
    where r.started_at is not null
      and (leased_at is null or leased_at < now()-interval '4 minutes')
      and not exists (select 1 from public.sales_manager_jobs)
      and (r.as_of is null
        or (r.as_of at time zone 'Australia/Sydney')::date < (now() at time zone 'Australia/Sydney')::date
        or exists(select from public.meta_leads where deposit_paid_at >= r.as_of)
        or exists(select from public.legal_client_leads where deposit_paid_at >= r.as_of)
        or (r.as_of < now()-interval '5 minutes' and (
          exists(select from public.call_records where called_at >= r.as_of - interval '5 minutes')
          or exists(select from public.legal_call_records where created_at >= r.as_of - interval '5 minutes')
          or exists(select from public.meta_leads where updated_at >= r.as_of)
          or exists(select from public.legal_client_leads where updated_at >= r.as_of)
          or exists(select from public.sales_director_scripts where updated_at>=r.as_of)))
        or exists(select from public.sales_director_reviews where created_at>=r.as_of)
        or exists(select from public.legal_client_asset_calculations where updated_at>=r.as_of)
        or exists(select from public.clinic_appointments where updated_at>=r.as_of)
        or exists(select from public.legal_firm_appointments where updated_at>=r.as_of)
        or exists(select from public.sales_manager_feedback where created_at >= r.as_of and decision->>'scope'='pattern'))
    returning ticket
  )
  select net.http_post(url:='https://theboldportal.com/api/director-review',
    body:=jsonb_build_object('ticket',ticket,'manager',true),timeout_milliseconds:=115000) from jobs;
$work$);
