// Uses the same isolated database and real trigger definitions as the primary reminder tests.
import assert from "node:assert/strict";
export async function testSupportContacts(db, sqlFile, scalar) {
  await db.exec(
    "alter table legal_client_leads add primary key(id); alter table legal_firm_appointments add primary key(id);",
  );
  await db.exec(sqlFile("20261130183000_legal_support_contacts.sql"));
  const line = "+61491570001",
    client = "+61491570006",
    support = "+61491570007";
  const lead = await scalar(
    "insert into legal_client_leads values(gen_random_uuid(),$1) returning id",
    [client],
  );
  const id = await scalar(
    "insert into legal_firm_appointments(lead_id,firm_id,appointment_date,appointment_time,client_phone) values($1,gen_random_uuid(),current_date+4,'4:00pm',$2) returning id",
    [lead, client],
  );
  await db.query(
    "insert into legal_firm_reminder_settings(firm_id) select firm_id from legal_firm_appointments where id=$1",
    [id],
  );
  const version = await scalar(
    "select booking_version from legal_appointment_attendance where appointment_id=$1",
    [id],
  );
  const status = () =>
    scalar(
      "select status from legal_appointment_attendance where appointment_id=$1",
      [id],
    );
  const queue = (sid) =>
    db.query(
      "select legal_queue_support_copy($1,$2,'booking',$3,$4,$5,now())",
      [id, version, sid, client, line],
    );
  const claim = (sid) =>
    scalar(
      "select legal_claim_support_copy(id) from legal_support_dispatches where primary_sid=$1",
      [sid],
    );
  const reply = (sid, phone, body, sender = line) =>
    scalar("select legal_store_contact_inbound($1,null,null,$2,$2,$3,$4,'')", [
      sid,
      phone,
      sender,
      body,
    ]);
  const release = (sid) =>
    db.query(
      "update legal_support_dispatches set state='sent',sent_at=now(),support_sid=$2 where primary_sid=$1 and state='sending'",
      [sid, "support-" + sid],
    );
  const reset = async () => {
    await db.query(
      "update legal_appointment_attendance set status='unrequested',confirmed_at=null,latest_reply=null,latest_reply_at=null,called_at=null where appointment_id=$1",
      [id],
    );
  };
  await queue("before-consent");
  await db.query(
    "insert into legal_support_contacts(lead_id,name,phone,authorized_by) values($1,'Test Helper',$2,gen_random_uuid())",
    [lead, support],
  );
  assert.equal(
    await scalar("select count(*)::int from legal_support_dispatches"),
    0,
  );
  assert.equal(
    await scalar(
      "select has_table_privilege('authenticated','legal_support_contacts','SELECT')",
    ),
    false,
  );
  assert.equal(
    await scalar(
      "select has_function_privilege('authenticated','legal_claim_support_copy(uuid)','EXECUTE')",
    ),
    false,
  );
  await queue("first");
  await queue("first");
  assert.equal(
    await scalar("select count(*)::int from legal_support_dispatches"),
    1,
  );
  assert.equal(await claim("first"), true);
  assert.equal(await claim("first"), false);
  await release("first");
  await queue("pending-next");
  await db.query(
    "insert into legal_appointment_reminder_jobs(appointment_id,booking_version,kind,due_at) values($1,$2,'followup',now())",
    [id, version],
  );
  assert.equal(
    await reply("other-line", support, "YES", "+61491570008"),
    false,
  );
  assert.equal(await reply("support-first", support, " Yes! "), true);
  assert.equal(await status(), "confirmed");
  const firstConfirmation = await scalar(
    "select confirmed_at::text from legal_appointment_attendance where appointment_id=$1",
    [id],
  );
  assert.equal(await reply("support-first", support, " Yes! "), true);
  assert.equal(await reply("client-second", client, "Y"), true);
  assert.equal(
    await scalar(
      "select confirmed_at::text from legal_appointment_attendance where appointment_id=$1",
      [id],
    ),
    firstConfirmation,
  );
  assert.equal(await claim("pending-next"), false);
  assert.equal(
    await scalar(
      "select count(*)::int from legal_appointment_reminder_jobs where appointment_id=$1 and state='pending'",
      [id],
    ),
    0,
  );
  await reset();
  await queue("after-reset");
  assert.equal(await claim("after-reset"), true);
  await release("after-reset");
  assert.equal(await reply("client-first", client, "YES"), true);
  assert.equal(await status(), "confirmed");
  assert.equal(await reply("support-second", support, "YES"), true);
  assert.equal(await status(), "confirmed");
  await reset();
  await reply("support-stop", support, "STOP");
  assert.equal(await status(), "unrequested");
  assert.equal(
    await scalar(
      "select count(*)::int from legal_appointment_sms_opt_outs where phone=$1",
      [client],
    ),
    0,
  );
  await queue("opted-out");
  assert.equal(await claim("opted-out"), false);
  await reply("support-start", support, "START");
  await db.query(
    "insert into legal_appointment_reminder_jobs(appointment_id,booking_version,kind,due_at,state,claimed_at,from_phone,to_phone) values($1,$2,'3d',now(),'sending',now(),$3,$4)",
    [id, version, line, client],
  );
  await db.query(
    "update legal_appointment_reminder_jobs set state='sent',sent_at=now(),twilio_sid='automatic' where appointment_id=$1 and kind='3d'",
    [id],
  );
  assert.equal(await claim("automatic"), true);
  await release("automatic");
  await db.query(
    "insert into legal_sms_messages(direction,twilio_sid,phone) values('outbound','unrelated',$1)",
    [support],
  );
  assert.equal(await reply("ambiguous", support, "YES"), true);
  assert.equal(await status(), "review");
  await reset();
  await queue("revoked");
  await db.query("update legal_support_contacts set active=false where lead_id=$1 and active", [lead]);
  assert.equal(await claim("revoked"), false);
  assert.equal(await reply("revoked-reply", support, "YES"), false);
  assert.equal(await status(), "unrequested");
  await db.query(
    "insert into legal_support_contacts(lead_id,name,phone,authorized_by) values($1,'Test Helper',$2,gen_random_uuid())",
    [lead, support],
  );
  await queue("rebooked");
  await db.query(
    "update legal_firm_appointments set appointment_time='5:00pm' where id=$1",
    [id],
  );
  assert.equal(await claim("rebooked"), false);
  assert.equal(await reply("outdated", support, "YES"), false);
  assert.equal(await status(), "unrequested");
  const revision = await scalar(
    "select revision from legal_support_contacts where lead_id=$1 and active",
    [lead],
  );
  const requested = () =>
    scalar("select legal_request_support_confirmation($1,$2,$3,$4)", [
      id,
      lead,
      revision,
      line,
    ]);
  const requestedId = await requested();
  assert.equal(await requested(), requestedId);
  assert.equal(
    await scalar(
      "select primary_sid from legal_support_dispatches where id=$1",
      [requestedId],
    ),
    null,
  );
  assert.equal(
    await scalar("select legal_claim_support_copy($1)", [requestedId]),
    true,
  );
  assert.equal(
    await scalar("select legal_claim_support_copy($1)", [requestedId]),
    false,
  );
}
