import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
try {
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create table legal_firm_applications(id uuid primary key,lead_id text,phone text,stage text default 'new',crm_meeting_state text,created_at timestamptz default now(),crm_meeting_at timestamptz,calendly_start_at timestamptz);
 create table legal_firm_meetings(application_id uuid,status text,starts_at timestamptz);
 create table legal_firm_application_messages(application_id uuid,direction text);
 create table legal_firm_application_calls(application_id uuid,direction text,status text);`);
  await db.exec(
    await readFile(
      new URL("../drizzle/migrations/0046_firm_whatsapp.sql", import.meta.url),
      "utf8",
    ),
  );
  const id = randomUUID(),
    lead = "6279301",
    phone = "+61400000001";
  await q(
    "insert into legal_firm_applications(id,lead_id,phone) values($1,$2,$3)",
    [id, lead, phone],
  );
  const enroll = async (offset) =>
    (
      await q(
        "select legal_enrol_firm_wa($1,$2,$3,now()-$4::interval,'NSW') as outcome",
        [id, lead, phone, offset],
      )
    )[0].outcome;
  assert.equal(await enroll("30 minutes"), "outside_window");
  assert.equal(await enroll("0 secs"), "enrolled");
  await enroll("0 secs");
  assert.equal((await q("select * from legal_firm_wa_jobs")).length, 1);
  const job = (await q("select id from legal_firm_wa_jobs"))[0].id;
  const claim = async (variant, j = job) =>
    (await q("select legal_claim_firm_wa($1,$2) as sid", [j, variant]))[0].sid;
  await q(
    "update legal_firm_wa_templates set status='approved',sid='template'",
  );
  assert.equal(await claim("after_hours"), null);
  await q("update legal_firm_wa_jobs set due_at=now()");
  assert.equal(await claim("booked_full"), null);
  assert.equal(await claim("after_hours"), "template");
  assert.equal(await claim("after_hours"), null);
  await q(
    "update legal_firm_applications set calendly_start_at=now()+interval '1 day' where id=$1",
    [id],
  );
  await q(
    "insert into legal_firm_meetings values($1,'scheduled',now()+interval '1 day')",
    [id],
  );
  const booked = await q(
    "select id from legal_firm_wa_jobs where phase='booking'",
  );
  assert.equal(booked.length, 1);
  await q("insert into legal_firm_application_messages values($1,'inbound')", [
    id,
  ]);
  assert.equal(await claim("booked_short", booked[0].id), null);
  await q("select legal_control_firm_wa('stop',$1)", [id]);
  assert.equal(
    (await q("select status from legal_firm_wa_jobs where phase='booking'"))[0]
      .status,
    "stopped",
  );
  await q("select legal_control_firm_wa('pause')");
  assert.equal(await enroll("0 sec"), "outside_window");
  await q("select legal_control_firm_wa('resume')");
  assert.equal(await enroll("5 minutes"), "outside_window");
  assert.equal(
    (await q("select status from legal_firm_wa_jobs where id=$1", [job]))[0]
      .status,
    "sending",
  );
  console.log(
    "PASS · Future enrollment, duplicate webhooks, timing, variant, duplicate claims, booking, replies, stop, pause and resume.",
  );
} finally {
  await db.close();
}
