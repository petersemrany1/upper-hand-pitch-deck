-- Run after deploying the worker. A ticket can claim just one queued call, once.
select cron.schedule('director-hair-reviews','*/2 * * * *',$work$
with pending as (
 select c.id, c.rep_id, c.lead_id from public.call_records c
 join public.sales_reps r on r.id=c.rep_id
 left join public.sales_director_hair_reviews d on d.call_id=c.id
 where c.called_at >= now()-interval '48 hours' and c.called_at < now()
 and c.lead_id is not null and r.name in ('Nina Sinclair','Bec Oconnell','Peter Semrany')
 and coalesce(c.duration_seconds,c.duration)>120 and length(c.call_analysis->>'transcript')>=80
 and (d.call_id is null or (d.state in ('error','queued','running') and d.attempts<2 and d.updated_at<now()-interval '15 minutes'))
 order by c.called_at desc limit 4
), jobs as (
 insert into public.sales_director_hair_reviews as d (call_id,rep_id,lead_id,ticket)
 select id,rep_id,lead_id,gen_random_uuid() from pending
 on conflict(call_id) do update set ticket=excluded.ticket,state='queued',updated_at=now()
 where d.state in ('error','queued','running') and d.attempts<2 and d.updated_at<now()-interval '15 minutes'
 returning ticket
)
select net.http_post(url:='https://theboldportal.com/api/director-review',
 body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=60000) from jobs;
$work$);
