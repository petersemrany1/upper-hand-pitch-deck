import { test, expect, afterEach } from "bun:test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { clock, printDate, renderBookingPass } from "./render.server";
import { reference, reviewPass, sendPass, serveMedia } from "./delivery.server";
import {
  enabled,
  instruction,
  readBooking,
  validated,
  type Service,
} from "./booking.server";
const keys = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "BOOKING_PASS_HAIR",
  "BOOKING_PASS_LEGAL",
  "LEGAL_LIVE",
];
const original = keys.map((k) => process.env[k]);
afterEach(() =>
  keys.forEach((k, i) => {
    const old = original[i];
    if (old == null) delete process.env[k];
    else process.env[k] = old;
  }),
);
const venue = "Example Clinic";
const originalFields = {
  name: "Jordan Taylor",
  venue,
  date: "2027-01-14",
  time: "14:00:00",
  number: "BP-4821",
};
const phone = "+61491570006",
  from = "+61491570007";
const lead = {
  id: "lead",
  booking_date: "2099-01-14",
  booking_time: "14:00",
  first_name: "Jordan",
  last_name: "Taylor",
  phone,
  deposit_paid_at: "2026-10-01T09:00:00Z",
  deposit_amount: 75,
  stripe_payment_intent_id: "payment",
  stripe_checkout_session_id: null,
};
const active = {
  id: "appt",
  lead_id: "lead",
  appointment_date: lead.booking_date,
  appointment_time: "14:00:00",
  outcome: null,
  disqualified_at: null,
  refund_status: null,
  refund_processed_at: null,
  stripe_refund_id: null,
};
const snapshot = {
  service: "hair" as Service,
  phone,
  name: "Jordan Taylor",
  siteId: "site",
  venue,
  address: "1 Example Street",
  provider: "Doctor",
  revision: "v1",
  zone: "Australia/Perth",
  payment: "payment",
};

test("neutral short reference: unique series across rollovers; never truncate", () => {
  expect([
    reference(1000),
    reference(9999),
    reference(10000),
    reference(6759999),
  ]).toEqual(["AA-1000", "AA-9999", "AB-0000", "ZZ-9999"]);
  expect(() => reference(6760000)).toThrow();
});
test("calendar day and Australian wall clock, including noon, midnight, local AM/PM and invalid inputs", () => {
  expect(printDate("2027-01-14")).toBe("Thursday 14 January");
  expect(
    ["00:00:00", "12:00", "2:00 pm", "14:00:00", "9:05am"].map(
      (t) => clock(t).label,
    ),
  ).toEqual(["12:00am", "12:00pm", "2:00pm", "2:00pm", "9:05am"]);
  for (const s of [
    "25:00",
    "23:61",
    "14:00pm",
    "0:15am",
    "9:15:04",
    "9:15PM text",
  ])
    expect(() => clock(s)).toThrow();
  expect(() => printDate("2027-02-29")).toThrow();
});
test("the same 1080x1500 artwork renders predictably, no previous customer stays on the next pass", () => {
  const a = renderBookingPass(originalFields);
  expect([a.readUInt32BE(16), a.readUInt32BE(20)]).toEqual([1080, 1500]);
  expect(a.length).toBeLessThan(550000);
  for (const alt of [
    { name: "Amélie O’Connor-Smith" },
    { venue: "East Harbour Professional Services – North Sydney Office" },
    { time: "11:59pm" },
    { date: "2027-09-29" },
    { number: "WW-0008" },
  ]) {
    const b = renderBookingPass({ ...originalFields, ...alt });
    expect(b.equals(a)).toBe(false);
  }
  expect(renderBookingPass(originalFields).equals(a)).toBe(true);
});
test("do not silently truncate names, substitute missing glyphs or issue blanks", () => {
  for (const name of [
    "",
    "Patient",
    "unknown",
    "A".repeat(100),
    "名字",
    "a\nb",
    "Invisible\u200b",
  ])
    expect(() => renderBookingPass({ ...originalFields, name })).toThrow();
});
test("a verified payment is mandatory, including when a booked status or a stale payment exists", () => {
  for (const change of [
    { deposit_paid_at: null },
    { deposit_amount: 0 },
    { deposit_paid_at: "bad" },
    { deposit_paid_at: "2199-01-01T12:00Z" },
    { stripe_checkout_session_id: "cs_test_sim_x" },
  ]) {
    expect(() => validated({ ...lead, ...change }, active, snapshot)).toThrow();
  }
  for (const payment of [null, "pi_test_sim_x", ""])
    expect(() => validated(lead, active, { ...snapshot, payment })).toThrow();
});
test("refunds, changed dates, outcome, wrong phone/name, blocked booking and missing office fail closed", () => {
  for (const patch of [
    { refund_status: "refund_pending" },
    { refund_processed_at: "date" },
    { stripe_refund_id: "refund" },
    { disqualified_at: "date" },
    { outcome: "noshow" },
    { lead_id: "different" },
    { appointment_date: "2099-01-15" },
    { appointment_time: "13:59" },
  ]) {
    expect(() => validated(lead, { ...active, ...patch }, snapshot)).toThrow();
  }
  for (const field of [
    { phone: "+61491570008" },
    { phone: "nobody" },
    { name: "Wrong Name" },
    { siteId: "" },
    { venue: "" },
    { zone: null },
    { revision: "" },
  ]) {
    expect(() => validated(lead, active, { ...snapshot, ...field })).toThrow();
  }
});
test("same-day bookings compare clinic local time, including WA and NSW during daylight saving", () => {
  const now = new Date("2027-01-14T04:00:00Z");
  const run = (zone: string) =>
    validated(
      { ...lead, booking_date: "2027-01-14" },
      { ...active, appointment_date: "2027-01-14" },
      { ...snapshot, zone },
      now,
    );
  expect(run("Australia/Perth").time).toBe("14:00");
  expect(() => run("Australia/Sydney")).toThrow();
});

