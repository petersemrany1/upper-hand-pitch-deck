// PGlite suite for 20261129150000_legal_lead_auto_texts.sql (no real texts or calls).
// Run: PGLITE_MODULE=/path/to/node_modules/@electric-sql/pglite/dist/index.js node scripts/test-legal-lead-auto-texts.mjs
// Checks the promise Peter asked for: the number that texts a lead is the
// number that calls them, for Hair and Legal.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const mig = f => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8');
const sid = n => 'CA' + String(n).padStart(32, '0');

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public TO authenticated,service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION is_admin_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION has_sales_role(text[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
-- Hair
CREATE TABLE sales_reps(id uuid PRIMARY KEY,name text,role text,is_active boolean);
CREATE TABLE rep_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),rep_id uuid,started_at timestamptz DEFAULT now(),ended_at timestamptz,last_seen_at timestamptz);
CREATE TABLE phone_numbers(id uuid DEFAULT gen_random_uuid(),number text PRIMARY KEY,status text,twilio_sid text,mms_enabled boolean DEFAULT true,
  outbound_daily_limit integer DEFAULT 80,released_at timestamptz,release_started_at timestamptz,last_used_at timestamptz,call_count integer DEFAULT 0);
CREATE TABLE voice_destination_routes(phone text PRIMARY KEY,caller_id text,updated_at timestamptz DEFAULT now());
CREATE TABLE voice_dial_decisions(call_sid text PRIMARY KEY,phone text,caller_id text,allowed boolean,reason text,retry_at timestamptz);
CREATE TABLE personal_phone_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),rep_id uuid,user_id uuid,number text,enabled boolean,outbound_daily_limit integer DEFAULT 80);
CREATE TABLE meta_leads(id uuid PRIMARY KEY,first_name text,last_name text,campaign_name text,phone text,email text,status text DEFAULT 'new',
  lead_class text DEFAULT 'new',booking_date date,callback_scheduled_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE lead_blacklist(id uuid DEFAULT gen_random_uuid(),phone text,email text);
CREATE TABLE patient_sms_opt_outs(phone text PRIMARY KEY,created_at timestamptz DEFAULT now());
CREATE TABLE call_records(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),twilio_call_sid text UNIQUE,phone text,from_number text,rep_id uuid,lead_id uuid,
  clinic_id uuid,direction text DEFAULT 'outbound',status text,called_at timestamptz DEFAULT now(),duration integer,duration_seconds integer);
CREATE TABLE sms_threads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),phone text,created_at timestamptz DEFAULT now());
CREATE TABLE sms_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),thread_id uuid,lead_id uuid,direction text,body text,media_urls jsonb DEFAULT '[]',
  twilio_message_sid text UNIQUE,status text,from_number text,to_number text,phone text,sent_at timestamptz,created_at timestamptz DEFAULT now());
CREATE FUNCTION sales_journey_phone(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  WITH cleaned AS (SELECT regexp_replace(coalesce(p,''),'[^0-9]','','g') AS n)
  SELECT CASE WHEN n ~ '^0[23478][0-9]{8}$' THEN '61'||substr(n,2) WHEN n ~ '^[23478][0-9]{8}$' THEN '61'||n
    WHEN n ~ '^00[1-9][0-9]{9,14}$' THEN substr(n,3) WHEN n ~ '^[1-9][0-9]{9,14}$' THEN n ELSE NULL END FROM cleaned $$;
CREATE FUNCTION is_test_lead(_lead uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION ensure_sms_thread(p_phone text,p_local_number text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE thread uuid; normalized text:=sales_journey_phone(p_phone);
BEGIN
  SELECT id INTO thread FROM sms_threads WHERE sales_journey_phone(phone)=normalized ORDER BY created_at LIMIT 1;
  IF thread IS NULL THEN INSERT INTO sms_threads(phone) VALUES('+'||normalized) RETURNING id INTO thread; END IF;
  RETURN thread;
END $$;
-- Legal (moved schema, only the columns these functions use)
CREATE TABLE legal_sales_reps(id uuid PRIMARY KEY,is_active boolean DEFAULT true);
CREATE TABLE legal_rep_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),rep_id uuid,started_at timestamptz DEFAULT now(),ended_at timestamptz);
CREATE TABLE legal_phone_numbers(id uuid DEFAULT gen_random_uuid(),number text PRIMARY KEY,status text DEFAULT 'active',last_used_at timestamptz,call_count integer DEFAULT 0 NOT NULL);
CREATE TABLE legal_client_leads(id uuid PRIMARY KEY,first_name text,last_name text,phone text,status text DEFAULT 'new',city text DEFAULT 'Sydney',
  rep_id uuid,callback_scheduled_at timestamptz,booking_date date,deposit_paid_at timestamptz,created_at timestamptz DEFAULT now());
CREATE TABLE legal_call_records(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lead_id uuid,rep_id uuid,twilio_call_sid text,direction text,call_status text,
  duration_seconds integer,created_at timestamptz DEFAULT now());
CREATE TABLE legal_sms_threads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lead_id uuid,phone text NOT NULL,last_message_at timestamptz,created_at timestamptz DEFAULT now());
CREATE TABLE legal_sms_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),thread_id uuid,lead_id uuid,direction text NOT NULL,body text,twilio_sid text,
  delivery_status text,phone text,created_at timestamptz DEFAULT now());
