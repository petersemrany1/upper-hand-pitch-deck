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
test("Brisbane Friday YES for Monday, never a second prompt that afternoon", () => {
  expect(action(friday("08:59"))).toBeNull();
  expect(action(friday("09:00"))).toBe("request");
  for (const time of ["10:00", "13:00", "15:30", "16:00"]) expect(action(friday(time), sent.slice(0,1), awaiting)).toBeNull();
});
test("day-before details or a final request, never both, no replay", () => {
  const sun = localInstant("2026-11-29","09:00",settings.timezone);
  const first = sent.slice(0,1);
  expect(action(sun,first,awaiting)).toBe("followup");
  expect(action(sun,first,{...state,status:"needs_call",call_outcome:"no_answer",called_at:friday("14:00").toISOString()})).toBe("followup");
  expect(action(sun,first,{...state,status:"review",latest_reply_at:friday("10:00").toISOString()})).toBeNull();
  expect(action(sun,sent,awaiting)).toBeNull();
  const yes = {...state,status:"confirmed" as const,confirmed_at:friday("09:15").toISOString()};
  expect(action(sun,first,yes)).toBe("1d");
  expect(action(sun,[...first,job("1d",sun)],yes)).toBeNull();
  expect(action(sun,[job("request",sun)],awaiting)).toBeNull();
  const planned = (s:Attendance, sentRequest?:string) => planReminders({date:"2026-11-30",time:"14:30",changedAt:s.booking_changed_at,settings,state:s,sentRequest});
  expect(planned(state).map(p=>p.kind)).toEqual(["request"]);
  expect(planned(yes,first[0].sent_at!).map(p=>p.kind)).toEqual(["1d"]);
  expect(planned(awaiting,first[0].sent_at!).map(p=>p.kind)).toEqual(["followup"]);
});
test("closed days and a booking made after the early checkpoint fall back to the day before", () => {
  const plan = (changedAt:string,closed:string[]=[])=>planReminders({date:"2026-11-30",time:"14:30",changedAt,settings:{...settings,closure_dates:closed}});
  const sun=localInstant("2026-11-29","09:00",settings.timezone);
  for(const jobs of [plan(state.booking_changed_at,["2026-11-27"]),plan(friday("14:00").toISOString())])
    expect(jobs).toEqual([{kind:"request",due_at:sun.toISOString()}]);
  expect(plan("2026-11-29T20:00:00Z")).toEqual([]);
  expect(reminderWindowEnded("request",friday("09:00").toISOString(),friday("15:00"),settings)).toBe(true);
  expect(action(friday("09:01"),[],{...state,booking_changed_at:friday("09:00").toISOString()})).toBeNull();
});