function fixture() {
  const tables: Record<string, Record<string, unknown>> = {
    meta_leads: { ...lead, clinic_id: "site", square_payment_id: "square" },
    clinic_appointments: {
      ...active,
      patient_name: snapshot.name,
      patient_phone: phone,
      clinic_id: "site",
      doctor_name: "Doctor",
      square_payment_id: "square",
    },
    appointment_reminders: {
      confirmation_revision: "v1",
      status: "confirmed",
      patient_phone: phone,
      booking_date: lead.booking_date,
      booking_time: lead.booking_time,
    },
    partner_clinics: {
      clinic_name: venue,
      state: "WA",
      address: "1 Example Street",
    },
    clinic_reminder_settings: { timezone: "Australia/Perth" },
    legal_client_leads: { ...lead, firm_id: "site", lawyer_id: "lawyer" },
    legal_firm_appointments: {
      ...active,
      client_name: snapshot.name,
      client_phone: phone,
      lawyer_id: "lawyer",
      firm_id: "site",
      consult_mode: "in_person",
      status: "booked",
      conflict_status: "pending",
      location_name: "North Sydney",
      location_id: "loc",
      location_address: "2 Example Street",
    },
    legal_appointment_attendance: { booking_version: "v1" },
    legal_firms: { firm_name: "Sample Firm", address: "Wrong office" },
    legal_firm_reminder_settings: { timezone: "Australia/Sydney" },
  };
  let row: Record<string, unknown> | undefined;
  const db = createClient<Database>("https://database.invalid", "fixture", {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input)),
          table = url.pathname.split("/").at(-1)!;
        if (table === "booking_pass_dispatches") {
          if (init?.method === "POST") {
            if (row) return Response.json({ code: "23505" }, { status: 409 });
            row = {
              ...JSON.parse(String(init.body)),
              serial_no: 1291,
              expires_at: new Date(Date.now() + 1800000).toISOString(),
            };
            return Response.json(row);
          }
          if (init?.method === "PATCH") {
            if (
              !row ||
              (url.searchParams.has("media_hash") &&
                (url.searchParams.get("media_hash") === "is.null"
                  ? !!row.media_hash
                  : url.searchParams.get("media_hash") !==
                    "eq." + row.media_hash))
            )
              return Response.json([]);
            Object.assign(row, JSON.parse(String(init.body)));
            return Response.json([row]);
          }
          return Response.json(
            row &&
              (!url.searchParams.has("media_hash") ||
                url.searchParams.get("media_hash") === "eq." + row.media_hash)
              ? [row]
              : [],
          );
        }
        if (!tables[table]) throw Error("Unexpected table " + table);
        return Response.json(
          url.searchParams.has("limit") || table.includes("settings")
            ? [tables[table]]
            : tables[table],
        );
      },
    },
  });
  const posts: URLSearchParams[] = [];
  const config = {
    mms: true,
    reject: false,
    timeout: false,
    move: false,
    redirect: "",
    offline: false,
  };
  const transport = async (_: unknown, init?: RequestInit) => {
    if (init?.redirect !== "manual") throw Error("Unsupported redirect mode");
    if (!init.method) {
      if (config.offline) throw Error("internal provider detail");
      if (config.redirect === "GET")
        return Response.redirect("https://other.invalid", 302);
      if (config.move) tables.clinic_appointments.appointment_time = "15:00";
      return Response.json({
        incoming_phone_numbers: [
          { phone_number: from, capabilities: { mms: config.mms } },
        ],
      });
    }
    posts.push(init.body as URLSearchParams);
    if (config.redirect === "POST")
      return Response.redirect("https://other.invalid", 307);
    if (config.timeout) throw Error("timeout");
    if (config.reject) return Response.json({ code: 111 }, { status: 400 });
    return Response.json({ sid: "SMTest", to: phone, from, num_media: "1" });
  };
  async function draft(service: Service) {
    process.env.BOOKING_PASS_HAIR = "enabled";
    process.env.BOOKING_PASS_LEGAL = "enabled";
    process.env.LEGAL_LIVE = "true";
    const current = await readBooking(db, service, "lead");
    process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
    const context = {
      service,
      leadId: "lead",
      actor: "rep",
      confirmation: async () => "SMTest1",
    };
    const preview = await reviewPass(db, context);
    const data = {
      ...context,
      proof: preview.proof,
      from,
      callback: "https://callback.invalid",
      auth: { accountSid: "fixture", authToken: "fixture" },
    };
    return {
      send: () => sendPass(db, data, transport as typeof fetch),
      current,
      preview,
      context,
      data,
    };
  }
  return { draft, posts, tables, config, db, row: () => row };
}

