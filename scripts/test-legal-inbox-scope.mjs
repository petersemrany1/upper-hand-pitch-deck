// PGlite suite for 20261130120000_legal_inbox_own_clients.sql: the Legal Inbox
// shows each rep only the clients they're assigned, booked or called; admins
// see everything. Run:
// PGLITE_MODULE=/path/to/pglite/dist/index.js node scripts/test-legal-inbox-scope.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const PETER = '00000000-0000-4000-8000-000000000001', NINA = '00000000-0000-4000-8000-000000000002', BEC = '00000000-0000-4000-8000-000000000003', LEGAL_ADMIN = '00000000-0000-4000-8000-000000000004', NOBODY = '00000000-0000-4000-8000-000000000009';
const L = n => `10000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; GRANT USAGE ON SCHEMA public TO authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE TABLE sales_reps(id uuid PRIMARY KEY, role text);
CREATE FUNCTION is_admin_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM sales_reps WHERE id=auth.uid() AND role='admin') $$;
CREATE TABLE legal_sales_reps(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, role text, is_active boolean DEFAULT true);
CREATE FUNCTION legal_is_admin_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM legal_sales_reps WHERE user_id=auth.uid() AND role='admin' AND is_active) $$;
CREATE FUNCTION legal_current_sales_rep_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT id FROM legal_sales_reps WHERE user_id=auth.uid() AND is_active LIMIT 1 $$;
CREATE TABLE legal_client_leads(id uuid PRIMARY KEY, rep_id uuid);
CREATE TABLE legal_call_records(id serial, lead_id uuid, rep_id uuid);
CREATE TABLE legal_firm_appointments(id serial, lead_id uuid, booking_rep_id uuid);
INSERT INTO sales_reps VALUES('${PETER}','admin'),('${NINA}','rep'),('${BEC}','rep');
INSERT INTO legal_sales_reps(id,user_id,role) VALUES('${PETER}','${PETER}','rep'),('${NINA}','${NINA}','rep'),('${BEC}','${BEC}','rep'),('${LEGAL_ADMIN}','${LEGAL_ADMIN}','admin');
-- 1 assigned to Nina, 2 called by Nina, 3 booked by Nina, 4 Bec's only, 5 nobody's
INSERT INTO legal_client_leads VALUES('${L(1)}','${NINA}'),('${L(2)}',NULL),('${L(3)}','${BEC}'),('${L(4)}','${BEC}'),('${L(5)}',NULL);
INSERT INTO legal_call_records(lead_id,rep_id) VALUES('${L(2)}','${NINA}'),('${L(4)}','${BEC}'),(NULL,'${NINA}');
INSERT INTO legal_firm_appointments(lead_id,booking_rep_id) VALUES('${L(3)}','${NINA}');
`);
await db.exec(readFileSync(new URL('../supabase/migrations/20261130120000_legal_inbox_own_clients.sql', import.meta.url), 'utf8'));
const scope = async uid => {
  await db.exec(`RESET ROLE; SELECT set_config('test.uid','${uid}',false); SET ROLE authenticated;`);
  try { const s = (await db.query('SELECT legal_inbox_scope() s')).rows[0].s; return { all: s.all, ids: [...s.lead_ids].sort() }; }
  finally { await db.exec('RESET ROLE'); }
};
assert.deepEqual(await scope(PETER), { all: true, ids: [] }, 'Peter (admin) sees everything');
assert.deepEqual(await scope(LEGAL_ADMIN), { all: true, ids: [] }, 'a Legal admin sees everything');
assert.deepEqual(await scope(NINA), { all: false, ids: [L(1), L(2), L(3)] }, 'Nina: assigned, called, booked');
assert.deepEqual(await scope(BEC), { all: false, ids: [L(3), L(4)] }, 'Bec: only hers');
assert.deepEqual(await scope(NOBODY), { all: false, ids: [] }, 'no rep profile sees nothing');
await db.exec(`GRANT USAGE ON SCHEMA public TO anon; SET ROLE anon`);
await assert.rejects(db.query('SELECT legal_inbox_scope()'), 'signed-out visitors cannot call it');
await db.exec('RESET ROLE');
console.log('legal inbox scope: all checks passed');
