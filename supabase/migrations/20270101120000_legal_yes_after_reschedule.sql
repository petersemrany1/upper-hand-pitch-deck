-- Legal: count a client's YES.
-- Found 2027-01-01: a client whose booking had been moved within the last week was asked for a YES twice
-- (old time, then new time). The old request still counted, so a plain "YES" looked like an answer
-- to two bookings and was parked under "Reply needs review". Same function definitions as before otherwise.

-- "Yes", "Yes!", "Yep see you then", "Yes coming, thanks". Never a question, a change, a doubt or a no.
CREATE OR REPLACE FUNCTION public.legal_reply_is_yes(p_body text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT length(t)<=160
    AND t ~ '^(yes|y|yep|yeah|yup|confirm|confirmed)([^a-z]|$)'
    AND t !~ '[?]'
    AND t !~ '(^|[^a-z])(no|nope|can''?t|cannot|won''?t|don''?t|didn''?t|isn''?t|unable|cancel[a-z]*|resched[a-z]*|chang[a-z]*|mov(e|ed|ing)|late|later|but|instead|another|different|wrong|stop|if|unless|maybe|might|however)([^a-z]|$)'
    AND t !~ '(^|[^a-z])not (be|com|going|go |able|attend|sure|mak|any|free|avail|now|today|tomorrow|yet)'
  FROM (SELECT btrim(regexp_replace(translate(lower(coalesce(p_body,'')),'’‘',''''''),'[[:space:]]+',' ','g')) AS t) x
$$;
-- After a YES, a further yes or a short thank-you leaves the booking confirmed. Anything else goes to the team.
CREATE OR REPLACE FUNCTION public.legal_reply_keeps_yes(p_body text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT legal_reply_is_yes(p_body)
    OR lower(btrim(coalesce(p_body,''))) ~ '^(ok|okay|thanks|thank you|thankyou|thx|cheers|great|perfect|see you (then|there|tomorrow|soon))([ ,]*(thanks|thank you|see you (then|there|tomorrow|soon)))?[.![:space:]]*$'
$$;
REVOKE ALL ON FUNCTION public.legal_reply_is_yes(text), public.legal_reply_keeps_yes(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.legal_reply_is_yes(text), public.legal_reply_keeps_yes(text) TO service_role;

CREATE OR REPLACE FUNCTION public.legal_record_appointment_reply(p_sid text, p_from text, p_to text, p_body text, p_opt_out text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE candidate record; matches integer; latest_request timestamptz; safe_yes boolean; is_stop boolean; is_start boolean; current_status text;
BEGIN
  IF p_sid='' OR p_from IS NULL THEN RETURN; END IF;
  INSERT INTO legal_appointment_sms_receipts(sid) VALUES(p_sid) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  is_stop := upper(COALESCE(p_opt_out,''))='STOP' OR upper(trim(p_body)) IN ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','REVOKE','OPTOUT');
  is_start := upper(COALESCE(p_opt_out,''))='START' OR upper(trim(p_body)) IN ('START','UNSTOP');
  IF is_stop THEN INSERT INTO legal_appointment_sms_opt_outs(phone) VALUES(p_from) ON CONFLICT DO NOTHING; END IF;
  IF is_start THEN DELETE FROM legal_appointment_sms_opt_outs WHERE phone=p_from; END IF;
  -- Only requests for a booking as it stands now. A request for the time it was moved from is not a second booking.
  SELECT count(DISTINCT j.appointment_id),max(COALESCE(j.sent_at,j.claimed_at)) INTO matches,latest_request
    FROM legal_appointment_reminder_jobs j
    JOIN legal_appointment_attendance s ON s.appointment_id=j.appointment_id AND s.booking_version=j.booking_version
    JOIN legal_firm_appointments a ON a.id=j.appointment_id
    JOIN legal_firm_reminder_settings cfg ON cfg.firm_id=a.firm_id
    WHERE j.to_phone=p_from AND j.from_phone=p_to AND j.kind IN ('request','followup')
    AND j.state IN ('sent','sending','uncertain') AND j.claimed_at>now()-interval '7 days'
    AND a.status='booked' AND a.outcome IS NULL AND a.appointment_date>=(now() AT TIME ZONE cfg.timezone)::date;
  FOR candidate IN
    SELECT DISTINCT s.appointment_id,s.booking_version,a.lead_id,cfg.mode FROM legal_appointment_attendance s
    JOIN legal_firm_appointments a ON a.id=s.appointment_id JOIN legal_firm_reminder_settings cfg ON cfg.firm_id=a.firm_id
    WHERE a.status='booked' AND a.outcome IS NULL AND a.appointment_date >= (now() AT TIME ZONE cfg.timezone)::date
    AND (EXISTS(SELECT 1 FROM legal_appointment_reminder_jobs j WHERE j.appointment_id=a.id AND j.to_phone=p_from AND j.from_phone=p_to AND j.kind IN ('request','followup') AND j.claimed_at>now()-interval '7 days')
      OR (is_stop AND right(regexp_replace(COALESCE(a.client_phone,(SELECT phone FROM legal_client_leads WHERE id=a.lead_id)), '[^0-9]', '', 'g'),9)=right(p_from,9)))
    ORDER BY s.appointment_id
  LOOP
    PERFORM 1 FROM legal_firm_appointments WHERE id=candidate.appointment_id FOR UPDATE;
    SELECT status INTO current_status FROM legal_appointment_attendance WHERE appointment_id=candidate.appointment_id AND booking_version=candidate.booking_version FOR UPDATE;
    IF NOT FOUND THEN CONTINUE; END IF;
    safe_yes := NOT is_stop AND NOT is_start AND legal_reply_is_yes(p_body) AND matches=1
      AND EXISTS(SELECT 1 FROM legal_appointment_reminder_jobs WHERE appointment_id=candidate.appointment_id AND booking_version=candidate.booking_version AND to_phone=p_from AND from_phone=p_to AND kind IN ('request','followup') AND state='sent' AND sent_at>now()-interval '7 days')
      AND NOT EXISTS(SELECT 1 FROM legal_sms_messages m WHERE m.direction='outbound' AND right(regexp_replace(m.phone,'[^0-9]','','g'),9)=right(p_from,9) AND m.created_at>latest_request
        AND NOT EXISTS(SELECT 1 FROM legal_appointment_reminder_jobs j WHERE j.twilio_sid=m.twilio_sid AND j.appointment_id=candidate.appointment_id AND j.booking_version=candidate.booking_version));
    -- Already confirmed: another yes, or a "thanks", changes nothing.
    IF current_status='confirmed' AND NOT is_stop AND NOT is_start AND legal_reply_keeps_yes(p_body) THEN
      INSERT INTO legal_appointment_attendance_events(appointment_id,booking_version,kind,detail) VALUES(candidate.appointment_id,candidate.booking_version,'reply',left(p_body,4000));
      CONTINUE;
    END IF;
    UPDATE legal_appointment_attendance SET latest_reply=left(p_body,4000),latest_reply_at=now(),
      status=CASE WHEN safe_yes THEN 'confirmed' WHEN is_stop AND current_status='confirmed' THEN 'confirmed' WHEN is_start THEN status ELSE 'review' END,
      confirmed_at=CASE WHEN safe_yes THEN now() ELSE confirmed_at END,
      reason=CASE WHEN safe_yes THEN NULL WHEN is_stop THEN 'Client opted out of reminder texts' WHEN is_start THEN reason ELSE 'Reply needs human review; no booking changes made' END
      WHERE appointment_id=candidate.appointment_id AND booking_version=candidate.booking_version;
    INSERT INTO legal_appointment_attendance_events(appointment_id,booking_version,kind,detail) VALUES(candidate.appointment_id,candidate.booking_version,'reply',left(p_body,4000));
    IF safe_yes THEN
      UPDATE legal_appointment_reminder_jobs SET state='cancelled',last_error='Client confirmed attendance' WHERE appointment_id=candidate.appointment_id AND booking_version=candidate.booking_version AND kind IN ('request','followup','call') AND state='pending';
      IF current_status<>'confirmed' THEN
        INSERT INTO legal_appointment_reminder_jobs(appointment_id,booking_version,kind,due_at) VALUES(candidate.appointment_id,candidate.booking_version,'ack',now()) ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  END LOOP;
END $function$;

CREATE OR REPLACE FUNCTION public.legal_store_reminder_inbound(
  p_sid text, p_thread uuid, p_lead uuid, p_phone text, p_from text, p_to text, p_body text, p_opt_out text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE matched boolean; already_seen boolean;
BEGIN
  IF coalesce(p_sid,'')='' THEN RAISE EXCEPTION 'Missing SMS provider reference'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('legal-inbound:' || p_sid,0));
  IF NOT EXISTS (SELECT 1 FROM legal_sms_messages WHERE direction='inbound' AND twilio_sid=p_sid) THEN
    INSERT INTO legal_sms_messages(thread_id,lead_id,direction,body,twilio_sid,delivery_status,phone)
      VALUES(p_thread,p_lead,'inbound',p_body,p_sid,'received',p_phone);
  END IF;
  SELECT true,matched_appointment INTO already_seen, matched FROM legal_appointment_sms_receipts WHERE sid=p_sid;
  IF already_seen THEN RETURN matched; END IF;
  SELECT EXISTS (
    SELECT 1 FROM legal_appointment_reminder_jobs j
    JOIN legal_appointment_attendance s ON s.appointment_id=j.appointment_id AND s.booking_version=j.booking_version
    JOIN legal_firm_appointments a ON a.id=s.appointment_id
    JOIN legal_firm_reminder_settings cfg ON cfg.firm_id=a.firm_id
    WHERE j.from_phone=p_to AND j.to_phone=p_from AND j.kind IN ('request','followup')
      AND j.state IN ('sent','sending','uncertain') AND j.claimed_at>now()-interval '7 days'
      AND a.status='booked' AND a.outcome IS NULL AND a.appointment_date >= (now() AT TIME ZONE cfg.timezone)::date
  ) INTO matched;
  IF matched OR coalesce(p_opt_out,'')<>'' OR upper(trim(p_body)) IN
    ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','REVOKE','OPTOUT','START','UNSTOP') THEN
    PERFORM legal_record_appointment_reply(p_sid,p_from,p_to,p_body,p_opt_out);
    UPDATE legal_appointment_sms_receipts SET matched_appointment=matched WHERE sid=p_sid;
  ELSE
    INSERT INTO legal_appointment_sms_receipts(sid) VALUES(p_sid) ON CONFLICT DO NOTHING;
  END IF;
  RETURN matched;
END $$;

create or replace function public.legal_store_contact_inbound(p_sid text,p_thread uuid,p_lead uuid,p_phone text,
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
  yes_reply := legal_reply_is_yes(p_body);
  -- Only live bookings as they stand now are choices: the time a booking was moved from is not a second booking.
  -- An old YES still cannot confirm a rebooking, because the new time must itself have been texted to this person.
  select count(distinct t.appointment_id) into choices
    from legal_appointment_reply_routes t join legal_firm_appointments a on a.id=t.appointment_id
    join legal_appointment_attendance s on s.appointment_id=a.id and s.booking_version=t.booking_version
    where t.from_phone=p_to and t.to_phone=p_from and a.status='booked' and a.outcome is null
      and a.appointment_date>=current_date;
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
    if not (prior='confirmed' and legal_reply_keeps_yes(p_body)) then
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

NOTIFY pgrst, 'reload schema';