CREATE TABLE legal_sales_lead_claims(lead_id uuid PRIMARY KEY,session_id uuid UNIQUE NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE legal_sales_session_visits(session_id uuid,lead_id uuid,visited_at timestamptz DEFAULT now(),PRIMARY KEY(session_id,lead_id));
CREATE TABLE legal_phone_suppressions(id uuid DEFAULT gen_random_uuid(),phone_e164 text,phone_tail text);
CREATE TABLE legal_appointment_sms_opt_outs(phone text PRIMARY KEY,created_at timestamptz DEFAULT now());
CREATE TABLE legal_app_settings(key text PRIMARY KEY,value jsonb);
CREATE FUNCTION legal_sales_queue_rep(p uuid) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT rep_id FROM legal_rep_sessions WHERE id=p $$;
CREATE FUNCTION legal_sales_queue_city_has_capacity(c text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION legal_is_admin_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION legal_can_view_team_clients() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;

INSERT INTO sales_reps VALUES('${id(1)}','Rep One','rep',true),('${id(2)}','Rep Two','rep',true);
INSERT INTO auth.users VALUES('${id(2)}');
INSERT INTO phone_numbers(number,status,twilio_sid,mms_enabled,outbound_daily_limit) VALUES
  ('+61485000001','active','PN'||repeat('1',32),true,1),
  ('+61485000002','active','PN'||repeat('2',32),false,80);
INSERT INTO legal_sales_reps VALUES('${id(50)}',true);
INSERT INTO legal_phone_numbers(number,status,last_used_at) VALUES
  ('+61495000713','active',now()-interval '1 hour'),
  ('+61495000980','active',now()-interval '2 hours'),
  ('+61295000111','active',now()-interval '3 days'),  -- landline: never chosen first
  ('+61495000237','inactive',NULL);
`);
await db.exec(mig('20261129120000_lead_auto_texts.sql'));
await db.exec(mig('20261129130000_lead_auto_texts_no_backfill.sql'));
await db.exec(mig('20261129150000_legal_lead_auto_texts.sql'));

// ───────── Legal ─────────
const legal = await one(`SELECT * FROM lead_auto_text_settings WHERE business='legal'`);
assert.equal(legal.enabled, false, 'Legal ships switched off');
assert.doesNotMatch(legal.intro_body + legal.nudge_body + legal.no_rep_reply_body, /family|divorce|separat|lawyer/i, 'discreet wording');
await db.exec(`INSERT INTO legal_client_leads(id,first_name,phone) VALUES('${id(100)}','Jo','0412 000 100')`);
assert.equal((await one(`SELECT count(*)::int n FROM lead_auto_texts`)).n, 0, 'off: nothing queued');

await db.exec(`UPDATE lead_auto_text_settings SET enabled=true WHERE business='legal'`);
await db.exec(`INSERT INTO legal_client_leads(id,first_name,phone) VALUES('${id(101)}','Kim','0412 000 101'),('${id(102)}','Lan','02 9000 0102')`);
assert.deepEqual((await db.query(`SELECT lead_id FROM lead_auto_texts WHERE business='legal'`)).rows.map(r => r.lead_id), [id(101)], 'mobile intro queued');
assert.equal((await one(`SELECT count(*)::int n FROM lead_auto_texts WHERE business='hair'`)).n, 0, 'Hair untouched');

await db.exec(`UPDATE lead_auto_texts SET due_at=now()-interval '1 second'`);
const [lc] = (await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows;
assert.equal(lc.business, 'legal');
const lctx = (await one('SELECT legal_lead_auto_text_context($1,$2) c', [lc.id, lc.claim_token])).c;
assert.equal(lctx.lead.first_name, 'Kim');
assert.deepEqual(lctx.lead_state, { status: 'new', excluded: false, callback_booked: false });
assert.equal(lctx.rep_free, false, 'nobody in Sales Call');
assert.equal(lctx.is_test_lead, false);
assert.equal((await one('SELECT lead_auto_text_context($1,$2) c', [lc.id, lc.claim_token])).c?.lead ?? null, null, 'Hair context ignores Legal rows');

// The text number: an active mobile, remembered for the calls.
const lnum = (await one('SELECT legal_reserve_lead_text_number($1,$2) r', [lc.id, lc.claim_token])).r.number;
assert.equal(lnum, '+61495000980', 'least recently used active mobile');
assert.equal((await one(`SELECT caller_id FROM legal_voice_destination_routes WHERE phone='61412000101'`)).caller_id, lnum);
// The call: same number (voice route and manual texts both use legal_caller_id_for).
assert.equal((await one(`SELECT legal_caller_id_for('+61412000101') n`)).n, lnum, 'Legal call comes from the texted number');
assert.equal((await one(`SELECT legal_caller_id_for('0412 000 101',NULL,false) n`)).n, lnum, 'manual text too, any phone format');
// A routing-failure retry uses another number for that call only.
const retry = (await one(`SELECT legal_caller_id_for('+61412000101',$1) n`, [lnum])).n;
assert.notEqual(retry, lnum);
assert.equal((await one(`SELECT legal_caller_id_for('+61412000101') n`)).n, lnum, 'remembered number unchanged by a retry');
// New client with no text yet: sticky from the first call, mobiles first.
const first = (await one(`SELECT legal_caller_id_for('+61412000555') n`)).n;
assert.match(first, /^\+614/, 'mobile chosen so it can text later');
assert.equal((await one(`SELECT legal_caller_id_for('+61412000555') n`)).n, first, 'sticky across calls');
// A retired number moves the client to an active one.
await db.exec(`UPDATE legal_phone_numbers SET status='inactive' WHERE number='${first}'`);
const moved = (await one(`SELECT legal_caller_id_for('+61412000555') n`)).n;
assert.notEqual(moved, first);
assert.equal((await one(`SELECT legal_caller_id_for('+61412000555') n`)).n, moved);
await db.exec(`UPDATE legal_phone_numbers SET status='active' WHERE number='${first}'`);

// Sent → Legal Inbox.
assert.equal((await one(`SELECT finish_lead_auto_text($1,$2,'sent',p_sid=>'SML1',p_body=>'Hi Kim') ok`, [lc.id, lc.claim_token])).ok, true);
const lmsg = await one(`SELECT * FROM legal_sms_messages WHERE twilio_sid='SML1'`);
assert.equal(lmsg.auto_text_kind, 'intro'); assert.equal(lmsg.from_number, lnum); assert.equal(lmsg.lead_id, id(101));
assert.ok(lmsg.thread_id);
assert.equal((await one(`SELECT count(*)::int n FROM sms_messages`)).n, 0, 'nothing in the Hair inbox');

// Reply YES with nobody working → replied + one "we'll call you" from the same number.
await db.exec(`INSERT INTO legal_sms_messages(direction,body,twilio_sid,phone) VALUES('inbound','yes','SMLIN1','+61412000101')`);
let r = (await one(`SELECT record_lead_auto_text_reply('SMLIN1','+61412000101',$1,'yes',false) r`, [lnum])).r;
assert.equal(r.matched, true); assert.equal(r.ack_queued, true);
assert.ok((await one(`SELECT auto_text_replied_at FROM legal_client_leads WHERE id='${id(101)}'`)).auto_text_replied_at);
const ack = await one(`SELECT * FROM lead_auto_texts WHERE business='legal' AND kind='reply_ack'`);
assert.equal(ack.from_number, lnum);
const [ackClaim] = (await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows;
assert.equal((await one('SELECT legal_reserve_lead_text_number($1,$2) r', [ackClaim.id, ackClaim.claim_token])).r.number, lnum, 'ack from the texted number');
await db.query(`SELECT finish_lead_auto_text($1,$2,'sent',p_sid=>'SML2',p_body=>'Thanks') `, [ackClaim.id, ackClaim.claim_token]);

// Queue: the client who replied is served before newer untouched clients.
await db.exec(`UPDATE legal_client_leads SET created_at=now()-interval '2 days' WHERE id='${id(101)}';
  INSERT INTO legal_call_records(lead_id,twilio_call_sid,direction,call_status,duration_seconds,created_at)
    VALUES('${id(101)}','${sid(1)}','outbound','no-answer',0,now()-interval '1 day');
  UPDATE legal_client_leads SET auto_text_replied_at=now() WHERE id='${id(101)}';
  INSERT INTO legal_client_leads(id,first_name,phone,created_at) VALUES('${id(103)}','Newer','0412 000 103',now());
  INSERT INTO legal_rep_sessions(id,rep_id) VALUES('${id(60)}','${id(50)}');`);
assert.equal((await one(`SELECT legal_claim_sales_lead('${id(60)}') l`)).l, id(101), 'replied client first');
assert.ok((await one(`SELECT last_seen_at FROM legal_rep_sessions WHERE id='${id(60)}'`)).last_seen_at, 'heartbeat recorded');
assert.equal((await one('SELECT legal_lead_auto_text_rep_free() f')).f, true, 'rep in Sales Call is free');
// Dialled after the reply: back to the normal order.
await db.exec(`INSERT INTO legal_call_records(lead_id,rep_id,twilio_call_sid,direction,call_status,created_at)
  VALUES('${id(101)}','${id(50)}','${sid(2)}','outbound','in-progress',now()+interval '1 second')`);
assert.equal((await one('SELECT legal_lead_auto_text_rep_free() f')).f, false, 'rep on a call is busy');
assert.equal((await one(`SELECT legal_claim_sales_lead('${id(60)}',$1) l`, [id(101)])).l, id(103), 'next client after the replied one');

// Renewing a claim keeps the heartbeat fresh.
await db.exec(`UPDATE legal_rep_sessions SET last_seen_at=now()-interval '10 minutes'; UPDATE legal_sales_lead_claims SET expires_at=now()+interval '15 minutes'`);
assert.ok(new Date((await one(`SELECT last_seen_at FROM legal_rep_sessions`)).last_seen_at) > new Date(Date.now() - 60_000), 'renew touches the session');

// Nudge candidates: no_answer, 4 dials since Legal's start, none counted from before.
const since = "'2026-11-29 13:00:00+00'::timestamptz";
await db.exec(`INSERT INTO legal_client_leads(id,first_name,phone,status) VALUES('${id(104)}','Nia','0412 000 104','no_answer'),('${id(105)}','Old','0412 000 105','no_answer');
  INSERT INTO legal_call_records(lead_id,twilio_call_sid,direction,call_status,duration_seconds,created_at)
    SELECT '${id(104)}','CA'||lpad((100+g)::text,32,'0'),'outbound','no-answer',0,${since}+make_interval(hours=>g) FROM generate_series(1,4) g;
  INSERT INTO legal_call_records(lead_id,twilio_call_sid,direction,call_status,duration_seconds,created_at)
    SELECT '${id(105)}','CA'||lpad((200+g)::text,32,'0'),'outbound','no-answer',0,${since}-make_interval(hours=>g) FROM generate_series(1,6) g;
  INSERT INTO legal_call_records(lead_id,direction,call_status,created_at) VALUES('${id(104)}','outbound','completed',${since}+interval '5 hours');`);
const lc2 = (await one('SELECT legal_lead_auto_text_nudge_candidates(50) c')).c;
assert.deepEqual(lc2.map(c => c.lead_id), [id(104)], 'only dials from 30 Nov count; old missed calls never backfill');
assert.equal(lc2[0].calls.length, 4, 'outcome-only rows (no Twilio id) are not dials');

// ───────── Hair: the texted number always calls ─────────
await db.exec(`UPDATE lead_auto_text_settings SET enabled=true WHERE business='hair';
  INSERT INTO meta_leads(id,first_name,phone) VALUES('${id(10)}','Alex','0412 000 010');
  UPDATE lead_auto_texts SET due_at=now()-interval '1 second' WHERE business='hair';`);
const [hc] = (await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows.filter(x => x.business === 'hair');
const hnum = (await one('SELECT reserve_lead_text_number($1,$2,false) r', [hc.id, hc.claim_token])).r.number;
await db.query(`SELECT finish_lead_auto_text($1,$2,'sent',p_sid=>'SMH1',p_body=>'Hi Alex')`, [hc.id, hc.claim_token]);
// Use up that number's daily budget (limit 1 for +…001; push the other too).
await db.exec(`INSERT INTO call_records(twilio_call_sid,phone,from_number,direction,status,called_at)
  SELECT 'CAX'||g||n.number,'+61400000000',n.number,'outbound','completed',now() FROM phone_numbers n, generate_series(1,90) g`);
let call = (await one(`SELECT claim_outbound_call($1,'0412 000 010',$2,$3) c`, [sid(900), id(1), id(10)])).c;
assert.equal(call.allowed, true); assert.equal(call.caller_id, hnum, 'texted number calls even over its daily budget');
// Rep with a personal line still calls a texted lead from the texted number.
await db.exec(`INSERT INTO personal_phone_lines(rep_id,user_id,number,enabled) VALUES('${id(2)}','${id(2)}','+61411999999',true)`);
call = (await one(`SELECT claim_outbound_call($1,'+61412000010',$2,$3) c`, [sid(901), id(2), id(10)])).c;
assert.equal(call.caller_id, hnum, 'texted number beats a personal line');
// Leads never texted keep the old rules (personal line; budget rotation).
call = (await one(`SELECT claim_outbound_call($1,'0412 000 077',$2,NULL) c`, [sid(902), id(2)])).c;
assert.equal(call.caller_id, '+61411999999', 'untexted lead: personal line as before');
call = (await one(`SELECT claim_outbound_call($1,'0412 000 077',$2,NULL) c`, [sid(903), id(1)])).c;
assert.equal(call.reason, 'no_eligible_number', 'untexted lead: daily budgets still apply');
// A nudge to the texted lead reuses the number even over budget.
await db.exec(`INSERT INTO lead_auto_texts(business,lead_id,phone,kind,due_at) VALUES('hair','${id(10)}','61412000010','nudge',now()-interval '1 second')`);
const [hn] = (await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows.filter(x => x.kind === 'nudge');
assert.equal((await one('SELECT reserve_lead_text_number($1,$2,false) r', [hn.id, hn.claim_token])).r.number, hnum, 'nudge from the same number');
// Hair replies still work through the shared function.
await db.exec(`INSERT INTO sms_messages(direction,body,twilio_message_sid) VALUES('inbound','yes','SMHIN1')`);
r = (await one(`SELECT record_lead_auto_text_reply('SMHIN1','+61412000010',$1,'yes',false) r`, [hnum])).r;
assert.equal(r.matched, true);
assert.ok((await one(`SELECT auto_text_replied_at FROM meta_leads WHERE id='${id(10)}'`)).auto_text_replied_at);
const hmsg = await one(`SELECT * FROM sms_messages WHERE twilio_message_sid='SMH1'`);
assert.equal(hmsg.from_number, hnum); assert.equal(hmsg.lead_id, id(10));
// ───────── Reading replies (20261130100000) ─────────
await db.exec(`UPDATE lead_auto_text_settings SET no_rep_reply_body='Custom answer' WHERE business='legal'`);
await db.exec(mig('20261130100000_lead_auto_text_reply_intents.sql'));
assert.match((await one(`SELECT no_rep_reply_body b FROM lead_auto_text_settings WHERE business='hair'`)).b, /^No worries \{first_name\}/, 'friendlier default');
assert.equal((await one(`SELECT no_rep_reply_body b FROM lead_auto_text_settings WHERE business='legal'`)).b, 'Custom answer', 'edited wording kept');
// "Thanks" (Hair): stays top of the queue.
let ap = (await one(`SELECT apply_lead_auto_text_reply_intent('SMHIN1','thanks','ai') r`)).r;
assert.equal(ap.applied, true);
assert.ok((await one(`SELECT auto_text_replied_at FROM meta_leads WHERE id='${id(10)}'`)).auto_text_replied_at, 'thanks: still call next');
assert.equal((await one(`SELECT apply_lead_auto_text_reply_intent('SMHIN1','not_interested','ai') r`)).r.applied, false, 'read once');
assert.equal((await one(`SELECT intent FROM lead_auto_text_replies WHERE provider_id='SMHIN1'`)).intent, 'thanks');
// "Call me later" (Legal): off the top of the queue, texts continue.
await db.exec(`UPDATE legal_client_leads SET auto_text_replied_at=now()-interval '1 minute' WHERE id='${id(101)}'`);
await db.exec(`UPDATE lead_auto_text_replies SET received_at=now() WHERE provider_id='SMLIN1'`);
await one(`SELECT apply_lead_auto_text_reply_intent('SMLIN1','later','rules') r`);
assert.equal((await one(`SELECT auto_text_replied_at FROM legal_client_leads WHERE id='${id(101)}'`)).auto_text_replied_at, null, 'later: not pushed to the top');
assert.equal((await one(`SELECT count(*)::int n FROM lead_auto_text_opt_outs WHERE business='legal'`)).n, 0);
// "Wrong number": no more automatic texts.
await db.exec(`INSERT INTO lead_auto_text_replies(provider_id,business,lead_id,auto_text_id,opted_out,body,received_at)
  SELECT 'SMLIN9','legal',lead_id,id,false,'who is this',now() FROM lead_auto_texts WHERE business='legal' AND kind='intro' AND lead_id='${id(101)}';
  INSERT INTO lead_auto_texts(business,lead_id,phone,kind,due_at) VALUES('legal','${id(101)}','61412000101','nudge',now()+interval '1 hour');`);
await one(`SELECT apply_lead_auto_text_reply_intent('SMLIN9','wrong_number','ai') r`);
assert.equal((await one(`SELECT count(*)::int n FROM lead_auto_text_opt_outs WHERE business='legal' AND phone='61412000101'`)).n, 1);
assert.equal((await one(`SELECT status FROM lead_auto_texts WHERE business='legal' AND kind='nudge' AND lead_id='${id(101)}'`)).status, 'skipped');
console.log('legal + same-number lead auto texts: all database checks passed');
// ───────── "Call me Friday at 2" books the callback (20261203100000) ─────────
await db.exec(`ALTER TABLE meta_leads ADD COLUMN IF NOT EXISTS deposit_paid_at timestamptz;
  ALTER TABLE legal_client_leads ADD COLUMN IF NOT EXISTS updated_at timestamptz;`);
await db.exec(mig('20261203100000_later_reply_callbacks.sql'));
const hairIntro = await one(`SELECT id,from_number FROM lead_auto_texts WHERE business='hair' AND lead_id='${id(10)}' AND status='sent' ORDER BY sent_at DESC LIMIT 1`);
const later = async (sidv, leadId, autoId, business = 'hair') => {
  await db.query(`INSERT INTO lead_auto_text_replies(provider_id,business,lead_id,auto_text_id,opted_out,body,received_at)
    VALUES($1,$2,$3,$4,false,'call me friday at 2',now())`, [sidv, business, leadId, autoId]);
  await one(`SELECT apply_lead_auto_text_reply_intent($1,'later','ai') r`, [sidv]);
};
await db.exec(`UPDATE meta_leads SET status='no_answer',callback_scheduled_at=NULL WHERE id='${id(10)}';
  UPDATE lead_auto_texts SET status='skipped',skip_reason='reply_later' WHERE business='hair' AND lead_id='${id(10)}' AND kind='reply_ack';`);
await later('SMHIN2', id(10), hairIntro.id);
let cb = (await one(`SELECT schedule_lead_auto_text_callback('SMHIN2',now()+interval '1 day',true) r`)).r;
assert.equal(cb.scheduled, true);
assert.equal(cb.confirm_queued, true);
let hl = await one(`SELECT status,callback_scheduled_at FROM meta_leads WHERE id='${id(10)}'`);
assert.equal(hl.status, 'callback_scheduled', 'lead becomes a callback');
assert.ok(hl.callback_scheduled_at);
let cbAck = await one(`SELECT * FROM lead_auto_texts WHERE business='hair' AND lead_id='${id(10)}' AND kind='reply_ack'`);
assert.equal(cbAck.status, 'pending', 'skipped reply_ack reused for the confirmation');
assert.equal(cbAck.from_number, hairIntro.from_number, 'confirmed from the number they texted');
assert.equal(cbAck.skip_reason, null);
let rr = await one(`SELECT callback_at,callback_confirm FROM lead_auto_text_replies WHERE provider_id='SMHIN2'`);
assert.ok(rr.callback_at); assert.equal(rr.callback_confirm, true);
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMHIN2',now()+interval '2 days',true) r`)).r.reason, 'already_done', 'once per reply');
// No time named: callback booked, no text.
await db.exec(`UPDATE lead_auto_texts SET status='sent' WHERE business='hair' AND lead_id='${id(10)}' AND kind='reply_ack'`);
await later('SMHIN3', id(10), hairIntro.id);
cb = (await one(`SELECT schedule_lead_auto_text_callback('SMHIN3',now()+interval '3 hours',false) r`)).r;
assert.equal(cb.scheduled, true); assert.equal(cb.confirm_queued, false);
assert.equal((await one(`SELECT status FROM lead_auto_texts WHERE business='hair' AND lead_id='${id(10)}' AND kind='reply_ack'`)).status, 'sent', 'no confirmation text');
// An older reply never overrides a newer one.
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMHIN2',now()+interval '1 day',true) r`)).r.scheduled, false);
await db.exec(`UPDATE lead_auto_text_replies SET callback_at=NULL,callback_skip_reason=NULL WHERE provider_id='SMHIN2'`);
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMHIN2',now()+interval '1 day',true) r`)).r.reason, 'newer_reply');
// Booked or paid leads are left alone.
await db.exec(`UPDATE meta_leads SET status='booked_no_deposit',callback_scheduled_at=NULL WHERE id='${id(10)}'`);
await later('SMHIN4', id(10), hairIntro.id);
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMHIN4',now()+interval '1 day',true) r`)).r.reason, 'lead_closed');
assert.equal((await one(`SELECT status FROM meta_leads WHERE id='${id(10)}'`)).status, 'booked_no_deposit');
await db.exec(`UPDATE meta_leads SET status='no_answer',deposit_paid_at=now() WHERE id='${id(10)}'`);
await later('SMHIN5', id(10), hairIntro.id);
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMHIN5',now()+interval '1 day',true) r`)).r.reason, 'lead_closed', 'deposit paid');
// Only for "later" replies, and only sane times.
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMHIN1',now()+interval '1 day',true) r`)).r.reason, 'not_later');
await assert.rejects(db.query(`SELECT schedule_lead_auto_text_callback('SMHIN5',now()-interval '1 hour',true)`), /out of range/);
// Legal: a callback on the client, confirmed from the number they texted.
const legalIntro = await one(`SELECT id,from_number FROM lead_auto_texts WHERE business='legal' AND lead_id='${id(101)}' AND kind='intro'`);
await db.exec(`DELETE FROM lead_auto_text_opt_outs WHERE business='legal'`);
await later('SMLIN10', id(101), legalIntro.id, 'legal');
cb = (await one(`SELECT schedule_lead_auto_text_callback('SMLIN10',now()+interval '1 day',true) r`)).r;
assert.equal(cb.scheduled, true);
assert.equal((await one(`SELECT status FROM legal_client_leads WHERE id='${id(101)}'`)).status, 'callback_scheduled');
cbAck = await one(`SELECT * FROM lead_auto_texts WHERE business='legal' AND lead_id='${id(101)}' AND kind='reply_ack'`);
assert.equal(cbAck.status, 'pending'); assert.equal(cbAck.from_number, legalIntro.from_number);
await db.exec(`UPDATE legal_client_leads SET status='not_interested' WHERE id='${id(101)}'`);
await later('SMLIN11', id(101), legalIntro.id, 'legal');
assert.equal((await one(`SELECT schedule_lead_auto_text_callback('SMLIN11',now()+interval '1 day',true) r`)).r.reason, 'lead_closed');
// Not callable by signed-in users.
assert.equal((await one(`SELECT has_function_privilege('authenticated','schedule_lead_auto_text_callback(text,timestamptz,boolean)','EXECUTE') p`)).p, false);
console.log('later replies book callbacks: all database checks passed');

