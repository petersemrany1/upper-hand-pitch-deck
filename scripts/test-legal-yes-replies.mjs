// A Legal client's YES must count, including after their booking was moved.
// Isolated PostgreSQL only: no SMS or email provider is used.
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
await db.exec("alter table legal_client_leads add primary key(id); alter table legal_firm_appointments add primary key(id);");
await db.exec(sqlFile("20261130183000_legal_support_contacts.sql"));
const migration = sqlFile("20270101120000_legal_yes_after_reschedule.sql");
const LINE = "+61491570001";
let n = 0;
async function booking(phone) {
  const id = await scalar(
    "insert into legal_firm_appointments(firm_id,appointment_date,appointment_time,client_phone) values(gen_random_uuid(),current_date+4,'11:00',$1) returning id",
    [phone],
  );
  await db.query("insert into legal_firm_reminder_settings(firm_id) select firm_id from legal_firm_appointments where id=$1", [id]);
  return id;
}
const ask = (id, phone, hoursAgo) =>
  db.query(
    `insert into legal_appointment_reminder_jobs(appointment_id,booking_version,kind,due_at,state,claimed_at,sent_at,from_phone,to_phone,twilio_sid)
     select appointment_id,booking_version,'request',now(),'sent',now()-$2*interval '1 hour',now()-$2*interval '1 hour',$3,$4,$5
     from legal_appointment_attendance where appointment_id=$1`,
    [id, hoursAgo, LINE, phone, "ask-" + ++n],
  );
const move = (id, time) => db.query("update legal_firm_appointments set appointment_time=$2 where id=$1", [id, time]);
const reply = (phone, body) =>
  scalar("select legal_store_contact_inbound($1,null,null,$2,$2,$3,$4,'')", ["reply-" + ++n, phone, LINE, body]);
const state = async (id) =>
  (await db.query("select status,latest_reply from legal_appointment_attendance where appointment_id=$1", [id])).rows[0];
async function movedThenYes(phone) {
  const id = await booking(phone);
  await ask(id, phone, 26);
  await move(id, "13:00");
  await ask(id, phone, 3);
  await reply(phone, "YES");
  return (await state(id)).status;
}
// The fault, on the old functions: a moved booking's YES was parked for review.
assert.equal(await movedThenYes("+61491570011"), "review");
await db.exec(migration);
assert.equal(await movedThenYes("+61491570012"), "confirmed");

// An old YES still cannot confirm a new time that has not been asked about.
{
  const phone = "+61491570013", id = await booking(phone);
  await ask(id, phone, 5);
  await move(id, "14:00");
  assert.equal(await reply(phone, "YES"), false);
  assert.equal((await state(id)).status, "unrequested");
}
// Two live bookings on one mobile are still a person's call.
{
  const phone = "+61491570014", a = await booking(phone), b = await booking(phone);
  await ask(a, phone, 4);
  await ask(b, phone, 3);
  await reply(phone, "YES");
  assert.equal((await state(a)).status, "review");
  assert.equal((await state(b)).status, "review");
}
// A "thanks" after the YES keeps it confirmed; asking to change it goes to the team. Nothing is ever texted back.
{
  const phone = "+61491570015", id = await booking(phone);
  await ask(id, phone, 3);
  await reply(phone, "Yes coming! Sorry not good on this new phone \u{1F605}");
  assert.equal((await state(id)).status, "confirmed");
  assert.match((await state(id)).latest_reply, /^Yes coming!/);
  await reply(phone, "Thanks, see you then");
  assert.equal((await state(id)).status, "confirmed");
  assert.equal(await scalar("select count(*)::int from legal_appointment_reminder_jobs where kind='ack' or state='pending'"), 0);
  await reply(phone, "Can I change the time?");
  assert.equal((await state(id)).status, "review");
}
const isYes = (body) => scalar("select legal_reply_is_yes($1)", [body]);
for (const body of ["YES", " yes! ", "Y", "Yep see you then", "Yes I'll be there", "Yes comming ! Sorry not good on new phone with texts yet \u{1F605}", "Confirmed", "Yes\nThanks"])
  assert.equal(await isYes(body), true, body);
for (const body of ["No", "Yes but can we move it", "Yes, what time?", "Yes I can\u2019t make it", "Yes running late", "Yesterday", "Yes not coming", "Yes please cancel", "CHANGE", "STOP", "", null])
  assert.equal(await isYes(body), false, String(body));
await db.close();
console.log("Passed: YES after a moved booking, old YES, two bookings, thanks, change request, and reply wording.");
