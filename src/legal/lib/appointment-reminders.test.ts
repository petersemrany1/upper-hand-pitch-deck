import { expect, test } from "bun:test";
import {
  defaultReminderSettings,
  localInstant,
  nextLegalReminder,
  planReminders,
  reminderWindowEnded,
} from "./appointment-reminders";
import type { Attendance, ReminderJob } from "./appointment-reminders";

const settings = {
  ...defaultReminderSettings("test"),
  timezone: "Australia/Brisbane",
};
const state: Attendance = {
  appointment_id: "booking",
  booking_version: "current",
  booking_changed_at: "2026-11-20T00:00:00Z",
  status: "unrequested",
  called_at: null,
  confirmed_at: null,
  latest_reply: null,
  latest_reply_at: null,
  call_outcome: null,
  reason: null,
};
const friday = (time: string) =>
  localInstant("2026-11-27", time, settings.timezone);
const job = (kind: ReminderJob["kind"], at: Date): ReminderJob => ({
  id: kind,
  appointment_id: "booking",
  booking_version: "current",
  kind,
  due_at: at.toISOString(),
  state: "sent",
  claimed_at: at.toISOString(),
  sent_at: at.toISOString(),
  twilio_sid: null,
  from_phone: null,
  to_phone: null,
  delivery_status: "delivered",
  last_error: null,
});
const action = (now: Date, jobs: ReminderJob[] = [], s: Attendance = state) =>
  nextLegalReminder("2026-11-30", "2:30 PM", s, settings, jobs, now);
const awaiting = { ...state, status: "awaiting" as const };
const sent = [
  job("request", friday("09:00")),
  job("followup", friday("13:00")),
];
test("Monday booking uses Friday in Brisbane and the Sydney team email window", () => {
  expect(action(friday("08:59"))).toBeNull();
  expect(action(friday("09:00"))).toBe("request");
  expect(action(friday("13:00"), sent.slice(0, 1), awaiting)).toBe("followup");
  expect(action(friday("15:29"), sent, awaiting)).toBeNull();
  expect(action(friday("15:30"), sent, awaiting)).toBe("call");
  expect(action(friday("16:00"), sent, awaiting)).toBeNull();
  expect(action(friday("15:30"), sent.slice(0, 1), awaiting)).toBeNull();
  expect(
    action(friday("13:00"), [job("request", friday("12:00"))], awaiting),
  ).toBeNull();
});
test("confirmed, reviewed and staff-handled bookings stop every reminder, including Sunday", () => {
  const sunday = localInstant("2026-11-29", "09:00", settings.timezone);
  expect(action(sunday, sent, awaiting)).toBe("1d");
  for (const status of ["confirmed", "review", "needs_call"] as const)
    expect(action(sunday, sent, { ...state, status })).toBeNull();
  expect(
    action(friday("15:30"), sent, {
      ...awaiting,
      called_at: friday("14:00").toISOString(),
    }),
  ).toBeNull();
});
test("activation, closures, rescheduling and expiry never send missed prompts in a burst", () => {
  const cfg = { ...settings, closure_dates: ["2026-11-27"] };
  const plan = planReminders({
    date: "2026-11-30",
    time: "14:30",
    changedAt: state.booking_changed_at,
    settings: cfg,
  });
  expect(plan.find((j) => j.kind === "request")?.due_at).toBe(
    localInstant("2026-11-26", "09:00", cfg.timezone).toISOString(),
  );
  expect(
    planReminders({
      date: "2026-11-30",
      time: "14:30",
      changedAt: "2026-11-29T20:00:00Z",
      settings,
    }).map((j) => j.kind),
  ).toEqual([]);
  expect(
    reminderWindowEnded(
      "call",
      friday("15:30").toISOString(),
      friday("16:00"),
      settings,
    ),
  ).toBe(true);
  expect(
    action(friday("09:01"), [], {
      ...state,
      booking_changed_at: friday("09:00").toISOString(),
    }),
  ).toBeNull();
});
