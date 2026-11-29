// PGlite suite for 20261129120000_lead_auto_texts.sql (no real texts or calls).
// Run: PGLITE_MODULE=/path/to/node_modules/@electric-sql/pglite/dist/index.js node scripts/test-lead-auto-texts.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public TO authenticated,service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION is_admin_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
CREATE FUNCTION has_sales_role(text[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
CREATE TABLE sales_reps(id uuid PRIMARY KEY,name text,role text,is_active boolean);
CREATE TABLE rep_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),rep_id uuid,started_at timestamptz DEFAULT now(),ended_at timestamptz,last_seen_at timestamptz);
CREATE TABLE phone_numbers(id uuid DEFAULT gen_random_uuid(),number text PRIMARY KEY,status text,twilio_sid text,mms_enabled boolean DEFAULT true,
  outbound_daily_limit integer DEFAULT 80,released_at timestamptz,release_started_at timestamptz,last_used_at timestamptz,call_count integer DEFAULT 0);
CREATE TABLE voice_destination_routes(phone text PRIMARY KEY,caller_id text,updated_at timestamptz DEFAULT now());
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
CREATE FUNCTION is_test_lead(_lead uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT lower(COALESCE(l.first_name,''))='test' OR lower(COALESCE(l.last_name,''))='test' FROM meta_leads l WHERE l.id=_lead),false) $$;
CREATE FUNCTION ensure_sms_thread(p_phone text,p_local_number text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE thread uuid; normalized text:=sales_journey_phone(p_phone);
BEGIN
  SELECT id INTO thread FROM sms_threads WHERE sales_journey_phone(phone)=normalized ORDER BY created_at LIMIT 1;
  IF thread IS NULL THEN INSERT INTO sms_threads(phone) VALUES('+'||normalized) RETURNING id INTO thread; END IF;
  RETURN thread;
END $$;
INSERT INTO sales_reps VALUES('${id(1)}','Rep One','rep',true);
INSERT INTO phone_numbers(number,status,twilio_sid,mms_enabled) VALUES
  ('+61485000001','active','PN'||repeat('1',32),true),
  ('+61485000002','active','PN'||repeat('2',32),false),
  ('+61285000003','active','PN'||repeat('3',32),true),   -- landline: voice only
  ('+61485000004','retired','PN'||repeat('4',32),true);
`);
await db.exec(readFileSync(new URL('../supabase/migrations/20261129120000_lead_auto_texts.sql', import.meta.url), 'utf8'));

// Ships switched off: a new lead queues nothing.
await db.exec(`INSERT INTO meta_leads(id,first_name,phone) VALUES('${id(10)}','Sam','0412 000 010')`);
assert.equal((await one('SELECT count(*)::int n FROM lead_auto_texts')).n, 0, 'switched off by default');
assert.equal((await one(`SELECT enabled FROM lead_auto_text_settings WHERE business='hair'`)).enabled, false);

// Sending window maths (Sydney, incl. DST change days).
const next = async (at) => (await one(`SELECT to_char(lead_auto_text_next_send($1::timestamptz,8,20,'Australia/Sydney') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI') v`, [at])).v;
assert.equal(await next('2026-11-29T02:00:00Z'), '2026-11-29T02:00', '13:00 AEDT sends now');
assert.equal(await next('2026-11-29T10:30:00Z'), '2026-11-29T21:00', '21:30 AEDT waits for 08:00 AEDT next day');
assert.equal(await next('2026-11-28T19:00:00Z'), '2026-11-28T21:00', '06:00 AEDT waits for 08:00 same day');
assert.equal(await next('2026-10-03T12:00:00Z'), '2026-10-03T21:00', '22:00 AEST Sat → 08:00 AEDT Sun (DST starts)');
assert.equal(await next('2026-04-04T11:00:00Z'), '2026-04-04T22:00', '22:00 AEDT Sat → 08:00 AEST Sun (DST ends)');

// Switch on; the trigger queues an intro for mobiles only and never breaks inserts.
await db.exec(`UPDATE lead_auto_text_settings SET enabled=true WHERE business='hair'`);
await db.exec(`INSERT INTO meta_leads(id,first_name,phone) VALUES('${id(11)}','Alex','0412 000 011'),('${id(12)}','Lan','02 9000 0012'),('${id(13)}','NoPhone',NULL)`);
const queued = (await db.query('SELECT lead_id FROM lead_auto_texts')).rows.map(r => r.lead_id);
assert.deepEqual(queued, [id(11)], 'only the mobile lead is queued');

// Claim is atomic and one-per-lead; a second claim finds nothing.
await db.exec(`UPDATE lead_auto_texts SET due_at=now()-interval '1 second'`);
await db.exec(`INSERT INTO lead_auto_texts(business,lead_id,phone,kind,due_at) VALUES('hair','${id(11)}','61412000011','nudge',now()-interval '1 second')`);
const claimed = (await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows;
assert.equal(claimed.length, 1, 'one row per lead per claim');
assert.equal(claimed[0].kind, 'intro');
assert.equal((await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows.length, 0, 'sibling waits while one is sending');
const { id: textId, claim_token: token } = claimed[0];

// Context carries everything the send-time rules need.
await db.exec(`INSERT INTO rep_sessions(rep_id,last_seen_at) VALUES('${id(1)}',now())`);
const ctx = (await one('SELECT lead_auto_text_context($1,$2) c', [textId, token])).c;
assert.equal(ctx.lead.first_name, 'Alex');
assert.equal(ctx.do_not_contact, false);
assert.equal(ctx.rep_free, true, 'rep in a fresh session with no live call is free');
assert.equal((await one('SELECT lead_auto_text_context($1,$2) c', [textId, id(999)])).c, null, 'wrong token sees nothing');

// Number reservation: SMS-capable pool numbers only, route written for the call.
const r1 = (await one('SELECT reserve_lead_text_number($1,$2,false) r', [textId, token])).r;
assert.ok(['+61485000001', '+61485000002'].includes(r1.number), 'mobile, active, owned number');
assert.equal((await one(`SELECT caller_id FROM voice_destination_routes WHERE phone='61412000011'`)).caller_id, r1.number, 'route written for the call');
// Sticky: reserving again keeps the same number.
assert.equal((await one('SELECT reserve_lead_text_number($1,$2,true) r', [textId, token])).r.number, r1.number, 'sticky route reused');

// Finish → Inbox message, marked automatic.
assert.equal((await one(`SELECT finish_lead_auto_text($1,$2,'sent',p_sid=>'SM1',p_body=>'Hi Alex') ok`, [textId, token])).ok, true);
const msg = await one(`SELECT * FROM sms_messages WHERE twilio_message_sid='SM1'`);
assert.equal(msg.auto_text_kind, 'intro'); assert.equal(msg.from_number, r1.number); assert.equal(msg.to_number, '+61412000011');
assert.equal((await one(`SELECT finish_lead_auto_text($1,$2,'sent',p_sid=>'SM1',p_body=>'x') ok`, [textId, token])).ok, false, 'finish only once');

// A load spread: the next new lead gets the other mobile number.
await db.exec(`INSERT INTO meta_leads(id,first_name,phone) VALUES('${id(14)}','Bo','0412 000 014')`);
await db.exec(`UPDATE lead_auto_texts SET due_at=now()-interval '1 second' WHERE lead_id='${id(14)}'`);
const c2 = (await db.query('SELECT * FROM claim_lead_auto_texts(10)')).rows.find(r => r.lead_id === id(14));
const r2 = (await one('SELECT reserve_lead_text_number($1,$2,false) r', [c2.id, c2.claim_token])).r;
assert.notEqual(r2.number, r1.number, 'texted intros count toward load');
await db.query(`SELECT finish_lead_auto_text($1,$2,'pending',now()+interval '1 hour','outside_hours')`, [c2.id, c2.claim_token]);
assert.equal((await one(`SELECT status,claim_token FROM lead_auto_texts WHERE id=$1`, [c2.id])).status, 'pending', 'defer releases the claim');

// Replies: a reply to the auto text marks "call now"; rep free → no ack.
await db.exec(`INSERT INTO sms_messages(direction,body,twilio_message_sid,from_number,to_number) VALUES('inbound','Yes please','SMIN1','+61412000011','${r1.number}')`);
let rep = (await one(`SELECT record_lead_auto_text_reply('SMIN1','+61412000011',$1,'Yes please',false) r`, [r1.number])).r;
assert.equal(rep.matched, true); assert.equal(rep.ack_queued, false);
assert.ok((await one(`SELECT auto_text_replied_at FROM meta_leads WHERE id='${id(11)}'`)).auto_text_replied_at, 'lead marked replied');
assert.equal((await one(`SELECT record_lead_auto_text_reply('SMIN1','+61412000011',$1,'Yes please',false) r`, [r1.number])).r.duplicate, true, 'retries are idempotent');
// A text to a different number is not a reply to the auto text.
assert.equal((await one(`SELECT record_lead_auto_text_reply('SMIN2','+61412000011','+61485000099','hi',false) r`)).r.matched, false);
// No free rep → one ack queued from the same number.
await db.exec(`UPDATE rep_sessions SET last_seen_at=now()-interval '10 minutes'`);
rep = (await one(`SELECT record_lead_auto_text_reply('SMIN3','+61412000011',$1,'When?',false) r`, [r1.number])).r;
assert.equal(rep.ack_queued, true);
assert.equal((await one(`SELECT from_number FROM lead_auto_texts WHERE kind='reply_ack'`)).from_number, r1.number);
rep = (await one(`SELECT record_lead_auto_text_reply('SMIN4','+61412000011',$1,'Hello?',false) r`, [r1.number])).r;
assert.equal(rep.ack_queued, false, 'only one ack per lead');
// A live call makes the rep busy.
await db.exec(`UPDATE rep_sessions SET last_seen_at=now(); INSERT INTO call_records(rep_id,status,called_at) VALUES('${id(1)}','in-progress',now())`);
assert.equal((await one('SELECT lead_auto_text_rep_free() f')).f, false, 'rep on a call is not free');

// Opt-out: stored forever, pending texts for that phone cancelled.
rep = (await one(`SELECT record_lead_auto_text_reply('SMIN5','+61412000011',$1,'NO',true) r`, [r1.number])).r;
assert.equal(rep.opted_out, true);
assert.equal((await one(`SELECT count(*)::int n FROM lead_auto_text_opt_outs WHERE phone='61412000011'`)).n, 1);
assert.equal((await one(`SELECT count(*)::int n FROM lead_auto_texts WHERE phone='61412000011' AND status='pending'`)).n, 0);
assert.equal((await one(`SELECT status FROM meta_leads WHERE id='${id(11)}'`)).status, 'new', 'call status untouched');

// Do-not-call rule matches claim_outbound_call.
await db.exec(`INSERT INTO lead_blacklist(phone) VALUES('0412000014')`);
assert.equal((await one(`SELECT lead_auto_text_do_not_contact('61412000014',NULL) d`)).d, true);

// Nudge candidates: dialled at least N times recently, no nudge yet.
await db.exec(`INSERT INTO meta_leads(id,first_name,phone,status) VALUES('${id(20)}','Nia','0412 000 020','no_answer');
  INSERT INTO call_records(lead_id,phone,status,duration,called_at) SELECT '${id(20)}','+61412000020','no-answer',0,now()-make_interval(hours=>g) FROM generate_series(1,4) g;`);
const cands = (await one(`SELECT lead_auto_text_nudge_candidates('hair',50) c`)).c;
assert.deepEqual(cands.map(c => c.lead_id), [id(20)]);
assert.equal(cands[0].calls.length, 4);

// Stale 'sending' rows are failed, never retried.
await db.exec(`UPDATE lead_auto_texts SET status='sending',claimed_at=now()-interval '11 minutes',due_at=now()-interval '1 hour' WHERE lead_id='${id(14)}'`);
await db.query('SELECT * FROM claim_lead_auto_texts(10)');
assert.equal((await one(`SELECT status FROM lead_auto_texts WHERE lead_id='${id(14)}'`)).status, 'failed');

// RLS: settings readable and writable only by admins.
await db.exec(`GRANT USAGE ON SCHEMA auth TO authenticated; SET ROLE authenticated`);
assert.equal((await db.query('SELECT * FROM lead_auto_text_settings')).rows.length, 0, 'non-admin sees nothing');
await db.exec(`SELECT set_config('test.admin','yes',false)`);
assert.equal((await db.query('SELECT * FROM lead_auto_text_settings')).rows.length, 1, 'admin sees settings');
await db.exec(`UPDATE lead_auto_text_settings SET nudge_after_missed=5 WHERE business='hair'`);
await db.exec('RESET ROLE');
assert.equal((await one(`SELECT nudge_after_missed n FROM lead_auto_text_settings`)).n, 5);
console.log('lead auto texts: all database checks passed');
