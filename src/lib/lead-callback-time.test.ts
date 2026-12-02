import { describe, expect, test } from "bun:test";
import { cleanWhen, resolveCallback, ruleWhen, whenLabel, zoneForPlace, NO_WHEN, type When } from "./lead-callback-time";

const SYD = "Australia/Sydney";
const PER = "Australia/Perth";
// Thursday 3 December 2026, Sydney is UTC+11 (daylight saving).
const at = (iso: string) => new Date(iso);
const thu2pm = at("2026-12-03T14:00:00+11:00");

/** The resolved time as a Sydney wall clock, e.g. "Fri 2026-12-04 14:00". */
function clock(d: Date, tz = SYD) {
  const f = new Intl.DateTimeFormat("en-AU", { timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
const resolve = (w: Partial<When>, now = thu2pm, tz = SYD) => resolveCallback({ ...NO_WHEN, ...w }, now, tz);

describe("reading the reply without AI", () => {
  test.each([
    ["Call me Friday at 2", { day: "friday", time: "14:00", part: null }],
    ["call me tomorrow arvo", { day: "tomorrow", time: null, part: "afternoon" }],
    ["after 5 is better", { day: null, time: "17:00", part: null }],
    ["Tmrw 10.30am pls", { day: "tomorrow", time: "10:30", part: null }],
    ["at work, try after work", { day: null, time: null, part: "evening" }],
    ["can you call next week", { day: "next_week", time: null, part: null }],
    ["Tonight works", { day: "today", time: null, part: "evening" }],
    ["Mon morning", { day: "monday", time: null, part: "morning" }],
    ["busy atm", { day: null, time: null, part: null }],
    ["thurs @ 3:15", { day: "thursday", time: "15:15", part: null }],
    ["9am monday", { day: "monday", time: "09:00", part: null }],
    ["12pm tomorrow", { day: "tomorrow", time: "12:00", part: null }],
  ])("%s", (text, want) => {
    expect(ruleWhen(text)).toEqual(want as When);
  });

  test("a phone number or price is not a time", () => {
    expect(ruleWhen("my other number is 0412 345 678").time).toBeNull();
    expect(ruleWhen("is it $5000?").time).toBeNull();
  });
});

describe("cleaning what the AI sends back", () => {
  test("keeps good fields, drops bad ones", () => {
    expect(cleanWhen({ day: "Friday", time: "14:00", part: "afternoon" })).toEqual({ day: "friday", time: "14:00", part: "afternoon" });
    expect(cleanWhen({ day: "someday", time: "2pm", part: "night" })).toEqual(NO_WHEN);
    expect(cleanWhen(null)).toEqual(NO_WHEN);
    expect(cleanWhen({ day: "next week" })).toEqual({ day: "next_week", time: null, part: null });
  });
});

describe("turning it into a callback time", () => {
  test("Friday at 2 → Friday 2pm", () => {
    const r = resolve({ day: "friday", time: "14:00" });
    expect(clock(r.at)).toBe("Fri 2026-12-04 14:00");
    expect(r.asked).toBe(true);
  });
  test("a day with no time → 10am", () => {
    expect(clock(resolve({ day: "monday" }).at)).toBe("Mon 2026-12-07 10:00");
  });
  test("tomorrow arvo → 2pm tomorrow", () => {
    expect(clock(resolve({ day: "tomorrow", part: "afternoon" }).at)).toBe("Fri 2026-12-04 14:00");
  });
  test("after work → 5:30pm today", () => {
    expect(clock(resolve({ part: "evening" }).at)).toBe("Thu 2026-12-03 17:30");
  });
  test("after 5 → 5pm today", () => {
    expect(clock(resolve({ time: "17:00" }).at)).toBe("Thu 2026-12-03 17:00");
  });
  test("a time already gone today → same time tomorrow", () => {
    expect(clock(resolve({ time: "11:00" }).at)).toBe("Fri 2026-12-04 11:00");
  });
  test("today's weekday at a time already gone → next week", () => {
    expect(clock(resolve({ day: "thursday", time: "11:00" }).at)).toBe("Thu 2026-12-10 11:00");
  });
  test("'Thursday' said on Thursday morning → today", () => {
    expect(clock(resolve({ day: "thursday" }, at("2026-12-03T08:30:00+11:00")).at)).toBe("Thu 2026-12-03 10:00");
  });
  test("this morning, said in the afternoon → in half an hour", () => {
    expect(clock(resolve({ day: "today", part: "morning" }).at)).toBe("Thu 2026-12-03 14:30");
  });
  test("tonight, said at 7:30pm → tomorrow evening", () => {
    expect(clock(resolve({ day: "today", part: "evening" }, at("2026-12-03T19:30:00+11:00")).at)).toBe("Fri 2026-12-04 10:00");
  });
  test("later today → about two hours", () => {
    expect(clock(resolve({ day: "today" }).at)).toBe("Thu 2026-12-03 16:00");
  });
  test("next week → Monday 10am", () => {
    expect(clock(resolve({ day: "next_week" }).at)).toBe("Mon 2026-12-07 10:00");
  });
  test("too early or too late is moved into calling hours", () => {
    expect(clock(resolve({ day: "friday", time: "06:30" }).at)).toBe("Fri 2026-12-04 08:00");
    expect(clock(resolve({ day: "friday", time: "21:00" }).at)).toBe("Fri 2026-12-04 19:45");
  });
  test("a date", () => {
    expect(clock(resolve({ day: "2026-12-14", time: "15:00" }).at)).toBe("Mon 2026-12-14 15:00");
  });
  test("no day or time → about three hours on, not confirmed by text", () => {
    const r = resolve({});
    expect(clock(r.at)).toBe("Thu 2026-12-03 17:00");
    expect(r.asked).toBe(false);
  });
  test("no day or time late in the day → 10am tomorrow", () => {
    expect(clock(resolve({}, at("2026-12-03T17:10:00+11:00")).at)).toBe("Fri 2026-12-04 10:00");
  });
  test("no day or time very early → 10am today", () => {
    expect(clock(resolve({}, at("2026-12-03T05:00:00+11:00")).at)).toBe("Thu 2026-12-03 10:00");
  });
  test("Perth: 5pm means 5pm in Perth", () => {
    const r = resolve({ time: "17:00" }, thu2pm, PER);
    expect(clock(r.at, PER)).toBe("Thu 2026-12-03 17:00");
    expect(clock(r.at, SYD)).toBe("Thu 2026-12-03 20:00");
  });
  test("across the daylight-saving change", () => {
    // Sydney clocks go back on Sunday 4 April 2027.
    const r = resolve({ day: "monday", time: "09:00" }, at("2027-04-02T12:00:00+11:00"));
    expect(clock(r.at)).toBe("Mon 2027-04-05 09:00");
  });
});

describe("saying it back", () => {
  test.each([
    ["2026-12-03T17:30:00+11:00", "today around 5:30pm"],
    ["2026-12-04T10:00:00+11:00", "tomorrow around 10am"],
    ["2026-12-07T14:00:00+11:00", "Monday around 2pm"],
    ["2026-12-14T12:00:00+11:00", "Monday 14 December around 12pm"],
  ])("%s → %s", (iso, want) => {
    expect(whenLabel(at(iso), thu2pm, SYD)).toBe(want);
  });
});

describe("time zones", () => {
  test.each([
    ["Perth", "Australia/Perth"],
    ["WA", "Australia/Perth"],
    ["Gold Coast", "Australia/Brisbane"],
    ["Adelaide", "Australia/Adelaide"],
    ["Melbourne", "Australia/Melbourne"],
    ["Parramatta", "Australia/Sydney"],
    [null, "Australia/Sydney"],
  ])("%s → %s", (place, tz) => {
    expect(zoneForPlace(place)).toBe(tz);
  });
});
