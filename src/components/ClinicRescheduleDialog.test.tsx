import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { act, createElement as h } from "react";
const browser = new Window({ url: "http://localhost" });
const environment = { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true };
const previous = new Map(Object.keys(environment).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const [key, value] of Object.entries(environment)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
const snapshot = { appointment: { id: "a", clinic_id: "c", patient_name: "Jane Smith", patient_phone: "0400000000", doctor_name: "Test Consultant", appointment_date: "2099-10-15", appointment_time: "09:00", outcome: null, disqualified_at: null }, clinic: { clinic_name: "Test Clinic", address: "Test address", phone: "0800000000", state: "WA", min_appointment_gap_mins: 0 }, trading: Array.from({ length: 7 }, (_, day_of_week) => ({ day_of_week, open_time: "09:00", close_time: "17:00", is_closed: false, consult_duration_mins: 15 })), busy: [], blocks: [], overrides: [], reminder: { id: "rem", status: "confirmed" } };
let submitted: any[] = [], saved = 0, closed = 0, response = { status: "accepted", error: null as string | null }, rejection = false;
mock.module("@/utils/clinic-reschedule.functions", () => ({ getClinicRescheduleDetails: async () => ({ snapshot, version: "v1" }), rescheduleClinicBooking: async ({ data }: any) => { submitted.push(data); if (rejection) throw new Error("Connection interrupted"); return response; } }));
mock.module("@/components/ui/dialog", () => Object.fromEntries(["Dialog", "DialogContent", "DialogHeader", "DialogTitle", "DialogDescription"].map(name => [name, ({ children }: any) => h("div", null, children)])));
mock.module("sonner", () => ({ toast: { success: () => {} } }));
const { createRoot } = await import("react-dom/client");
const { ClinicRescheduleDialog } = await import("./ClinicRescheduleDialog");
beforeEach(() => { submitted = []; saved = 0; closed = 0; response = { status: "accepted", error: null }; rejection = false; snapshot.appointment.patient_phone = "0400000000"; });
afterAll(() => { browser.happyDOM.abort(); for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } });
async function fixture(run: (host: HTMLDivElement, click: (label: string) => Promise<void>) => Promise<void>) {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const click = async (label: string) => { const button = [...host.querySelectorAll("button")].find(b => b.textContent === label); expect(button).toBeDefined(); await act(async () => button!.click()); };
  try { await act(async () => root.render(h(ClinicRescheduleDialog, { appointmentId: "a", onClose: () => { closed++; }, onSaved: () => { saved++; } }))); await run(host, click); }
  finally { await act(async () => root.unmount()); host.remove(); }
}
test("review and back send nothing; only OK saves the new time and automatically requests the text", async () => {
  await fixture(async (host, click) => {
    await click("11:30am"); await click("Review updated text");
    expect(submitted).toHaveLength(0); expect(host.textContent).toContain("We’ll send this updated message automatically"); expect(host.textContent).toContain("11:30 AM");
    await click("Back"); expect(submitted).toHaveLength(0);
    await click("Review updated text"); await click("OK, reschedule and send text");
    expect(submitted).toHaveLength(1); expect(submitted[0]).toMatchObject({ confirmed: true, date: "2099-10-15", time: "11:30", version: "v1" }); expect(saved).toBe(1);
  });
});
test("SMS failure keeps the saved appointment visible and retries the same event", async () => {
  response = { status: "failed", error: "SMS provider rejected the message" };
  await fixture(async (host, click) => {
    await click("11:30am"); await click("Review updated text"); await click("OK, reschedule and send text");
    expect(saved).toBe(0); expect(host.textContent).toContain("The appointment is saved");
    response = { status: "accepted", error: null }; await click("Retry patient text");
    expect(submitted).toHaveLength(2); expect(submitted[0].requestId).toBe(submitted[1].requestId); expect(saved).toBe(1);
  });
});
test("uncertain provider result cannot offer a blind SMS retry", async () => {
  response = { status: "uncertain", error: "Check the message status" };
  await fixture(async (host, click) => {
    await click("11:30am"); await click("Review updated text"); await click("OK, reschedule and send text");
    expect(host.textContent).not.toContain("Retry patient text"); await click("Done"); expect(saved).toBe(1); expect(submitted).toHaveLength(1);
  });
});
test("interrupted browser response retries the original request ID", async () => {
  rejection = true;
  await fixture(async (host, click) => {
    await click("11:30am"); await click("Review updated text"); await click("OK, reschedule and send text");
    expect(host.textContent).toContain("Connection interrupted"); rejection = false; await click("OK, reschedule and send text"); expect(submitted[0].requestId).toBe(submitted[1].requestId);
  });
});
test("missing phone blocks confirmation; cancelling leaves appointment untouched", async () => {
  snapshot.appointment.patient_phone = "";
  await fixture(async (host, click) => {
    await click("11:30am"); expect([...host.querySelectorAll("button")].find(b => b.textContent === "Review updated text")!.disabled).toBe(true);
    await click("Cancel"); expect(closed).toBe(1); expect(submitted).toHaveLength(0);
  });
});
