// Run as a separate "bun scripts/check-booking-pass-flow.ts" process.
// All fetches terminate here. No real credentials, customer data or outbound traffic.
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const to = "+61491570006",
  from = "+61491570007";
const lead = {
  id: "fixture",
  first_name: "Jordan",
  last_name: "Taylor",
  phone: to,
  booking_date: "2099-01-14",
  booking_time: "2:00pm",
  deposit_paid_at: "2026-12-01T00:00:00Z",
  deposit_amount: 75,
  stripe_payment_intent_id: "paidFixture",
};
const appt = {
  id: "appt",
  lead_id: "fixture",
  appointment_date: lead.booking_date,
  appointment_time: "14:00:00",
  status: "booked",
  outcome: null,
};
const clinic = {
  clinic_name: "Sample Clinic",
  state: "WA",
  address: "3 Example Road",
  phone: "0800000000",
};
const reminder = {
  status: "confirmed",
  confirmation_revision: "rev",
  booking_time: "14:00",
  booking_date: lead.booking_date,
  patient_phone: to,
};
const legal = {
  ...appt,
  firm_id: "firm",
  lawyer_id: null,
  consult_mode: "in_person",
  client_name: "Jordan Taylor",
  client_phone: to,
  location_id: "office",
  location_name: "Sydney",
  location_address: "1 Sample Street",
  appointment_attendance: { booking_version: "rev" },
  conflict_status: "pending",
};
const rows: Record<string, unknown> = {
  meta_leads: { ...lead, booking_time: "14:00", clinic_id: "clinic" },
  clinic_appointments: {
    ...appt,
    clinic_id: "clinic",
    patient_name: "Jordan Taylor",
    patient_phone: to,
    doctor_name: "Dr Sample",
    stripe_payment_intent_id: lead.stripe_payment_intent_id,
    clinic,
    reminder: [reminder],
  },
  partner_clinics: clinic,
  appointment_reminders: reminder,
  clinic_reminder_settings: { timezone: "Australia/Perth" },
  legal_client_leads: { ...lead, firm_id: "firm", lawyer_id: null },
  legal_firm_appointments: legal,
  legal_firms: {
    firm_name: "Sample Firm",
    address: "Different Office",
    state: "NSW",
  },
  legal_firm_reminder_settings: { timezone: "Australia/Sydney" },
  legal_appointment_attendance: { booking_version: "rev" },
};
let stored: unknown,
  copied = 0,
  logged = 0;
