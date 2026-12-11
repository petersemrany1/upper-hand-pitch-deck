import { test, expect } from "bun:test";
import { looksLikeYes, nextRubyAttempt, rubySlots, rubyMayCallNow, spokenTime, spokenDay, spreadTimes, consultantTitle, zonedTime, speakableFirstName, rubyVariables, offerableTimes, type RubyBooking } from "./ruby-calls";
import { nextReminderAction, type ReminderSettings } from "../../supabase/functions/_shared/appointment-confirmation";
import { wasAnswered } from "./ruby-calls.server";

const TZ = "Australia/Sydney";
// 2026-12-10 is a Thursday. Sydney is UTC+11 in December.
const at = (local: string) => new Date(`${local}:00+11:00`);
function booking(patch: Partial<RubyBooking> = {}): RubyBooking {
  return { status: "confirmed", booking_date: "2026-12-10", booking_time: "10:00", schedule_changed_at: null, created_at: "2026-12-01T00:00:00Z",
    confirmation_revision: "r1", confirmation_state: "awaiting_reply", confirmation_requested_at: "2026-12-08T09:00:00+11:00", confirmation_followup_at: "2026-12-08T13:00:00+11:00",
    confirmation_email_at: null, confirmation_ack_at: null, confirmation_confirmed_at: null, confirmation_method: null, confirmation_reason: null,
    confirmation_last_reply: null, confirmation_last_reply_at: null, confirmation_call_result: null, confirmation_last_call_at: null, ...patch };
}

