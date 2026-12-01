import { expect, test } from "bun:test";
import { noticeSummary, rescheduleClientText, rescheduleFirmEmail } from "./reschedule-notice";

const matt = {
  clientName: "Matt McCosker",
  firmName: "Trilogy Law Group",
  firmPhone: "(07) 3156 1232",
  lawyerName: null,
  zoom: false,
  officeName: "Brisbane",
  officeAddress: "Level 4, 80 Ann Street, Brisbane, QLD 4000",
  previousDate: "2026-12-03",
  previousTime: "11:00am",
  date: "2026-12-04",
  time: "4:00pm",
};

test("client text: new time, address, firm phone, never 'family law'", () => {
  const text = rescheduleClientText(matt);
  expect(text).toBe(
    "Hi Matt, your free consultation with Trilogy Law Group has been rescheduled to Friday 4 December at 4:00pm.\n\nAddress: Level 4, 80 Ann Street, Brisbane, QLD 4000.\n\nIf anything changes, please call the firm on (07) 3156 1232.",
  );
  expect(text.toLowerCase()).not.toContain("family");
});

test("zoom client text has no address", () => {
  const text = rescheduleClientText({ ...matt, zoom: true });
  expect(text).toContain("over Zoom");
  expect(text).not.toContain("Address");
});

test("firm email shows previous and new time like Hair", () => {
  const email = rescheduleFirmEmail(matt);
  expect(email.subject).toBe("Consultation rescheduled — Matt McCosker");
  expect(email.text).toContain("Previous appointment: Thursday 3 December 2026 at 11:00am");
  expect(email.text).toContain("New appointment: Friday 4 December 2026 at 4:00pm");
  expect(email.text).toContain("Office: Brisbane — Level 4, 80 Ann Street, Brisbane, QLD 4000");
  expect(email.text).toContain("The client will receive a text");
});

test("summary flags anything not sent", () => {
  expect(noticeSummary({ text: { status: "sent" }, email: { status: "sent" } }).ok).toBe(true);
  const bad = noticeSummary({ text: { status: "sent" }, email: { status: "skipped", error: "The firm has no email address" } });
  expect(bad.ok).toBe(false);
  expect(bad.message).toContain("Firm email NOT sent: The firm has no email address");
});
