import { zoneLabel } from "./firm-meetings";
type Meeting = {
  contact_email: string | null;
  contact_name: string | null;
  title: string;
  starts_at: string;
  zone: string;
  meet_url: string | null;
};

export function bookingEmail(meeting: Meeting, recipient: string, sender: string, replyTo: string) {
  if (!meeting.meet_url || !/^https:\/\/meet\.google\.com\/[a-z0-9-]+(?:\?.*)?$/i.test(meeting.meet_url)) return null;
  const when = new Intl.DateTimeFormat("en-AU", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: meeting.zone,
  }).format(new Date(meeting.starts_at));
  const name = recipient === meeting.contact_email ? meeting.contact_name?.trim().split(/\s+/)[0] : "";
  return {
    from: sender, to: [recipient], replyTo, subject: `Meeting confirmation — ${meeting.title}`,
    text: [
      name ? `Hi ${name},` : "Hi,",
      `Your Google Meet with BOLD is booked for ${when} ${zoneLabel(meeting.zone)}.`,
      `Join the meeting here: ${meeting.meet_url}`,
      "If you need to change the time, just reply to this email.",
      "BOLD",
    ].join("\n\n"),
  };
}
