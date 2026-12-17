import { expect, test } from "bun:test";
import {
  bookingLink,
  callHowFromCalendly,
  enquiryDue,
  enquiryEmail,
  enquiryText,
  planSetterReminders,
  setterReminderStillUseful,
  setterReminderText,
} from "./firm-setter-texts";

const SYD = "Australia/Sydney";
const kinds = (p: { kind: string }[]) => p.map((r) => r.kind);
const local = (iso: string, zone = SYD) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: zone, weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(iso),
  );

test("a setter call booked a week out gets 3 days, day before and morning of — nothing else", () => {
  // Booked Mon 14 Dec 9am Sydney for Fri 18 Dec 2pm.
  const plan = planSetterReminders({ startsAt: "2026-12-18T03:00:00Z", zone: SYD, bookedAt: "2026-12-13T22:00:00Z" });
  expect(kinds(plan)).toEqual(["three_days", "day_before", "morning"]);
  expect(plan.map((p) => local(p.due_at))).toEqual(["Tue 15, 10:00", "Thu 17, 10:00", "Fri 18, 08:30"]);
});

test("3 days before a Wednesday call is a Sunday, so it moves to Friday", () => {
  // Booked Thu 10 Dec for Wed 16 Dec 2pm.
  const plan = planSetterReminders({ startsAt: "2026-12-16T03:00:00Z", zone: SYD, bookedAt: "2026-12-09T22:00:00Z" });
  expect(local(plan[0].due_at)).toBe("Fri 11, 10:00");
  expect(plan[0].kind).toBe("three_days");
});

test("a Monday call: 3 days before and day before are both Friday, so only the day-before text goes", () => {
  const plan = planSetterReminders({ startsAt: "2026-12-21T03:00:00Z", zone: SYD, bookedAt: "2026-12-14T22:00:00Z" });
  expect(kinds(plan)).toEqual(["day_before", "morning"]);
  expect(local(plan[0].due_at)).toBe("Fri 18, 10:00");
});

test("booked for later today: no reminders (no 30-minute text any more)", () => {
  // Booked 9am Tue for 2pm Tue.
  const plan = planSetterReminders({ startsAt: "2026-12-15T03:00:00Z", zone: SYD, bookedAt: "2026-12-14T22:00:00Z" });
  expect(kinds(plan)).toEqual([]);
});

test("an early call gets no morning text; a Perth firm is reminded in Perth time", () => {
  const plan = planSetterReminders({ startsAt: "2026-12-18T01:00:00Z", zone: "Australia/Perth", bookedAt: "2026-12-10T00:00:00Z" }); // 9am Perth
  expect(kinds(plan)).not.toContain("morning");
  expect(local(plan.find((p) => p.kind === "day_before")!.due_at, "Australia/Perth")).toBe("Thu 17, 10:00");
});

test("a late run never sends a stale reminder", () => {
  const start = "2026-12-18T03:00:00Z";
  const due = "2026-12-17T00:00:00Z";
  expect(setterReminderStillUseful("day_before", due, start, Date.parse(due) + 30 * 60_000)).toBe(true);
  expect(setterReminderStillUseful("day_before", due, start, Date.parse(due) + 3 * 3600_000)).toBe(false);
  expect(setterReminderStillUseful("thirty", "2026-12-18T02:30:00Z", start, Date.parse(start) + 60_000)).toBe(false);
});

test("setter texts never ask for YES", () => {
  for (const k of ["three_days", "day_before", "morning", "thirty"] as const)
    expect(setterReminderText(k, { contactName: "Sarah", senderName: "Sophie", startsAt: "2026-12-18T03:00:00Z", zone: SYD, how: { type: "we_call" }, now: Date.parse("2026-12-15T00:00:00Z") })).not.toMatch(/YES|another time/);
});