let dispatch: Record<string, unknown> | undefined;
let optOut = false;
const requests: URLSearchParams[] = [];
const texts: URLSearchParams[] = [];
const alternate = "+61491570008";
let lineRetired = false;
let legalRoutes = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.hostname === "api.twilio.com") {
    if (url.pathname.endsWith("/Messages.json")) {
      const params = new URLSearchParams(init?.body as URLSearchParams);
      if (!params.has("MediaUrl")) {
        texts.push(params);
        return Response.json({
          sid: "SMconfirm",
          from: params.get("From"),
          to,
        });
      }
    }
    assert.equal(init?.redirect, "manual");
    if (url.pathname.endsWith("/IncomingPhoneNumbers.json"))
      return Response.json({
        incoming_phone_numbers: [
          { phone_number: from, capabilities: { mms: true } },
        ],
      });
    assert(url.pathname.endsWith("/Messages.json"));
    requests.push(init!.body as URLSearchParams);
    return Response.json({ sid: "SMfixture", num_media: "1", from, to });
  }
  assert.equal(url.hostname, "fixture.invalid");
  const t = url.pathname.split("/").at(-1)!;
  if (t === "my_personal_sms_sender") return Response.json(null);
  if (t === "select_sms_sender") {
    const { p_mms } = JSON.parse(String(init?.body));
    // The ordinary SMS default cannot send pictures.
    return Response.json(p_mms && !lineRetired ? from : alternate);
  }
  if (t === "ensure_sms_thread") return Response.json("thread");
  if (t === "sms_threads") return Response.json([]);
  if (t === "legal_caller_id_for") {
    // Re-selecting the call route after the confirmation would switch the number.
    return Response.json(++legalRoutes === 1 ? from : alternate);
  }
  if (t === "legal_phone_numbers") {
    assert.equal(url.searchParams.get("status"), "eq.active");
    return Response.json(
      lineRetired ? [] : [{ number: url.searchParams.get("number")?.slice(3) }],
    );
  }
  if (t === "legal_sms_threads")
    return Response.json([{ id: "thread", phone: to }]);
  if (t === "booking_sales_actor")
    return Response.json([{ id: "rep", role: "admin" }]);
  if (t === "legal_queue_support_copy") {
    copied++;
    return Response.json(true);
  }
  if (t === "legal_app_settings") {
    if (init?.method !== "POST") return Response.json(stored ? [stored] : []);
    if (stored) return Response.json({ code: "23505" }, { status: 409 });
    stored = JSON.parse(String(init.body));
    return new Response(null, { status: 201 });
  }
  if (t.endsWith("_sms_opt_outs"))
    return Response.json(optOut ? [{ phone: to }] : []);
  if (t === "booking_pass_test_recipients") {
    assert.equal(url.searchParams.get("lead_id"), "eq.fixture");
    assert(
      ["eq.hair", "eq.legal"].includes(url.searchParams.get("service") ?? ""),
    );
    return Response.json(rows[t] ? [rows[t]] : []);
  }
  if (t === "booking_pass_dispatches") {
    if (init?.method === "POST")
      dispatch = { ...JSON.parse(String(init.body)), serial_no: 4023 };
    if (init?.method === "PATCH") {
      if (
        url.searchParams.get("media_hash") === "is.null" &&
        dispatch?.media_hash
      )
        return Response.json([]);
      Object.assign(dispatch!, JSON.parse(String(init.body)));
    }
    return Response.json(dispatch ? [dispatch] : []);
  }
  if (t.endsWith("sms_messages")) {
    if (init?.method === "POST") {
      const message = JSON.parse(String(init.body));
      if ((message.twilio_sid ?? message.twilio_message_sid) === "SMconfirm") {
        rows[t] = message;
      } else {
        assert.equal(message.from_number, from);
        logged++;
      }
      return new Response(null, { status: 201 });
    }
    return Response.json(rows[t] ? [rows[t]] : []);
  }
  if (t === "legal_firm_appointments" && url.searchParams.has("outcome"))
    assert.equal(
      url.searchParams.get("appointment_date"),
      "eq." + lead.booking_date,
    );
  if (!rows[t]) throw Error("Unknown fixture " + t);
  const obj = rows[t];
  const single = new Headers(init?.headers)
    .get("accept")
    ?.includes("vnd.pgrst.object");
  return Response.json(single ? obj : [obj]);
};
const portal = createClient("https://fixture.invalid", "no-real-key", {
  auth: { persistSession: false, autoRefreshToken: false },
});
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: portal,
}));
mock.module("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      inputValidator: () => chain,
      handler: (fn: unknown) => fn,
    };
    return chain;
  },
}));
mock.module("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: {},
}));
mock.module("@/utils/error-logger.functions", () => ({
  logError: async () => {},
}));
const { sendBookingConfirmationSms: sendHair } =
  await import("../src/utils/resend.functions");
const { loadPatientConfirmation } =
  await import("../src/utils/patient-confirmation.server");
const { buildConfirmationSms, sendBookingConfirmationSms } =
  await import("../src/legal/lib/booking.server");
