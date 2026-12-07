import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role; create table legal_firm_applications(id uuid primary key); create table legal_firm_outreach_templates(variant text,check_at timestamptz)",
  );
  const migration = await readFile(
    new URL("../drizzle/migrations/0051_firm_watch_links.sql", import.meta.url),
    "utf8",
  );
  await db.exec(migration);
  await db.exec(migration);
  const {
    rows: [lead],
  } = await db.query(
    "insert into legal_firm_applications values(gen_random_uuid()) returning id",
  );
  const {
    rows: [link],
  } = await db.query(
    "insert into legal_firm_watch_links(application_id,media_path,label) values ($1,'/video','Walkthrough') returning token",
    [lead.id],
  );
  const read = async () =>
    (
      await db.query(
        "select opened_at,played_at,watched_ms from legal_firm_watch_links where token=$1",
        [link.token],
      )
    ).rows[0];
  const send = (playing, ranges) =>
    db.query("select legal_record_firm_playback($1,$2,$3,$4::jsonb)", [
      link.token,
      playing,
      playing ? 60000 : null,
      JSON.stringify(ranges),
    ]);
  assert.equal((await read()).opened_at, null);
  await send(false, []);
  assert.ok((await read()).opened_at);
  assert.equal((await read()).played_at, null);
  await send(true, []);
  assert.ok((await read()).played_at);
  assert.equal((await read()).watched_ms, 0);
  await send(true, [
    [0, 5000],
    [50000, 51000],
  ]);
  await send(true, [[0, 4000]]);
  await send(true, [[3000, 9000]]);
  assert.equal((await read()).watched_ms, 10000);
  const {
    rows: [access],
  } = await db.query(
    "select has_table_privilege('anon','legal_firm_watch_links','SELECT') as public_read,has_function_privilege('authenticated','legal_record_firm_playback(uuid,boolean,integer,jsonb)','EXECUTE') as public_write",
  );
  assert.deepEqual(access, { public_read: false, public_write: false });
  console.log(
    "Verified distinct opens, plays, seeking, replays, retries and staff-only records.",
  );
} finally {
  await db.close();
}
