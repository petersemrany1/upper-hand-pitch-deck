import { expect, test } from "bun:test";
import {
  selectBookings,
  inspect,
  summarise,
  startDate,
  hour,
  type Booking,
} from "./model";
import {
  delivery,
  smsHistory,
  type TextItem,
} from "../ad-doctor/visit-history";
import type { History } from "../ad-doctor/visit-messages.server";

const today = "2026-12-22",
  now = new Date("2026-12-22T02:00:00Z");
const booked = "2026-12-02T00:00:00Z";
const row = (id: string, overrides: Partial<Booking> = {}): Booking => ({
  id,
  name: "Example",
  location: "Sydney",
  rep: "Staff",
  place: "a",
  firm_id: "a",
  status: "",
  lead_id: id,
  booked_at: booked,
  created_at: booked,
  appointment_date: "2026-12-15",
  appointment_time: "10:30am",
  outcome: "show",
  disqualified_at: null,
  zone: "Australia/Sydney",
  ...overrides,
});
test("uses appointment dates, clinic time, explicit results, valid bookings and 48 real hours", () => {
  const selected = selectBookings(
    [
      row("a"),
      row("a"),
      row("b", { outcome: "proceeded" }),
      row("c", { outcome: "noshow" }),
      row("old", { appointment_date: "2026-11-30" }),
      row("cancel", { status: "cancelled" }),
      row("d", { disqualified_at: booked }),
      row("e", { outcome: null }),
      row("now", {
        appointment_date: today,
        appointment_time: "13:00:00",
        outcome: null,
      }),
      row("early", {
        appointment_date: today,
        appointment_time: "11:00am",
        zone: "Australia/Perth",
        outcome: "noshow",
      }),
      row("perth", {
        appointment_date: today,
        appointment_time: "11:00am",
        zone: "Australia/Perth",
        outcome: null,
      }),
      row("unknown", { appointment_date: today, appointment_time: null }),
      row("future", {
        appointment_date: "2026-12-24",
        appointment_time: "13:01",
        outcome: null,
      }),
      row("edge", {
        appointment_date: "2026-12-24",
        appointment_time: "13:00",
        outcome: null,
      }),
    ],
    "hair",
    today,
    "2026-12-01",
    now,
  );
  expect(selected.attended.map((v) => v.id)).toEqual(["a", "b"]);
  expect(selected.missed.map((v) => v.id)).toEqual(["c"]);
  expect(selected.upcoming.map((v) => v.id)).toEqual(["now", "perth", "edge"]);
  expect(selected.uncertain.map((v) => v.id)).toEqual(["unknown"]);
  expect(selected.unmarked.map((v) => v.id)).toEqual(["e"]);
});
test("Legal keeps the latest missed client per firm and distinguishes recovery from a later booking", () => {
  const miss = { lead_id: "same", outcome: null, status: "no_show" };
  const x = selectBookings(
    [
      row("first", miss),
      row("latest", { ...miss, appointment_date: "2026-12-18" }),
      row("b", { ...miss, firm_id: "b", place: "b" }),
      row("c", {
        lead_id: "same",
        outcome: "signed",
        appointment_date: "2026-12-19",
      }),
      row("later", {
        lead_id: "same",
        firm_id: "b",
        place: "b",
        outcome: null,
        appointment_date: "2027-02-02",
      }),
    ],
    "legal",
    today,
    "2026-12-01",
    now,
  );
  expect(x.missed.map((v) => v.id)).toEqual(["latest", "b"]);
  expect(x.later(x.missed[0])).toBe("Attended later");
  expect(x.later(x.missed[1])).toBe("Booked again");
});
test("goals use the same denominator with whole-visit rounding, including no data", () => {
  expect(summarise(0, 0).rate).toBeNull();
  expect(summarise(17, 3).targets.map((t) => t.gap)).toEqual([0, 1]);
  expect(summarise(8, 3).targets.map((t) => t.gap)).toEqual([2, 2]);
  expect(summarise(18, 2).targets.map((t) => t.gap)).toEqual([0, 0]);
  expect(startDate(today, "week")).toBe("2026-12-16");
  expect(startDate(today, "month")).toBe("2026-12-01");
  expect(startDate(today, "30")).toBe("2026-11-23");
});
const at = +now - hour;
const item = (
  hours: number,
  status = "delivered",
  body = "Reminder",
  kind: TextItem["kind"] = delivery(status, true),
): TextItem => ({
  at: new Date(at + hours * hour).toISOString(),
  status,
  body,
  kind,
});
const history = (
  items: TextItem[],
  confirmed?: string,
  reason: string | null = null,
): History => ({
  sms: smsHistory(items),
  visit: at,
  start: Date.parse(booked),
  end: +now,
  confirmation: {
    state: confirmed ? "confirmed" : "awaiting",
    method: "sms",
    reason,
    changed: null,
    at: confirmed ?? null,
    call: null,
    calledAt: null,
  },
});
const past = (h?: History) => inspect(h, at, +now, false, null);
test("a provider acceptance, sent event, ACK, failure and missing feed are different", () => {
  for (const status of ["accepted", "sent", "queued", "unknown", ""])
    expect(past(history([item(-3, status)])).delivery).toBe("unverified");
  expect(past(history([item(-3, "delivered", "Thanks", "ack")])).delivery).toBe(
    "missing",
  );
  expect(past(history([item(-3, "undelivered (30003)")])).delivery).toBe(
    "failed",
  );
  expect(past(history([])).delivery).toBe("missing");
  expect(past().delivery).toBe("unknown");
  expect(past(history([item(-3, "failed"), item(-2)]))).toMatchObject({
    delivery: "delivered",
    failed: 1,
    group: "silent",
  });
});
test("later explanations never count as earlier confirmations or replies", () => {
  const after = item(0.5, "", "Sorry I missed it. I was sick.", "reply");
  expect(past(history([item(-4), after], after.at))).toMatchObject({
    group: "silent",
    replies: 0,
    confirmation: null,
    highlight: after,
  });
  expect(past(history([item(-2, "", "Yes", "reply")]))).toMatchObject({
    group: "replied",
    confirmation: null,
  });
  expect(inspect(history([item(-2)]), null, +now, false, null).delivery).toBe(
    "unknown",
  );
});
test("a new cancellation request overrides a prior YES, a resolved concern does not", () => {
  const confirm = item(-4, "", "Yes", "reply"),
    cancel = item(-1, "", "Can we reschedule?", "inbound");
  expect(past(history([item(-6), confirm, cancel], confirm.at))).toMatchObject({
    group: "change",
    confirmation: "SMS",
    highlight: cancel,
  });
  expect(past(history([cancel], item(-0.5).at)).group).toBe("confirmed");
});
test("prioritises near-term and failed visits, holds recent sends, respects opt-outs and excludes confirmations", () => {
  const next = (h: History, n = 8) =>
    inspect(h, +now + n * hour, +now, true, null);
  expect(next(history([]), 36).queue).toBe("watch");
  expect(next(history([item(-1, "failed")]), 36).queue).toBe("action");
  expect(next(history([item(0.5)])).queue).toBe("watch");
  expect(next(history([item(-4)])).queue).toBe("action");
  expect(next(history([item(-5)], item(-4).at)).queue).toBe("confirmed");
  expect(next(history([], undefined, "ai_cancel_request")).risk).toBe(
    "Review their request",
  );
  expect(next(history([item(-1, "", "STOP", "reply")])).action).toContain(
    "Do not text",
  );
  expect(
    next(history([], undefined, "Client opted out of reminder texts")).group,
  ).toBe("restricted");
});

test("a request about distance and a polite reschedule get surfaced without inventing a cause", () => {
  expect(
    past(history([item(-2, "", "Is there a clinic closer to me?", "reply")])),
  ).toMatchObject({ group: "location", risk: "Check the location" });
  expect(
    past(
      history([item(-2, "", "Can I please reschedule for Friday?", "reply")]),
    ).group,
  ).toBe("change");
  expect(
    past(history([item(-2, "", "No worries, thanks", "reply")])).group,
  ).toBe("replied");
});
