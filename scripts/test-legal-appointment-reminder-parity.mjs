// Run against an isolated PostgreSQL instance. No SMS or email provider is used.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
const sqlFile = (name) =>
  readFileSync(
    new URL("../supabase/migrations/" + name, import.meta.url),
    "utf8",
  );
const legacy = ["01", "02", "04", "05"]
  .map((part) =>
    sqlFile("202611271600" + part + "_legal_schema_part" + part + ".sql"),
  )
  .join("\n");
const scalar = async (sql, args = []) =>
  Object.values((await db.query(sql, args)).rows[0])[0];
await db.exec(
  "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;",
);
for (const table of [
  "appointment_attendance",
  "appointment_attendance_events",
  "appointment_reminder_jobs",
  "appointment_sms_receipts",
  "appointment_sms_opt_outs",
  "firm_reminder_settings",
  "sms_messages",
  "firm_appointments",
]) {
  const start = legacy.indexOf("CREATE TABLE public.legal_" + table + " (");
  assert.ok(start >= 0, table);
  await db.exec(legacy.slice(start, legacy.indexOf("\n);", start) + 3));
}
await db.exec(`
CREATE TABLE legal_client_leads(id uuid,phone text);
ALTER TABLE legal_appointment_attendance ADD PRIMARY KEY (appointment_id);
ALTER TABLE legal_appointment_reminder_jobs ADD UNIQUE(appointment_id,booking_version,kind);
ALTER TABLE legal_appointment_sms_receipts ADD PRIMARY KEY (sid);
ALTER TABLE legal_appointment_sms_opt_outs ADD PRIMARY KEY (phone);
ALTER TABLE legal_firm_reminder_settings ADD PRIMARY KEY (firm_id);
`);
const baseline = legacy.match(
  /CREATE OR REPLACE FUNCTION public\.legal_track_appointment_reminder_version\(\)[\s\S]*?END \$function\$;/,
)[0];
await db.exec(
  baseline +
    ` CREATE TRIGGER changed AFTER INSERT OR UPDATE ON legal_firm_appointments FOR EACH ROW EXECUTE FUNCTION legal_track_appointment_reminder_version();`,
);
for (const name of [
  "legal_record_appointment_reply",
  "legal_record_appointment_call",
]) {
  const start = legacy.indexOf(
    "CREATE OR REPLACE FUNCTION public." + name + "(",
  );
  await db.exec(
    legacy.slice(
      start,
      legacy.indexOf("END $function$;", start) + "END $function$;".length,
    ),
  );
}
// Apply the upgrade on top of the original Legal reply and phone handling functions.
await db.exec(sqlFile("20261130103041_legal_appointment_reminder_parity.sql"));
const appt = await scalar(
  "insert into legal_firm_appointments(firm_id,appointment_date,appointment_time,client_phone) values(gen_random_uuid(),current_date+4,'11:00','+61400000000') returning id",
);
await db.query(
  "insert into legal_firm_reminder_settings(firm_id) select firm_id from legal_firm_appointments where id=$1",
  [appt],
);
assert.equal(
  await scalar("select mode from legal_firm_reminder_settings"),
  "confirmation",
);
const version = await scalar(
  "select booking_version from legal_appointment_attendance",
);
await db.exec(
  "update legal_appointment_attendance set booking_changed_at=now()-interval '1 day'",
);
async function seed(kind, state) {
  return scalar(
    `insert into legal_appointment_reminder_jobs(appointment_id,booking_version,kind,due_at,state,claimed_at,sent_at,from_phone,to_phone)
    values($1,$2,$3,now()-interval '1 hour',$4,case when $4='sent' then now()-interval '4 hours' end,case when $4='sent' then now()-interval '4 hours' end,'+61411111111','+61400000000') returning id`,
    [appt, version, kind, state],
  );
}
const inbound = (sid, body, to = "+61411111111") =>
  scalar(
    "select legal_store_reminder_inbound($1,null,null,'+61400000000','+61400000000',$3,$2,'')",
    [sid, body, to],
  );
const claim = (id) =>
  scalar(
    "select legal_claim_appointment_reminder($1,'+61411111111','+61400000000',null)",
    [id],
  );
await seed("request", "sent");
const follow = await seed("followup", "pending");
for (const kind of ["3d", "1d", "call"]) await seed(kind, "pending");
assert.equal(
  (
    await db.query(
      "insert into legal_appointment_reminder_jobs(appointment_id,booking_version,kind,due_at) values($1,$2,'ack',now()) returning id",
      [appt, version],
    )
  ).rows.length,
  0,
);
assert.equal(await inbound("wrong-line", "YES", "+61422222222"), false);
assert.equal(await inbound("match", "  Yes! "), true);
assert.equal(await inbound("match", "  Yes! "), true);
assert.equal(
  await scalar("select status from legal_appointment_attendance"),
  "confirmed",
);
assert.equal(
  await scalar(
    "select count(*)::int from legal_sms_messages where twilio_sid='match'",
  ),
  1,
);
assert.equal(
  await scalar(
    "select count(*)::int from legal_appointment_attendance_events where kind='reply'",
  ),
  1,
);
assert.equal(
  await scalar(
    "select count(*)::int from legal_appointment_reminder_jobs where state='pending'",
  ),
  0,
);
// Even an older worker recreating a pending delivery cannot claim it after a YES or phone confirmation.
await db.exec(
  "update legal_appointment_reminder_jobs set state='pending' where kind<>'request'",
);
for (const { id } of (
  await db.query(
    "select id from legal_appointment_reminder_jobs where state='pending'",
  )
).rows)
  assert.equal(await claim(id), false);
await db.query("select legal_record_appointment_call($1,$2,'confirmed',null)", [
  appt,
  version,
]);
assert.equal(
  await scalar(
    "select count(*)::int from legal_appointment_reminder_jobs where state='pending'",
  ),
  0,
);
await db.query(
  "update legal_firm_appointments set appointment_time='13:00' where id=$1",
  [appt],
);
assert.notEqual(
  await scalar("select booking_version from legal_appointment_attendance"),
  version,
);
assert.equal(await inbound("old-thread", "YES"), false);
assert.equal(
  await scalar("select status from legal_appointment_attendance"),
  "unrequested",
);
assert.equal(await claim(follow), false);
await db.exec(
  "update legal_appointment_reminder_jobs set booking_version=(select booking_version from legal_appointment_attendance) where kind='request'",
);
assert.equal(await inbound("change", "CHANGE"), true);
assert.equal(
  await scalar("select status from legal_appointment_attendance"),
  "review",
);
assert.equal(
  await scalar("select status from legal_firm_appointments"),
  "booked",
);
assert.equal(await inbound("stop", "STOP"), true);
assert.equal(
  await scalar("select count(*)::int from legal_appointment_sms_opt_outs"),
  1,
);
await db.exec("update legal_firm_appointments set status='cancelled'");
assert.equal(await claim(follow), false);
const { testSupportContacts } = await import("./legal-support-contact-fixture.mjs");
await testSupportContacts(db, sqlFile, scalar);
await db.close();
console.log(
  "Passed: YES, repeated webhooks, wrong line, phone confirmation, all delivery guards, reschedule, change request, cancellation, STOP and new firm defaults.",
);