test("Thursday booking: two calls, Tue 3pm then Wed 10am", () => {
  expect(rubySlots("2026-12-10", "NSW")).toEqual([{ date: "2026-12-08", minute: 900 }, { date: "2026-12-09", minute: 600 }]);
});
test("Tuesday booking: confirmation day moves off Sunday to Saturday 3pm, then Monday 10am", () => {
  expect(rubySlots("2026-12-15", "NSW")).toEqual([{ date: "2026-12-12", minute: 900 }, { date: "2026-12-14", minute: 600 }]);
});
test("a text that reads as yes", () => {
  for (const yes of ["Yes", "yes!", "Yep see you then", "Yeah I'll be there", "Confirmed thanks", "ok", "Still coming tomorrow 9am"]) expect(looksLikeYes(yes)).toBe(true);
  for (const no of ["No", "Yes but can I move it?", "Sorry can't make it", "Where is the clinic?", "Cancel", "", null]) expect(looksLikeYes(no)).toBe(false);
});
test("never calls on a public holiday or outside calling hours", () => {
  expect(rubyMayCallNow("2026-12-25", 600, "NSW")).toBe(false);
  expect(rubyMayCallNow("2026-12-13", 600, "NSW")).toBe(false); // Sunday
  expect(rubyMayCallNow("2026-12-12", 17 * 60, "NSW")).toBe(false); // Saturday after 4:45
  expect(rubyMayCallNow("2026-12-09", 8 * 60 + 59, "NSW")).toBe(false);
  expect(rubyMayCallNow("2026-12-09", 19 * 60 + 50, "NSW")).toBe(false);
  expect(rubyMayCallNow("2026-12-09", 19 * 60, "NSW")).toBe(true);
});
test("attempts follow the slots, with gaps, and stop on confirmation or a reply", () => {
  expect(nextRubyAttempt(booking(), [], TZ, "NSW", at("2026-12-08T14:59"))).toBeNull();
  expect(nextRubyAttempt(booking(), [], TZ, "NSW", at("2026-12-08T15:00"))).toBe(1);
  const first = [{ attempt: 1, status: "ended", created_at: at("2026-12-08T15:00").toISOString() }];
  expect(nextRubyAttempt(booking(), first, TZ, "NSW", at("2026-12-08T17:00"))).toBeNull(); // no second call the same day
  expect(nextRubyAttempt(booking(), first, TZ, "NSW", at("2026-12-09T09:59"))).toBeNull();
  expect(nextRubyAttempt(booking(), first, TZ, "NSW", at("2026-12-09T10:00"))).toBe(2);
  expect(nextRubyAttempt(booking(), [{ ...first[0], status: "ongoing" }], TZ, "NSW", at("2026-12-09T10:00"))).toBeNull();
  expect(nextRubyAttempt(booking({ confirmation_state: "confirmed" }), [], TZ, "NSW", at("2026-12-08T15:00"))).toBeNull();
  expect(nextRubyAttempt(booking({ confirmation_state: "needs_call", confirmation_reason: "patient_reply" }), [], TZ, "NSW", at("2026-12-08T15:00"))).toBeNull();
  expect(nextRubyAttempt(booking({ confirmation_state: "needs_call", confirmation_reason: "ai_follow_up" }), [], TZ, "NSW", at("2026-12-08T15:00"))).toBeNull();
  const two = [1, 2].map(attempt => ({ attempt, status: "ended", created_at: "2026-12-08T00:00:00Z" }));
  expect(nextRubyAttempt(booking(), two, TZ, "NSW", at("2026-12-09T14:00"))).toBeNull();
});
test("no calls on the consultation day, or within two hours of a booking being made or moved", () => {
  expect(nextRubyAttempt(booking(), [], TZ, "NSW", at("2026-12-10T09:00"))).toBeNull();
  expect(nextRubyAttempt(booking({ schedule_changed_at: at("2026-12-08T14:00").toISOString() }), [], TZ, "NSW", at("2026-12-08T15:30"))).toBeNull();
  expect(nextRubyAttempt(booking({ schedule_changed_at: at("2026-12-08T14:00").toISOString() }), [], TZ, "NSW", at("2026-12-08T16:00"))).toBe(1);
});
test("short-notice booking made the day before gets called once settled", () => {
  const late = booking({ created_at: at("2026-12-09T09:00").toISOString(), confirmation_state: "not_requested", confirmation_requested_at: null, confirmation_followup_at: null });
  expect(nextRubyAttempt(late, [], TZ, "NSW", at("2026-12-09T11:05"))).toBe(1);
});
test("with Ruby on, the YES text goes two days before and the call-alert email never fires", () => {
  const settings: ReminderSettings = { clinic_id: "c", mode: "confirmation", timezone: TZ, normal_send_time: "13:00", alert_email: "x@example.test", call_days: [1, 2, 3, 4, 5], closed_dates: [], updated_at: "v", ai_calls: true };
  const row = { ...booking({ confirmation_state: "not_requested", confirmation_requested_at: null, confirmation_followup_at: null }), id: "r", three_day_sms_sent: true, twentyfour_hour_sms_sent: false };
  expect(nextReminderAction(row, settings, at("2026-12-08T09:05"))).toBe("request");
  const waiting = { ...booking(), id: "r", three_day_sms_sent: true, twentyfour_hour_sms_sent: true };
  expect(nextReminderAction(waiting, settings, at("2026-12-08T16:40"))).toBeNull();
  expect(nextReminderAction(waiting, { ...settings, ai_calls: false }, at("2026-12-09T16:40"))).toBe("call_email");
});
test("spoken wording", () => {
  expect(spokenTime("10:00")).toBe("10 am");
  expect(spokenTime("14:30")).toBe("2:30 pm");
  expect(spokenTime("12:15")).toBe("12:15 pm");
  expect(spokenDay("2026-12-10", "2026-12-09")).toBe("tomorrow");
  expect(spokenDay("2026-12-10", "2026-12-08")).toBe("Thursday");
  expect(spokenDay("2026-12-22", "2026-12-08")).toBe("Tuesday the 22nd of December");
  expect(spreadTimes(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00"], 3)).toEqual(["09:00", "10:30", "12:00"]);
});
test("answered means a person spoke, not voicemail", () => {
  expect(wasAnswered({ call_id: "x", transcript: "Agent: Hi\nUser: yeah all good" })).toBe(true);
  expect(wasAnswered({ call_id: "x", transcript: "Agent: Hi\nUser: hello", disconnection_reason: "voicemail_reached" })).toBe(false);
  expect(wasAnswered({ call_id: "x", transcript: "Agent: Hi", disconnection_reason: "user_hangup" })).toBe(false);
});

test("a requested callback overrides the slots and the gap, and allows calls past two", () => {
  const cb = [{ attempt: 1, status: "ended", created_at: at("2026-12-08T15:00").toISOString(), callback_at: at("2026-12-08T15:40").toISOString() }];
  expect(nextRubyAttempt(booking(), cb, TZ, "NSW", at("2026-12-08T15:30"))).toBeNull();
  expect(nextRubyAttempt(booking(), cb, TZ, "NSW", at("2026-12-08T15:40"))).toBe(2);
  const two = [{ attempt: 1, status: "ended", created_at: at("2026-12-08T15:00").toISOString() }]
    .concat([{ attempt: 2, status: "ended", created_at: at("2026-12-09T10:00").toISOString(), callback_at: at("2026-12-09T17:00").toISOString() } as never]);
  expect(nextRubyAttempt(booking(), two, TZ, "NSW", at("2026-12-09T17:01"))).toBe(3);
  const capped = [1, 2, 3].map(attempt => ({ attempt, status: "ended", created_at: at("2026-12-08T15:00").toISOString() }))
    .concat([{ attempt: 4, status: "ended", created_at: at("2026-12-09T14:00").toISOString(), callback_at: at("2026-12-09T17:00").toISOString() } as never]);
  expect(nextRubyAttempt(booking(), capped, TZ, "NSW", at("2026-12-09T17:01"))).toBeNull();
});
test("doctor only when the consultant is one", () => {
  expect(consultantTitle("Dr Sam Lee")).toBe("the doctor");
  expect(consultantTitle("Debra Best — Hair Regrowth Specialist")).toBe("the specialist");
  expect(consultantTitle("Sam Lee — Hair Transplant Surgeon")).toBe("the doctor");
});
test("clinic local time to UTC", () => {
  expect(zonedTime("2026-12-08", "17:00", "Australia/Sydney").toISOString()).toBe("2026-12-08T06:00:00.000Z");
  expect(zonedTime("2026-12-08", "17:00", "Australia/Perth").toISOString()).toBe("2026-12-08T09:00:00.000Z");
});

test("names Ruby can't say properly are skipped", () => {
  expect(speakableFirstName("MIKE smith")).toBe("Mike");
  expect(speakableFirstName("josé")).toBe("José");
  expect(speakableFirstName("Mary-anne")).toBe("Mary-Anne");
  for (const bad of ["mike123", "J", "Mr", "Dr.", "test", "", null, "李", "Xzq", "Brrrt", "ok!"]) expect(speakableFirstName(bad)).toBe("");
});
test("call variables: NONE for an odd name, parking falls back to out the front", () => {
  const base = { bookingDate: "2026-12-10", bookingTime: "10:00", today: "2026-12-08", clinicName: "C", clinicAddress: "A", clinicPhone: "P", consultantName: "Dr Sam" };
  expect(rubyVariables({ ...base, firstName: "mike123" }).first_name).toBe("NONE");
  expect(rubyVariables({ ...base, firstName: "Mike" }).parking).toBe("Yes, there's parking out the front.");
  expect(rubyVariables({ ...base, firstName: "Mike", parking: "Street parking on Smith St" }).parking).toBe("Street parking on Smith St");
});
test("offered times carry the full date so Ruby can repeat it back", () => {
  expect(offerableTimes([{ date: "2026-12-15", times: ["14:30"] }], "2026-12-08")[0].full_date).toBe("Tuesday the 15th of December");
});

test("switched on late: missed earlier-day slots are skipped, not stacked into one day", () => {
  // Tuesday 8 Dec booking: its Saturday slot passed before Ruby was on. Monday gets only its 10am call.
  const tue = booking({ booking_date: "2026-12-08", confirmation_state: "not_requested", confirmation_requested_at: null, confirmation_followup_at: null });
  expect(nextRubyAttempt(tue, [], TZ, "NSW", at("2026-12-07T09:05"))).toBeNull();
  expect(nextRubyAttempt(tue, [], TZ, "NSW", at("2026-12-07T10:00"))).toBe(1);
  const one = [{ attempt: 1, status: "ended", created_at: at("2026-12-07T10:00").toISOString() }];
  expect(nextRubyAttempt(tue, one, TZ, "NSW", at("2026-12-07T12:00"))).toBeNull();
  expect(nextRubyAttempt(tue, one, TZ, "NSW", at("2026-12-07T14:00"))).toBeNull();
});