test("no setter text ever names Peter", () => {
  const kinds = ["three_days", "day_before", "morning", "thirty"] as const;
  for (const k of kinds)
    for (const how of [{ type: "we_call" }, { type: "unknown" }] as const)
      expect(setterReminderText(k, { contactName: "Sarah", senderName: "Sophie", startsAt: "2026-12-18T03:00:00Z", zone: SYD, how, now: Date.parse("2026-12-15T00:00:00Z") })).not.toContain("Peter");
});

test("reminder wording says how the call happens", () => {
  const base = { contactName: "Sarah Jones", senderName: "Sophie", startsAt: "2026-12-18T03:00:00Z", zone: SYD, now: Date.parse("2026-12-17T00:00:00Z") };
  const noShow = "If you can't make it, please let me know as soon as you can, as no-shows heavily impact our schedule.";
  expect(setterReminderText("day_before", { ...base, how: { type: "we_call" } })).toBe(
    `Hi Sarah,\nJust confirming your discovery call with us tomorrow at 2pm. We'll call you on this number. ${noShow}\nSophie\nBOLD`,
  );
  expect(setterReminderText("three_days", { ...base, now: Date.parse("2026-12-14T23:00:00Z"), how: { type: "we_call" } })).toContain(
    "Just confirming your discovery call with us on Fri, 18 Dec at 2pm.",
  );
  expect(setterReminderText("morning", { ...base, now: Date.parse("2026-12-17T21:30:00Z"), how: { type: "link", url: "https://zoom.us/j/1" } })).toBe(
    `Hi Sarah,\nJust confirming your discovery call with us today at 2pm. Join here: https://zoom.us/j/1 ${noShow}\nSophie\nBOLD`,
  );
});

test("Calendly locations map to how the call happens", () => {
  expect(callHowFromCalendly({ type: "outbound_call", location: "+61400000000" })).toEqual({ type: "we_call" });
  expect(callHowFromCalendly({ type: "google_conference", join_url: "https://meet.google.com/abc" })).toEqual({ type: "link", url: "https://meet.google.com/abc" });
  expect(callHowFromCalendly({ type: "zoom", join_url: "http://bad" })).toEqual({ type: "unknown" });
  expect(callHowFromCalendly(null)).toEqual({ type: "unknown" });
});

test("enquiry message: 5 minutes after, never after an hour; link prefilled", () => {
  const created = "2026-12-15T00:00:00Z";
  expect(enquiryDue(created, Date.parse(created) + 4 * 60_000)).toBe(false);
  expect(enquiryDue(created, Date.parse(created) + 5 * 60_000)).toBe(true);
  expect(enquiryDue(created, Date.parse(created) + 61 * 60_000)).toBe(false);
  const link = bookingLink({ firstName: "Sarah", lastName: "Jones", email: "Sarah@Firm.com.au" });
  expect(link).toBe("https://calendly.com/paypershowcall/discovery-call?name=Sarah+Jones&email=sarah%40firm.com.au");
  const text = enquiryText({ firstName: "Sarah", senderName: "Sophie", link });
  expect(text).toBe(`Hi Sarah,\nThank you for your enquiry about our pay-per-show model for vetted family law clients. Please book a time here that suits: ${link}\nSophie\nBOLD`);
  expect(text).toContain(link);
  expect(text).not.toMatch(/won'?t call|will not call|don'?t call/i);
  const mail = enquiryEmail({ firstName: "Sarah", firmName: "Jones Family Law", senderName: "Sophie", link });
  expect(mail.text).toContain("Sophie\nBOLD");
  expect(mail.text).not.toContain("Peter");
  expect(enquiryEmail({ firstName: null, firmName: null, senderName: "", link }).text).toContain("The team\nBOLD");
  expect(mail.text).toContain("Thank you for your enquiry about our pay-per-show model for vetted family law clients.");
  expect(mail.html).toContain('href="https://calendly.com/paypershowcall/discovery-call?name=Sarah+Jones&amp;email=sarah%40firm.com.au"');
});
