import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
try {
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create table legal_firm_applications(id uuid primary key,lead_id text,phone text,first_name text,stage text default 'new',raw_payload jsonb,crm_meeting_state text,created_at timestamptz default clock_timestamp(),crm_meeting_at timestamptz,calendly_start_at timestamptz);
 create table legal_firm_meetings(application_id uuid,status text,starts_at timestamptz);
 create table legal_firm_application_messages(application_id uuid,direction text,created_at timestamptz default now());
 create table legal_firm_application_calls(id uuid default gen_random_uuid(),twilio_call_sid text,application_id uuid,direction text,status text,created_at timestamptz default now());
 create table legal_firm_video_intake(application_id uuid,completed_at timestamptz,walkthrough_status text);
 create table legal_firm_final_videos(id uuid primary key,application_id uuid,first_name text,state text,render_phase text,media_path text,template text,media_expires_at timestamptz);
 create table legal_firm_video_settings(singleton boolean,reviewer uuid,benefits_source text,walkthrough_source text);`);
  for (const f of ["0046_firm_whatsapp", "0047_firm_video_approvals", "0048_firm_render_spend"])
    await db.exec(
      await readFile(
        new URL("../drizzle/migrations/" + f + ".sql", import.meta.url),
        "utf8",
      ),
    );
  const actor = randomUUID();
  await rows(
    "insert into legal_firm_video_settings(singleton,reviewer) values(true,$1)",
    [actor],
  );
  const app = randomUUID(),
    bad = randomUUID(),
    lead = "1234567890";
  const add = (id, l, form, extra = {}) =>
    rows(
      "insert into legal_firm_applications(id,lead_id,phone,first_name,raw_payload) values($1,$2,'0400000000','Alex',$3)",
      [id, l, JSON.stringify({ form_id: form, ...extra })],
    );
  await add(app, lead, "2025049588173008");
  await add(bad, "100002", "1878354043168698", { wa_checkbox_checked: false });
  await add(randomUUID(), "100003", "9999999999");
  assert.equal((await rows("select * from legal_firm_wa_contacts")).length, 1);
  const j = (await rows("select * from legal_firm_wa_jobs"))[0];
  assert.equal(j.status, "queued");
  assert.equal(
    (
      await rows("select legal_claim_firm_wa($1,'after_hours') as sid", [j.id])
    )[0].sid,
    null,
  );
  assert.equal(
    (
      await rows("select legal_claim_final_video_send($1,false) as ok", [j.id])
    )[0].ok,
    false,
  );
  const claim = (id, app, who, key) =>
    rows(
      "select legal_approve_outreach($1,$2,$3,$4,'Written consent on file') as ok",
      [id, app, key, who],
    ).then((r) => r[0].ok);
  const review = (id, variant) =>
    rows(
      "update legal_firm_wa_jobs set status='review',draft_key='v1',first_name='Alex',variant=$2 where id=$1",
      [id, variant],
    );
  await review(j.id, "after_hours");
  await assert.rejects(claim(j.id, app, randomUUID(), "v1"), /Only Peter/);
  assert.equal(await claim(j.id, app, actor, "wrong version"), false);
  await rows("select legal_control_firm_wa('pause')");
  assert.equal(await claim(j.id, app, actor, "v1"), false);
  await rows("select legal_control_firm_wa('resume')");
  assert.equal(await claim(j.id, app, actor, "v1"), true);
  assert.equal(await claim(j.id, app, actor, "v1"), false);
  await rows(
    "update legal_firm_wa_jobs set status='accepted',sid='SMtest',submitted_at=now() where id=$1",
    [j.id],
  );
  await rows("update legal_firm_wa_jobs set status='delivered' where id=$1", [
    j.id,
  ]);
  const sms = (
    await rows(
      "select s.*,extract(epoch from(s.due_at-w.submitted_at))::int as lag from legal_firm_wa_jobs s join legal_firm_wa_jobs w on s.parent_id=w.id",
    )
  )[0];
  assert.equal(sms.lag, 4 * 60 * 60);
  assert.equal(sms.approved_by, null);
  assert.equal(sms.status, "queued");
  await review(sms.id, "after_hours");
  assert.equal(await claim(sms.id, app, actor, "v1"), false);
  await rows("update legal_firm_wa_jobs set due_at=now() where id=$1", [
    sms.id,
  ]);
  await rows(
    "insert into legal_firm_application_messages(application_id,direction) values($1,'inbound')",
    [app],
  );
  assert.equal(await claim(sms.id, app, actor, "v1"), false);
  const a2 = randomUUID();
  await add(a2, "100004", "1742897453674050");
  const miss = (sid) =>
    rows(
      "insert into legal_firm_application_calls(application_id,direction,status,twilio_call_sid) values($1,'outbound','no-answer',$2)",
      [a2, sid],
    );
  await miss("c1");
  await miss("c1");
  await miss("c2");
  assert.equal(
    (await rows("select id from legal_firm_wa_jobs where phase='missed'"))
      .length,
    0,
  );
  await miss("c3");
  assert.equal(
    (await rows("select id from legal_firm_wa_jobs where phase='missed'"))
      .length,
    1,
  );
  await rows(
    "update legal_firm_applications set calendly_start_at=now()+interval '1 day' where id=$1",
    [a2],
  );
  assert.equal(
    (
      await rows(
        "select status from legal_firm_wa_jobs where application_id=$1 and phase='missed'",
        [a2],
      )
    )[0].status,
    "superseded",
  );
  assert.equal(
    (
      await rows(
        "select status from legal_firm_wa_jobs where application_id=$1 and phase='booking'",
        [a2],
      )
    )[0].status,
    "queued",
  );
  await rows("select legal_control_firm_wa('stop',$1)", [a2]);
  assert.equal(
    (
      await rows(
        "select status from legal_firm_wa_jobs where application_id=$1 and phase='booking'",
        [a2],
      )
    )[0].status,
    "stopped",
  );
  console.log(
    "Passed · existing forms, opted-out checkbox, Peter-only approval, preview change, double approval, pause, reply, four-hour SMS, third distinct miss, booking and stop.",
  );
} finally {
  await db.close();
}
