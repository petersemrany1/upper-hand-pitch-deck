import { afterAll, beforeEach, expect, mock, test } from "bun:test";
let booking: any, event: any, sends: any[], changeWhileSelectingSender: (() => void) | undefined;
const originalSid = process.env.TWILIO_ACCOUNT_SID, originalToken = process.env.TWILIO_AUTH_TOKEN;
process.env.TWILIO_ACCOUNT_SID = "fixture"; process.env.TWILIO_AUTH_TOKEN = "fixture";
const admin = { from(table: string) {
  let update: any;
  const query: any = {
    update(value: any) { update = value; return query; }, eq: () => query, in: () => query, select: () => query, insert: () => query,
    async maybeSingle() {
      if (table === "appointment_reschedules") { if (!["pending", "failed"].includes(event.sms_status)) return { data: null }; Object.assign(event, update); return { data: event }; }
      if (table === "clinic_appointments") return { data: booking };
      return { data: { id: "thread" } };
    },
    async single() { return { data: table === "appointment_reschedules" ? event : booking }; },
    then(resolve: any) { if (table === "appointment_reschedules" && update) Object.assign(event, update); return Promise.resolve({ error: null }).then(resolve); },
  };
  return query;
} };
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: admin }));
mock.module("./sms-sender.server", () => ({ getSmsSender: async () => { changeWhileSelectingSender?.(); return "+61400000001"; } }));
mock.module("../../supabase/functions/send-appointment-reminders/twilio", () => ({ sendSms: async (...args: any[]) => { sends.push(args); return { ok: true, sid: "SMfixture" }; } }));
const { deliverRescheduleSms } = await import("./reschedule-sms.server");
beforeEach(() => {
  booking = { appointment_date: "2099-10-15", appointment_time: "11:30", patient_phone: "0400000000", outcome: null, disqualified_at: null };
  event = { appointment_id: "appointment", new_date: "2099-10-15", new_time: "11:30", sms_phone: "+61400000000", sms_body: "Updated time 11:30", sms_status: "pending" };
  sends = []; changeWhileSelectingSender = undefined;
});
afterAll(() => {
  if (originalSid === undefined) delete process.env.TWILIO_ACCOUNT_SID; else process.env.TWILIO_ACCOUNT_SID = originalSid;
  if (originalToken === undefined) delete process.env.TWILIO_AUTH_TOKEN; else process.env.TWILIO_AUTH_TOKEN = originalToken;
});
test("reschedule during sender lookup blocks the old time before transport", async () => {
  changeWhileSelectingSender = () => { booking.appointment_time = "14:00"; };
  expect((await deliverRescheduleSms("event")).status).toBe("failed"); expect(sends).toHaveLength(0);
});
test("a saved old confirmation cannot be sent to a changed patient phone", async () => {
  booking.patient_phone = "0400000002";
  expect((await deliverRescheduleSms("event")).status).toBe("failed"); expect(sends).toHaveLength(0);
});
test("current reschedule is accepted once; repeat call does not resend", async () => {
  expect((await deliverRescheduleSms("event")).status).toBe("accepted");
  await deliverRescheduleSms("event"); expect(sends).toHaveLength(1); expect(sends[0][3]).toBe("Updated time 11:30");
});
