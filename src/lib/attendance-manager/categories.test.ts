import { expect, test } from "bun:test";
import { rubyCategory, textCategory, type RubyCall } from "./categories";
import { inspect, reportRange, selectBookings, type Booking } from "./model";
import { smsHistory } from "../ad-doctor/visit-history";
import type { History } from "../ad-doctor/visit-messages.server";

const visit = Date.parse("2026-12-20T00:00:00Z"),
  now = visit + 86400000;
const at = (hour: number) => new Date(visit + hour * 3600000).toISOString();
const history: History = {
  start: visit - 4 * 86400000,
  end: now,
  visit,
  sms: smsHistory([]),
  confirmation: {
    revision: "current",
    at: null,
    method: null,
    state: "awaiting",
    reason: null,
    call: null,
    calledAt: null,
    changed: null,
  },
};
const call = (hour: number, patch: Partial<RubyCall> = {}): RubyCall => ({
  id: String(hour),
  appointment_id: "a",
  revision: "current",
  status: "ended",
  created_at: at(hour),
  ended_at: at(hour + 0.05),
  updated_at: at(hour + 0.05),
  answered: false,
  outcome: null,
  disconnection_reason: "dial_no_answer",
  ...patch,
});
const category = (calls: RubyCall[] | undefined, h = history) =>
  rubyCategory(true, calls, h, visit, now).category;

test("Ruby folders distinguish an attempt, an answer, a promise and a changed intention", () => {
  const noAnswer = call(-3),
    confirmed = call(-2, { answered: true, outcome: "confirmed" });
  expect(category([noAnswer])).toBe("unanswered");
  expect(category([noAnswer, call(-2, { answered: true })])).toBe("answered");
  expect(category([confirmed, noAnswer, call(-1)])).toBe("confirmed");
  expect(
    category([
      confirmed,
      call(-1, { outcome: "cancel_request", answered: true }),
    ]),
  ).toBe("cancel");
  for (const [outcome, expected] of [
    ["callback", "callback"],
    ["wants_person", "person"],
    ["wrong_number", "wrong_number"],
    ["follow_up", "answered"],
    ["rescheduled", "rescheduled"],
  ])
    expect(category([call(-1, { outcome, answered: true })])).toBe(expected);
});
test("unavailable histories and failed calls never become did-not-answer", () => {
  expect(category(undefined)).toBe("unknown");
  expect(category([])).toBe("not_called");
  expect(category([call(-2, { status: "failed" })])).toBe("failed");
  expect(category([call(-2, { disconnection_reason: "dial_failed" })])).toBe(
    "failed",
  );
  expect(category([call(-2, { answered: null })])).toBe("unknown");
  expect(rubyCategory(true, [], undefined, visit, now).category).toBe(
    "unknown",
  );
  expect(rubyCategory(true, [], history, null, now).category).toBe("unknown");
  expect(rubyCategory(false, undefined, undefined, visit, now).category).toBe(
    "not_used",
  );
});
test("Ruby evidence excludes old revisions, later promises and unfinished conversations", () => {
  expect(
    category([
      call(-2, { outcome: "confirmed", revision: "old" }),
      call(1, { outcome: "confirmed" }),
    ]),
  ).toBe("not_called");
  expect(category([call(-1, { outcome: "confirmed", ended_at: at(1) })])).toBe(
    "unknown",
  );
  expect(category([call(-1)], { ...history, confirmation: undefined })).toBe(
    "unknown",
  );
  const moved: History = {
    ...history,
    confirmation: {
      ...history.confirmation!,
      call: "ai_rescheduled",
      calledAt: at(-2),
      at: at(-2),
      state: "confirmed",
    },
  };
  expect(
    category([call(-2, { outcome: "rescheduled", revision: "old" })], moved),
  ).toBe("rescheduled");
  expect(
    category([], {
      ...moved,
      confirmation: { ...moved.confirmation!, calledAt: at(1) },
    }),
  ).toBe("not_called");
  expect(
    category([], {
      ...moved,
      confirmation: { ...moved.confirmation!, call: "confirmed" },
    }),
  ).toBe("not_called");
});
test("text categories distinguish actual replies, late replies, failed delivery and absent evidence", () => {
  const items = [
    {
      at: at(-2),
      kind: "reminder" as const,
      body: "Please confirm",
      status: "delivered",
    },
  ];
  const classify = (h?: History) =>
    textCategory(inspect(h, visit, now, false, null));
  expect(classify()).toBe("unknown");
  expect(classify(history)).toBe("missing");
  expect(classify({ ...history, sms: smsHistory(items) })).toBe("silent");
  expect(
    classify({
      ...history,
      sms: smsHistory([{ ...items[0], status: "failed" }]),
    }),
  ).toBe("failed");
  expect(
    classify({
      ...history,
      sms: smsHistory([...items, { at: at(-1), kind: "reply", body: "Yes" }]),
    }),
  ).toBe("replied");
  expect(
    classify({
      ...history,
      sms: smsHistory([...items, { at: at(1), kind: "reply", body: "Sorry" }]),
    }),
  ).toBe("silent");
});
test("date presets and custom bounds use appointment dates with inclusive endpoints", () => {
  expect(reportRange("2026-12-22", "last-month")).toEqual({
    from: "2026-11-01",
    through: "2026-11-30",
  });
  expect(reportRange("2026-01-01", "yesterday")).toEqual({
    from: "2025-12-31",
    through: "2025-12-31",
  });
  for (const range of [
    undefined,
    { from: "2026-02-30", through: "2026-03-01" },
    { from: "2026-12-21", through: "2026-12-20" },
    { from: "2026-12-20", through: "2027-01-01" },
    { from: "2020-01-01", through: "2026-12-20" },
  ])
    expect(() => reportRange("2026-12-22", "custom", range)).toThrow();
  const range = reportRange("2026-12-22", "custom", {
    from: "2026-12-18",
    through: "2026-12-20",
  });
  const rows = ["17", "18", "20", "21"].map(
    (d) =>
      ({
        id: d,
        lead_id: d,
        booked_at: "2026-12-01",
        created_at: "2026-12-01",
        appointment_date: "2026-12-" + d,
        appointment_time: "10:00",
        outcome: "noshow",
        status: "",
        disqualified_at: null,
        name: d,
        place: "clinic",
        location: "Clinic",
        rep: "Rep",
        zone: "Australia/Sydney",
      }) as Booking,
  );
  expect(
    selectBookings(
      rows,
      "hair",
      "2026-12-22",
      range.from,
      new Date(now + 86400000),
      range.through,
    ).missed.map((v) => v.id),
  ).toEqual(["18", "20"]);
});
