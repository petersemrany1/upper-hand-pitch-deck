import { normaliseState, type AuState } from "@/legal/data/au-public-holidays";
import {
  addDaysISO,
  isBusinessDay,
  localParts,
  STATE_TIMEZONES,
  zonedInstant,
} from "./cold-calling/calling-window";

export const media = {
  after_hours: {
    label: "After-hours walkthrough",
    file: "After-Hours-Walkthrough",
    bytes: 15673954,
    caption:
      "Hello, it’s Peter from BOLD. Thanks for filling out our form through Facebook. Here’s a video for you while it’s fresh.",
  },
  booked_full: {
    label: "Booked · full walkthrough",
    file: "Booked-With-Walkthrough",
    bytes: 15682768,
    caption:
      "Hello, it’s Peter from BOLD. Thanks for booking a time with us. Here’s your video before our call.",
  },
  booked_short: {
    label: "Booked · already received the walkthrough",
    file: "Booked-Already-Received",
    bytes: 12392580,
    caption:
      "Hello, it’s Peter from BOLD. Thanks for booking a time with us. Here’s a video for you before our call.",
  },
} as const;
export type Variant = keyof typeof media;
export function mediaPath(key: Variant) {
  return "/firm-walkthroughs/v1/" + media[key].file + ".mp4";
}
export function applicationState(raw: Record<string, unknown>) {
  const cities: Record<string, AuState> = {
    sydney: "NSW",
    melbourne: "VIC",
    brisbane: "QLD",
    perth: "WA",
    adelaide: "SA",
    hobart: "TAS",
    canberra: "ACT",
    darwin: "NT",
  };
  const city = String(raw.city ?? "")
    .trim()
    .toLowerCase();
  return (
    normaliseState(String(raw.state ?? raw.state_code ?? "")) ??
    normaliseState(city) ??
    cities[city] ??
    null
  );
}
type Hours = { opens: string | null; closes: string | null };
export function classifyApplication(
  at: Date,
  state: AuState | null,
  hours: Hours,
) {
  const states = state ? [state] : (Object.keys(STATE_TIMEZONES) as AuState[]);
  const modes = states.map((s) => {
    const local = localParts(at, STATE_TIMEZONES[s]);
    if (!isBusinessDay(local.dateISO, s)) return "after_hours";
    if (!hours.opens || !hours.closes) return "unknown";
    return local.hhmm >= hours.opens.slice(0, 5) &&
      local.hhmm < hours.closes.slice(0, 5)
      ? "business"
      : "after_hours";
  });
  return modes.every((m) => m === modes[0]) ? modes[0] : "unknown";
}
export function callAtOpening(at: Date, state: AuState | null, hours: Hours) {
  if (!state || !hours.opens) return null;
  const zone = STATE_TIMEZONES[state];
  let day = localParts(at, zone).dateISO;
  for (let i = 0; i < 12; i++, day = addDaysISO(day, 1)) {
    if (!isBusinessDay(day, state)) continue;
    const instant = zonedInstant(day, hours.opens.slice(0, 5), zone);
    if (instant > at) return instant.toISOString();
  }
  return null;
}

export function whatsappNextAction(status: string, due: string): string | null {
  switch (status) {
    case "review": return "Ready for Peter’s approval";
    case "queued":
      return (
        "WhatsApp due " +
        new Date(due).toLocaleTimeString("en-AU", {
          hour: "numeric",
          minute: "2-digit",
        })
      );
    case "held":
      return "WhatsApp waiting for a check";
    case "sending":
      return "Submitting WhatsApp video";
    case "accepted":
      return "WhatsApp accepted · awaiting send";
    case "sent":
      return "WhatsApp sent · awaiting delivery";
    case "delivered":
      return "WhatsApp video delivered";
    case "read":
      return "WhatsApp video read";
    case "failed":
    case "unknown":
    case "expired":
      return "Check WhatsApp history";
    case "call":
      return "Call applicant";
    case "stopped":
      return "WhatsApp follow-up stopped";
    default:
      return null;
  }
}
