import { expect, test } from "bun:test";
import { appointmentReminderSms, rescheduleConfirmationSms } from "../../supabase/functions/_shared/patient-sms";
import { bookingConfirmationSms, clinicSmsAddress } from "./booking-confirmation-sms";

const appointment = { firstName: "Peter", date: "Monday, 5 October", time: "10:00 AM", clinicName: "Boss Clinic", clinicAddress: "3/28 Hood St Subiaco WA 6008", clinicPhone: "(08) 1234 5678" };
test("Boss confirmation prefers Debra over the surgeon and uses Boss contact details", () => {
  const message = bookingConfirmationSms({ ...appointment, consultantName: "Debra Best — Hair Regrowth Specialist", doctorName: "Dr Jai" });
  expect(message).toBe("Hi Peter, your hair transplant consultation is confirmed.\n\nMon 5 Oct, 10:00am\nBoss Clinic, with Debra Best\n3/28 Hood St Subiaco WA 6008\n\nNeed to change it? Call (08) 1234 5678 at least 24 hours before to keep your deposit.");
});
test("uses the doctor's recorded name when no consultant is supplied", () => {
  expect(bookingConfirmationSms({ ...appointment, consultantName: " ", doctorName: "Dr. Shobhna Singh — Hair Transplant Specialist", clinicName: "Nitai Medical & Cosmetic Centre", clinicPhone: "(03) 9300 1244" })).toContain("\nNitai Medical & Cosmetic Centre, with Dr. Shobhna Singh\n");
});
test("does not add another clinic's phone number when the selected clinic has none", () => {
  const message = bookingConfirmationSms({ ...appointment, consultantName: "Debra Best", clinicPhone: null });
  expect(message).toContain("Need to change it? Call the clinic at least 24 hours before to keep your deposit.");
  expect(message).not.toMatch(/\d{4} \d{3,4}/);
  expect(message).not.toContain("Hair Transplant Group");
  expect(message).not.toContain("Hair Regrowth Specialist");
});

test("includes separately stored suburb/state without duplicating a complete address", () => {
  expect(clinicSmsAddress({ address: "64 Lincoln Rd", city: "Essendon", state: "VIC" })).toBe("64 Lincoln Rd, Essendon, VIC");
  expect(clinicSmsAddress({ address: "3/28 Hood St Subiaco WA 6008", city: "Perth", state: "WA" })).toBe("3/28 Hood St Subiaco WA 6008");
});

test("every text uses the patient's own name, clinic, consultant, address, phone and time", () => {
  const bookings = [
    { firstName: "Priya", date: "Wednesday 3 March", time: "9:15 AM", consultantName: "Debra Best", clinicName: "Boss Clinic", clinicAddress: "1 First St, Perth", clinicPhone: "(08) 1111 1111" },
    { firstName: "Tom", date: "Saturday 29 May", time: "3:45 PM", consultantName: "Dr. Shobhna Singh", clinicName: "Nitai Medical & Cosmetic Centre", clinicAddress: "2 Second Rd, Essendon", clinicPhone: "(03) 2222 2222" },
  ];
  bookings.forEach((mine, i) => {
    const other = bookings[1 - i];
    const texts = [bookingConfirmationSms(mine), rescheduleConfirmationSms(mine),
      ...(["3day", "request", "followup", "24h"] as const).map((kind) => appointmentReminderSms(mine, kind))];
    for (const text of texts) {
      expect(text.startsWith(`Hi ${mine.firstName}, `)).toBe(true);
      if (text.includes("see you tomorrow")) expect(text).toContain(i ? "tomorrow at 3:45pm" : "tomorrow at 9:15am");
      else expect(text).toMatch(i ? /(Saturday 29 May|Sat 29 May)/ : /(Wednesday 3 March|Wed 3 Mar\b)/);
      for (const value of [other.firstName, other.clinicName, other.consultantName, other.clinicAddress, other.clinicPhone, "undefined", "Jane"]) expect(text).not.toContain(value);
    }
    for (const text of [texts[0], texts[1]]) for (const value of [mine.clinicName, mine.consultantName, mine.clinicAddress, mine.clinicPhone]) expect(text).toContain(value);
  });
});
