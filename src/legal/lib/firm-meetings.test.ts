import { expect, test } from "bun:test";
import {
  dayBefore,
  defaultMeetingTitle,
  firmMeetingText,
  isConfirmation,
  planFirmMeetingReminders,
  reminderStillUseful,
  videoEmbed,
} from "./firm-meetings";

const SYD = "Australia/Sydney";
const kinds = (p: { kind: string }[]) => p.map((r) => r.kind);
const local = (iso: string, zone = SYD) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

test("a meeting booked days ahead gets the full aggressive run", () => {
  // Booked Wed 2 Dec 11am Sydney for Fri 4 Dec 2pm.
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-04T03:00:00Z", zone: SYD, bookedAt: "2026-12-02T00:00:00Z" });
  expect(kinds(plan)).toEqual(["booked", "day_before", "nudge", "morning", "hour", "ten"]);
  expect(plan.map((p) => local(p.due_at))).toEqual(["Wed 11:00", "Thu 10:00", "Thu 15:00", "Fri 08:30", "Fri 13:00", "Fri 13:50"]);
});

test("a Monday meeting is reminded on Friday", () => {
  expect(dayBefore("2026-12-07")).toBe("2026-12-04");
  expect(dayBefore("2026-12-08")).toBe("2026-12-07");
});

test("booked at night waits until 8am to send the booking text", () => {
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-04T03:00:00Z", zone: SYD, bookedAt: "2026-12-02T11:00:00Z" }); // 10pm
  expect(local(plan[0].due_at)).toBe("Thu 08:00");
  expect(kinds(plan)).toEqual(["booked", "day_before", "nudge", "morning", "hour", "ten"].filter((k) => k !== "day_before" && k !== "nudge"));
});

test("a same-day booking does not stack texts on top of each other", () => {
  // Booked 9am for 11am today.
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-03T00:00:00Z", zone: SYD, bookedAt: "2026-12-02T22:00:00Z" });
  expect(kinds(plan)).toEqual(["booked", "hour", "ten"]);
  // Booked 40 minutes before: only the 10-minute text.
  const late = planFirmMeetingReminders({ startsAt: "2026-12-03T00:00:00Z", zone: SYD, bookedAt: "2026-12-02T23:20:00Z" });
  expect(kinds(late)).toEqual(["ten"]);
});

test("early meetings skip the morning text", () => {
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-03T22:30:00Z", zone: SYD, bookedAt: "2026-12-01T00:00:00Z" }); // 9:30am
  expect(kinds(plan)).not.toContain("morning");
});

test("uses the firm's own time zone", () => {
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-04T04:00:00Z", zone: "Australia/Brisbane", bookedAt: "2026-12-01T00:00:00Z" });
  expect(local(plan.find((p) => p.kind === "day_before")!.due_at, "Australia/Brisbane")).toBe("Thu 10:00");
});

test("stale reminders are dropped instead of sent late", () => {
  const start = "2026-12-04T03:00:00Z";
  expect(reminderStillUseful("day_before", "2026-12-03T00:00:00Z", start, Date.parse("2026-12-03T00:30:00Z"))).toBe(true);
  expect(reminderStillUseful("day_before", "2026-12-03T00:00:00Z", start, Date.parse("2026-12-03T03:00:00Z"))).toBe(false);
  expect(reminderStillUseful("ten", "2026-12-04T02:50:00Z", start, Date.parse("2026-12-04T03:01:00Z"))).toBe(true);
  expect(reminderStillUseful("hour", "2026-12-04T02:00:00Z", start, Date.parse("2026-12-04T02:50:00Z"))).toBe(false);
});

test("texts are short, personal and carry the right link", () => {
  const base = {
    contactName: "Sarah Jones",
    hostName: "Peter Semrany",
    startsAt: "2026-12-04T03:00:00Z",
    zone: SYD,
    pageUrl: "https://theboldportal.com/meet/abc",
    meetUrl: "https://meet.google.com/abc-defg-hij",
    hasVideo: true,
    now: Date.parse("2026-12-03T00:00:00Z"),
  };
  expect(firmMeetingText("booked", base)).toBe(
    "Hi Sarah, Peter from Bold here. Our Google Meet is locked in for tomorrow at 2pm Sydney time. I've recorded a quick video so you know exactly what we'll cover: https://theboldportal.com/meet/abc",
  );
  expect(firmMeetingText("day_before", base)).toContain("Reply YES to confirm");
  expect(firmMeetingText("ten", { ...base, now: Date.parse("2026-12-04T02:50:00Z") })).toBe(
    "Starting in 10 min, Sarah. Join the Google Meet here: https://meet.google.com/abc-defg-hij",
  );
  for (const k of ["booked", "day_before", "nudge", "morning", "hour", "ten"] as const)
    expect(firmMeetingText(k, base).length).toBeLessThan(320);
});