for (const service of ["hair", "legal"] as const) {
  test(
    service +
      ": simultaneous sends create one separate picture message. Token expires and stops on appointment change",
    async () => {
      const f = fixture();
      const { current, send, preview, context } = await f.draft(service);
      expect(f.posts.length).toBe(0);
      expect((await reviewPass(f.db, context)).image).toBe(preview.image);
      expect(f.row()?.media_hash).toBeFalsy();
      expect(current.venue).toBe(
        service === "hair" ? venue : "Sample Firm – North Sydney",
      );
      const results = await Promise.all([send(), send()]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(f.posts).toHaveLength(1);
      expect(f.posts[0].get("To")).toBe(phone);
      expect(f.posts[0].get("Body")).toBe(instruction);
      expect((await reviewPass(f.db, context)).sent).toBe(true);
      expect(preview.image).toBe(
        "data:image/png;base64," +
          renderBookingPass({ ...current, number: preview.number }).toString(
            "base64",
          ),
      );
      const url = f.posts[0].get("MediaUrl")!;
      expect(url).not.toContain("Jordan");
      expect(JSON.stringify(f.row())).not.toContain("Jordan");
      const get = (key = url) => serveMedia(new Request(key), f.db);
      const image = await get();
      expect(image.status).toBe(200);
      expect(image.headers.get("Content-Type")).toBe("image/png");
      expect(
        Buffer.from(await image.arrayBuffer()).equals(
          renderBookingPass({ ...current, number: "AA-1291" }),
        ),
      ).toBe(true);
      expect(
        (await serveMedia(new Request(url, { method: "HEAD" }), f.db)).status,
      ).toBe(200);
      expect((await get(url + "0")).status).toBe(404);
      expect(
        (await serveMedia(new Request(url), f.db, Date.now() + 1900000)).status,
      ).toBe(404);
      f.tables[service === "hair" ? "meta_leads" : "legal_client_leads"].phone =
        "+61491570008";
      expect((await get()).status).toBe(404);
    },
  );
}
test("no send if disabled, MMS unavailable, moved while sending, wrong phone or stale preview", async () => {
  for (const reason of ["disabled", "sender", "moved", "recipient", "stale"]) {
    const f = fixture();
    const { send, data } = await f.draft("hair");
    if (reason === "disabled") {
      process.env.BOOKING_PASS_HAIR = "off";
      expect(enabled("hair")).toBe(false);
    }
    if (reason === "sender") f.config.mms = false;
    if (reason === "moved") f.config.move = true;
    if (reason === "recipient") f.tables.meta_leads.phone = "+61491570007";
    if (reason === "stale") f.tables.partner_clinics.clinic_name = "Changed";
    expect((await send()).ok).toBe(false);
    expect(f.posts).toHaveLength(0);
  }
});
test("a failed or redirected line check submits nothing and permits retry", async () => {
  const f = fixture();
  const { send } = await f.draft("hair");
  f.config.offline = true;
  expect((await send()).error).toContain("No pass was sent");
  f.config.offline = false;
  f.config.redirect = "GET";
  expect((await send()).ok).toBe(false);
  expect(f.posts).toHaveLength(0);
  f.config.redirect = "";
  expect((await send()).ok).toBe(true);
  expect(f.posts).toHaveLength(1);
});
test("a redirected submission never forwards the pass or allows a duplicate", async () => {
  const f = fixture();
  const { send } = await f.draft("legal");
  f.config.redirect = "POST";
  expect((await send()).uncertain).toBe(true);
  f.config.redirect = "";
  expect((await send()).ok).toBe(false);
  expect(f.posts).toHaveLength(1);
});
test("an ambiguous provider response never results in a second message", async () => {
  const f = fixture();
  const { send } = await f.draft("legal");
  f.config.timeout = true;
  expect((await send()).uncertain).toBe(true);
  expect((await send()).ok).toBe(false);
  expect(f.posts.length).toBe(1);
});
test("an explicit rejection invalidates media and allows a corrected retry", async () => {
  const f = fixture();
  const { send } = await f.draft("hair");
  f.config.reject = true;
  expect((await send()).ok).toBe(false);
  expect(f.row()?.media_hash).toBeNull();
  f.config.reject = false;
  expect((await send()).ok).toBe(true);
});
test("blocked or remote appointments cannot get a reception pass, cancellation stops retrieval", async () => {
  for (const change of [
    { consult_mode: "zoom" },
    { consult_mode: "phone" },
    { conflict_status: "flagged" },
    { location_address: null },
  ]) {
    const f = fixture();
    Object.assign(f.tables.legal_firm_appointments, change);
    await expect(f.draft("legal")).rejects.toThrow();
  }
  const f = fixture();
  f.tables.appointment_reminders.status = "cancelled";
  await expect(f.draft("hair")).rejects.toThrow();
});
test("sensitive firm names use the saved office address on the photo", async () => {
  const f = fixture();
  f.tables.legal_firms.firm_name = "Sample Family Law";
  expect((await f.draft("legal")).current.venue).toBe("2 Example Street");
});

test("A new appointment cannot reuse a forfeited deposit", async () => {
  const f = fixture();
  f.tables.legal_firm_appointments.rebooked_from = "previous-visit";
  await expect(f.draft("legal")).rejects.toThrow("new deposit");
});

test("A stale Square payment ID cannot cross into another saved appointment", async () => {
  const f = fixture();
  f.tables.clinic_appointments.square_payment_id = "old-id";
  await expect(f.draft("hair")).rejects.toThrow();
});

test("No pass is available if the booking is cancelled while the provider fetches it", async () => {
  const f = fixture();
  const { send } = await f.draft("legal");
  expect((await send()).ok).toBe(true);
  const url = f.posts[0].get("MediaUrl")!;
  f.tables.legal_firm_appointments.status = "cancelled";
  expect((await serveMedia(new Request(url), f.db)).status).toBe(404);
});

test("Non-ASCII names and long clinics either fit intact or stop before a provider POST", async () => {
  const f = fixture();
  f.tables.meta_leads.first_name = "王";
  f.tables.clinic_appointments.patient_name = "王 Taylor";
  await expect(f.draft("hair")).rejects.toThrow();
  expect(f.posts.length).toBe(0);
});

test("Midnight and the longest weekday/month combinations stay readable on the template", () => {
  for (const date of ["2027-09-29", "2028-02-29", "2027-12-31"]) {
    for (const time of ["12:00am", "11:59pm", "12:00pm"]) {
      const pass = renderBookingPass({
        ...originalFields,
        date,
        time,
        name: "François Ng",
        venue: "North Sydney Clinic",
        number: "WW-9999",
      });
      expect(pass.byteLength).toBeLessThan(550000);
    }
  }
});

test("forged review, expired review, wrong rep and replaced confirmation cannot send", async () => {
  for (const mode of ["invalid", "expired", "rep", "receipt"]) {
    const f = fixture();
    const { data, send } = await f.draft("legal");
    if (mode === "rep") data.actor = "other";
    if (mode === "invalid") data.proof += "a";
    if (mode === "expired")
      data.proof = "1000000000000." + data.proof.split(".")[1];
    if (mode === "receipt") data.confirmation = async () => "other";
    expect((await send()).ok).toBe(false);
    expect(f.posts).toHaveLength(0);
  }
});
