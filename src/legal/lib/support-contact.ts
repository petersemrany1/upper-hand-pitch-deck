import { localInstant } from "./appointment-reminders";

export function supportAppointmentText(input: {
  recipient: string;
  client: string;
  date: string;
  time: string;
  timezone: string;
  firm?: string;
  zoom: boolean;
  office: { name: string | null; address: string | null };
  booking: boolean;
}) {
  const when = new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone: input.timezone,
    timeZoneName: "short",
  }).format(localInstant(input.date, input.time, input.timezone));
  const inQueensland =
    !input.zoom && /\b(QLD|Queensland)\b/i.test(input.office.address || "");
  const brisbane =
    inQueensland && input.timezone !== "Australia/Brisbane"
      ? new Intl.DateTimeFormat("en-AU", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "Australia/Brisbane",
        }).format(localInstant(input.date, input.time, input.timezone)) +
        " Brisbane time"
      : "";
  return [
    `Hi ${input.recipient.trim().split(/\s+/)[0]}, ${input.booking ? "here are the details for" : "a reminder about"} ${input.client}’s appointment${input.firm ? " with " + input.firm : ""} on ${when}${brisbane ? " (" + brisbane + ")" : ""}.`,
    input.zoom
      ? "The appointment is by Zoom."
      : [input.office.name, input.office.address].filter(Boolean).join(", "),
    `Reply YES to confirm ${input.client} will attend, or CHANGE if they need another time.`,
  ]
    .filter(Boolean)
    .join("\n");
}
