import { expect, test } from "bun:test";
import { supportAppointmentText } from "./support-contact";
const details = {
  recipient: "Test Helper",
  client: "Alex",
  date: "2026-12-03",
  time: "4:00pm",
  timezone: "Australia/Sydney",
  firm: "Example Firm",
  zoom: false,
  office: { name: "Brisbane", address: "Example Street, QLD" },
  booking: true,
};
test("current booking details identify the client, recipient and both time zones", () => {
  const text = supportAppointmentText(details);
  for (const fragment of [
    "Hi Test",
    "Alex",
    "Example Firm",
    "3:00 pm Brisbane time",
    "Example Street",
    "Reply YES",
  ])
    expect(text).toContain(fragment);
});
test("Zoom does not share an office address, private text or payment information", () => {
  const text = supportAppointmentText({
    ...details,
    zoom: true,
    ...{ notes: "private notes", bodyOverride: "private payment text" },
  });
  expect(text).toContain("Zoom");
  for (const fragment of ["private", "payment", "Example Street"])
    expect(text).not.toContain(fragment);
});
