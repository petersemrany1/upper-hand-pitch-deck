// PGLITE_MODULE may point to an existing installation of @electric-sql/pglite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
const run = (q) => db.exec(q);
const count = async (table) =>
  Number((await db.query("select count(*) as n from " + table)).rows[0].n);
const user = "10000000-0000-4000-8000-000000000001",
  other = "10000000-0000-4000-8000-000000000002";
const rep = "20000000-0000-4000-8000-000000000001",
  session = "30000000-0000-4000-8000-000000000001";
const sid = (n) => "CA" + String(n).padStart(32, "0");
await run(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE SCHEMA net;
  CREATE TABLE auth.users(id uuid,email text); CREATE TABLE auth.sessions(id uuid,user_id uuid,not_after timestamptz);
  CREATE TABLE sales_reps(id uuid,email text,is_active bool);
  CREATE TABLE legal_sales_reps(user_id uuid,role text,is_active bool,can_manage_firm_pipeline bool,portal_pages text[]);
  CREATE TABLE legal_firm_callback_settings(owner_id uuid, enabled bool, available bool, session_id uuid, session_expires_at timestamptz);
  CREATE TABLE legal_firm_application_calls(application_id uuid,twilio_call_sid text,direction text);
  CREATE TABLE call_records(twilio_call_sid text,direction text,clinic_id uuid);
  CREATE TABLE requests(body jsonb);
  CREATE FUNCTION net.http_post(url text,body jsonb,timeout_milliseconds int) RETURNS void LANGUAGE sql AS
    $$ INSERT INTO requests VALUES(body) $$;
  CREATE FUNCTION resolve_inbound_voice(p_phone text,p_call_sid text,p_to text) RETURNS jsonb LANGUAGE sql AS
    $$ SELECT '{"rep_ids":["${rep}"]}'::jsonb $$;`);
const migration = readFileSync(
  new URL("../drizzle/migrations/0027_crm_call_push.sql", import.meta.url),
  "utf8",
);
// The in-memory engine uses the HTTP recorder above in place of the network extension.
// A later deployment may replay the exact change already applied in the live SQL editor.
await run(migration.replace("CREATE EXTENSION IF NOT EXISTS pg_net;", ""));
await run(migration.replace("CREATE EXTENSION IF NOT EXISTS pg_net;", ""));
await run(`INSERT INTO auth.users VALUES ('${user}','a@example.test'),('${other}','b@example.test');
  INSERT INTO auth.sessions VALUES ('${session}','${user}',null),('${other}','${other}',null);
  INSERT INTO sales_reps VALUES ('${rep}','a@example.test',true);
  INSERT INTO crm_call_push_devices VALUES ('first','${user}','${session}','a','b'),('other','${other}','${other}','a','b');
  INSERT INTO call_records VALUES ('${sid(1)}','inbound','${rep}'),('${sid(2)}','inbound',null);`);
for (const n of [1, 1, 2]) {
  const routing = await db.query(
    "select resolve_inbound_voice('x',$1,'y') targets",
    [sid(n)],
  );
  assert.deepEqual(routing.rows[0].targets.rep_ids, [rep]);
}
assert.equal(await count("requests"), 1);
assert.deepEqual(
  (await db.query("select user_id,business from crm_call_push_jobs")).rows,
  [{ user_id: user, business: "hair" }],
);
await run(`INSERT INTO legal_sales_reps VALUES ('${user}','admin',true,false,'{}'), ('${other}','admin',true,false,'{}');
  INSERT INTO legal_firm_callback_settings VALUES ('${user}',true,false,null,null),('${other}',false,false,null,null);`);
const firm = (n, direction = "inbound") =>
  run(
    `INSERT INTO legal_firm_application_calls VALUES ('${rep}','${sid(n)}','${direction}')`,
  );
await firm(3);
await firm(3);
await firm(4, "outbound");
assert.equal(await count("requests"), 2);
assert.deepEqual(
  (
    await db.query(
      "select user_id from crm_call_push_jobs where business='legal'",
    )
  ).rows,
  [{ user_id: user }],
);
await run(
  `UPDATE legal_firm_callback_settings SET session_id='${session}',session_expires_at=now()+interval '1 min',available=false WHERE owner_id='${user}'`,
);
await firm(5);
assert.equal(await count("requests"), 2);
await run(
  `UPDATE legal_firm_callback_settings SET available=true WHERE owner_id='${user}'`,
);
await firm(6);
assert.equal(await count("requests"), 3);
await run(`DELETE FROM auth.sessions WHERE user_id='${user}'`);
await firm(7);
assert.equal(await count("requests"), 3);
assert.equal(
  (await db.query("select * from crm_call_push_active_devices($1)", [user]))
    .rows.length,
  0,
);
await run("SET ROLE authenticated");
await assert.rejects(() =>
  db.query("select private_jwk from crm_call_push_keys"),
);
await assert.rejects(() => db.query("select * from crm_call_push_devices"));
await assert.rejects(() =>
  db.query("select queue_crm_call_push('legal','x','{}')"),
);
console.log(
  "Verified clinic and firm recipients, duplicate delivery, busy, offline, signed-out, excluded calls and access controls.",
);
await db.close();
