import { expect, test } from "bun:test";
import { bookedText, reminderText, smsLine } from "./appointment-reminders";

const matt = {
  firstName: "Matt",
  firmName: "Trilogy Law Group",
  date: "2026-12-03",
  time: "11:00am",
  address: "Level 4, 80 Ann Street, Brisbane, QLD 4000",
  phone: "(07) 3156 1232",
};

test("3-day reminder is short, with no parking, directions or zone", () => {
  expect(reminderText("3d", { ...matt, today: "2026-11-30" })).toBe(
    "Hi Matt, a reminder of your consultation on Thu 3 Dec at 11:00am.\n\nTrilogy Law Group\nLevel 4, 80 Ann Street, Brisbane, QLD 4000",
  );
});

test("confirmation request asks for YES only", () => {
  const text = reminderText("request", { ...matt, today: "2026-12-02" });
  expect(text).toBe(
    "Hi Matt, we're looking forward to your consultation at Trilogy Law Group tomorrow at 11:00am.\n\nPlease reply YES to confirm your attendance.",
  );
  expect(text).not.toContain("CHANGE");
});

test("follow-up names the firm without naming the lawyer", () => {
  expect(reminderText("followup", { ...matt, date: "2026-12-07", today: "2026-12-06" })).toBe(
    "Hi Matt, we're finalising tomorrow's appointments at Trilogy Law Group and have you scheduled at 11:00am.\n\nPlease reply YES to confirm you're still attending.",
  );
});

test("Zoom reminders never give an address", () => {
  expect(reminderText("1d", { ...matt, zoom: true, today: "2026-12-02" })).toBe(
    "Hi Matt, we look forward to seeing you tomorrow at 11:00am.\n\nTrilogy Law Group\nOn Zoom. The firm will email your link.",
  );
});

test("each client only ever gets their own name, firm and address", () => {
  const priya = { firstName: "Priya", firmName: "Quill Legal", date: "2026-12-03", time: "2:30 PM", address: "5 Hidden St" };
  expect(reminderText("1d", { ...priya, today: "2026-12-02" })).toBe("Hi Priya, we look forward to seeing you tomorrow at 2:30pm.\n\nQuill Legal\n5 Hidden St\n\nPlease remember to bring your booking pass with you.");
  for (const kind of ["3d", "1d", "request", "followup"] as const) {
    const text = reminderText(kind, { ...priya, today: "2026-12-02" });
    expect(text).toStartWith("Hi Priya, ");
    expect(text).not.toMatch(/Matt|Trilogy|Ann Street|family/i);
  }
});

test("firm notes with line breaks become one line", () => {
  expect(smsLine("Nearby public paid parking: King George Square Car Park\nVehicle entry at 100 Adelaide Street.\n")).toBe(
    "Nearby public paid parking: King George Square Car Park; Vehicle entry at 100 Adelaide Street",
  );
});

test("booked text has the client's own details and no parking or directions", () => {
  expect(bookedText({ ...matt, lawyerName: "Anna Lee" })).toBe(
    "Hi Matt, your free consultation is confirmed.\n\nThu 3 Dec, 11:00am\nTrilogy Law Group\nLevel 4, 80 Ann Street, Brisbane, QLD 4000\n\nNeed to change it? Call (07) 3156 1232.",
  );
  const other = bookedText({ firstName: "Priya", firmName: "Quill Legal", date: "2027-02-08", time: "2:30 PM", zoom: true, address: "5 Hidden St" });
  expect(other).toBe("Hi Priya, your free consultation is confirmed.\n\nMon 8 Feb, 2:30pm\nQuill Legal\nOn Zoom. The firm will email your link.");
  expect(other.toLowerCase()).not.toContain("family");
});
