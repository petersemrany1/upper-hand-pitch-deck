// Fixed, fictional direct render. No database, Twilio calls, customers or payment events.
import { renderBookingPass } from "../src/lib/booking-pass/render.server";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync(".output/pass-tests", { recursive: true });
for (const [filename, name, venue, date, time, number] of [
  [
    "Booking-Pass-Test",
    "Jordan Taylor",
    "Example Clinic",
    "2027-01-14",
    "14:00",
    "BP-4821",
  ],
  [
    "Firm",
    "Sarah Jones",
    "Sample Firm – Sydney",
    "2027-01-22",
    "9:30am",
    "BP-7730",
  ],
  [
    "Long",
    "Amélie O’Connor-Smith",
    "East Harbour Professional Services – North Sydney Office",
    "2027-09-29",
    "12:05:00",
    "WW-2286",
  ],
]) {
  const bytes = renderBookingPass({ name, venue, date, time, number });
  writeFileSync(".output/pass-tests/" + filename + ".png", bytes);
  console.log(filename, bytes.length);
}
