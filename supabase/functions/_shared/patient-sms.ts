/** Historical preference only; senders resolve an active pool number before sending. */
export const PATIENT_SMS_FROM = "+61468031075";

export type PatientSmsDetails = {
  firstName: string;
  date: string;
  time: string;
  consultantName?: string | null;
  doctorName?: string | null;
  clinicName: string;
  clinicAddress?: string | null;
  clinicPhone?: string | null;
};

const hi = (input: PatientSmsDetails) => `Hi ${input.firstName.trim() || "there"},`;
const provider = (input: PatientSmsDetails) =>
  (input.consultantName?.trim() || input.doctorName?.trim() || "your consultation provider").split(" — ")[0].trim();
const addressLine = (input: PatientSmsDetails) => input.clinicAddress?.trim().replace(/[.\s]+$/, "") ?? "";

/** "Tuesday 6 October" -> "Tue 6 Oct". Anything else is left as it is. */
export function shortSmsDate(date: string): string {
  return date
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*day\b,?/g, "$1")
    .replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/g, "$1");
}
/** "11:30 AM" -> "11:30am". */
export function shortSmsTime(time: string): string {
  return time.trim().replace(/\s*([ap]m)$/i, (_, half: string) => half.toLowerCase());
}
/** One blank line between blocks, so the text is easy to read on a phone. */
const blocks = (...parts: string[][]) => parts.map((lines) => lines.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");

function changeNotice(clinicPhone?: string | null): string {
  return `Need to change it? Call ${clinicPhone?.trim() || "the clinic"} at least 24 hours before to keep your deposit.`;
}

function appointmentDetails(input: PatientSmsDetails, opening: string): string {
  const address = addressLine(input);
  return `${hi(input)} ${opening} at ${input.time} with ${provider(input)} at ${input.clinicName}.`
    + (address ? ` Address: ${address}.` : "");
}

/** Shared rescheduling policy for patient booking and payment texts. */
export function patientRescheduleNotice(clinicPhone?: string | null): string {
  const phone = clinicPhone?.trim();
  const contact = phone ? `call ${phone}` : "call the clinic";
  return `If you need to reschedule, ${contact} at least 24 hours before your appointment to keep your deposit.`;
}

/** Patient confirmation copy shared by the SMS sender and its preview. */
export function bookingConfirmationSms(input: PatientSmsDetails): string {
  return blocks(
    [`${hi(input)} your hair transplant consultation is confirmed.`],
    [`${shortSmsDate(input.date)}, ${shortSmsTime(input.time)}`, `${input.clinicName}, with ${provider(input)}`, addressLine(input)],
    [changeNotice(input.clinicPhone)],
  );
}

/** Wording sent before January 2027. Only used to recognise a confirmation that already went out. */
export function previousBookingConfirmationSms(input: PatientSmsDetails): string {
  return appointmentDetails(input, `your hair transplant consultation is confirmed for ${input.date}`)
    + ` ${patientRescheduleNotice(input.clinicPhone)}`;
}

export type PatientReminderKind = "3day" | "24h" | "request" | "followup";

export function appointmentReminderSms(input: PatientSmsDetails, kind: PatientReminderKind): string {
  if (!input.clinicName.trim() || !input.clinicAddress?.trim() || !input.clinicPhone?.trim()) {
    throw new Error("Missing clinic name, address or phone");
  }
  if (!input.consultantName?.trim() && !input.doctorName?.trim()) throw new Error("Missing consultation provider");
  const when = `${shortSmsDate(input.date)} at ${shortSmsTime(input.time)}`;
  if (kind === "3day") return blocks(
    [`${hi(input)} a reminder of your consultation on ${when}.`],
    [input.clinicName, addressLine(input)],
  );
  if (kind === "request") return blocks(
    [`${hi(input)} your consultation is on ${input.date} at ${input.time} with ${provider(input)} at ${input.clinicName}.`],
    ["Reply YES to confirm."],
    [changeNotice(input.clinicPhone)],
  );
  if (kind === "followup") return blocks(
    [`${hi(input)} we haven't heard back about your hair transplant consultation on ${when}.`],
    ["Reply YES to confirm you're coming."],
  );
  return blocks(
    [`${hi(input)} see you tomorrow at ${shortSmsTime(input.time)}.`],
    [input.clinicName, addressLine(input)],
  );
}

/** Some clinic addresses contain the suburb/state already; others store them separately. */
export function clinicSmsAddress(clinic: { address: string | null; city: string | null; state: string | null } | null | undefined): string {
  const address = clinic?.address?.trim() ?? "";
  if (!address) return "";
  const parts = [address];
  if (clinic?.city && !address.toLowerCase().includes(clinic.city.toLowerCase()) && !/\b\d{4}\b/.test(address)) parts.push(clinic.city);
  if (clinic?.state && !address.toLowerCase().split(/\W+/).includes(clinic.state.toLowerCase())) parts.push(clinic.state);
  return parts.join(", ");
}

export function rescheduleConfirmationSms(input: PatientSmsDetails): string {
  return blocks(
    [`${hi(input)} your consultation has been moved.`],
    [`New time: ${shortSmsDate(input.date)}, ${shortSmsTime(input.time)}`, `${input.clinicName}, with ${provider(input)}`, addressLine(input)],
    [changeNotice(input.clinicPhone)],
  );
}
