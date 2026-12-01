import { expect, test } from "bun:test";
import { readInbox } from "./conversation-inbox.server";

// Hair "All conversations": admins see every chat; reps only see clients
// they texted, called, are assigned to, or booked in.
function db(role: string) {
  const data: Record<string, any[]> = {
    sales_reps: [{ id: "nina", email: "me@example.test", is_active: true, role, allowed_tabs: ["phone"] }],
    sms_threads: [
      { id: "texted", phone: "0400000001", last_message_at: "2026-11-30T01:00:00Z" },
      { id: "called", phone: "0400000002", last_message_at: "2026-11-30T02:00:00Z" },
      { id: "assigned", phone: "0400000003", last_message_at: "2026-11-30T03:00:00Z" },
      { id: "booked", phone: "0400000004", last_message_at: "2026-11-30T04:00:00Z" },
      { id: "bookedViaLead", phone: "0400000005", last_message_at: "2026-11-30T05:00:00Z" },
      { id: "becs", phone: "0400000006", last_message_at: "2026-11-30T06:00:00Z" },
      { id: "clinic", phone: "0298765432", last_message_at: "2026-11-30T07:00:00Z" },
    ],
    sms_messages: [{ id: "mine-text", created_at:"2026-11-30T01:00:00Z", thread_id: "texted", sender_user_id: "me", direction: "outbound" }],
    call_records: [
      { id: "c1", called_at:"2026-11-30T02:00:00Z", phone: "+61400000002", rep_id: "nina", direction: "outbound", duration_seconds: 0, status: "no-answer" },
      { id: "c2", phone: "0400000006", rep_id: "bec", direction: "outbound", duration_seconds: 90, status: "completed" },
    ],
    meta_leads: [
      { id: "l3", phone: "0400000003", first_name: "Assigned", rep_id: "nina", created_at: "1" },
      { id: "l5", phone: "0400000005", first_name: "Booked", rep_id: null, created_at: "1" },
      { id: "l6", phone: "0400000006", first_name: "Bec's", rep_id: "bec", created_at: "1" },
    ],
    clinic_appointments: [
      { id: "a1", booking_rep_id: "nina", patient_phone: "0400 000 004", lead_id: null },
      { id: "a2", booking_rep_id: "nina", patient_phone: null, lead_id: "l5" },
      { id: "a3", booking_rep_id: "bec", patient_phone: "0400000006", lead_id: "l6" },
    ],
  };
  return {
    from: (table: string) => {
      let rows = data[table] ?? [];
      const q = {
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
        in: (key: string, values: unknown[]) => { rows = rows.filter(r => values.includes(r[key])); return q; },
        select: () => q,
        order: () => q,
        eq: (k: string, v: unknown) => ((rows = rows.filter((x) => x[k] === v)), q),
        ilike: (k: string, v: string) => ((rows = rows.filter((x) => x[k] === v)), q),
        maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
        range: (a: number, b: number) => Promise.resolve({ data: rows.slice(a, b + 1), error: null }),
      };
      return q;
    },
    rpc: async () => ({ error: null, data: false }),
  };
}
const ids = async (role: string, mine: boolean) =>
  (await readInbox(db(role) as never, "me", "me@example.test", { mine, search: "", offset: 0, source: "hair" }))
    .map((c) => c.id)
    .sort();

test("a rep's All shows only clients they texted, called, are assigned or booked", async () => {
  expect(await ids("rep", false)).toEqual(["assigned", "booked", "bookedViaLead", "called", "texted"]);
});
test("an admin's All shows everything", async () => {
  expect(await ids("admin", false)).toEqual(["assigned", "becs", "booked", "bookedViaLead", "called", "clinic", "texted"]);
});
test("Mine is unchanged: texted, or spoke on or dialled a call", async () => {
  expect(await ids("rep", true)).toEqual(["called", "texted"]);
});
