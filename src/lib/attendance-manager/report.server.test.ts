import { mock, afterAll, expect, test } from "bun:test";
const now = new Date("2026-12-22T02:00:00Z");
const created_at = "2026-12-05T00:00:00Z",
  before = "2026-12-17T00:00:00Z",
  after = "2026-12-18T03:00:00Z";
const a = {
  id: "a",
  lead_id: "lead-a",
  appointment_date: "2026-12-18",
  appointment_time: "10:30",
  created_at,
  outcome: "noshow",
  disqualified_at: null,
  booking_rep_id: "rep",
};
const contact = {
  id: "sid1",
  appointment_id: "a",
  booking_date: a.appointment_date,
  booking_time: "10:30:00",
  confirmation_revision: "new",
  confirmation_state: "awaiting_reply",
  schedule_changed_at: created_at,
};
const route = {
  lead_id: a.lead_id,
  thread_id: "thread",
  status: "delivered",
  twilio_message_sid: "s1",
  from_number: "+61400000001",
  to_number: "+61400000000",
};
const msg = {
  direction: "inbound",
  thread_id: "thread",
  lead_id: a.lead_id,
  created_at: after,
  from_number: "0400000000",
  to_number: "0400000001",
  body: "Sorry I missed it. I forgot.",
};
const talk = {
  id: "conversation",
  lead_id: a.lead_id,
  status: "completed",
  duration_seconds: 130,
  called_at: before,
  call_analysis: {
    transcript: "Rep: Can you attend?\nPatient: I have to work that afternoon.",
  },
};
const settings = {
  clinic_id: "address",
  firm_id: "address",
  timezone: "Australia/Sydney",
};
const rows: Record<string, Record<string, unknown>[]> = {
  partner_clinics: [{ id: "address", clinic_name: "Clinic" }],
  legal_firms: [{ id: "address", firm_name: "Office" }],
  sales_reps: [{ id: "rep", name: "Agent" }],
  legal_sales_reps: [],
  clinic_reminder_settings: [settings],
  legal_firm_reminder_settings: [settings],
  clinic_appointments: [
    {
      ...a,
      booked_at: created_at,
      clinic_id: "address",
      patient_name: "Sample",
    },
    {
      ...a,
      id: "demo",
      patient_name: "Demo",
      booked_at: created_at,
      clinic_id: "address",
    },
  ],
  appointment_reminders: [contact],
  appointment_reminder_deliveries: [
    {
      id: "old",
      reminder_id: "sid1",
      revision: "old",
      created_at: before,
      status: "failed",
      kind: "request",
    },
    {
      id: "fresh",
      reminder_id: "sid1",
      revision: "new",
      created_at: before,
      status: "accepted",
      kind: "request",
      provider_id: "s1",
      destination: route.to_number,
    },
  ],
  sms_messages: [
    { ...route, direction: "outbound" },
    msg,
    { ...msg, body: "wrong lead", lead_id: "bad" },
    { ...msg, body: "wrong route", to_number: "0400000099" },
  ],
  call_records: [talk, { ...talk, id: "vm", status: "voicemail" }],
  legal_firm_appointments: [
    { ...a, status: "no_show", client_name: "Example", firm_id: "address" },
  ],
  legal_appointment_attendance: [
    {
      appointment_id: "a",
      booking_version: "current",
      booking_changed_at: created_at,
      status: "confirmed",
      confirmed_at: before,
    },
  ],
  legal_appointment_reminder_jobs: [
    {
      id: "job",
      appointment_id: "a",
      booking_version: "current",
      sent_at: before,
      kind: "request",
      delivery_status: "delivered",
      state: "sent",
    },
  ],
  legal_appointment_attendance_events: [
    {
      id: "old",
      appointment_id: "a",
      booking_version: "old",
      kind: "reply",
      detail: "Wrong version",
      created_at: before,
    },
  ],
};
const down = new Set<string>();
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from(table: string) {
      let data = rows[table] ?? [];
      let columns: string[] = [];
      return {
        select(s: string) {
          columns = s.split(",");
          return this;
        },
        gte() {
          return this;
        },
        order() {
          return this;
        },
        not() {
          return this;
        },
        eq(k: string, val: string) {
          data = data.filter((d) => d[k] === val);
          return this;
        },
        neq(k: string, val: string) {
          data = data.filter((d) => d[k] !== val);
          return this;
        },
        in(k: string, list: string[]) {
          data = data.filter((d) => list.includes(d[k] as string));
          return this;
        },
        async range() {
          if (down.has(table))
            return { data: null, error: { message: "Unavailable" } };
          return {
            error: null,
            data: data.map((r) =>
              Object.fromEntries(
                columns.map((c) => {
                  const [key, field] = c.split(":");
                  return [key, r[field ?? key] ?? null];
                }),
              ),
            ),
          };
        },
      };
    },
  },
}));
const { attendanceReport } = await import("./report.server");
afterAll(() => mock.restore());
test("current Hair revision links an exact two-way route and keeps later SMS separate", async () => {
  const report = await attendanceReport("hair", "month", now);
  expect(report.missed).toHaveLength(1);
  const m = report.missed[0];
  expect(m).toMatchObject({
    place: "Clinic",
    rep: "Agent",
    delivery: "delivered",
    failed: 0,
    replies: 0,
    highlight: { body: msg.body },
  });
  expect(m.items).toHaveLength(2);
  expect(m.calls?.map((c) => c.id)).toEqual(["conversation"]);
  expect(m.calls?.[0]?.excerpts?.[0].quote).toContain("have to work");
  expect(JSON.stringify(report)).not.toContain("0400000000");
});
test("Legal confirmation is isolated to its current booking and unaffected by prior replies", async () => {
  const report = await attendanceReport("legal", "month", now);
  expect(report.missed[0]).toMatchObject({
    place: "Office",
    delivery: "delivered",
    group: "confirmed",
    replies: 0,
  });
  expect(JSON.stringify(report)).not.toContain("Wrong version");
});
test("a source failure does not erase a miss or manufacture an unsent reminder", async () => {
  down.add("appointment_reminders");
  down.add("call_records");
  try {
    const r = await attendanceReport("hair", "month", now);
    expect(r.missed[0]).toMatchObject({ delivery: "unknown", calls: null });
  } finally {
    down.clear();
  }
});

