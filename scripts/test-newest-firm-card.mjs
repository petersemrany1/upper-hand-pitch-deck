// Runs the real migration on a throwaway database. PGLITE_MODULE can point at a PGlite install.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const file = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
const legal = await file("supabase/migrations/20261127160003_legal_schema_part03.sql");
const fn = (name) => {
  const at = legal.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  return legal.slice(at, legal.indexOf("$function$;", at) + 11);
};
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
await db.exec(`create role anon; create role authenticated; create role service_role;
create table legal_firm_applications(id uuid primary key default gen_random_uuid(), phone text, created_at timestamptz);
create table legal_sms_messages(id uuid primary key default gen_random_uuid(), phone text, direction text, body text, delivery_status text, twilio_sid text, created_at timestamptz default now());
create table legal_firm_application_messages(id uuid primary key default gen_random_uuid(), application_id uuid, direction text, phone text, body text, status text, twilio_sid text unique, source_sms_id uuid unique, created_at timestamptz, reviewed_at timestamptz);
create function legal_update_firm_sms_status(p_id uuid,p_sid text,p_status text,p_error text) returns void language sql as $$ update legal_firm_application_messages set status=p_status where twilio_sid=p_sid $$;`);
for (const name of ["legal_firm_phone_key", "legal_match_firm_application", "legal_mirror_firm_sms"]) await db.exec(fn(name));
await db.exec("create trigger mirror after insert or update of delivery_status on legal_sms_messages for each row execute function legal_mirror_firm_sms()");
const add = async (phone, at) => (await one("insert into legal_firm_applications(phone,created_at) values($1,$2) returning id", [phone, at])).id;
const old = await add("0400 000 001", "2026-10-14T03:45:00Z");
const fresh = await add("+61400000001", "2026-12-27T22:30:00Z");
const single = await add("0400000002", "2026-12-01T00:00:00Z");
await add(null, "2026-12-28T00:00:00Z");
const reply = async (phone, sid) => {
  await db.query("insert into legal_sms_messages(phone,direction,body,twilio_sid,delivery_status) values($1,'inbound','Yes',$2,'received')", [phone, sid]);
  return (await one("select application_id from legal_firm_application_messages where twilio_sid=$1", [sid]))?.application_id;
};
assert.equal(await reply("+61400000001", "before"), undefined, "the bug: a shared mobile lost its replies");
await db.exec(await file("drizzle/migrations/0062_newest_firm_card.sql"));
const newest = async (p) => (await one("select legal_newest_firm_application($1) id", [p])).id;
const only = async (p) => (await one("select legal_match_firm_application($1) id", [p])).id;
assert.equal(await newest("+61400000001"), fresh);
assert.notEqual(await newest("+61400000001"), old);
assert.equal(await newest("+61400000002"), single);
assert.equal(await newest("+61499999999"), null);
assert.equal(await newest(""), null, "cards without a number never match");
assert.equal(await only("+61400000001"), null, "WhatsApp automation still sees a shared number");
assert.equal(await reply("+61400000001", "after"), fresh);
assert.equal(await reply("+61400000002", "single"), single);
await db.query("update legal_sms_messages set delivery_status='read' where twilio_sid='after'");
assert.equal((await one("select status from legal_firm_application_messages where twilio_sid='after'")).status, "read");
for (const [role, ok] of [["anon", false], ["authenticated", false], ["service_role", true]])
  assert.equal((await one("select has_function_privilege($1,'legal_newest_firm_application(text)','execute') ok", [role])).ok, ok);
assert.equal(await file("supabase/migrations/20261228030000_newest_firm_card.sql"), await file("drizzle/migrations/0062_newest_firm_card.sql"));
console.log("newest firm card: all checks passed");
await db.close();
