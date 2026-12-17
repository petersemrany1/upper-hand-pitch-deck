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

test("booking text, then 3 days before, day before and morning of (Sam, 2026-12-17)", () => {
  // Booked Wed 2 Dec 11am Sydney for Fri 11 Dec 2pm.
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-11T03:00:00Z", zone: SYD, bookedAt: "2026-12-02T00:00:00Z" });
  expect(kinds(plan)).toEqual(["booked", "three_days", "day_before", "morning"]);
  expect(plan.map((p) => local(p.due_at))).toEqual(["Wed 11:00", "Tue 10:00", "Thu 10:00", "Fri 08:30"]);
});

test("booked 2 days out: no 3-days text, no YES, no follow-up, no 1-hour or 10-minute texts", () => {
  // Booked Wed 2 Dec 11am Sydney for Fri 4 Dec 2pm.
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-04T03:00:00Z", zone: SYD, bookedAt: "2026-12-02T00:00:00Z" });
  expect(kinds(plan)).toEqual(["booked", "day_before", "morning"]);
  expect(plan.map((p) => local(p.due_at))).toEqual(["Wed 11:00", "Thu 10:00", "Fri 08:30"]);
});

test("a Monday meeting's 3-days text goes the Friday before the day-before Friday, not on a weekend", () => {
  // Mon 14 Dec 2pm, booked Mon 7 Dec: 3 days before is Fri 11, same as day-before → only day-before.
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-14T03:00:00Z", zone: SYD, bookedAt: "2026-12-06T23:00:00Z" });
  expect(kinds(plan)).toEqual(["booked", "day_before", "morning"]);
  // Tue 15 Dec: 3 days before is Sat → Fri 11 Dec; day before is Mon 14.
  const tue = planFirmMeetingReminders({ startsAt: "2026-12-15T03:00:00Z", zone: SYD, bookedAt: "2026-12-06T23:00:00Z" });
  expect(tue.map((p) => `${p.kind} ${local(p.due_at)}`)).toEqual(["booked Mon 10:00", "three_days Fri 10:00", "day_before Mon 10:00", "morning Tue 08:30"]);
});

test("a Monday meeting is reminded on Friday", () => {
  expect(dayBefore("2026-12-07")).toBe("2026-12-04");
  expect(dayBefore("2026-12-08")).toBe("2026-12-07");
});

test("booked at night waits until 8am to send the booking text", () => {
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-04T03:00:00Z", zone: SYD, bookedAt: "2026-12-02T11:00:00Z" }); // 10pm
  expect(local(plan[0].due_at)).toBe("Thu 08:00");
  expect(kinds(plan)).toEqual(["booked", "morning"]);
});

test("a same-day booking does not stack texts on top of each other", () => {
  // Booked 9am for 11am today.
  const plan = planFirmMeetingReminders({ startsAt: "2026-12-03T00:00:00Z", zone: SYD, bookedAt: "2026-12-02T22:00:00Z" });
  expect(kinds(plan)).toEqual(["booked"]);
  // Booked 40 minutes before: nothing.
  const late = planFirmMeetingReminders({ startsAt: "2026-12-03T00:00:00Z", zone: SYD, bookedAt: "2026-12-02T23:20:00Z" });
  expect(kinds(late)).toEqual([]);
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
    senderName: "Sophie",
    startsAt: "2026-12-04T03:00:00Z",
    zone: SYD,
    pageUrl: "https://theboldportal.com/meet/abc",
    meetUrl: "https://meet.google.com/abc-defg-hij",
    now: Date.parse("2026-12-03T00:00:00Z"),
  };
  const noShow = "If you can't make it, please let me know as soon as you can, as no-shows heavily impact our schedule.";
  expect(firmMeetingText("booked", base)).toBe(
    `Hi Sarah,\nJust confirming your Google Meet with us tomorrow at 2pm. Join here: https://meet.google.com/abc-defg-hij ${noShow}\nSophie\nBOLD`,
  );
  expect(firmMeetingText("three_days", { ...base, now: Date.parse("2026-12-01T00:00:00Z") })).toContain(
    "Just confirming your Google Meet with us on Fri, 4 Dec at 2pm.",
  );
  expect(firmMeetingText("morning", { ...base, now: Date.parse("2026-12-03T21:30:00Z") })).toContain("with us today at 2pm.");
  for (const k of ["booked", "three_days", "day_before", "morning"] as const) {
    const text = firmMeetingText(k, base);
    expect(text).not.toContain("locked in");
    expect(text).not.toContain("YES");
    expect(text).toContain(noShow);
  }
  for (const k of ["booked", "day_before", "nudge", "morning", "hour", "ten"] as const) {
    const text = firmMeetingText(k, base);
    expect(text).not.toContain("/meet/abc"); // no video page
    expect(text).not.toContain("Peter");
  }
  for (const k of ["booked", "day_before", "nudge", "morning", "hour", "ten"] as const)
    expect(firmMeetingText(k, base).length).toBeLessThan(320);
});

test("a Queensland firm is told their own local time", () => {
  // Travis (Pradian): 10:30am Brisbane = 11:30am Sydney in summer.
  const qld = {
    contactName: "Travis Terracall",
    senderName: "Sophie",
    startsAt: "2026-12-14T00:30:00Z",
    zone: "Australia/Brisbane",
    pageUrl: "https://theboldportal.com/meet/abc",
    meetUrl: "https://meet.google.com/abc-defg-hij",
    now: Date.parse("2026-12-13T23:30:00Z"),
  };
  expect(firmMeetingText("morning", qld)).toContain("today at 10:30am");
  const plan = planFirmMeetingReminders({ startsAt: qld.startsAt, zone: qld.zone, bookedAt: "2026-12-10T00:45:00Z" });
  // 10am Queensland the working day before (Fri 11 Dec) = 00:00Z.
  expect(plan.find((p) => p.kind === "day_before")?.due_at).toBe("2026-12-11T00:00:00.000Z");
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

test("phone calls: texts say you'll ring them, never a Meet link", () => {
  const base = {
    contactName: "Travis Smith",
    senderName: "Sophie",
    startsAt: "2027-01-04T23:00:00Z", // 9am Tue 5 Jan, Queensland
    zone: "Australia/Brisbane",
    pageUrl: "https://theboldportal.com/meet/abc",
    meetUrl: null,
    now: Date.parse("2026-12-14T00:00:00Z"),
    callType: "phone" as const,
  };
  expect(firmMeetingText("booked", base)).toBe(
    "Hi Travis,\nJust confirming your call with us on Tue, 5 Jan at 9am. We'll call you on this number. If you can't make it, please let me know as soon as you can, as no-shows heavily impact our schedule.\nSophie\nBOLD",
  );
  for (const k of ["booked", "day_before", "nudge", "morning", "hour", "ten"] as const) {
    const text = firmMeetingText(k, base);
    expect(text).not.toContain("Google Meet");
    expect(text).not.toContain("/meet/abc");
    expect(text.length).toBeLessThan(320);
  }
  expect(defaultMeetingTitle("Pradian", "Peter Semrany", "phone")).toBe("Pradian × Bold — Peter (Phone call)");
});
