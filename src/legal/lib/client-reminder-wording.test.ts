import { expect, test } from "bun:test";
import { reminderText, smsLine } from "./appointment-reminders";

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
    "Hi Matt, a reminder of your consultation with Trilogy Law Group on Thursday 3 December at 11:00am at Level 4, 80 Ann Street, Brisbane, QLD 4000. If anything changes, call the firm on (07) 3156 1232.",
  );
});

test("confirmation request asks for YES only", () => {
  const text = reminderText("request", { ...matt, today: "2026-12-02" });
  expect(text).toBe(
    "Hi Matt, your consultation with Trilogy Law Group is tomorrow at 11:00am at Level 4, 80 Ann Street, Brisbane, QLD 4000. Please reply YES to confirm you'll be there.",
  );
  expect(text).not.toContain("CHANGE");
});

test("follow-up and Friday-for-Monday requests name the day", () => {
  expect(reminderText("followup", { ...matt, date: "2026-12-07", today: "2026-12-04" })).toBe(
    "Hi Matt, just checking you're still coming to your consultation with Trilogy Law Group on Monday 7 December at 11:00am. Please reply YES to confirm.",
  );
});

test("Zoom reminders never give an address", () => {
  expect(reminderText("1d", { ...matt, zoom: true, today: "2026-12-02" })).toBe(
    "Hi Matt, your consultation with Trilogy Law Group is tomorrow at 11:00am by Zoom (the firm will send your link). If anything changes, call the firm on (07) 3156 1232.",
  );
});

test("firm notes with line breaks become one line", () => {
  expect(smsLine("Nearby public paid parking: King George Square Car Park\nVehicle entry at 100 Adelaide Street.\n")).toBe(
    "Nearby public paid parking: King George Square Car Park; Vehicle entry at 100 Adelaide Street",
  );
});
