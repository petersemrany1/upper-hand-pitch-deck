select cron.schedule('director-hair-scripts','* * * * *',$work$
with pending as (
 select c.id,c.rep_id,c.lead_id from public.call_records c join public.sales_reps r on r.id=c.rep_id
 join public.meta_leads l on l.id=c.lead_id
 left join lateral (select booked_at from public.clinic_appointments a where a.lead_id=c.lead_id order by booked_at,id limit 1) a on true
 left join public.sales_director_scripts d on d.call_id=c.id
 where c.called_at >= (((now() at time zone 'Australia/Sydney')::date-59)::timestamp at time zone 'Australia/Sydney') and c.called_at < now()-interval '3 minutes'
 and r.name in ('Nina Sinclair','Bec Oconnell','Peter Semrany')
 and coalesce(c.duration_seconds,c.duration)>120
 and coalesce(c.status,'') not in ('queued','initiated','ringing','in-progress','failed','busy','voicemail','no_answer','no-answer','noanswer','missed','cancelled','canceled')
 and coalesce(c.outcome,'') not in ('failed','busy','voicemail','no_answer','no-answer','noanswer','missed','cancelled','canceled')
 and (l.deposit_paid_at is null or a.booked_at is null)
 and coalesce(l.status,'') <> 'already_booked' and concat_ws(' ',l.first_name,l.last_name) !~* '\m(test|demo)\M'
 and (length(c.call_analysis->>'transcript')>0 or c.recording_sid is not null or c.recording_url is not null)
 and (d.call_id is null or (d.state='ready' and d.source_hash<>encode(sha256(convert_to(coalesce(c.call_analysis->>'transcript',''),'UTF8')),'hex')) or (d.state in ('queued','running','error') and d.attempts<2 and d.updated_at<now()-interval '10 minutes'))
 order by c.called_at desc limit 6
), jobs as (
 insert into public.sales_director_scripts as d (call_id,rep_id,lead_id,ticket)
 select id,rep_id,lead_id,gen_random_uuid() from pending
 on conflict(call_id) do update set ticket=excluded.ticket,state='queued',updated_at=now(),attempts=d.attempts+1
 where d.state='ready' or d.state in ('error','queued','running') and d.attempts<2 and d.updated_at<now()-interval '10 minutes'
 returning ticket
)
select net.http_post(url:='https://theboldportal.com/api/director-review',
 body:=jsonb_build_object('ticket',ticket,'script',true),timeout_milliseconds:=115000) from jobs;
$work$);
