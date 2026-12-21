// Pure helpers for the "running low on Discovery Call times" alert.
// The server part (fetching Calendly, emailing Peter) is in calendly-low-times.server.ts.

export const LOW_TIMES_THRESHOLD = 4;
export const CALENDLY_PROFILE = "paypershowcall";
export const CALENDLY_EVENT_SLUG = "discovery-call";
export const CALENDLY_BOOKING_LINK = `https://calendly.com/${CALENDLY_PROFILE}/${CALENDLY_EVENT_SLUG}`;
export const CALENDLY_AVAILABILITY_LINK =
  "https://calendly.com/event_types/203673449/editor/availability?ownerId=48663618";

type Spot = { status?: string; start_time?: string };
type Day = { date?: string; spots?: Spot[] };

/** Open start times still in the future, earliest first. */
export function openTimes(days: Day[], now: Date): string[] {
  const out: string[] = [];
  for (const day of days ?? []) {
    for (const s of day.spots ?? []) {
      if (s.status !== "available" || !s.start_time) continue;
      if (new Date(s.start_time).getTime() <= now.getTime()) continue;
      out.push(s.start_time);
    }
  }
  return out.sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
}

export function isLow(times: string[], threshold = LOW_TIMES_THRESHOLD): boolean {
  return times.length < threshold;
}

/** "Mon 21 Dec, 4:00 pm" in Sydney time. */
export function sydneyLabel(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-AU", { timeZone: "Australia/Sydney", hour: "numeric", minute: "2-digit", hour12: true });
  return `${day}, ${time.toLowerCase()}`;
}

/** YYYY-MM-DD in Sydney. */
export function sydneyDate(now: Date): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
}

/** Hour 0–23 in Sydney. */
export function sydneyHour(now: Date): number {
  return Number(now.toLocaleString("en-AU", { timeZone: "Australia/Sydney", hour: "numeric", hour12: false })) % 24;
}

export function buildLowTimesEmail(times: string[]): { subject: string; text: string; html: string } {
  const n = times.length;
  const subject =
    n === 0
      ? "Calendly: no Discovery Call times left"
      : `Calendly: only ${n} Discovery Call time${n === 1 ? "" : "s"} left`;
  const lines = n === 0 ? ["No open times at all right now."] : times.map((t) => `- ${sydneyLabel(t)}`);
  const text = [
    `Firms can only book ${n === 0 ? "no" : n} Discovery Call time${n === 1 ? "" : "s"} right now:`,
    "",
    ...lines,
    "",
    `Add more times: ${CALENDLY_AVAILABILITY_LINK}`,
    `Booking page: ${CALENDLY_BOOKING_LINK}`,
    "",
    "You'll get this at most once a day while it's under 4.",
  ].join("\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const list = n === 0 ? "<p>No open times at all right now.</p>" : `<ul>${times.map((t) => `<li>${esc(sydneyLabel(t))}</li>`).join("")}</ul>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">
<p>Firms can only book <b>${n === 0 ? "no" : n}</b> Discovery Call time${n === 1 ? "" : "s"} right now:</p>
${list}
<p><a href="${CALENDLY_AVAILABILITY_LINK}">Add more times in Calendly</a> &middot; <a href="${CALENDLY_BOOKING_LINK}">Booking page</a></p>
<p style="color:#666;font-size:13px">You'll get this at most once a day while it's under 4.</p>
</div>`;
  return { subject, text, html };
}
