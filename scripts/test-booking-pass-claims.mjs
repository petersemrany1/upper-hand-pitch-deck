import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = new PGlite();
try {
  await db.exec(
    "create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to service_role;",
  );
  const migration = readFileSync(
    "supabase/migrations/20261231110000_booking_pass_dispatches.sql",
    "utf8",
  );
  await db.exec(migration);
  await db.exec(migration);
  const sandbox = readFileSync(
    "supabase/migrations/20261231120000_pass_sandbox.sql",
    "utf8",
  );
  await db.exec(sandbox);
  await db.exec(sandbox);
  await db.exec(
    "set role service_role;select phone_hash from public.booking_pass_test_recipients",
  );
  await assert.rejects(
    () =>
      db.query(
        "insert into public.booking_pass_test_recipients values ('hair',gen_random_uuid(),repeat('0',64))",
      ),
    { code: "42501" },
  );
  await db.exec("reset role");
  const query = `insert into public.booking_pass_dispatches
   (service,appointment_id,lead_id,revision,snapshot_hash) values
   ($1,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003',$2)
   returning serial_no, expires_at is null and media_hash is null valid`;
  await db.exec("set role service_role");
  const attempts = await Promise.allSettled(
    ["B", "C"].map((c) => db.query(query, ["hair", c.repeat(64)])),
  );
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    attempts.find((r) => r.status === "rejected").reason.code,
    "23505",
  );
  const hair = attempts.find((r) => r.status === "fulfilled").value.rows[0];
  assert.equal(hair.valid, true);
  const claims = await Promise.all(
    ["B", "C"].map((c) =>
      db.query(
        "update public.booking_pass_dispatches set media_hash=$1,expires_at=now()+interval '30 minutes' where serial_no=$2 and media_hash is null and message_sid is null returning serial_no",
        [c.repeat(64), hair.serial_no],
      ),
    ),
  );
  assert.equal(claims.flatMap((x) => x.rows).length, 1);
  const other = await db.query(query, ["legal", "D".repeat(64)]);
  assert.notEqual(other.rows[0].serial_no, hair.serial_no);
  await db.query(
    "update public.booking_pass_dispatches set message_sid='fixture' where serial_no=$1",
    [hair.serial_no],
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role;set role " + role);
    await assert.rejects(
      () => db.query("select * from public.booking_pass_test_recipients"),
      { code: "42501" },
    );
    await assert.rejects(
      () => db.query("select * from public.booking_pass_dispatches"),
      { code: "42501" },
    );
    await assert.rejects(() => db.query(query, ["hair", "A".repeat(64)]), {
      code: "42501",
    });
  }
  console.log(
    "Passed migration replay, unique concurrent reservation, separation, expiry, receipts and access restrictions.",
  );
} finally {
  await db.close();
}
