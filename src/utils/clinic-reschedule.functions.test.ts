import { beforeEach, expect, mock, test } from "bun:test";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let appointment: any, clinicUser = true, actorRole = "admin", previous: any = null, commits: any[] = [], sends: string[] = [], sendThrows = false;
const snapshot = () => ({ appointment, clinic: { clinic_name: "Fixture Clinic", address: "123 Fixture St", phone: "0299999999", state: "NSW", min_appointment_gap_mins: 0 }, trading: Array.from({ length: 7 }, (_, day_of_week) => ({ day_of_week, open_time: "09:00", close_time: "17:00", is_closed: false, consult_duration_mins: 15 })), blocks: [], busy: [], overrides: [], reminder: { id: uuid(4), status: "confirmed" } });
const query = (read: () => any) => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: read(), error: null }) }; return q; };
const context = { userId: uuid(5), supabase: { from: () => query(() => appointment ? { clinic_id: appointment.clinic_id } : null), rpc: async () => ({ data: clinicUser, error: null }) } };
const admin = {
  from: () => query(() => previous),
  rpc: async (name: string, args: any) => {
    if (name === "clinic_reschedule_version") return { data: { snapshot: snapshot(), version: "v1" }, error: null };
    commits.push(args); return { data: args.p_request, error: null };
  },
};
mock.module("@tanstack/react-start", () => ({ createServerFn: () => { let validate = (data: any) => data; const builder = { middleware: () => builder, inputValidator: (fn: any) => { validate = fn; return builder; }, handler: (fn: any) => (input: any) => fn({ ...input, data: validate(input.data) }) }; return builder; } }));
mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: admin }));
mock.module("./booking-access.server", () => ({ bookingActor: async () => ({ id: uuid(1), role: actorRole }) }));
mock.module("./reschedule-sms.server", () => ({ deliverRescheduleSms: async (id: string) => { sends.push(id); if (sendThrows) throw new Error("offline"); return { status: "accepted", error: null }; } }));
const { getClinicRescheduleDetails, rescheduleClinicBooking } = await import("./clinic-reschedule.functions");
const data = () => ({ appointmentId: uuid(3), requestId: uuid(9), version: "v1", date: "2099-10-15", time: "11:30", confirmed: true });
const call = (patch = {}) => (rescheduleClinicBooking as any)({ data: { ...data(), ...patch }, context });
beforeEach(() => { appointment = { id: uuid(3), clinic_id: uuid(2), patient_name: "Jane Smith", patient_phone: "0400000000", doctor_name: "Consultant", appointment_date: "2099-10-15", appointment_time: "09:00", outcome: null, disqualified_at: null }; clinicUser = true; actorRole = "admin"; previous = null; commits = []; sends = []; sendThrows = false; });
test("review is read-only; confirmation commits verified identity and server-built SMS before delivery", async () => {
  await (getClinicRescheduleDetails as any)({ data: { appointmentId: uuid(3) }, context }); expect(commits).toHaveLength(0); expect(sends).toHaveLength(0);
  await call(); expect(commits[0]).toMatchObject({ p_actor: uuid(5), p_actor_role: "clinic", p_phone: "+61400000000" }); expect(commits[0].p_sms).toContain("11:30 AM"); expect(sends).toEqual([uuid(9)]);
});
test("unconfirmed, inaccessible, non-admin sales, stale and invalid-phone requests send nothing", async () => {
  expect(() => call({ confirmed: false })).toThrow("Confirm");
  appointment = null; await expect(call()).rejects.toThrow("access");
  appointment = { ...snapshot().appointment, clinic_id: uuid(2) }; clinicUser = false; actorRole = "rep"; await expect(call()).rejects.toThrow("administrator");
  expect(commits).toHaveLength(0); expect(sends).toHaveLength(0);
});
test("stale snapshot or missing phone fails before committing", async () => {
  await expect(call({ version: "old" })).rejects.toThrow("changed"); appointment.patient_phone = ""; await expect(call()).rejects.toThrow("valid patient phone"); expect(commits).toHaveLength(0); expect(sends).toHaveLength(0);
});
test("administrator partner view uses the verified admin identity", async () => {
  clinicUser = false; await call(); expect(commits[0]).toMatchObject({ p_actor: uuid(1), p_actor_role: "admin" });
});
test("retry only delivers the original event and rejects an event from another actor or old slot", async () => {
  previous = { appointment_id: uuid(3), actor_id: uuid(5), actor_role: "clinic", new_date: "2099-10-15", new_time: "11:30" }; appointment.appointment_time = "11:30";
  await call(); expect(commits).toHaveLength(0); expect(sends).toEqual([uuid(9)]);
  previous.actor_id = uuid(7); await expect(call()).rejects.toThrow("already used"); previous.actor_id = uuid(5); appointment.appointment_time = "12:00"; await expect(call()).rejects.toThrow("changed again"); expect(sends).toHaveLength(1);
});
test("delivery exception reports saved appointment with uncertain message status", async () => {
  sendThrows = true; expect(await call()).toMatchObject({ status: "uncertain", eventId: uuid(9) }); expect(commits).toHaveLength(1);
});
