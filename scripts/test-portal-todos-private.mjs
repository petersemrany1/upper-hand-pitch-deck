// PGlite suite for 20261130090000_portal_todos_private.sql: each person sees
// only their own To Do tasks and lists. Run:
// PGLITE_MODULE=/path/to/pglite/dist/index.js node scripts/test-portal-todos-private.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const mig = f => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8');
const PETER = '00000000-0000-4000-8000-000000000001', NINA = '00000000-0000-4000-8000-000000000002', BEC = '00000000-0000-4000-8000-000000000003';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION is_admin_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid()='${PETER}' $$;
CREATE FUNCTION has_sales_role(text[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
INSERT INTO auth.users VALUES('${PETER}','peter@example.com'),('${NINA}','nina@example.com'),('${BEC}','bec@example.com');
`);
await db.exec(mig('20261127120000_portal_todos.sql'));
await db.exec(mig('20261128150000_portal_todo_lists.sql'));
// A row from before (shared era) with only an email is given to its creator.
await db.exec(`INSERT INTO portal_todos(title,created_by,created_by_email) VALUES('old one',NULL,'NINA@example.com'),('orphan',NULL,NULL)`);
await db.exec(mig('20261130090000_portal_todos_private.sql'));
assert.equal((await db.query(`SELECT created_by FROM portal_todos WHERE title='old one'`)).rows[0].created_by, NINA, 'old task kept by its creator');
assert.equal((await db.query(`SELECT count(*)::int n FROM portal_todos WHERE title='orphan'`)).rows[0].n, 0);

const as = async (uid, sql, params) => {
  await db.exec(`RESET ROLE; SELECT set_config('test.uid','${uid}',false); SET ROLE authenticated;`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
};
const fails = async (uid, sql) => { await assert.rejects(as(uid, sql)); };

await as(PETER, `INSERT INTO portal_todo_lists(name) VALUES('Peter list')`);
const peterList = (await db.query(`SELECT id FROM portal_todo_lists WHERE name='Peter list'`)).rows[0].id;
await as(PETER, `INSERT INTO portal_todos(title,business,list_id) VALUES('Peter hair task','hair',$1)`, [peterList]);
await as(NINA, `INSERT INTO portal_todos(title,business) VALUES('Nina legal task','legal')`);
await as(BEC, `INSERT INTO portal_todo_lists(name) VALUES('Bec list')`);

const titles = async uid => (await as(uid, `SELECT title FROM portal_todos ORDER BY title`)).rows.map(r => r.title);
assert.deepEqual(await titles(PETER), ['Peter hair task'], 'Peter (admin) sees only his');
assert.deepEqual(await titles(NINA), ['Nina legal task', 'old one'], 'Nina sees only hers');
assert.deepEqual(await titles(BEC), [], 'Bec sees none of theirs');
assert.deepEqual((await as(NINA, `SELECT name FROM portal_todo_lists`)).rows, [], 'lists are private too');
assert.deepEqual((await as(BEC, `SELECT name FROM portal_todo_lists`)).rows.map(r => r.name), ['Bec list']);

// Nobody can change, delete, take over or inject into someone else's tasks.
assert.equal((await as(NINA, `UPDATE portal_todos SET title='hacked' WHERE title='Peter hair task'`)).affectedRows, 0);
assert.equal((await as(NINA, `DELETE FROM portal_todos WHERE title='Peter hair task'`)).affectedRows, 0);
await fails(NINA, `INSERT INTO portal_todos(title,created_by) VALUES('for peter','${PETER}')`);
await fails(NINA, `UPDATE portal_todos SET created_by='${PETER}' WHERE title='Nina legal task'`);
await fails(NINA, `INSERT INTO portal_todos(title,list_id) VALUES('into peter list','${peterList}')`);
assert.equal((await as(NINA, `UPDATE portal_todo_lists SET created_by='${NINA}'`)).affectedRows, 0, "can't take over a list");
assert.equal((await db.query(`SELECT title FROM portal_todos WHERE created_by='${PETER}'`)).rows[0].title, 'Peter hair task');
// Signed-out visitors get nothing.
await db.exec(`SELECT set_config('test.uid','',false); SET ROLE anon`);
await assert.rejects(db.query('SELECT * FROM portal_todos'));
await db.exec('RESET ROLE');
console.log('portal to-dos: private per person, all checks passed');
