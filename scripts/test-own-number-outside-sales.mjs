import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sid = n => 'CA'+String(n).padStart(32,'0');
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public TO authenticated,service_role;
CREATE FUNCTION is_admin_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
CREATE FUNCTION has_sales_role(text[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
CREATE TABLE sales_reps(id uuid PRIMARY KEY,name text,role text,is_active boolean);
CREATE TABLE phone_numbers(number text PRIMARY KEY,status text,call_count integer DEFAULT 0,last_used_at timestamptz);
CREATE TABLE clinics(id uuid PRIMARY KEY,phone text);
CREATE TABLE meta_leads(id uuid PRIMARY KEY,phone text,email text,status text,updated_at timestamptz DEFAULT now());
CREATE TABLE lead_blacklist(id uuid DEFAULT gen_random_uuid(),phone text,email text);
CREATE TABLE call_records(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),twilio_call_sid text UNIQUE,phone text,from_number text,
rep_id uuid,lead_id uuid,clinic_id uuid,direction text DEFAULT 'outbound',status text DEFAULT 'initiated',called_at timestamptz DEFAULT now(),
duration integer,duration_seconds integer,recording_sid text,recording_url text,analysis_stage text,call_analysis jsonb);
CREATE TABLE error_logs(id uuid DEFAULT gen_random_uuid(),function_name text,error_message text,context jsonb,resolved boolean DEFAULT false);
INSERT INTO sales_reps VALUES('${id(1)}','Rep One','rep',true),('${id(2)}','Administrator','admin',true),('${id(3)}','Former Rep','rep',false);
INSERT INTO phone_numbers(number,status) VALUES('+61485000001','active'),('+61485000002','active'),('+61485000003','retired');
INSERT INTO meta_leads(id,phone,status) VALUES('${id(10)}','0412 000 001','new');
`);
const normalizer=readFileSync(new URL('../supabase/migrations/20261010050000_customer_journey_history.sql',import.meta.url),'utf8').split('-- Invoker rights')[0];
await db.exec(normalizer);
const sql=readFileSync(new URL('../supabase/migrations/20261119090000_voice_reputation_safeguards.sql',import.meta.url),'utf8').split('-- Deployment scheduling:')[0];
await db.exec(sql); await db.exec(sql);
const callbacks=readFileSync(new URL("../supabase/migrations/20261120040000_rep_callback_routing.sql",import.meta.url),"utf8");
await db.exec(callbacks); await db.exec(callbacks);

await db.exec(`
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
ALTER TABLE sales_reps ADD COLUMN email text;
UPDATE sales_reps SET email='user'||right(id::text,1)||'@example.test';
INSERT INTO auth.users SELECT id,email FROM sales_reps;
CREATE FUNCTION normalize_phone(text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT regexp_replace(coalesce($1,''),'[^0-9]','','g') $$;
ALTER TABLE clinics ADD COLUMN clinic_name text;
CREATE TABLE sms_threads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text UNIQUE, phone_normalized text GENERATED ALWAYS AS(normalize_phone(phone)) STORED,
 display_name text,clinic_id uuid REFERENCES clinics,created_at timestamptz DEFAULT now(),unread_count integer DEFAULT 0);
CREATE TABLE sms_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),thread_id uuid NOT NULL REFERENCES sms_threads,direction text,body text,from_number text,to_number text,created_at timestamptz DEFAULT now());
ALTER TABLE sms_threads ENABLE ROW LEVEL SECURITY; ALTER TABLE sms_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY test_threads ON sms_threads FOR ALL TO authenticated USING(true) WITH CHECK(true);
CREATE POLICY test_messages ON sms_messages FOR ALL TO authenticated USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON sms_threads,sms_messages TO authenticated;
GRANT SELECT ON sales_reps,clinics TO authenticated;
INSERT INTO sms_threads(id,phone) VALUES('${id(101)}','0412 000 001');
INSERT INTO sms_messages(thread_id,direction,body,from_number,to_number,created_at) VALUES('${id(101)}','outbound','Keep this history','+61485000001','+61412000001',now()-interval '2 days');
INSERT INTO call_records(phone,rep_id,direction,status,called_at) VALUES('+61412000001','${id(1)}','outbound','completed',now()-interval '2 days');
`);
await db.exec(readFileSync(new URL('../supabase/migrations/20260510101625_2d4ebde9-5d8d-4be3-be46-0cadec8934af.sql',import.meta.url),'utf8'));
await db.exec('GRANT SELECT,INSERT,UPDATE ON notification_acknowledgements TO authenticated');
await db.exec(readFileSync(new URL('../supabase/migrations/20261127002548_personal_phone_lines.sql',import.meta.url),'utf8'));
await db.exec(`CREATE TABLE lead_auto_texts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business text,phone text,status text,from_number text);`);
const own=readFileSync(new URL('../supabase/migrations/20261202120000_own_number_outside_sales_call.sql',import.meta.url),'utf8');
await db.exec(own);
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
const claim=async(n,phone,rep,sales)=>(await rows(
  sales===undefined
    ? 'SELECT claim_outbound_call(p_call_sid=>$1,p_phone=>$2,p_rep_id=>$3) r'
    : 'SELECT claim_outbound_call(p_call_sid=>$1,p_phone=>$2,p_rep_id=>$3,p_clinic_id=>NULL,p_sales_call=>$4) r',
  sales===undefined?[sid(n),phone,id(rep)]:[sid(n),phone,id(rep),sales]))[0].r;
const personal='+61485000999';
await rows('INSERT INTO personal_phone_lines(user_id,rep_id,number,twilio_sid) VALUES($1,$1,$2,$3)',[id(1),personal,'PN'+'a'.repeat(32)]);
const pool=['+61485000001','+61485000002'];

assert.equal((await claim(1,'0298765432',1,false)).caller_id,personal,'clinic CRM call uses own number');
assert.equal((await claim(2,'0298765432',1,false)).caller_id,personal,'second call to the same firm: same number');
assert.equal((await claim(3,'0398765432',1,false)).caller_id,personal,'different firm: still own number');
assert.equal((await claim(4,'0298765432',1)).caller_id,personal,'old 5-arg caller (edge fn before deploy) gets own number');
const sales=await claim(5,'0412000001',1,true);
assert.ok(pool.includes(sales.caller_id),'Sales Call rotates through the pool even for a rep with own number: '+sales.caller_id);
const other=await claim(6,'0298765432',2,false);
assert.ok(pool.includes(other.caller_id),'rep without own number keeps the pool (not blocked)');
await rows("INSERT INTO voice_destination_routes(phone,caller_id) VALUES('61412000777','+61485000002') ON CONFLICT(phone) DO UPDATE SET caller_id=excluded.caller_id");
await rows("INSERT INTO lead_auto_texts(business,phone,status,from_number) VALUES('hair','61412000777','sent','+61485000002')");
assert.equal((await claim(7,'0412000777',1,true)).caller_id,'+61485000002','Sales Call keeps the number the lead was texted from');
assert.equal((await claim(8,'0412000777',1,false)).caller_id,personal,'outside Sales Call the texted lead hears the rep own number');
await rows('UPDATE personal_phone_lines SET enabled=false');
assert.equal((await claim(9,'0298765432',1,false)).reason,'personal_line_unavailable','disabled own number never silently swaps');
assert.ok(pool.includes((await claim(10,'0412000001',1,true)).caller_id),'Sales Call unaffected by own number being off');
console.log('own-number-outside-sales: all checks passed');