test("shown and missed appointments both receive text and Ruby categories within the selected dates", async () => {
  const originalAppointments = rows.clinic_appointments;
  const originalReminders = rows.appointment_reminders;
  rows.clinic_appointments = [
    ...originalAppointments,
    {
      ...a,
      id: "show",
      patient_name: "Arrived",
      clinic_id: "address",
      booked_at: created_at,
      outcome: "show",
    },
    {
      ...a,
      id: "later",
      patient_name: "Later",
      clinic_id: "address",
      booked_at: created_at,
      outcome: "show",
      appointment_date: "2026-12-19",
    },
  ];
  rows.appointment_reminders = [
    ...originalReminders,
    {
      ...contact,
      id: "show-reminder",
      appointment_id: "show",
      confirmation_last_reply: "Yes",
      confirmation_last_reply_at: before,
    },
  ];
  rows.appointment_ai_calls = [
    {
      id: "ruby",
      appointment_id: "show",
      revision: "new",
      created_at: before,
      ended_at: before,
      updated_at: before,
      answered: true,
      outcome: "confirmed",
      status: "ended",
    },
    {
      id: "old-ruby",
      appointment_id: "a",
      revision: "old",
      created_at: before,
      ended_at: before,
      updated_at: before,
      answered: true,
      outcome: "confirmed",
      status: "ended",
    },
  ];
  try {
    const r = await attendanceReport("hair", "custom", now, {
      from: "2026-12-18",
      through: "2026-12-18",
    });
    expect(r.attended).toBe(1);
    expect(r.shown).toHaveLength(1);
    expect(r.shown[0]).toMatchObject({
      name: "Arrived",
      textCategory: "replied",
      ruby: { category: "confirmed" },
    });
    expect(r.missed[0]).toMatchObject({
      textCategory: "silent",
      ruby: { category: "not_called" },
    });
    expect(r.days).toBe(1);
    down.add("appointment_ai_calls");
    const unavailable = await attendanceReport("hair", "month", now);
    expect(unavailable.shown[0].ruby.category).toBe("unknown");
    expect(unavailable.missed[0].ruby.category).toBe("unknown");
  } finally {
    rows.clinic_appointments = originalAppointments;
    rows.appointment_reminders = originalReminders;
    rows.appointment_ai_calls = [];
    down.clear();
  }
});