const { passAction } = await import("../src/lib/booking-pass/actions.server");
const { serveMedia } = await import("../src/lib/booking-pass/delivery.server");
const { passRequest } = await import("../src/lib/booking-pass/request");
Object.assign(process.env, {
  LEGAL_LIVE: "true",
  LEGAL_TWILIO_ACCOUNT_SID: "fixture",
  LEGAL_TWILIO_AUTH_TOKEN: "fixture",
  SUPABASE_URL: "https://fixture.invalid",
  TWILIO_ACCOUNT_SID: "fixture",
  TWILIO_AUTH_TOKEN: "fixture",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
});
delete process.env.BOOKING_PASS_HAIR;
delete process.env.BOOKING_PASS_LEGAL;
const hair = await loadPatientConfirmation(portal, "fixture");
assert(!hair.body.includes("booking pass") && hair.body.includes("2:00 PM"));
legal.consult_mode = "zoom";
const zoom = await buildConfirmationSms("fixture");
assert(zoom.body?.includes("Zoom") && !zoom.body.includes("reception"));
legal.consult_mode = "in_person";
const law = await buildConfirmationSms("fixture");
assert(
  law.body?.includes("1 Sample Street") &&
    !law.body.includes("Different Office"),
);
assert(
  !passRequest.safeParse({
    action: "send",
    leadId: "2d59d41b-0dbb-45ac-8852-3d4aa63e4b33",
    phone: to,
    proof: "1".repeat(13) + "." + "f".repeat(64),
  }).success,
);
for (const service of ["hair", "legal"] as const) {
  dispatch = undefined;
  const before = requests.length;
  const review = () =>
    passAction(service, "rep", { action: "review", leadId: "fixture" }, portal);
  const send = (proof: string) =>
    passAction(
      service,
      "rep",
      { action: "send", leadId: "fixture", proof },
      portal,
    );
  assert.equal((await review()).state, "error");
  if (service === "hair") {
    const invoke = sendHair as unknown as (args: {
      data: { leadId: string; expected: typeof hair };
      context: { supabase: typeof portal; userId: string };
    }) => Promise<{ success: boolean; error?: string }>;
    const result = await invoke({
      data: { leadId: "fixture", expected: hair },
      context: { supabase: portal, userId: "rep" },
    });
    assert(result.success, result.error);
  } else {
    const submit = () =>
      sendBookingConfirmationSms(
        "fixture",
        law.body + " See you then.",
        law.bookingKey,
      );
    assert.equal((await submit()).ok, true);
    assert.equal((await submit()).skipped, true);
  }
  const confirmation = texts.at(-1)!;
  assert.equal(confirmation.get("From"), from);
  assert.equal(confirmation.get("To"), to);
  const preview = await review();
  assert(preview.state === "review", JSON.stringify(preview).slice(0, 120));
  assert.equal(preview.draft.phone, to);
  assert.equal(requests.length, before);
  const { proof, image } = preview.draft;
  optOut = true;
  assert.equal((await send(proof)).state, "error");
  optOut = false;
  lineRetired = true;
  assert.equal((await send(proof)).state, "error");
  lineRetired = false;
  const saved = rows[
    service === "hair" ? "sms_messages" : "legal_sms_messages"
  ] as { from_number: string };
  saved.from_number = alternate;
  assert.equal((await send(proof)).state, "error");
  saved.from_number = from;
  assert.equal(requests.length, before);
  const result = await send(proof);
  assert(result.state === "sent" && !result.warning, JSON.stringify(result));
  assert.equal((await send(proof)).state, "error");
  const post = requests.at(-1)!;
  assert.equal(post.get("From"), confirmation.get("From"));
  assert.equal(post.get("To"), to);
  assert.equal(post.get("Body"), preview.draft.body);
  assert.equal(post.getAll("MediaUrl").length, 1);
  const photo = await serveMedia(new Request(post.get("MediaUrl")!), portal);
  assert.equal(
    Buffer.from(await photo.arrayBuffer()).toString("base64"),
    image.split(",")[1],
  );
  assert.equal(requests.length, before + 1);
}
assert.equal(texts.length, 2);
assert.equal(legalRoutes, 1);
assert.equal(logged, 2);
console.log(
  "Both confirmations and passes used the same number. Retired or replaced senders blocked.",
);
assert.equal(copied, 1);
console.log(
  "Passed both separate confirmation, preview, recipient, opt-out, office, support copy, duplicate send, exact photo and inbox checks.",
);

const { digest } = await import("../src/lib/booking-pass/booking.server");
for (const service of ["hair", "legal"] as const) {
  dispatch = undefined;
  const before = requests.length;
  if (service === "hair") {
    Object.assign(rows.meta_leads as object, {
      square_payment_id: "old-square",
      stripe_payment_intent_id: "pi_test_sim_123",
      stripe_checkout_session_id: "cs_test_sim_123",
    });
    Object.assign(rows.clinic_appointments as object, {
      square_payment_id: "old-square",
      stripe_payment_intent_id: null,
    });
  } else
    Object.assign(rows.legal_client_leads as object, {
      stripe_payment_intent_id: null,
      stripe_checkout_session_id: null,
    });
  const act = (admin: boolean, proof?: string) =>
    passAction(
      service,
      "rep",
      proof
        ? { action: "send", leadId: "fixture", proof }
        : { action: "review", leadId: "fixture" },
      portal,
      admin,
    );
  delete rows.booking_pass_test_recipients;
  assert.equal((await act(true)).state, "error");
  rows.booking_pass_test_recipients = { phone_hash: digest("different") };
  assert.equal((await act(true)).state, "error");
  rows.booking_pass_test_recipients = { phone_hash: digest(to) };
  assert.equal((await act(false)).state, "error");
  const preview = await act(true);
  assert(
    preview.state === "review" && preview.draft.sandbox,
    JSON.stringify(preview).slice(0, 120),
  );
  assert.equal((await act(false, preview.draft.proof)).state, "error");
  assert.equal(requests.length, before);
  assert.equal((await act(true, preview.draft.proof)).state, "sent");
  const url = requests.at(-1)!.get("MediaUrl")!;
  const photo = await serveMedia(new Request(url), portal);
  assert.equal(
    Buffer.from(await photo.arrayBuffer()).toString("base64"),
    preview.draft.image.split(",")[1],
  );
  assert.equal((await act(true, preview.draft.proof)).state, "error");
  const appointment = rows[
    service === "hair" ? "clinic_appointments" : "legal_firm_appointments"
  ] as Record<string, unknown>;
  appointment.refund_status = "refund_pending";
  assert.equal((await act(true)).state, "error");
  assert.equal((await serveMedia(new Request(url), portal)).status, 404);
  assert.equal(requests.length, before + 1);
  console.log(
    service,
    "approved test payment passed. Wrong phone, missing approval, non-admin, double send and refunds blocked.",
  );
}