test("a Queensland firm is told the time in Queensland time", () => {
  // Travis (Pradian): 10:30am Brisbane = 11:30am Sydney in summer.
  const qld = {
    contactName: "Travis Terracall",
    hostName: "Peter Semrany",
    startsAt: "2026-12-14T00:30:00Z",
    zone: "Australia/Brisbane",
    pageUrl: "https://theboldportal.com/meet/abc",
    meetUrl: "https://meet.google.com/abc-defg-hij",
    hasVideo: false,
    now: Date.parse("2026-12-13T23:30:00Z"),
  };
  expect(firmMeetingText("hour", qld)).toBe(
    "Hi Travis, see you in an hour (10:30am Queensland time). Join here: https://meet.google.com/abc-defg-hij",
  );
  expect(firmMeetingText("morning", qld)).toContain("today at 10:30am Queensland time");
  const plan = planFirmMeetingReminders({ startsAt: qld.startsAt, zone: qld.zone, bookedAt: "2026-12-10T00:45:00Z" });
  expect(plan.find((p) => p.kind === "hour")?.due_at).toBe("2026-12-13T23:30:00.000Z");
});

test("YES detection", () => {
  for (const yes of ["Yes", "yes see you then", "Yep", "👍", "Confirmed", "sounds good", "ok", "Yes see you at noon"]) expect(isConfirmation(yes)).toBe(true);
  for (const no of ["Can we move it to Friday?", "No sorry", "yes but can we reschedule", "who is this?", "Need to cancel"])
    expect(isConfirmation(no)).toBe(false);
});

test("video links play full quality", () => {
  expect(videoEmbed("https://www.loom.com/share/0123456789abcdef0123456789abcdef")?.src).toContain("loom.com/embed/");
  expect(videoEmbed("https://youtu.be/dQw4w9WgXcQ")?.src).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  expect(videoEmbed("https://youtube.com/shorts/dQw4w9WgXcQ")?.portrait).toBe(true);
  expect(videoEmbed("https://vimeo.com/123456789")?.src).toBe("https://player.vimeo.com/video/123456789?title=0&byline=0&portrait=0");
  expect(videoEmbed("https://x.supabase.co/storage/v1/object/public/firm-meeting-media/videos/a.mp4")?.kind).toBe("file");
  expect(videoEmbed("http://insecure.com/a.mp4")).toBeNull();
});

test("default meeting name", () => {
  expect(defaultMeetingTitle("Trilogy Lawyers", "Peter Semrany")).toBe("Trilogy Lawyers × Bold — Peter (Google Meet)");
});

import { externalGuests, matchFirm } from "./firm-meetings";

const firms = [
  { id: "a", firm_name: "Trilogy Lawyers", first_name: "Matt", last_name: "McCosker", email: "matt@trilogylawyers.com.au" },
  { id: "b", firm_name: "Macquarie Lawyers", first_name: "Fadi", last_name: "Chouri", email: "fadichouri@gmail.com" },
  { id: "c", firm_name: "New co", first_name: "Susannah", last_name: "Quinn", email: "susannahquinn@myyahoo.com" },
];

test("internal meetings are ignored", () => {
  const guests = externalGuests([{ email: "nina@bold-marketing.com.au", name: "Nina" }, { email: "peter@gobold.com.au" }], "peter@gobold.com.au");
  expect(guests).toEqual([]);
  expect(matchFirm("Huddle", guests, firms)).toBeNull();
});

test("matches by email, work domain, firm name or person", () => {
  expect(matchFirm("Chat", [{ email: "FadiChouri@gmail.com" }], firms)?.id).toBe("b");
  expect(matchFirm("Chat", [{ email: "reception@trilogylawyers.com.au" }], firms)?.id).toBe("a");
  expect(matchFirm("Bold x Trilogy Lawyers intro", [{ email: "someone@gmail.com" }], firms)?.id).toBe("a");
  expect(matchFirm("Bold x Trilogy intro", [{ email: "someone@gmail.com" }], firms)?.id).toBe("a");
  expect(matchFirm("Intro call", [{ email: "sq@other.com", name: "Susannah Quinn" }], firms)?.id).toBe("c");
  expect(matchFirm("Intro call", [{ email: "random@gmail.com", name: "Bob" }], firms)).toBeNull();
  // A shared free-mail domain never links a stranger to a firm.
  expect(matchFirm("Intro", [{ email: "stranger@gmail.com" }], firms)).toBeNull();
});
