import { expect, test } from "bun:test";
import { bookingEmail } from "./firm-meeting-email";

const meeting = {
  contact_name: "Alex Example", contact_email: "alex@example.com", title: "BOLD intro",
  starts_at: "2026-12-08T08:00:00Z", zone: "Australia/Sydney", meet_url: "https://meet.google.com/abc-defg-hij",
};
test("confirmation names the invitee and gives the Sydney local time and direct join link", () => {
  const mail = bookingEmail(meeting, "alex@example.com", "sender@example.com", "host@example.com");
  expect(mail?.text).toStartWith("Hi Alex,");
  expect(mail?.text).toMatch(/Tuesday.*8 December 2026.*7:00\s*pm/i);
  expect(mail?.text).toContain("7:00 pm Sydney time");
  expect(mail?.text).toContain(meeting.meet_url);
  expect(mail?.replyTo).toBe("host@example.com");
});
test("additional guests receive their own private and correctly addressed message", () => {
  const mail = bookingEmail(meeting, "another@example.com", "sender@example.com", "host@example.com");
  expect(mail?.to).toEqual(["another@example.com"]);
  expect(mail?.text).toStartWith("Hi,");
  expect(mail?.text).not.toContain("Alex");
});
test("waits until there is a real Meet link", () => {
  for (const link of [null, "", "https://example.com/test", "https://meet.google.com.example.org/fake"])
    expect(bookingEmail({ ...meeting, meet_url: link }, "alex@example.com", "from", "host")).toBeNull();
});
