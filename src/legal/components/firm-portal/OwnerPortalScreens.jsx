import { DepositStatus } from "./DepositStatus";
import { comparePackDates, packDateLabel } from "./creditPackDates";
// Owner workspace rendered with the partner app screens. Data enters through the signed-in portal.
// Suburb suggestions use the ABS State Suburbs and Postal Areas (2011), via
// https://github.com/joahua/AusPostcode (CC BY 2.5 AU, https://creativecommons.org/licenses/by/2.5/au/).
// Duplicate and unclassified rows removed, NT postcodes padded and parenthetical qualifiers omitted.
import { TEST_FIRM_ID as publicDemoId } from "@/legal/lib/firm-portal-credits";
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/legal/data/au-public-holidays.ts
function normaliseState(input) {
  if (!input) return null;
  const s = input.trim().toUpperCase();
  const map = {
    "NSW": "NSW",
    "NEW SOUTH WALES": "NSW",
    "VIC": "VIC",
    "VICTORIA": "VIC",
    "QLD": "QLD",
    "QUEENSLAND": "QLD",
    "SA": "SA",
    "SOUTH AUSTRALIA": "SA",
    "WA": "WA",
    "WESTERN AUSTRALIA": "WA",
    "TAS": "TAS",
    "TASMANIA": "TAS",
    "NT": "NT",
    "NORTHERN TERRITORY": "NT",
    "ACT": "ACT",
    "AUSTRALIAN CAPITAL TERRITORY": "ACT"
  };
  return map[s] ?? null;
}
function getHolidayName(dateStr, state) {
  const code = normaliseState(state);
  if (!code) return null;
  const list = PUBLIC_HOLIDAYS[code];
  const hit = list.find((h) => h.date === dateStr);
  return hit ? hit.name : null;
}
function isPublicHoliday(dateStr, state) {
  return getHolidayName(dateStr, state) !== null;
}
var NATIONAL_2026, NATIONAL_2027, PUBLIC_HOLIDAYS;
var init_au_public_holidays = __esm({
  "src/legal/data/au-public-holidays.ts"() {
    "use strict";
    NATIONAL_2026 = [
      { date: "2026-01-01", name: "New Year's Day" },
      { date: "2026-01-26", name: "Australia Day" },
      { date: "2026-04-03", name: "Good Friday" },
      { date: "2026-04-06", name: "Easter Monday" },
      { date: "2026-04-25", name: "ANZAC Day" },
      { date: "2026-12-25", name: "Christmas Day" },
      { date: "2026-12-28", name: "Boxing Day (observed)" }
      // 26 Dec falls on Saturday
    ];
    NATIONAL_2027 = [
      { date: "2027-01-01", name: "New Year's Day" },
      { date: "2027-01-26", name: "Australia Day" },
      { date: "2027-03-26", name: "Good Friday" },
      { date: "2027-03-29", name: "Easter Monday" },
      { date: "2027-04-26", name: "ANZAC Day (observed)" },
      // 25 Apr falls on Sunday
      { date: "2027-12-27", name: "Christmas Day (observed)" },
      // 25 Dec Saturday
      { date: "2027-12-28", name: "Boxing Day (observed)" }
      // 26 Dec Sunday
    ];
    PUBLIC_HOLIDAYS = {
      NSW: [
        ...NATIONAL_2026,
        { date: "2026-04-04", name: "Easter Saturday" },
        { date: "2026-04-05", name: "Easter Sunday" },
        { date: "2026-06-08", name: "King's Birthday" },
        { date: "2026-10-05", name: "Labour Day" },
        ...NATIONAL_2027,
        { date: "2027-03-27", name: "Easter Saturday" },
        { date: "2027-03-28", name: "Easter Sunday" },
        { date: "2027-06-14", name: "King's Birthday" },
        { date: "2027-10-04", name: "Labour Day" }
      ],
      VIC: [
        ...NATIONAL_2026,
        { date: "2026-03-09", name: "Labour Day" },
        { date: "2026-04-04", name: "Easter Saturday" },
        { date: "2026-04-05", name: "Easter Sunday" },
        { date: "2026-06-08", name: "King's Birthday" },
        { date: "2026-09-25", name: "AFL Grand Final Friday" },
        { date: "2026-11-03", name: "Melbourne Cup Day" },
        ...NATIONAL_2027,
        { date: "2027-03-08", name: "Labour Day" },
        { date: "2027-03-27", name: "Easter Saturday" },
        { date: "2027-03-28", name: "Easter Sunday" },
        { date: "2027-06-14", name: "King's Birthday" },
        { date: "2027-11-02", name: "Melbourne Cup Day" }
      ],
      QLD: [
        ...NATIONAL_2026,
        { date: "2026-05-04", name: "Labour Day" },
        { date: "2026-08-12", name: "Royal Queensland Show (Brisbane)" },
        { date: "2026-10-05", name: "King's Birthday" },
        ...NATIONAL_2027,
        { date: "2027-05-03", name: "Labour Day" },
        { date: "2027-08-11", name: "Royal Queensland Show (Brisbane)" },
        { date: "2027-10-04", name: "King's Birthday" }
      ],
      SA: [
        ...NATIONAL_2026,
        { date: "2026-03-09", name: "Adelaide Cup Day" },
        { date: "2026-04-04", name: "Easter Saturday" },
        { date: "2026-06-08", name: "King's Birthday" },
        { date: "2026-10-05", name: "Labour Day" },
        { date: "2026-12-24", name: "Christmas Eve (part day)" },
        { date: "2026-12-31", name: "New Year's Eve (part day)" },
        ...NATIONAL_2027,
        { date: "2027-03-08", name: "Adelaide Cup Day" },
        { date: "2027-03-27", name: "Easter Saturday" },
        { date: "2027-06-14", name: "King's Birthday" },
        { date: "2027-10-04", name: "Labour Day" }
      ],
      WA: [
        ...NATIONAL_2026,
        { date: "2026-03-02", name: "Labour Day" },
        { date: "2026-06-01", name: "Western Australia Day" },
        { date: "2026-09-28", name: "King's Birthday" },
        ...NATIONAL_2027,
        { date: "2027-03-01", name: "Labour Day" },
        { date: "2027-06-07", name: "Western Australia Day" },
        { date: "2027-09-27", name: "King's Birthday" }
      ],
      TAS: [
        ...NATIONAL_2026,
        { date: "2026-02-09", name: "Royal Hobart Regatta (south)" },
        { date: "2026-03-09", name: "Eight Hours Day" },
        { date: "2026-04-07", name: "Easter Tuesday (public service)" },
        { date: "2026-06-08", name: "King's Birthday" },
        ...NATIONAL_2027,
        { date: "2027-02-08", name: "Royal Hobart Regatta (south)" },
        { date: "2027-03-08", name: "Eight Hours Day" },
        { date: "2027-03-30", name: "Easter Tuesday (public service)" },
        { date: "2027-06-14", name: "King's Birthday" }
      ],
      NT: [
        ...NATIONAL_2026,
        { date: "2026-04-04", name: "Easter Saturday" },
        { date: "2026-05-04", name: "May Day" },
        { date: "2026-06-08", name: "King's Birthday" },
        { date: "2026-08-03", name: "Picnic Day" },
        ...NATIONAL_2027,
        { date: "2027-03-27", name: "Easter Saturday" },
        { date: "2027-05-03", name: "May Day" },
        { date: "2027-06-14", name: "King's Birthday" },
        { date: "2027-08-02", name: "Picnic Day" }
      ],
      ACT: [
        ...NATIONAL_2026,
        { date: "2026-03-09", name: "Canberra Day" },
        { date: "2026-04-04", name: "Easter Saturday" },
        { date: "2026-04-05", name: "Easter Sunday" },
        { date: "2026-05-25", name: "Reconciliation Day" },
        { date: "2026-06-08", name: "King's Birthday" },
        { date: "2026-10-05", name: "Labour Day" },
        ...NATIONAL_2027,
        { date: "2027-03-08", name: "Canberra Day" },
        { date: "2027-03-27", name: "Easter Saturday" },
        { date: "2027-03-28", name: "Easter Sunday" },
        { date: "2027-05-31", name: "Reconciliation Day" },
        { date: "2027-06-14", name: "King's Birthday" },
        { date: "2027-10-04", name: "Labour Day" }
      ]
    };
  }
});

// src/legal/lib/slot-generation.ts
function recurrenceMatches(b, date, dow) {
  if (!b.is_recurring || b.excluded_dates?.includes(ymdLocal(date))) return false;
  const d = dow ?? dayOfWeekSunFirst(date);
  if (b.date && ymdLocal(date) < b.date) return false;
  if (b.recur_until && ymdLocal(date) > b.recur_until) return false;
  const pattern = b.recur_pattern ?? "weekly";
  if (pattern === "daily") return true;
  if (pattern === "weekly") {
    const days2 = b.recur_days_of_week && b.recur_days_of_week.length > 0 ? b.recur_days_of_week : b.recur_day_of_week != null ? [b.recur_day_of_week] : [];
    return days2.includes(d);
  }
  if (pattern === "monthly_date") {
    return b.recur_day_of_month != null && date.getDate() === b.recur_day_of_month;
  }
  if (pattern === "monthly_nth_dow") {
    if (b.recur_day_of_week == null || b.recur_nth_week == null) return false;
    if (b.recur_day_of_week !== d) return false;
    const occurrence = Math.floor((date.getDate() - 1) / 7) + 1;
    if (b.recur_nth_week === 5) {
      const next = new Date(date);
      next.setDate(date.getDate() + 7);
      return next.getMonth() !== date.getMonth();
    }
    return occurrence === b.recur_nth_week;
  }
  return false;
}
function effectiveHoursFor(date, tradingHours, overrides = [], firmState) {
  const dateStr = ymdLocal(date);
  const dow = dayOfWeekSunFirst(date);
  const baseTh = tradingHours.find((t) => t.day_of_week === dow);
  const ov = overrides.find((o) => o.override_date === dateStr);
  if (ov?.override_type === "open" && ov.start_time && ov.end_time) {
    return {
      day_of_week: dow,
      open_time: ov.start_time,
      close_time: ov.end_time,
      is_closed: false,
      consult_duration_mins: baseTh?.consult_duration_mins || 60,
      slot_times: baseTh?.slot_times ?? null
    };
  }
  if (ov?.override_type === "closed" || ov?.override_type === "blocked") {
    return baseTh ? { ...baseTh, is_closed: true } : null;
  }
  if (firmState && isPublicHoliday(dateStr, firmState)) {
    return baseTh ? { ...baseTh, is_closed: true } : null;
  }
  return baseTh ?? null;
}
function holidayLabelFor(date, overrides = [], firmState) {
  const dateStr = ymdLocal(date);
  const ov = overrides.find((o) => o.override_date === dateStr);
  if (ov?.override_type === "open") return null;
  return getHolidayName(dateStr, firmState);
}
function blocksForDate(date, blocks) {
  return blocks.filter((b) => b.is_recurring ? recurrenceMatches(b, date) : b.date === ymdLocal(date)).map((b) => ({ ...b, start_time: b.start_time || "00:00", end_time: b.end_time || "24:00" }));
}
function generateSlots(date, tradingHours, blockedSlots, existingAppts = [], overrides = [], firmState, minGapMins = 0, consultationMinutes = CONSULT_LENGTH_MIN) {
  const dow = dayOfWeekSunFirst(date);
  const dateStr = ymdLocal(date);
  const th = effectiveHoursFor(date, tradingHours, overrides, firmState);
  if (!th || th.is_closed) return [];
  const openMin = hhmmToMin(th.open_time);
  const closeMin = hhmmToMin(th.close_time);
  const step = th.consult_duration_mins || 60;
  const consultLen = consultationMinutes;
  if (!Number.isInteger(consultLen) || consultLen < 5 || consultLen > 240 || !Number.isInteger(minGapMins) || minGapMins < 0 || minGapMins > 180 || !Number.isInteger(step) || step < 1 || !Number.isFinite(openMin) || !Number.isFinite(closeMin) || closeMin <= openMin)
    return [];
  if (existingAppts.some(
    (a) => a.appointment_date === dateStr && (!Number.isFinite(hhmmToMin(a.appointment_time)) || appointmentDuration(a) < 5 || appointmentDuration(a) > 240)
  ))
    return [];
  const gap = Math.max(0, minGapMins | 0);
  const blocks = [];
  for (const b of blockedSlots) {
    if (b.is_recurring) {
      if (recurrenceMatches(b, date, dow)) {
        blocks.push([
          b.start_time ? hhmmToMin(b.start_time) : 0,
          b.end_time ? hhmmToMin(b.end_time) : 1440
        ]);
      }
    } else if (b.date === dateStr) {
      if (!b.start_time || !b.end_time) blocks.push([openMin, closeMin]);
      else
        blocks.push([
          b.start_time ? hhmmToMin(b.start_time) : 0,
          b.end_time ? hhmmToMin(b.end_time) : 1440
        ]);
    }
  }
  if (blocks.some(([s, e]) => !Number.isFinite(s) || !Number.isFinite(e) || e <= s)) return [];
  const apptByMin = /* @__PURE__ */ new Map();
  const apptRanges = [];
  const gapRanges = [];
  for (const a of existingAppts) {
    if (a.appointment_date !== dateStr) continue;
    const start3 = hhmmToMin(a.appointment_time);
    apptByMin.set(start3, a.client_name);
    apptRanges.push([start3, start3 + appointmentDuration(a)]);
    gapRanges.push([start3 - gap, start3 + appointmentDuration(a) + gap]);
  }
  const fixed = Array.from(new Set((th.slot_times ?? []).map((t) => hhmmToMin(String(t))))).sort(
    (a, b) => a - b
  );
  const starts = [];
  if (fixed.length > 0)
    starts.push(
      ...fixed.filter((m) => Number.isFinite(m) && m >= openMin && m + consultLen <= closeMin)
    );
  else for (let m = openMin; m + consultLen <= closeMin; m += step) starts.push(m);
  const slots2 = [];
  for (const m of starts) {
    const slotEnd = m + consultLen;
    const blocked = blocks.some(([s, e]) => m < e && slotEnd > s);
    const overlapping = apptRanges.some(([s, e]) => m < e && slotEnd > s);
    const withinGap = !overlapping && gap > 0 && gapRanges.some(([s, e]) => m < e && slotEnd > s);
    const apptMatch = apptByMin.has(m);
    const booked = overlapping || withinGap;
    slots2.push({
      time: minToHHMM(m),
      label: minToLabel(m),
      available: !blocked && !booked,
      blocked,
      booked,
      clientName: apptMatch ? apptByMin.get(m) ?? null : null
    });
  }
  return slots2;
}
function summarizeDay(date, tradingHours, blockedSlots, existingAppts = [], overrides = [], firmState, minGapMins = 0) {
  const th = effectiveHoursFor(date, tradingHours, overrides, firmState);
  const dateStr = ymdLocal(date);
  const ov = overrides.find((o) => o.override_date === dateStr);
  const openedOverride = ov?.override_type === "open";
  const holidayName = holidayLabelFor(date, overrides, firmState);
  if (!th || th.is_closed) {
    return {
      closed: true,
      allBlocked: false,
      someBlocked: false,
      total: 0,
      bookedCount: 0,
      openedOverride: false,
      holidayName
    };
  }
  const slots2 = generateSlots(
    date,
    tradingHours,
    blockedSlots,
    existingAppts,
    overrides,
    firmState,
    minGapMins
  );
  const blockedCount = slots2.filter((s) => s.blocked).length;
  const bookedCount = slots2.filter((s) => s.booked).length;
  return {
    closed: false,
    allBlocked: slots2.length > 0 && blockedCount === slots2.length,
    someBlocked: blockedCount > 0 && blockedCount < slots2.length,
    total: slots2.length,
    bookedCount,
    openedOverride,
    holidayName
  };
}
var hhmmToMin, minToHHMM, minToLabel, dayOfWeekSunFirst, ymdLocal, CONSULT_LENGTH_MIN, appointmentDuration, DAY_SHORT;
var init_slot_generation = __esm({
  "src/legal/lib/slot-generation.ts"() {
    "use strict";
    init_au_public_holidays();
    hhmmToMin = (t) => {
      if (/am|pm/i.test(t)) {
        const m2 = /^(\d{1,2}):?(\d{2})?\s*(am|pm)/i.exec(t);
        if (!m2) return Number.NaN;
        let h2 = parseInt(m2[1], 10);
        const min = parseInt(m2[2] ?? "0", 10);
        if (h2 < 1 || h2 > 12 || min > 59) return Number.NaN;
        const ap = m2[3].toLowerCase();
        if (ap === "pm" && h2 !== 12) h2 += 12;
        if (ap === "am" && h2 === 12) h2 = 0;
        return h2 * 60 + min;
      }
      const m = /^(\d{1,2}):(\d{2})/.exec(t);
      if (!m) return Number.NaN;
      const h = Number(m[1]), minute = Number(m[2]);
      return h <= 24 && minute <= 59 && (h < 24 || minute === 0) ? h * 60 + minute : Number.NaN;
    };
    minToHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    minToLabel = (m) => {
      let h = Math.floor(m / 60);
      const mm = m % 60;
      const ap = h >= 12 ? "pm" : "am";
      h = h % 12 || 12;
      return `${h}:${String(mm).padStart(2, "0")}${ap}`;
    };
    dayOfWeekSunFirst = (d) => d.getDay();
    ymdLocal = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };
    CONSULT_LENGTH_MIN = 60;
    appointmentDuration = (a) => a.consultation_duration_minutes ?? CONSULT_LENGTH_MIN;
    DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  }
});

// src/legal/lib/timezone.ts
function sydneyTodayISO(now = /* @__PURE__ */ new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: APP_TIMEZONE });
}
function daysUntilSydney(bookingDateISO, now = /* @__PURE__ */ new Date()) {
  const today = (/* @__PURE__ */ new Date(sydneyTodayISO(now) + "T00:00:00Z")).getTime();
  const target = (/* @__PURE__ */ new Date(bookingDateISO + "T00:00:00Z")).getTime();
  return Math.round((target - today) / 864e5);
}
var APP_TIMEZONE;
var init_timezone = __esm({
  "src/legal/lib/timezone.ts"() {
    "use strict";
    APP_TIMEZONE = "Australia/Sydney";
  }
});

// src/legal/lib/firm-schedule.ts
function undoScheduleCommand(before, command, updated) {
  if (command.action === "block" && !command.id && command.dates.length === 1) {
    const known = new Set(before.blocks.map((block2) => block2.id));
    const added = updated.blocks.filter((block2) => !known.has(block2.id));
    const block = added[0];
    if (added.length === 1 && block && !block.is_recurring && block.date === command.dates[0] && block.id && hhmmToMin(block.start_time) === hhmmToMin(command.start) && hhmmToMin(block.end_time) === hhmmToMin(command.end)) {
      return { action: "unblock", id: block.id, scope: "date", date: block.date };
    }
  }
  return { action: "restore", configuration: before };
}
function calendarOverrides(s, day) {
  const h = s.holidays?.[day];
  if (!h || s.overrides.some((o) => o.override_date === day)) return s.overrides;
  const base = s.trading.find((t) => t.day_of_week === asDate(day).getDay());
  if (!base || base.is_closed || base.close_time <= h.from) return s.overrides;
  const closed = h.from <= base.open_time;
  return [
    {
      override_date: day,
      override_type: closed ? "closed" : "open",
      start_time: closed ? null : base.open_time,
      end_time: closed ? null : h.from
    }
  ];
}
function futureScheduleSlots(s, day, now = /* @__PURE__ */ new Date(), duration = s.consultation_minutes) {
  const today = scheduleDate(now, s.zone);
  const time = now.toLocaleTimeString("en-GB", {
    timeZone: s.zone ?? APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });
  return day < today ? [] : scheduleSlots(s, day, duration).filter(
    (slot) => slot.available && (day > today || slot.time > time)
  );
}
function datesForEdit(day, weekdays, until) {
  if (!validDate(day) || until && (!validDate(until) || until < day || until > addDays(day, 365)))
    throw new Error("Choose a repeat end date within the next year.");
  const selected = /* @__PURE__ */ new Set([asDate(day).getDay(), ...weekdays]);
  const end = until || addDays(day, 6);
  const days2 = [];
  for (let date = day; date <= end; date = addDays(date, 1)) {
    if (date === day || selected.has(asDate(date).getDay()) && (until || weekdays.includes(asDate(date).getDay())))
      days2.push(date);
  }
  return days2;
}
function freeIntervals(s, day) {
  const h = effectiveHoursFor(asDate(day), s.trading, calendarOverrides(s, day), s.state);
  if (!h || h.is_closed) return [];
  const from = hhmmToMin(h.open_time), until = hhmmToMin(h.close_time);
  const busy = [
    ...s.appointments.filter((a) => a.appointment_date === day).map(
      (a) => [
        hhmmToMin(a.appointment_time),
        hhmmToMin(a.appointment_time) + appointmentDuration(a) + s.buffer_minutes
      ]
    ),
    ...blocksForDate(asDate(day), s.blocks).map(
      (b) => [hhmmToMin(b.start_time), hhmmToMin(b.end_time)]
    )
  ].sort((a, b) => a[0] - b[0]);
  let cursor = from;
  const result = [];
  for (const [start3, end] of busy) {
    if (end <= cursor) continue;
    if (start3 > cursor) result.push([cursor, Math.min(start3, until)]);
    cursor = Math.max(cursor, end);
    if (cursor >= until) break;
  }
  if (cursor < until) result.push([cursor, until]);
  return result.filter(([a, b]) => b > a && a < until);
}
function blockedStartBands(s, day) {
  const hours2 = effectiveHoursFor(asDate(day), s.trading, calendarOverrides(s, day), s.state);
  if (!hours2 || hours2.is_closed) return [];
  const open = hhmmToMin(hours2.open_time), step = hours2.consult_duration_mins ?? 15;
  const free = freeIntervals(s, day);
  const bands = blocksForDate(asDate(day), s.blocks).flatMap((b) => {
    const until = hhmmToMin(b.start_time);
    const lastFittingStart = open + Math.floor((until - open - s.consultation_minutes) / step) * step;
    const from = lastFittingStart + step;
    return free.map(([a, z]) => [Math.max(a, from), Math.min(z, until)]).filter(([a, z]) => z > a);
  }).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const band of bands) {
    const previous = merged.at(-1);
    if (previous && band[0] <= previous[1]) previous[1] = Math.max(previous[1], band[1]);
    else merged.push([...band]);
  }
  return merged;
}
function clientBufferBands(s, appointment2) {
  const day = appointment2.appointment_date;
  const hours2 = effectiveHoursFor(asDate(day), s.trading, calendarOverrides(s, day), s.state);
  if (!hours2 || hours2.is_closed || !s.buffer_minutes) return [];
  const start3 = hhmmToMin(appointment2.appointment_time) + appointmentDuration(appointment2);
  const end = Math.min(start3 + s.buffer_minutes, hhmmToMin(hours2.close_time));
  let ranges = end > start3 ? [[start3, end]] : [];
  const occupied = [
    ...blocksForDate(asDate(day), s.blocks).map(
      (b) => [hhmmToMin(b.start_time), hhmmToMin(b.end_time)]
    ),
    ...s.appointments.filter((a) => a.id !== appointment2.id && a.appointment_date === day).map(
      (a) => [
        hhmmToMin(a.appointment_time),
        hhmmToMin(a.appointment_time) + appointmentDuration(a)
      ]
    )
  ];
  for (const [a, b] of occupied)
    ranges = ranges.flatMap(
      ([x, y]) => !overlap(x, y, a, b) ? [[x, y]] : [
        [x, Math.min(a, y)],
        [Math.max(b, x), y]
      ].filter(([from, to]) => to > from)
    );
  return ranges;
}
function schedulingWarnings(s, today = scheduleDate(/* @__PURE__ */ new Date(), s.zone)) {
  const warnings = [];
  for (const a of s.appointments.filter((a2) => a2.appointment_date >= today)) {
    const from = hhmmToMin(a.appointment_time), to = from + appointmentDuration(a);
    const hours2 = effectiveHoursFor(
      asDate(a.appointment_date),
      s.trading,
      calendarOverrides(s, a.appointment_date),
      s.state
    );
    const outside = !hours2 || hours2.is_closed || from < hhmmToMin(hours2.open_time) || to > hhmmToMin(hours2.close_time);
    const blocked = blocksForDate(asDate(a.appointment_date), s.blocks).some(
      (b) => overlap(from, to, hhmmToMin(b.start_time), hhmmToMin(b.end_time))
    );
    const collision = s.appointments.find(
      (b) => b.id !== a.id && b.appointment_date === a.appointment_date && overlap(
        from,
        to,
        hhmmToMin(b.appointment_time),
        hhmmToMin(b.appointment_time) + appointmentDuration(b)
      )
    );
    const previous = s.appointments.find(
      (b) => b.id !== a.id && b.appointment_date === a.appointment_date && hhmmToMin(b.appointment_time) <= from && hhmmToMin(b.appointment_time) + appointmentDuration(b) + s.buffer_minutes > from
    );
    if (outside || blocked || collision || previous)
      warnings.push({
        id: a.id,
        text: `${formatDay(a.appointment_date)} · ${timeLabel(from)}${a.client_name ? ` · ${a.client_name}` : ""}: ${outside ? "outside working hours" : blocked ? "overlaps blocked time" : collision ? `overlaps ${collision.client_name || "another appointment"}` : "not enough buffer between clients"}.`
      });
  }
  return warnings;
}
function checkRange(start3, end) {
  const a = hhmmToMin(start3), b = hhmmToMin(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || a >= 1440 || b > 1440 || b <= a)
    throw new Error("Choose an end time after the start time.");
  return [a, b];
}
function checkDates(dates) {
  if (!dates.length || dates.length > 366 || dates.some((d) => !validDate(d) || d < dates[0] || d > addDays(dates[0], 365)) || new Set(dates).size !== dates.length)
    throw new Error("Choose valid dates.");
}
function rejectBooked(s, dates, from, until, hours2 = false) {
  const booked = s.appointments.find(
    (a) => a.appointment_date >= scheduleDate(/* @__PURE__ */ new Date(), s.zone) && dates.includes(a.appointment_date) && (hours2 ? hhmmToMin(a.appointment_time) < from || hhmmToMin(a.appointment_time) + appointmentDuration(a) > until : overlap(
      from,
      until,
      hhmmToMin(a.appointment_time),
      hhmmToMin(a.appointment_time) + appointmentDuration(a)
    ))
  );
  if (booked)
    throw new Error(
      `A client is booked on ${formatDay(booked.appointment_date)} at ${timeLabel(hhmmToMin(booked.appointment_time))}. Keep their appointment free.`
    );
}
function applyScheduleCommand(current, command, createId = () => crypto.randomUUID()) {
  const next = structuredClone(current);
  if (command.action === "settings") {
    const { consultation_minutes: duration, buffer_minutes: buffer } = command;
    if (!Number.isInteger(duration) || duration < 5 || duration > 240 || !Number.isInteger(buffer) || buffer < 0 || buffer > 180)
      throw new Error("Choose a consultation of 5–240 minutes and a buffer of 0–180 minutes.");
    next.consultation_minutes = duration;
    next.buffer_minutes = buffer;
    if (command.apply_to_existing)
      next.appointments = next.appointments.map(
        (a) => a.appointment_date >= scheduleDate(/* @__PURE__ */ new Date(), next.zone) ? { ...a, consultation_duration_minutes: duration } : a
      );
    if (command.trading) {
      if (command.trading.length !== 7 || new Set(command.trading.map((h) => h.day_of_week)).size !== 7 || command.trading.some(
        (h) => !Number.isInteger(h.day_of_week) || h.day_of_week < 0 || h.day_of_week > 6
      ))
        throw new Error("Set operating hours for all seven days.");
      command.trading.filter((h) => !h.is_closed).forEach((h) => checkRange(h.open_time, h.close_time));
      next.trading = structuredClone(command.trading);
      for (const a of next.appointments.filter(
        (a2) => !command.apply_to_existing && a2.appointment_date >= scheduleDate(/* @__PURE__ */ new Date(), next.zone)
      )) {
        const h = effectiveHoursFor(
          asDate(a.appointment_date),
          next.trading,
          calendarOverrides(next, a.appointment_date),
          next.state
        );
        const oldHours = effectiveHoursFor(
          asDate(a.appointment_date),
          current.trading,
          calendarOverrides(current, a.appointment_date),
          current.state
        );
        const hoursKey = (value) => value ? JSON.stringify([
          value.is_closed,
          hhmmToMin(value.open_time),
          hhmmToMin(value.close_time)
        ]) : "closed";
        if (hoursKey(h) === hoursKey(oldHours)) continue;
        if (!h || h.is_closed || hhmmToMin(a.appointment_time) < hhmmToMin(h.open_time) || hhmmToMin(a.appointment_time) + appointmentDuration(a) > hhmmToMin(h.close_time))
          throw new Error(
            `A client is booked on ${formatDay(a.appointment_date)} at ${timeLabel(hhmmToMin(a.appointment_time))}. ` + (!h || h.is_closed ? "That day is closed. Check the booking before changing weekly hours." : "Keep the whole consultation within working hours.")
          );
      }
    }
  } else if (command.action === "block") {
    checkDates(command.dates);
    const [from, until] = checkRange(command.start, command.end);
    const existing = command.id ? next.blocks.find((b) => b.id === command.id) : void 0;
    if (command.id && !existing) throw new Error("This block has changed. Refresh and try again.");
    if (command.source_date !== void 0 && (!existing || !validDate(command.source_date) || command.dates.length !== 1 || command.scope === "series" || !blocksForDate(asDate(command.source_date), [existing]).length))
      throw new Error("This block has changed. Refresh and try again.");
    if (existing?.is_recurring && command.scope === "series") {
      const dates = next.appointments.filter((a) => blocksForDate(asDate(a.appointment_date), [existing]).length).map((a) => a.appointment_date);
      rejectBooked(next, dates, from, until);
      existing.start_time = command.start;
      existing.end_time = command.end;
    } else {
      rejectBooked(next, command.dates, from, until);
      if (existing?.is_recurring)
        existing.excluded_dates = [
          .../* @__PURE__ */ new Set([
            ...existing.excluded_dates ?? [],
            ...command.source_date ? [command.source_date] : command.dates
          ])
        ];
      else if (existing) next.blocks = next.blocks.filter((b) => b.id !== existing.id);
      for (const day of command.dates) {
        const conflict2 = blocksForDate(asDate(day), next.blocks).find((b) => {
          const start3 = hhmmToMin(b.start_time);
          const end = hhmmToMin(b.end_time);
          if (from === 0 && until === 1440 && (start3 !== 0 || end !== 1440)) return false;
          return overlap(from, until, start3, end);
        });
        if (conflict2)
          throw new Error(
            `${formatDay(day)} is already blocked from ${timeLabel(hhmmToMin(conflict2.start_time))} to ${timeLabel(hhmmToMin(conflict2.end_time))}. Choose another time or edit the existing block.`
          );
        next.blocks.push({
          id: createId(),
          date: day,
          start_time: command.start,
          end_time: command.end,
          is_recurring: false,
          recur_day_of_week: null
        });
      }
    }
  } else if (command.action === "unblock") {
    const existing = next.blocks.find((b) => b.id === command.id);
    if (!existing) throw new Error("This block has changed. Refresh and try again.");
    if (existing.is_recurring && command.scope === "date")
      existing.excluded_dates = [.../* @__PURE__ */ new Set([...existing.excluded_dates ?? [], command.date])];
    else next.blocks = next.blocks.filter((b) => b.id !== existing.id);
  } else if (command.action === "hours") {
    checkDates(command.dates);
    const [from, until] = command.closed ? [1440, 0] : checkRange(command.start, command.end);
    for (const day of command.dates) {
      const old = next.overrides.find((o) => o.override_date === day);
      if (day !== command.dates[0] && (old?.override_type === "closed" || old?.override_type === "blocked" || !!next.holidays?.[day] || !!holidayLabelFor(asDate(day), next.overrides, next.state)))
        continue;
      rejectBooked(next, [day], from, until, true);
      next.overrides = next.overrides.filter((o) => o.override_date !== day);
      next.overrides.push({
        override_date: day,
        override_type: command.closed ? "closed" : "open",
        start_time: command.closed ? null : command.start,
        end_time: command.closed ? null : command.end
      });
    }
  } else {
    const candidate = { ...next, ...structuredClone(command.configuration) };
    for (const b of candidate.blocks) {
      if (JSON.stringify(b) === JSON.stringify(next.blocks.find((old) => old.id === b.id)))
        continue;
      const affected = next.appointments.filter((a) => blocksForDate(asDate(a.appointment_date), [b]).length).map((a) => a.appointment_date);
      rejectBooked(next, affected, hhmmToMin(b.start_time), hhmmToMin(b.end_time));
    }
    const hoursKey = (o) => JSON.stringify(o && [o.override_type, o.start_time, o.end_time]);
    for (const day of new Set(
      [...next.overrides, ...candidate.overrides].map((o) => o.override_date).concat(
        next.appointments.filter((a) => JSON.stringify(next.trading) !== JSON.stringify(candidate.trading)).map((a) => a.appointment_date)
      )
    )) {
      if (JSON.stringify(next.trading) === JSON.stringify(candidate.trading) && hoursKey(next.overrides.find((o) => o.override_date === day)) === hoursKey(candidate.overrides.find((o) => o.override_date === day)))
        continue;
      const h = effectiveHoursFor(
        asDate(day),
        candidate.trading,
        calendarOverrides(candidate, day),
        candidate.state
      );
      rejectBooked(
        next,
        [day],
        h && !h.is_closed ? hhmmToMin(h.open_time) : 1440,
        h && !h.is_closed ? hhmmToMin(h.close_time) : 0,
        true
      );
    }
    Object.assign(next, structuredClone(command.configuration));
  }
  next.version = createId();
  return next;
}
var asDate, validDate, addDays, formatDay, timeLabel, rangeLabel, overlap, configurationOf, scheduleDate, scheduleSlots;
var init_firm_schedule = __esm({
  "src/legal/lib/firm-schedule.ts"() {
    "use strict";
    init_slot_generation();
    init_timezone();
    asDate = (day) => {
      const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
      return new Date(y, m - 1, d, 12);
    };
    validDate = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(asDate(day).getTime()) && ymdLocal(asDate(day)) === day;
    addDays = (day, n) => {
      const d = asDate(day);
      d.setDate(d.getDate() + n);
      return ymdLocal(d);
    };
    formatDay = (day) => asDate(day).toLocaleDateString("en-AU", {
      weekday: "short",
      day: "numeric",
      month: "short"
    });
    timeLabel = (minute) => minute === 1440 ? "End of day" : minToLabel(minute).replace(":00", "");
    rangeLabel = (start3, end) => `${timeLabel(start3)}–${timeLabel(end)}`;
    overlap = (a, b, c, d) => a < d && b > c;
    configurationOf = (s) => structuredClone({
      consultation_minutes: s.consultation_minutes,
      buffer_minutes: s.buffer_minutes,
      blocks: s.blocks,
      overrides: s.overrides,
      trading: s.trading
    });
    scheduleDate = (now = /* @__PURE__ */ new Date(), zone) => zone ? now.toLocaleDateString("en-CA", { timeZone: zone }) : sydneyTodayISO(now);
    scheduleSlots = (s, day, duration = s.consultation_minutes) => validDate(day) ? generateSlots(
      asDate(day),
      s.trading,
      s.blocks,
      s.appointments,
      calendarOverrides(s, day),
      s.state,
      s.buffer_minutes,
      duration
    ) : [];
  }
});

// src/legal/lib/firm-no-shows.ts
function isNoShowAppointment(appointment2) {
  return appointment2.status !== "cancelled" && !appointment2.disqualified_at && appointment2.outcome !== "disqualified" && (appointment2.outcome === "noshow" || appointment2.status === "no_show");
}
function appointmentTimeSeconds(value) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(value?.trim() ?? "");
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? 0);
  const meridiem = match[4]?.toLowerCase();
  if (minute > 59 || second > 59 || (meridiem ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (meridiem) hour = hour % 12 + (meridiem === "pm" ? 12 : 0);
  return hour * 3600 + minute * 60 + second;
}
function deduplicateNoShows(appointments) {
  const result = [];
  const positions = /* @__PURE__ */ new Map();
  for (const appointment2 of appointments) {
    if (!isNoShowAppointment(appointment2) || !appointment2.lead_id) {
      result.push(appointment2);
      continue;
    }
    const key2 = JSON.stringify([appointment2.firm_id ?? null, appointment2.lead_id]);
    const index = positions.get(key2);
    if (index === void 0) {
      positions.set(key2, result.length);
      result.push(appointment2);
      continue;
    }
    const current = result[index];
    const dateOrder = (appointment2.appointment_date ?? "").localeCompare(
      current.appointment_date ?? ""
    );
    const timeOrder = (appointmentTimeSeconds(appointment2.appointment_time) ?? -1) - (appointmentTimeSeconds(current.appointment_time) ?? -1);
    if (dateOrder > 0 || dateOrder === 0 && (timeOrder > 0 || timeOrder === 0 && (appointment2.id ?? "") > (current.id ?? "")))
      result[index] = appointment2;
  }
  return result;
}
var init_firm_no_shows = __esm({
  "src/legal/lib/firm-no-shows.ts"() {
    "use strict";
  }
});

// src/legal/lib/firm-portal-credits.ts
function firmKey(id) {
  return typeof id === "string" ? id.trim().toLowerCase().replace(/[{}-]/g, "") : "";
}
function isPilotFirm(id) {
  return firmKey(id) === pilotKey;
}
function isTrialFirm(id) {
  const key2 = firmKey(id);
  return key2 === pilotKey || key2 === demoKey;
}
function sampleBooking(name, firmId) {
  return !isTrialFirm(firmId) && /\btest\b/i.test(name ?? "");
}
function creditBalance(capacity, consumed) {
  return capacity - consumed;
}
function isCountedPack(pack) {
  return pack.status === "active" || pack.status === "completed";
}
function countPortalCredits(appointments, firmId) {
  let delivered = 0;
  let reserved = 0;
  let noShows = 0;
  const eligible = appointments.filter(
    (a) => (!a.firm_id || a.firm_id === firmId) && !sampleBooking(a.client_name, firmId) && a.status !== "cancelled" && !a.disqualified_at && a.outcome !== "disqualified"
  );
  for (const a of deduplicateNoShows(eligible)) {
    if (a.outcome === "noshow" || a.status === "no_show") noShows++;
    else if (a.outcome === "show" || a.outcome === "signed" || a.status === "showed") delivered++;
    else reserved++;
  }
  return { delivered, reserved, noShows, bookedSlots: delivered + reserved };
}
var TEST_FIRM_ID, PILOT_FIRM, pilotKey, demoKey;
var init_firm_portal_credits = __esm({
  "src/legal/lib/firm-portal-credits.ts"() {
    "use strict";
    init_firm_no_shows();
    TEST_FIRM_ID = publicDemoId;
    PILOT_FIRM = document.documentElement.dataset.workspace;
    pilotKey = firmKey(PILOT_FIRM);
    demoKey = firmKey(TEST_FIRM_ID);
  }
});

// mobile/pilot/transport.js
function useWorkspace(handler, preview, selected = PILOT_FIRM) {
  generation++;
  firm = selected;
  pending = void 0;
  local = handler;
  viewingFirm = preview;
}
async function api(op, data = {}) {
  if (viewingFirm && !["snapshot", "open-preview", "history", "slots"].includes(op))
    throw Error("Exit firm view to make changes.");
  if (local) return local(op, data);
  const r = await fetch("/api/" + op, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Prominent": viewingFirm ? "preview" : "pilot"
    },
    body: JSON.stringify(data),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15e3)
  });
  if (r.status === 403 || r.status === 401)
    throw Error("Check your firm access and sign in again.");
  const json = await r.json();
  if (!r.ok) throw Error(json.error || "Unable to sync. Try again.");
  return json;
}
var viewingFirm, pending, firm, generation, local, snapshot, refresh, action, supabase, useServerFn, getFirmSchedule, saveFirmSchedule, getFirmCalendarHistory, storesTrialRequests, requestFirmPackFn, processConsultOutcomeFn, flagConflictFn, markNoShowFn, availableSlotsFn, rescheduleAppointmentFn, partnerSetup, Unavailable;
var init_transport = __esm({
  "mobile/pilot/transport.js"() {
    "use strict";
    init_firm_portal_credits();
    viewingFirm = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "firm";
    firm = PILOT_FIRM;
    generation = 0;
    snapshot = () => {
      if (pending) return pending;
      const request = api("snapshot").finally(() => {
        if (pending === request) pending = null;
      });
      return pending = request;
    };
    refresh = () => {
      pending = null;
      window.dispatchEvent(new Event("online"));
      if (typeof BroadcastChannel !== "undefined") {
        const ch = new BroadcastChannel("pilot-calendar");
        ch.postMessage("refresh");
        ch.close();
      }
    };
    action = (op) => async ({ data }) => {
      const result = await api(op, data);
      refresh();
      return result;
    };
    supabase = {
      async rpc(name, args) {
        if (name === "partner_reclassification") {
          const data = await api("review", {
            appointmentId: args.p_appointment,
            reason: args.p_reason,
            acknowledged: args.p_acknowledged
          });
          if (args.p_reason && data) refresh();
          return { data, error: null };
        }
        if (name !== "set_partner_alert" || args.p_firm !== firm)
          throw Error("Access denied");
        await api("alert", { key: args.p_key, value: args.p_on });
        refresh();
        return { data: args.p_on, error: null };
      },
      channel() {
        return {
          on(event, where, fn) {
            this.fn = fn;
            return this;
          },
          subscribe() {
            this.channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pilot-calendar") : null;
            if (this.channel) this.channel.onmessage = this.fn;
            return this;
          }
        };
      },
      removeChannel(ch) {
        ch.channel?.close();
      },
      from(table) {
        const scope = generation;
        let verified = false, range2;
        const q = {
          select() {
            return q;
          },
          eq(k, v) {
            if ((k === "firm_id" || table === "partner_firms" && k === "id") && v === firm)
              verified = true;
            return q;
          },
          range(from, to) {
            range2 = [from, to + 1];
            return q;
          },
          maybeSingle() {
            return q;
          },
          order() {
            return q;
          },
          then(resolve, reject2) {
            return snapshot().then((state) => {
              if (scope !== generation || !verified || state.schedule.firm_id !== firm)
                throw Error("Access denied");
              const s = state.schedule;
              const rows = {
                partner_firms: {
                  state: s.state,
                  alerts: state.alerts,
                  threshold: state.threshold
                },
                partner_visits: s.appointments,
                firm_trading_hours: s.trading.map((h) => ({
                  ...h,
                  is_open: !h.is_closed
                })),
                partner_blocks: s.blocks,
                firm_availability: s.overrides,
                firm_locations: state.offices,
                partner_credits: firm !== PILOT_FIRM ? state.credits : [
                  {
                    id: "pilot",
                    firm_id: firm,
                    status: "active",
                    on_hold: false,
                    pack_size: state.capacity
                  }
                ]
              };
              if (!Object.hasOwn(rows, table)) throw Error("Access denied");
              const data = rows[table];
              return { data: range2 ? data.slice(...range2) : data, error: null };
            }).then(resolve, reject2);
          }
        };
        return q;
      }
    };
    useServerFn = (f) => f;
    getFirmSchedule = async ({ data } = {}) => {
      const scope = generation;
      if (data?.firmId && data.firmId !== firm) throw Error("Choose the firm again.");
      const state = await snapshot();
      if (scope !== generation || state.schedule.firm_id !== firm) throw Error("Choose the firm again.");
      return state.schedule;
    };
    saveFirmSchedule = action("schedule");
    getFirmCalendarHistory = ({ data }) => api("history", data);
    storesTrialRequests = true;
    requestFirmPackFn = ({ data }) => api("pack-request", data);
    processConsultOutcomeFn = action("show");
    flagConflictFn = action("conflict");
    markNoShowFn = action("noshow");
    availableSlotsFn = ({ data }) => api("slots", data);
    rescheduleAppointmentFn = action("move");
    partnerSetup = ({ data }) => api("setup", data);
    Unavailable = () => {
      throw Error("This action is unavailable in the private pilot.");
    };
  }
});

// mobile/src/TypingTools.tsx
import { useLayoutEffect as useLayoutEffect4, useRef as useRef8, useState as useState14 } from "react";
import { ChevronDown as ChevronDown4, ChevronUp as ChevronUp2, KeyboardOff } from "lucide-react";
function fields(root) {
  return [
    ...root?.querySelectorAll(
      selector
    ) ?? []
  ].filter(
    (el) => el.getClientRects().length && !el.disabled && !el.readOnly && el.closest("dialog,main.app.ob") === root
  );
}
function TypingTools({ action: action2 }) {
  const bar = useRef8(null);
  const [active, focus] = useState14(null);
  useLayoutEffect4(() => {
    const panel = bar.current?.closest("dialog,main.app.ob");
    if (!panel) return;
    const capture = (event) => {
      const target = event.composedPath()[0];
      if (target instanceof HTMLElement && target.matches(selector) && target.closest("dialog,main.app.ob") === panel) focus(target);
    };
    panel.addEventListener("focusin", capture);
    return () => panel.removeEventListener("focusin", capture);
  }, []);
  const root = active?.closest("dialog,main.app.ob") ?? null;
  const items = fields(root);
  const index = items.findIndex((el) => el === active);
  const move = (step) => {
    const next = items[index + step];
    if (!next) return;
    next.focus({ preventScroll: true });
  };
  return <div
    ref={bar}
    className="typing-tools"
    onMouseDown={(event) => event.preventDefault()}
  >
      {items.length > 1 && <>
          <button
    type="button"
    aria-label="Previous field"
    disabled={index < 1}
    onClick={() => move(-1)}
  >
            <ChevronUp2 size={20} />
          </button>
          <button
    type="button"
    aria-label="Next field"
    disabled={index < 0 || index >= items.length - 1}
    onClick={() => move(1)}
  >
            <ChevronDown4 size={20} />
          </button>
        </>}
      <button
    type="button"
    aria-label="Hide keyboard"
    onClick={() => {
      active?.blur();
    }}
  >
        <KeyboardOff size={19} />
      </button>
      {action2 && <button
    type="button"
    className="typing-action"
    aria-label={action2.label}
    disabled={action2.disabled}
    onClick={action2.run}
  >
          {action2.compactLabel ?? action2.label}
        </button>}
    </div>;
}
var selector;
var init_TypingTools = __esm({
  "mobile/src/TypingTools.tsx"() {
    "use strict";
    selector = 'input:not([type]),input[type="text"],input[type="tel"],input[type="email"],input[type="search"],input[type="number"],textarea';
  }
});

// mobile/src/useKeyboardLayout.ts
import { useLayoutEffect as useLayoutEffect5 } from "react";
function useKeyboardLayout(root) {
  useLayoutEffect5(() => {
    const view = window.visualViewport;
    const main = root.current;
    if (!main || !view) return;
    const tree = main.getRootNode();
    const frame = main.matches("main") ? main.closest(".setup-desk") ?? main : main;
    const modal = main instanceof HTMLDialogElement;
    const fullHeight = Math.max(window.innerHeight, view.height);
    const initialWidth = window.innerWidth;
    let keyboard = false;
    let pending2 = 0;
    let previousHeight = view.height;
    let revealing = null;
    function release() {
      revealing = null;
      cancelAnimationFrame(pending2);
    }
    function align() {
      if (!view) return;
      frame.style.top = keyboard && view.offsetTop ? view.offsetTop + "px" : "";
      if (!modal) frame.style.position = keyboard && view.offsetTop ? "relative" : "";
    }
    function reveal() {
      if (!main || !view || !revealing || revealing !== tree.activeElement || revealing.closest("dialog,main.app.ob") !== main)
        return;
      const area = revealing.closest(".ob-scroll,.dialogInner");
      if (!area) return;
      const rect = revealing.getBoundingClientRect();
      const bounds = area.getBoundingClientRect();
      const top = Math.max(bounds.top, view.offsetTop) + (area.querySelector(".dialogTop")?.getBoundingClientRect().height ?? 0);
      const bottom = Math.min(bounds.bottom, view.offsetTop + view.height);
      const available = bottom - top;
      if (available <= 0) return;
      const label2 = revealing.closest(".costs")?.querySelector("b") ?? (revealing instanceof HTMLInputElement || revealing instanceof HTMLTextAreaElement ? revealing.labels?.[0] : null);
      const labelTop = label2?.getBoundingClientRect().top ?? rect.top;
      const start3 = Math.min(
        rect.top,
        Math.max(labelTop, rect.bottom - available + 12)
      );
      const suggestion = revealing.closest(".suburb-lookup")?.querySelector("button");
      const below = suggestion ? Math.max(0, Math.min(
        suggestion.getBoundingClientRect().bottom - rect.bottom,
        available - (rect.bottom - start3) - 12
      )) : 0;
      if (rect.bottom + below > bottom - 6)
        area.scrollTop += rect.bottom + below - bottom + 6;
      else if (start3 < top) area.scrollTop -= top - start3 + 6;
    }
    function resize() {
      if (!main || !view) return;
      const wasOpen = keyboard;
      const baseline = window.innerWidth === initialWidth ? fullHeight : window.innerHeight;
      keyboard = Math.abs(view.scale - 1) < 0.02 && Math.max(window.innerHeight, baseline) - view.height > 100;
      main.classList.toggle("typing", keyboard);
      frame.style.height = keyboard ? view.height + "px" : "";
      align();
      if (!keyboard) release();
      else {
        if (!wasOpen) revealing = tree.activeElement;
        if (revealing && (!wasOpen || view.height < previousHeight)) {
          cancelAnimationFrame(pending2);
          pending2 = requestAnimationFrame(reveal);
        }
      }
      previousHeight = view.height;
    }
    function focus(event) {
      if (!(event.target instanceof HTMLElement) || event.target.closest("dialog,main.app.ob") !== main || !event.target.matches("input,textarea"))
        return;
      release();
      revealing = event.target;
      pending2 = requestAnimationFrame(reveal);
    }
    function dismiss(event) {
      const target = event.target;
      if (!keyboard || !(target instanceof Element) || target.closest(
        "input,textarea,select,label,button,a,summary,[role=button]"
      ))
        return;
      if (tree.activeElement instanceof HTMLElement && tree.activeElement.closest("dialog,main.app.ob") === main)
        tree.activeElement.blur();
    }
    main.addEventListener("focusin", focus);
    main.addEventListener("click", dismiss);
    resize();
    view.addEventListener("resize", resize);
    view.addEventListener("scroll", align);
    const gestures = ["pointerdown", "touchstart", "wheel"];
    gestures.forEach(
      (type) => main.addEventListener(type, release, { capture: true, passive: true })
    );
    return () => {
      release();
      frame.style.height = "";
      frame.style.top = "";
      if (!modal) frame.style.position = "";
      main.removeEventListener("focusin", focus);
      main.removeEventListener("click", dismiss);
      view.removeEventListener("resize", resize);
      view.removeEventListener("scroll", align);
      gestures.forEach((type) => main.removeEventListener(type, release, true));
    };
  }, [root]);
}
var init_useKeyboardLayout = __esm({
  "mobile/src/useKeyboardLayout.ts"() {
    "use strict";
  }
});

// mobile/src/amountEntry.ts
function displayAmount(raw) {
  if (!/^\d*(?:\.\d*)?$/.test(raw)) return raw;
  const [whole, cents] = raw.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (cents === void 0 ? "" : "." + cents);
}
function editAmount(previous, text, caret, action2) {
  const old = displayAmount(previous);
  const clean = (s) => s.trim().replace(/^\$\s*/, "").replaceAll(",", "");
  let raw = clean(text);
  let offset2 = clean(text.slice(0, caret)).length;
  if (raw === previous && text.length === old.length - 1 && old[caret] === ",") {
    if (action2 === "deleteContentBackward" && offset2 > 0) {
      raw = raw.slice(0, offset2 - 1) + raw.slice(offset2);
      offset2--;
    } else if (action2 === "deleteContentForward") {
      raw = raw.slice(0, offset2) + raw.slice(offset2 + 1);
    }
  }
  const pasted = text.trim().replace(/^\$\s*/, "");
  if ((action2 === "insertFromPaste" || previous.includes(",") || action2 === "insertText" && text.split(",").length > old.split(",").length) && pasted.includes(",") && !/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(pasted)) {
    return { raw: pasted, caret: pasted.length };
  }
  const formatted = displayAmount(raw);
  let pos = 0;
  while (pos < formatted.length && offset2 > 0)
    if (formatted[pos++] !== ",") offset2--;
  return { raw, caret: pos };
}
var init_amountEntry = __esm({
  "mobile/src/amountEntry.ts"() {
    "use strict";
  }
});

// mobile/src/deskContext.ts
import { createContext } from "react";
var LiveSetup;
var init_deskContext = __esm({
  "mobile/src/deskContext.ts"() {
    "use strict";
    LiveSetup = createContext(false);
  }
});

// mobile/src/Editor.tsx
import { useContext, useLayoutEffect as useLayoutEffect6, useRef as useRef9 } from "react";
import { Check as Check4, ChevronLeft as ChevronLeft4 } from "lucide-react";
function Editor({
  title: title2,
  subtitle,
  label: label2,
  save,
  cancel,
  children,
  problem
}) {
  const live = useContext(LiveSetup);
  const ref = useRef9(null);
  const close = useRef9(cancel);
  close.current = cancel;
  useLayoutEffect6(() => {
    const dialog = ref.current;
    dialog.showModal();
    const back = (event) => {
      event.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener("partner-back", back, true);
    return () => {
      window.removeEventListener("partner-back", back, true);
      dialog.close();
    };
  }, []);
  useKeyboardLayout(ref);
  return <dialog
    ref={ref}
    className="app editor"
    aria-label={title2}
    onCancel={(e) => {
      e.preventDefault();
      cancel();
    }}
  >
      <div className="editor-head">
        <button className="text" onClick={cancel}>
          <ChevronLeft4 size={18} />
          Cancel
        </button>
        <TypingTools action={{ label: label2, run: save }} />
        {!live && <span>Test firm</span>}
      </div>
      <div className="ob-scroll">
        <div className="ob-body">
          <h1>{title2}</h1>
          <p className="soft">{subtitle}</p>
          <div className="ob-stack">{children}</div>
        </div>
      </div>
      <div className="ob-foot">
        {problem && <div role="alert" className="answer-warning">
            {problem}
          </div>}
        <button className="primary action" onClick={save}>
          <Check4 size={17} />
          {label2}
        </button>
      </div>
    </dialog>;
}
var init_Editor = __esm({
  "mobile/src/Editor.tsx"() {
    "use strict";
    init_TypingTools();
    init_deskContext();
    init_useKeyboardLayout();
  }
});

// mobile/src/ids.ts
function practiceId() {
  const api2 = globalThis.crypto;
  if (!api2?.getRandomValues)
    throw Error("This browser cannot generate a local record ID.");
  const b = api2.getRandomValues(new Uint8Array(16));
  b[6] = b[6] & 15 | 64;
  b[8] = b[8] & 63 | 128;
  return Array.from(
    b,
    (x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + x.toString(16).padStart(2, "0")
  ).join("");
}
var init_ids = __esm({
  "mobile/src/ids.ts"() {
    "use strict";
  }
});

// mobile/src/regions.ts
import localities from "./OwnerPortalSuburbs.json";
function regionOf(postcode) {
  if (!/^\d{4}$/.test(postcode)) return;
  const n = Number(postcode);
  if (n >= 800 && n < 1e3) return "NT";
  if (n >= 2600 && n <= 2618 || n >= 2900 && n <= 2920) return "ACT";
  if (n >= 2e3 && n < 3e3) return "NSW";
  if (n >= 3e3 && n < 4e3) return "VIC";
  if (n >= 4e3 && n < 5e3) return "QLD";
  if (n >= 5e3 && n < 6e3) return "SA";
  if (n >= 6e3 && n < 7e3) return "WA";
  if (n >= 7e3 && n < 7800) return "TAS";
}
function suggestions(input) {
  const q = input.trim().toLowerCase().replace(/[,\s]+/g, " ").trim();
  if (q.length < 2) return [];
  const match = q.match(/^(.+?) (nsw|act|qld|vic|tas|wa|sa|nt|[0-9]{4})$/);
  const term = match?.[1] ?? q;
  const suffix = match?.[2];
  const priority = (place) => samePlace(place.suburb, term) ? 0 : place.suburb.toLowerCase() === term + " city" ? 1 : 2;
  return places.filter(
    (o) => (o.suburb.toLowerCase().startsWith(term) || o.postcode.startsWith(term)) && (!suffix || suffix === o.postcode || suffix === regionOf(o.postcode)?.toLowerCase())
  ).sort(
    (a, b) => priority(a) - priority(b) || a.suburb.length - b.suburb.length || a.suburb.localeCompare(b.suburb)
  ).slice(0, 6);
}
function knownPlace(o) {
  return places.some(
    (t) => t.postcode === o.postcode && samePlace(o.suburb, t.suburb)
  );
}
function officeProblem(o) {
  if (o.savedAddress?.trim() && o.savedAddress === o.street && o.suburb.trim() && regions.includes(o.region)) return "";
  const street = o.street.trim();
  if (!/\d/.test(street) || !/[a-z]{2,}\s+[a-z]{2,}\.?$/i.test(street) || /^(p\.?\s*o\.?\s*box|locked bag)\b/i.test(street))
    return "Enter a street number, street name and type, e.g. 10 Example Street.";
  if (!/^[\p{L}][\p{L} .’'-]+$/u.test(o.suburb.trim()) || regions.includes(o.suburb.trim().toUpperCase()) || /^(queensland|new south wales|western australia|northern territory|south australia|australian capital territory|tasmania)$/i.test(
    o.suburb.trim()
  ))
    return "Enter the suburb, not just the state.";
  if (!validRegion(o.postcode, o.region))
    return "Check the four-digit postcode for " + o.region + ".";
  if (!o.manual && !knownPlace(o))
    return "Choose a suggested suburb or confirm the suburb and postcode.";
  return "";
}
function holidays(region, today) {
  const list = [];
  const add = (date, name, included = regions.join(" "), from, local2 = false) => {
    if (date >= today && included.split(" ").includes(region))
      list.push({ key: region + "-" + date, date, name, from, local: local2 });
  };
  for (const year of [2026, 2027]) {
    const dec = year + "-12-";
    add(dec + "24", "Christmas Eve", "QLD", "18:00");
    add(dec + "24", "Christmas Eve", "SA NT", "19:00");
    add(dec + "25", "Christmas Day");
    const boxing = region === "SA" ? "Proclamation Day" : "Boxing Day";
    if (region !== "TAS") add(dec + "26", boxing);
    if (year === 2027) add(dec + "27", "Christmas Day · additional day");
    add(dec + "28", boxing + (region === "TAS" ? "" : " · additional day"));
    add(dec + "31", "New Year’s Eve", "SA NT", "19:00");
  }
  add("2027-01-01", "New Year’s Day");
  add("2027-01-26", "Australia Day");
  add("2027-02-08", "Royal Hobart Regatta · local", "TAS", void 0, true);
  add("2027-03-01", "Labour Day", "WA");
  add("2027-03-08", "Canberra Day", "ACT");
  add("2027-03-08", "Adelaide Cup Day", "SA");
  add("2027-03-08", "Eight Hours Day", "TAS");
  add("2027-03-08", "Labour Day", "VIC");
  add("2027-03-26", "Good Friday");
  add("2027-03-27", "Easter Saturday", "ACT NSW NT QLD SA VIC");
  add("2027-03-28", "Easter Sunday");
  add("2027-03-29", "Easter Monday");
  add("2027-03-30", "Easter Tuesday · public service", "TAS", void 0, true);
  add(
    "2027-04-25",
    region === "ACT" ? "Anzac Day · additional day" : "Anzac Day",
    "ACT NSW SA TAS VIC WA"
  );
  add(
    "2027-04-26",
    region === "WA" || region === "NSW" ? "Anzac Day · additional day" : "Anzac Day",
    "ACT NSW NT QLD WA"
  );
  add("2027-05-03", "Labour Day", "QLD");
  add("2027-05-03", "May Day", "NT");
  add("2027-05-31", "Reconciliation Day", "ACT");
  add("2027-06-07", "Western Australia Day", "WA");
  add("2027-06-14", "King’s Birthday", "ACT NSW NT SA TAS VIC");
  add("2027-08-02", "Picnic Day", "NT");
  add(
    "2027-08-11",
    "Royal Queensland Show · Brisbane only",
    "QLD",
    void 0,
    true
  );
  add("2027-09-27", "King’s Birthday · regional dates vary", "WA");
  add("2027-10-04", "Labour Day", "ACT NSW SA");
  add("2027-10-04", "King’s Birthday", "QLD");
  add("2027-10-21", "Royal Hobart Show · local", "TAS", void 0, true);
  add("2027-11-01", "Recreation Day · local", "TAS", void 0, true);
  add("2027-11-02", "Melbourne Cup · regional dates vary", "VIC");
  return list.sort((a, b) => a.date.localeCompare(b.date));
}
function offset(zone, instant) {
  const t = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(instant);
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
}
function locationSettings(p) {
  const map = {};
  const zone = zones[p.base];
  for (const r of officeRegions(p))
    for (const h of holidays(r, "")) {
      if (!isChecked(p, h)) continue;
      let from = "00:00";
      if (h.from) {
        const instant = /* @__PURE__ */ new Date(h.date + "T03:00:00Z");
        const mins = Number(h.from.slice(0, 2)) * 60 + offset(zone, instant) - offset(zones[r], instant);
        from = String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
      }
      const prev = map[h.date];
      map[h.date] = {
        name: prev ? prev.name + " · " + (prev.name.startsWith(h.name) ? r : h.name + " " + r) : h.name + " · " + r,
        from: prev && prev.from < from ? prev.from : from
      };
    }
  return { state: null, zone, holidays: map };
}
function holidaySummary(p, today) {
  return officeRegions(p).map((r) => {
    const list = holidays(r, today);
    return r + " · " + list.filter((h) => isChecked(p, h)).length + " of " + list.length + " holidays selected";
  }).join("\n");
}
var zones, regions, emptyOffice, officeText, officeRegions, city, places, samePlace, validRegion, isChecked, officeKey;
var init_regions = __esm({
  "mobile/src/regions.ts"() {
    "use strict";
    init_ids();
    zones = {
      NSW: "Australia/Sydney",
      QLD: "Australia/Brisbane",
      VIC: "Australia/Melbourne",
      ACT: "Australia/Sydney",
      SA: "Australia/Adelaide",
      WA: "Australia/Perth",
      TAS: "Australia/Hobart",
      NT: "Australia/Darwin"
    };
    regions = Object.keys(zones);
    emptyOffice = (region = "NSW") => ({
      id: practiceId(),
      street: "",
      suburb: "",
      region,
      postcode: ""
    });
    officeText = (o) => o.savedAddress || [o.street.trim(), [o.suburb.trim(), o.region, o.postcode].join(" ")].join(
      ", "
    );
    officeRegions = (p) => p.mode === "Video" ? [p.base] : [...new Set(p.offices.map((o) => o.region))];
    city = (zone = "Australia/Sydney") => zone.split("/").at(-1);
    places = localities.map((row) => ({
      suburb: row.slice(0, -5),
      postcode: row.slice(-4)
    }));
    samePlace = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
    validRegion = (code, state) => regionOf(code) === state || {
      "2406": ["QLD"],
      "2540": ["ACT"],
      "2611": ["NSW"],
      "2618": ["NSW"],
      "2620": ["ACT"],
      "3644": ["NSW"],
      "3691": ["NSW"],
      "3707": ["NSW"],
      "4375": ["NSW"],
      "4377": ["NSW"],
      "4380": ["NSW"],
      "4383": ["NSW"],
      "4385": ["NSW"],
      "4825": ["NT"],
      "0872": ["SA", "WA"]
    }[code]?.includes(state);
    isChecked = (p, h) => p.choices[h.key] ?? !h.local;
    officeKey = (o) => (
      // Legacy desktop rows may use only the street as the display address.
      (o.savedAddress ? [o.savedAddress, o.suburb, o.region].join(" ") : officeText(o)).toLowerCase().replace(/[^a-z0-9]/g, "")
    );
  }
});

// mobile/src/firmQuestions.ts
function blankContact() {
  return {
    team: "solo",
    receptionist: "",
    receptionEmail: "",
    phone: "",
    best: "primary",
    bookingTo: "primary",
    bookingEmail: ""
  };
}
function blankAnswers() {
  const fee = () => ({ low: "", high: "" });
  return {
    ...blankContact(),
    byOffice: false,
    officeBookings: {},
    videoOffice: "",
    mainHandover: true,
    receptionCopy: false,
    extras: [],
    years: "",
    credentials: "",
    why: "",
    lawyer: null,
    meeting: "",
    rate: "",
    fees: { Negotiation: fee(), Mediation: fee(), Court: fee() },
    funding: [],
    other: "",
    directions: {}
  };
}
function availableTopics(p) {
  return firmTopics.map((_, i) => i + firstTopic).filter((i) => i !== officeStep || p.mode !== "Video");
}
function meetingLawyers(p, a) {
  return [a.lawyer ?? p.contact, ...a.additionalLawyers ?? []];
}
function routesByOffice(p, a) {
  return !!a.byOffice && p.mode !== "Video";
}
function bookingContact(p, a, officeId) {
  if (!routesByOffice(p, a)) return a;
  return a.officeBookings?.[officeId ?? (p.mode === "Both" ? a.videoOffice : "")];
}
function bookingEmails(p, c) {
  const route = c.bookingTo;
  const list = route === "custom" ? [c.bookingEmail] : c.team !== "reception" || route === "primary" ? [p.email] : route === "both" ? [p.email, c.receptionEmail] : [c.receptionEmail];
  return [...new Set(list.map(normalized))];
}
function assignedReception(p, a) {
  if (!routesByOffice(p, a)) return a.team === "reception" ? [a] : [];
  return p.offices.map((o) => a.officeBookings?.[o.id]).filter((c) => c?.team === "reception");
}
function contactProblem(p, c) {
  if (!c) return "Choose who handles bookings.";
  if (c.team === "reception") {
    if (!new RegExp("\\p{L}", "u").test(c.receptionist)) return "Add the receptionist’s name.";
    if (!validEmail(c.receptionEmail))
      return "Check the reception email address.";
  }
  if (!validPhone(c.phone))
    return "Enter an Australian mobile or a landline with its area code.";
  if (!bookingEmails(p, c).every(validEmail))
    return "Check the email for new bookings.";
  return "";
}
function cleanContact(c) {
  const solo = c.team === "solo";
  return {
    team: c.team,
    receptionist: solo ? "" : c.receptionist.trim(),
    receptionEmail: solo ? "" : normalized(c.receptionEmail),
    phone: c.phone.trim(),
    best: solo ? "primary" : c.best,
    bookingTo: solo && c.bookingTo !== "custom" ? "primary" : c.bookingTo,
    bookingEmail: c.bookingTo === "custom" ? normalized(c.bookingEmail) : ""
  };
}
function contactSummary(p, c) {
  return [
    ...c.team === "reception" ? ["Reception · " + c.receptionist + " · " + c.receptionEmail] : [],
    "Contact · " + preferred(p, c) + " · " + c.phone,
    "New bookings · " + bookingAddress(p, c)
  ].join("\n");
}
function topicProblem(p, a, i) {
  switch (i) {
    case 7: {
      if (!routesByOffice(p, a)) return contactProblem(p, a);
      for (const o of p.offices) {
        const problem = contactProblem(p, a.officeBookings?.[o.id]);
        if (problem) return officeLabel(p, o) + " · " + problem;
      }
      if (p.mode === "Both" && !p.offices.some((o) => o.id === a.videoOffice))
        return "Choose the office that handles video bookings.";
      break;
    }
    case 8: {
      const byOffice = routesByOffice(p, a);
      for (const o of byOffice ? p.offices : [void 0]) {
        const list = handovers(p, a, o?.id);
        const prefix = o ? officeLabel(p, o) + " · " : "";
        if (!list.length)
          return prefix + "Select an email or add another handover address.";
        if (list.some((email) => !validEmail(email)))
          return prefix + "Check each handover email or remove the empty row.";
        if (new Set(list).size !== list.length)
          return prefix + "That handover email is already selected. Remove the duplicate.";
      }
      break;
    }
    case 9:
      if (!/^\d{1,2}(?:\.\d)?$/.test(a.years))
        return "Enter years in family law as a number, e.g. 12.";
      if (!a.credentials.trim()) return "Add your experience or choose None.";
      break;
    case 10:
      if (!a.why.trim()) return "Choose a reason or add one in your own words.";
      break;
    case 11:
      {
        const names = meetingLawyers(p, a).map((name) => name.trim().toLowerCase());
        if (names.some((name) => !new RegExp("\\p{L}", "u").test(name)))
          return "Add each lawyer’s name or remove the empty field.";
        if (new Set(names).size !== names.length)
          return "Each lawyer only needs to be listed once.";
      }
      if (!a.meeting.trim())
        return "Choose the steps in a first meeting or write your own.";
      break;
    case 12:
      if (!validPrice(a.rate))
        return "Enter a positive hourly rate, e.g. 450 or 450.50.";
      break;
    case 13:
      for (const stage of stagesOfWork) {
        const { low, high } = a.fees[stage];
        if (!validPrice(low) || !validPrice(high))
          return "Enter both amounts for " + stage.toLowerCase() + ".";
        if (Number(low) > Number(high))
          return stage + " must start with the lower amount.";
      }
      break;
    case 14:
      if (!a.funding.length || a.funding.some((v) => !providers.includes(v)) || a.funding.includes("No funding") && a.funding.length > 1)
        return "Choose a provider or select No funding.";
      if (a.funding.includes("Other") && !new RegExp("\\p{L}", "u").test(a.other))
        return "Enter the other funding provider’s name.";
      break;
    case 15:
      if (p.mode !== "Video")
        for (const [index, o] of p.offices.entries()) {
          const info = a.directions[o.id];
          if (!info?.parking?.trim() || !info.landmark?.trim())
            return "Office " + (index + 1) + " · Add parking and a landmark for " + o.suburb + ".";
        }
  }
  return "";
}
function cleanAnswers(p, a) {
  const next = structuredClone(a);
  next.byOffice = routesByOffice(p, a);
  next.officeBookings = {};
  if (next.byOffice) {
    Object.assign(next, blankContact());
    for (const o of p.offices) {
      const c = a.officeBookings?.[o.id];
      if (c) next.officeBookings[o.id] = cleanContact(c);
    }
  } else Object.assign(next, cleanContact(a));
  if (!next.byOffice || p.mode !== "Both") next.videoOffice = "";
  if (!assignedReception(p, next).length) next.receptionCopy = false;
  for (const stage of stagesOfWork) {
    const { low, high } = next.fees[stage];
    next.fees[stage] = { low, high };
  }
  if (!next.funding.includes("Other")) next.other = "";
  next.extras = next.extras.map((e) => e.trim().toLowerCase());
  for (const id of Object.keys(next.directions))
    if (p.mode === "Video" || !p.offices.some((o) => o.id === id))
      delete next.directions[id];
  return next;
}
function topicSummary(p, a, i) {
  switch (i) {
    case 7: {
      if (!routesByOffice(p, a)) return contactSummary(p, a);
      return p.offices.map((o) => {
        const c = a.officeBookings?.[o.id];
        return officeLabel(p, o) + (p.mode === "Both" && a.videoOffice === o.id ? " · Video" : "") + "\n" + (c ? contactSummary(p, c) : "Choose contact");
      }).join("\n\n");
    }
    case 8:
      if (routesByOffice(p, a) && a.receptionCopy)
        return p.offices.map(
          (o) => officeLabel(p, o) + "\n" + handovers(p, a, o.id).join("\n")
        ).join("\n\n");
      return handovers(p, a).join("\n");
    case 9:
      return a.years + " " + (Number(a.years) === 1 ? "year" : "years") + " · " + a.credentials;
    case 10:
      return a.why;
    case 11:
      return [meetingLawyers(p, a).map((name) => name.trim()).join(" or "), a.meeting].join("\n");
    case 12:
      return money(a.rate) + " per hour";
    case 13:
      return stagesOfWork.map((key2) => {
        const f = a.fees[key2];
        return key2 + " · " + (validPrice(f.low) && validPrice(f.high) ? money(f.low) + " – " + money(f.high) : "Enter a range");
      }).join("\n");
    case 14:
      return a.funding.map((f) => f === "Other" ? a.other : f).join(", ");
    case 15:
      return p.offices.map((o) => {
        const info = a.directions[o.id];
        return [officeText(o), info?.parking, info?.landmark].filter(Boolean).join("\n");
      }).join("\n\n");
    default:
      return "";
  }
}
var stagesOfWork, providers, firmTopics, firstTopic, officeStep, validEmail, validPhone, validPrice, officeLabel, normalized, bookingAddress, preferred, handovers, money;
var init_firmQuestions = __esm({
  "mobile/src/firmQuestions.ts"() {
    "use strict";
    init_regions();
    stagesOfWork = ["Negotiation", "Mediation", "Court"];
    providers = ["JustFund", "Juel", "Other", "No funding"];
    firmTopics = [
      ["Who handles bookings?", ""],
      [
        "Where should handovers go?",
        "These emails include the client’s details and consultation notes."
      ],
      ["What’s your background?", ""],
      ["Why do clients choose you?", "Choose as many as you like."],
      ["What happens at the first meeting?", ""],
      ["What’s your hourly rate?", ""],
      [
        "Typical costs by stage",
        "Ranges in AUD, excluding drafting for agreements already reached."
      ],
      ["Do you offer litigation funding?", "Select all that apply."],
      [
        "How can clients find you?",
        "Add parking and a nearby landmark for each office."
      ]
    ];
    firstTopic = 7;
    officeStep = 15;
    validEmail = (email) => {
      const text = email.trim();
      const user = text.split("@")[0];
      return text.length <= 254 && user.length <= 64 && !user.startsWith(".") && !user.endsWith(".") && !text.includes("..") && /^[a-z0-9.!#$%&'*+/=?^_{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
        text
      );
    };
    validPhone = (s) => /^(?:0[23478]\d{8}|1[38]00\d{6}|13\d{4})$/.test(
      s.replace(/[\s()-]/g, "").replace(/^\+61(?:0)?/, "0")
    );
    validPrice = (s) => /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(s) && Number(s) > 0;
    officeLabel = (p, o) => p.offices.some((other) => other.id !== o.id && other.suburb === o.suburb) ? o.street + " · " + o.suburb : o.suburb + " · " + o.region;
    normalized = (email) => email.trim().toLowerCase();
    bookingAddress = (p, c) => bookingEmails(p, c).join(", ");
    preferred = (p, c) => c.team === "solo" || c.best === "primary" ? p.contact : c.best === "both" ? p.contact + " and " + c.receptionist : c.receptionist;
    handovers = (p, a, officeId) => {
      const c = bookingContact(p, a, officeId);
      const linked = [
        ...a.mainHandover ? [p.email] : [],
        ...a.receptionCopy && c?.team === "reception" ? [c.receptionEmail] : []
      ];
      return [...new Set(linked.map(normalized)), ...a.extras.map(normalized)];
    };
    money = (v) => "$" + Number(v).toLocaleString("en-AU", { maximumFractionDigits: 2 });
  }
});

// mobile/src/BookingContacts.tsx
import { useState as useState15 } from "react";
import { ChevronRight as ChevronRight7, CheckCircle2 as CheckCircle24, Building2, Video } from "lucide-react";
function ContactFields({
  profile: p,
  value: c,
  change
}) {
  const reception = c.team === "reception";
  const [emailChosen, setEmailChosen] = useState15(
    c.bookingTo !== c.best || !!c.phone
  );
  function team(t) {
    if (c.team === t) return;
    const use = t === "solo" ? "primary" : "reception";
    setEmailChosen(c.bookingTo === "custom");
    change({
      team: t,
      best: use,
      bookingTo: c.bookingTo === "custom" ? "custom" : use
    });
  }
  return <>
      <div className="seg booking-team" role="group" aria-label="Booking team">
        <button aria-pressed={!reception} onClick={() => team("solo")}>
          Just me
        </button>
        <button aria-pressed={reception} onClick={() => team("reception")}>
          Me + reception
        </button>
      </div>
      <div className="ob-card ob-stack">
        {reception && <>
            <label>
              Receptionist’s name
              <input
    autoComplete="off"
    maxLength={90}
    value={c.receptionist}
    onChange={(e) => change({ receptionist: e.target.value })}
  />
            </label>
            <label>
              Reception email
              <input
    type="email"
    autoCapitalize="none"
    maxLength={200}
    autoComplete="off"
    value={c.receptionEmail}
    onChange={(e) => change({ receptionEmail: e.target.value })}
  />
            </label>
            <div className="contact-choice">
              <b>Who should we contact?</b>
              <div
    className="seg"
    role="group"
    aria-label="Who should we contact?"
  >
                {["primary", "reception", "both"].map(
    (choice, i) => <button
      key={choice}
      aria-pressed={c.best === choice}
      onClick={() => change({
        best: choice,
        ...!emailChosen && c.best === c.bookingTo ? { bookingTo: choice } : {}
      })}
    >
                      {["Me", "Reception", "Both"][i]}
                    </button>
  )}
              </div>
            </div>
          </>}
        <label>
          Mobile or office number
          <input
    type="tel"
    inputMode="tel"
    autoComplete="off"
    placeholder="04xx xxx xxx or 02 xxxx xxxx"
    maxLength={25}
    value={c.phone}
    onChange={(e) => change({ phone: e.target.value })}
  />
        </label>
        <label>
          New booking emails
          <select
    aria-label="New booking emails"
    value={c.bookingTo}
    onChange={(e) => {
      setEmailChosen(true);
      change({
        bookingTo: e.target.value
      });
    }}
  >
            <option value="primary">Me · {p.contact}</option>
            {reception && <>
                <option value="reception">
                  Reception{c.receptionist ? " · " + c.receptionist : ""}
                </option>
                <option value="both">Both of us</option>
              </>}
            <option value="custom">Another email</option>
          </select>
        </label>
        {c.bookingTo === "custom" ? <label>
            Booking email
            <input
    type="email"
    autoCapitalize="none"
    autoComplete="off"
    maxLength={200}
    value={c.bookingEmail}
    onChange={(e) => change({ bookingEmail: e.target.value })}
  />
          </label> : (c.bookingTo === "primary" || c.receptionEmail.trim()) && <small className="contact-preview">{bookingAddress(p, c)}</small>}
      </div>
    </>;
}
function Assignment({
  profile: p,
  office,
  answers: a,
  save,
  cancel
}) {
  const [value, set] = useState15(
    () => a.officeBookings?.[office.id] ?? blankContact()
  );
  const [error, fail3] = useState15("");
  const [source, copy] = useState15("");
  const choices = p.offices.filter(
    (o) => o.id !== office.id && !contactProblem(p, a.officeBookings?.[o.id])
  );
  function patch(values) {
    set({ ...value, ...values });
    fail3("");
    copy("");
  }
  return <Editor
    title={office.suburb + " bookings"}
    subtitle={officeText(office)}
    label="Save contact"
    cancel={cancel}
    problem={error}
    save={() => {
      const msg = contactProblem(p, value);
      if (msg) return fail3(msg);
      save(cleanContact(value));
    }}
  >
      {!!choices.length && <div className="copy-contact">
          <label>
            Copy contact details
            <select
    aria-label="Copy contact details"
    value={source}
    onChange={(e) => {
      const id = e.target.value;
      if (id) {
        copy(id);
        set({ ...a.officeBookings[id] });
        fail3("");
      }
    }}
  >
              <option value="" disabled>
                Choose another office
              </option>
              {choices.map((o) => <option key={o.id} value={o.id}>
                  {officeLabel(p, o)}
                </option>)}
            </select>
          </label>
          {source && <small>Copied. Changes here only affect {office.suburb}.</small>}
        </div>}
      <ContactFields profile={p} value={value} change={patch} />
    </Editor>;
}
function BookingContacts({ profile: p, answers: a, change }) {
  const [office, edit] = useState15(null);
  const separate = routesByOffice(p, a);
  const byId = a.officeBookings ?? {};
  const several = p.mode !== "Video" && p.offices.length > 1;
  const complete = p.offices.filter((o) => !contactProblem(p, byId[o.id]));
  function toggle(mode) {
    if (mode === separate) return;
    const first = p.offices[0].id;
    const saved = byId[first];
    if (mode) {
      const offices = { ...byId };
      if (!saved && !contactProblem(p, a)) offices[first] = cleanContact(a);
      change({ ...a, byOffice: true, officeBookings: offices });
    } else {
      change({ ...a, byOffice: false });
    }
  }
  return <>
      {(several || separate) && <div className="contact-choice">
          <div
    className="seg booking-team"
    role="group"
    aria-label="Booking coverage"
  >
            <button aria-pressed={!separate} onClick={() => toggle(false)}>
              Same for all
            </button>
            <button aria-pressed={separate} onClick={() => toggle(true)}>
              By office
            </button>
          </div>
          <small>
            {separate ? complete.length + " of " + p.offices.length + " offices set up" : "One team for all " + p.offices.length + " offices."}
          </small>
        </div>}
      {separate ? <>
          <div className="ob-card routes">
            {p.offices.map((o) => {
    const c = byId[o.id], ready = !contactProblem(p, c);
    return <button
      className="route"
      data-empty={!ready}
      key={o.id}
      aria-label={"Bookings for " + officeLabel(p, o)}
      onClick={() => edit(o)}
    >
                  {ready ? <CheckCircle24 size={20} className="complete" /> : <Building2 size={19} />}
                  <span className="grow">
                    <b>{officeLabel(p, o)}</b>
                    {ready ? <>
                        <small>
                          {preferred(p, c)} ·{" "}
                          <span className="contact-number">{c.phone}</span>
                        </small>
                        <small>{bookingAddress(p, c)}</small>
                      </> : <small>{o.street}</small>}
                  </span>
                  <span className="route-action">
                    {ready ? "Edit" : "Set up"}
                  </span>
                  <ChevronRight7 size={15} />
                </button>;
  })}
          </div>
          {p.mode === "Both" && <div className="ob-card ob-stack">
              <label>
                <span className="video-contact">
                  <Video size={16} />
                  Who handles video bookings?
                </span>
                <select
    aria-label="Video booking office"
    value={p.offices.some((o) => o.id === a.videoOffice) ? a.videoOffice : ""}
    onChange={(e) => change({ ...a, videoOffice: e.target.value })}
  >
                  <option value="" disabled>
                    Choose an office
                  </option>
                  {p.offices.map((o) => <option key={o.id} value={o.id}>
                      {officeLabel(p, o)}
                    </option>)}
                </select>
              </label>
            </div>}
          {office && <Assignment
    profile={p}
    office={office}
    answers={a}
    cancel={() => edit(null)}
    save={(c) => {
      change({ ...a, officeBookings: { ...byId, [office.id]: c } });
      edit(null);
    }}
  />}
        </> : <>
          <ContactFields
    profile={p}
    value={a}
    change={(v) => change({ ...a, ...v })}
  />
          {a.receptionCopy && <small>
              {a.team === "reception" ? "Handovers also go to this reception email." : "Reception will stop receiving handovers."}
            </small>}
          {several && complete.length > 0 && <small>
              Saving one team replaces the separate office contacts.
            </small>}
        </>}
    </>;
}
var init_BookingContacts = __esm({
  "mobile/src/BookingContacts.tsx"() {
    "use strict";
    init_Editor();
    init_firmQuestions();
    init_regions();
  }
});

// mobile/src/stages.json
var stages_default;
var init_stages = __esm({
  "mobile/src/stages.json"() {
    stages_default = [
      "Firm details",
      "Consultation length",
      "Buffer between clients",
      "Meeting format",
      "Weekly hours",
      "Time off",
      "Notifications",
      "Booking contact",
      "Handover emails",
      "Experience",
      "Why clients choose you",
      "First consultation",
      "Hourly rate",
      "Typical fees",
      "Litigation funding",
      "Office directions",
      "Review"
    ];
  }
});

// mobile/src/model.ts
function ended(a, n) {
  return a.appointment_date < scheduleDate(n, a.zone) || a.appointment_date === scheduleDate(n, a.zone) && finish(a) <= nowTime(n, a.zone);
}
function balance(s) {
  const counts = countPortalCredits(
    s.schedule.appointments,
    s.schedule.firm_id
  );
  return {
    ...counts,
    remaining: creditBalance(s.capacity, counts.bookedSlots)
  };
}
function rangeDays(from, to, step = 1) {
  if (!validDate(from) || !validDate(to) || from > to || to > addDays(from, 365) || ![1, 7].includes(step))
    throw Error("Select an end date within a year of the start date.");
  const days2 = [];
  for (let d = from; d <= to; d = addDays(d, step)) days2.push(d);
  return days2;
}
function fixture(now = /* @__PURE__ */ new Date()) {
  const today = sydneyTodayISO(now);
  const s = {
    firm_id: "local-demo-only",
    firm_name: "Example Family Law",
    state: "NSW",
    consultation_minutes: 60,
    buffer_minutes: 15,
    version: "sample",
    trading: [1, 2, 3, 4, 5, 6, 0].map((d) => ({
      day_of_week: d,
      is_closed: d === 0 || d === 6,
      open_time: "09:00",
      close_time: "17:00",
      consult_duration_mins: 15
    })),
    blocks: [],
    overrides: [],
    appointments: []
  };
  const business = (start3, n, dir = 1) => {
    let next = start3;
    for (let k = 0; k < n; k++) {
      do {
        next = addDays(next, dir);
      } while (dayHours(s, next)?.is_closed);
    }
    return next;
  };
  const base = dayHours(s, today)?.is_closed ? business(today, 1) : today;
  const names = [
    "Olivia Brooks",
    "Daniel Hart",
    "Sophie Cole",
    "Elliot Green",
    "Mia Clarke",
    "Nina Doyle",
    "Sam Jordan",
    "Charlie Page",
    "Emma Hall",
    "Mason Reed",
    "Riley Gray",
    "Ava Bennett"
  ];
  const times = [
    "10:00",
    "14:30",
    "11:00",
    "15:00",
    "10:30",
    "13:00",
    "11:30",
    "14:00",
    "09:30",
    "11:00",
    "15:00",
    "12:00"
  ];
  s.appointments = names.map((name, i) => ({
    id: "sample-" + i,
    client_name: name,
    appointment_date: i < 2 ? base : i < 6 ? business(base, (i - 1) * 2 - 1) : business(today, i - 5, -1),
    appointment_time: times[i],
    consultation_duration_minutes: 60,
    status: "booked",
    outcome: i > 6 ? i === 8 ? "signed" : "show" : null,
    mode: i % 2 ? "Video" : "Sydney office",
    topic: i % 2 ? "Parenting" : "Property settlement",
    brief: i % 2 ? "Would like to discuss school holiday arrangements and the next steps for a parenting plan." : "First consultation about a property settlement. Would like to understand options for the family home."
  }));
  s.blocks = [
    {
      id: "lunch",
      date: business(base, 2),
      start_time: "12:00",
      end_time: "13:00",
      is_recurring: false,
      recur_day_of_week: null
    }
  ];
  const stamp = (mins) => new Date(+now - 6e4 * mins).toISOString();
  const state = {
    schedule: s,
    settings: { new: true, moved: true, pending: true, balance: true },
    capacity: 15,
    threshold: 2,
    version: 0,
    history: [
      {
        actor: people[1],
        when: stamp(23),
        text: "Blocked 12pm–1pm on " + formatDay(business(base, 2)),
        days: [business(base, 2)]
      }
    ],
    notices: [
      {
        kind: "new",
        when: stamp(10),
        text: stamped(s.appointments[2].appointment_date, "11:00"),
        ref: "sample-2",
        seen: false
      }
    ]
  };
  return reconcile(state, now);
}
function inform(s, kind, text, n, ref) {
  if (s.settings[kind])
    s.notices.unshift({ kind, text, ref, when: n.toISOString(), seen: false });
}
function creditLabel(n) {
  return Math.abs(n) + (Math.abs(n) === 1 ? " credit" : " credits") + (n < 0 ? " owing" : " available");
}
function reconcile(s, n) {
  const left = balance(s).remaining;
  const pending2 = s.schedule.appointments.filter(
    (a) => !a.outcome && ended(a, n)
  );
  const seen = /* @__PURE__ */ new Set();
  s.notices = s.notices.filter((notice) => {
    if (!notice.ref || !["new", "moved"].includes(notice.kind)) return true;
    if (seen.has(notice.ref)) return false;
    seen.add(notice.ref);
    return s.schedule.appointments.some(
      (a) => a.id === notice.ref && future(a, n)
    );
  });
  s.notices = s.notices.filter(
    (a) => a.kind === "pending" ? pending2.some((p) => p.id === a.ref) : a.kind === "balance" ? left <= s.threshold && a.text === creditLabel(left) : true
  );
  if (left <= s.threshold && !s.notices.some((i) => i.kind === "balance"))
    inform(s, "balance", creditLabel(left), n);
  for (const a of pending2)
    if (!s.notices.some((i) => i.kind === "pending" && i.ref === a.id))
      inform(
        s,
        "pending",
        stamped(a.appointment_date, a.appointment_time),
        n,
        a.id
      );
  return s;
}
var alerts2, people, week, dayHours, holiday, start, finish, nowTime, future, hoursText, blockText, stamped;
var init_model = __esm({
  "mobile/src/model.ts"() {
    "use strict";
    init_ids();
    init_firm_schedule();
    init_slot_generation();
    init_timezone();
    init_firm_portal_credits();
    alerts2 = {
      new: "New appointment",
      moved: "Appointment rescheduled",
      pending: "Attendance reminders",
      balance: "Low balance"
    };
    people = [
      "Test owner",
      "Test reception",
      "Test practice manager"
    ];
    week = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday"
    ];
    dayHours = (s, d) => effectiveHoursFor(asDate(d), s.trading, calendarOverrides(s, d), s.state);
    holiday = (s, d) => s.holidays ? s.overrides.some(
      (o) => o.override_date === d && o.override_type === "open"
    ) ? null : s.holidays[d]?.name ?? null : holidayLabelFor(asDate(d), s.overrides, s.state);
    start = (a) => hhmmToMin(a.appointment_time);
    finish = (a) => start(a) + appointmentDuration(a);
    nowTime = (n, zone) => hhmmToMin(
      n.toLocaleTimeString("en-GB", {
        timeZone: zone ?? "Australia/Sydney",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
      })
    );
    future = (a, n) => !a.outcome && (a.appointment_date > scheduleDate(n, a.zone) || a.appointment_date === scheduleDate(n, a.zone) && start(a) > nowTime(n, a.zone));
    hoursText = (h) => !h || h.is_closed ? "Closed" : rangeLabel(hhmmToMin(h.open_time), hhmmToMin(h.close_time));
    blockText = (from, to) => from === "00:00" && to === "24:00" ? "all day" : rangeLabel(hhmmToMin(from), hhmmToMin(to));
    stamped = (d, t) => formatDay(d) + " · " + timeLabel(hhmmToMin(t));
  }
});

// mobile/src/setupModel.ts
function migrateProfile(p) {
  if (p.offices?.length) return p;
  const office = emptyOffice();
  office.street = p.address ?? "";
  return {
    contact: p.contact,
    email: p.email,
    mode: p.mode,
    offices: [office],
    base: "NSW",
    choices: {}
  };
}
function migrateAnswers(a) {
  if (a?.fees) return { ...blankAnswers(), ...a };
  const next = blankAnswers();
  if (a) {
    for (const k of ["phone", "meeting", "credentials", "why"])
      next[k] = a[k] || "";
    next.years = a.years?.match(/^\d+/)?.[0] ?? "";
    next.rate = a.rate?.replace(/^\$/, "") ?? "";
  }
  return next;
}
function restoreIntake(d) {
  if (d.flow === 4) return { ...d, answers: migrateAnswers(d.answers) };
  const oldStep = Number(d.flow) >= 2 ? Math.min(firstTopic, d.step) : [0, 1, 4, 5, 6, firstTopic][d.step] ?? 0;
  return {
    ...d,
    flow: 4,
    answers: migrateAnswers(d.answers),
    profile: migrateProfile(d.profile),
    returnToReview: false,
    step: d.profile.mode === "Video" ? oldStep : Math.min(oldStep, 3)
  };
}
function defaultAway(today) {
  const from = addDays(today, 1);
  return {
    kind: "Dates",
    from,
    to: from,
    weekday: asDate(from).getDay(),
    all: true,
    start: "12:00",
    end: "13:00"
  };
}
function newFirm(n = /* @__PURE__ */ new Date(), invite = sampleInvite) {
  const sample2 = fixture(n);
  const first = invite.contacts.find((c) => c.invite) ?? invite.contacts[0];
  const draft = {
    flow: 4,
    answers: blankAnswers(),
    step: 0,
    returnToReview: false,
    name: invite.firm,
    profile: {
      contact: first?.name ?? "",
      email: first?.email ?? "",
      offices: [emptyOffice()],
      base: "NSW",
      choices: {},
      mode: "Both"
    },
    duration: "60",
    gap: "15",
    days: sample2.schedule.trading.map((h) => ({
      ...h,
      lunch: false,
      start: "12:00",
      end: "13:00"
    })),
    away: [],
    editing: null,
    editingIndex: -1,
    settings: sample2.settings,
    threshold: String(sample2.threshold)
  };
  return {
    ...sample2,
    capacity: 8,
    schedule: {
      ...sample2.schedule,
      firm_name: invite.firm,
      trading: [],
      appointments: [],
      blocks: [],
      overrides: []
    },
    history: [],
    notices: [],
    intake: draft
  };
}
function profileProblem(name, p) {
  if (!/[\p{L}\d]/u.test(name)) return "Enter your firm name.";
  if (!new RegExp("\\p{L}", "u").test(p.contact)) return "Enter the main contact’s name.";
  if (!validEmail(p.email))
    return "Check the contact email, for example office@example.invalid.";
  if (!modeOptions.includes(p.mode)) return "Choose a consultation format.";
  if (p.mode !== "Video") {
    if (!p.offices.length) return "Enter the office address.";
    const seen = /* @__PURE__ */ new Set();
    for (const [i, o] of p.offices.entries()) {
      const issue = officeProblem(o);
      if (issue) return "Office " + (i + 1) + " · " + issue;
      const key2 = officeKey(o);
      if (seen.has(key2)) return "Office " + (i + 1) + " is already listed.";
      seen.add(key2);
    }
  }
  if (!zones[p.base] || !officeRegions(p).includes(p.base))
    return "Choose the state for your calendar.";
  return "";
}
function hoursProblem(d) {
  if (!d.days.some((h) => !h.is_closed))
    return "Open at least one day so you can take consultations.";
  for (const h of d.days) {
    if (h.is_closed) continue;
    const label2 = week[h.day_of_week];
    if (!timeOK(h.open_time) || !timeOK(h.close_time) || h.close_time <= h.open_time)
      return label2 + " needs a closing time later than opening.";
    if (h.lunch && (!timeOK(h.start) || !timeOK(h.end) || h.start >= h.end || h.start < h.open_time || h.end > h.close_time))
      return "Keep the " + label2 + " break inside working hours, with the end after the start.";
    const f = hhmmToMin(h.open_time), t = hhmmToMin(h.close_time);
    let fits = false;
    for (let at = f; at + Number(d.duration) <= t; at += 15)
      if (!h.lunch || !overlap(
        at,
        at + Number(d.duration),
        hhmmToMin(h.start),
        hhmmToMin(h.end)
      )) {
        fits = true;
        break;
      }
    if (!fits)
      return label2 + " needs room for a full " + Number(d.duration) + " minute consultation. Check the hours and break.";
  }
  return "";
}
function awayLabel(a) {
  return (a.kind === "Weekly" ? "Every " + week[a.weekday] : formatDay(a.from) + (a.from !== a.to ? " – " + formatDay(a.to) : "")) + " · " + (a.all ? "All day" : rangeLabel(hhmmToMin(a.start), hhmmToMin(a.end)));
}
function awayDates(a) {
  return a.kind === "Dates" ? rangeDays(a.from, a.to) : [];
}
function awayProblem(d, today) {
  const days2 = d.days.filter((h) => !h.is_closed);
  const busy = /* @__PURE__ */ new Map();
  for (const h of days2)
    busy.set(h.day_of_week, h.lunch ? [[h.start, h.end]] : []);
  for (const a of d.away) {
    if (!a.all && (!timeOK(a.start) || !timeOK(a.end) || a.start >= a.end))
      return "Choose an end time after the start.";
    if (a.kind === "Dates") {
      if (!validDate(a.from) || !validDate(a.to) || a.from < today || a.to < a.from || a.to > addDays(a.from, 365))
        return "Choose dates from today onwards. The last day must be within a year of the first.";
      continue;
    }
    const h = days2.find((h2) => h2.day_of_week === a.weekday);
    if (!h)
      return week[a.weekday] + " is already closed. Remove its weekly block or change your hours.";
    if (!a.all && (a.start < h.open_time || a.end > h.close_time))
      return "Keep the " + week[a.weekday] + " block inside working hours.";
    const list = busy.get(a.weekday);
    if (a.all && h.lunch)
      return "To close every " + week[a.weekday] + ", cancel this block and switch the day off under Weekly hours.";
    const from = a.all ? "00:00" : a.start, to = a.all ? "24:00" : a.end;
    if (list.some(([f, t]) => from < t && to > f))
      return "That weekly block overlaps a break or another block on " + week[a.weekday] + ".";
    list.push([from, to]);
  }
  const periods = /* @__PURE__ */ new Map();
  for (const a of d.away.filter((a2) => a2.kind === "Dates")) {
    const from = a.all ? "00:00" : a.start, to = a.all ? "24:00" : a.end;
    for (const date of awayDates(a)) {
      const others = periods.get(date) ?? [];
      if (others.some(([f, t]) => from < t && to > f))
        return formatDay(date) + " overlaps another date block.";
      const recurring = busy.get(asDate(date).getDay()) ?? [];
      if (!a.all && recurring.some(([f, t]) => from < t && to > f))
        return "That time overlaps a weekly block or break on " + formatDay(date) + ".";
      others.push([from, to]);
      periods.set(date, others);
    }
  }
  return "";
}
function stepProblem(d, step, today) {
  if (step >= firstTopic && step < reviewStep)
    return d.suppliedTopics?.includes(step) ? "" : topicProblem(d.profile, d.answers, step);
  if (step === 0 && d.begins !== void 0 && (!validDate(d.begins) || d.begins < today || d.begins > addDays(today, 365)))
    return "Choose a first booking date within the next year.";
  if (step === 0)
    return profileProblem(d.name, { ...d.profile, mode: "Video" });
  if (step === 1 && !validMinutes(d.duration, 5, 240))
    return "Enter a consultation length from 5 to 240 minutes.";
  if (step === 2 && !validMinutes(d.gap, 0, 180))
    return "Enter a buffer from 0 to 180 minutes.";
  if (step === 3) return profileProblem(d.name, d.profile);
  if (step === 4) return hoursProblem(d);
  if (step === 5)
    return d.editing ? "Save this block or cancel it before continuing." : awayProblem(d, today);
  if (step === 6 && d.settings.balance && !validMinutes(d.threshold, 0, 99))
    return "Choose a balance from 0 to 99 credits.";
  return "";
}
function previewSchedule(s, d, today) {
  const trading = d.days.map(
    ({
      day_of_week,
      is_closed,
      open_time,
      close_time,
      consult_duration_mins
    }) => ({
      day_of_week,
      is_closed,
      open_time,
      close_time,
      consult_duration_mins
    })
  );
  const blocks = [];
  if (d.begins && validDate(d.begins) && d.begins <= addDays(today, 365)) {
    for (let day = today; day < d.begins; day = addDays(day, 1)) {
      blocks.push({
        id: "before-" + day,
        date: day,
        start_time: "00:00",
        end_time: "24:00",
        is_recurring: false,
        recur_day_of_week: null
      });
    }
  }
  const recurring = (dow, f, t, kind) => blocks.push({
    id: "routine-" + blocks.length,
    date: today,
    start_time: f,
    end_time: t,
    is_recurring: true,
    recur_day_of_week: dow,
    recur_pattern: "weekly",
    routine: kind
  });
  for (const h of d.days)
    if (h.lunch && !h.is_closed)
      recurring(h.day_of_week, h.start, h.end, "break");
  for (const [i, a] of d.away.entries()) {
    const start_time = a.all ? "00:00" : a.start, end_time = a.all ? "24:00" : a.end;
    if (a.kind === "Weekly")
      recurring(a.weekday, start_time, end_time, "weekly");
    else
      for (const date of awayDates(a))
        blocks.push({
          id: "leave-" + i + "-" + date,
          date,
          start_time,
          end_time,
          is_recurring: false,
          recur_day_of_week: null,
          ...a.from === a.to ? {} : { series: "leave-" + i, repeat: "range" }
        });
  }
  return {
    ...s.schedule,
    ...locationSettings(d.profile),
    firm_name: d.name.trim(),
    trading,
    blocks,
    appointments: [],
    overrides: [],
    consultation_minutes: Number(d.duration),
    buffer_minutes: Number(d.gap)
  };
}
function firstAvailable(schedule, n) {
  const today = scheduleDate(n, schedule.zone);
  for (let k = 0; k < 370; k++) {
    const day = addDays(today, k);
    if (futureScheduleSlots(schedule, day, n).length) return day;
  }
  return "";
}
function reviewProblem(s, d, n) {
  const today = scheduleDate(n, zones[d.profile.base]);
  for (let step = 0; step < reviewStep; step++) {
    const message = stepProblem(d, step, today);
    if (message) return { step, message };
  }
  if (d.away.some(
    (a) => a.kind === "Dates" && !a.all && a.from === today && hhmmToMin(a.start) <= nowTime(n, zones[d.profile.base])
  ))
    return {
      step: 5,
      message: "One of today’s start times has passed. Edit that block or remove it."
    };
  const schedule = previewSchedule(s, d, today);
  if (!firstAvailable(schedule, n))
    return {
      step: 5,
      message: "No start times are available in the next year. Check weekly hours and time off."
    };
  return null;
}
function confirmSetup(s, actor, n = /* @__PURE__ */ new Date()) {
  const d = s.intake;
  if (!d || s.profile || s.schedule.appointments.length || d.step !== reviewStep || !actor.trim())
    throw Error("Reopen setup to check your details.");
  const problem = reviewProblem(s, d, n);
  if (problem) throw Error(problem.message);
  const schedule = previewSchedule(
    s,
    d,
    scheduleDate(n, zones[d.profile.base])
  );
  const when = n.toISOString();
  const history = [];
  const log = (text, days2 = [], weekdays) => history.push({ actor, when, text, days: days2, weekdays });
  log(
    "Confirmed setup for " + schedule.firm_name + " · " + d.profile.mode + " · " + schedule.consultation_minutes + " min consultations · " + schedule.buffer_minutes + " min buffer"
  );
  if (d.begins) log("First booking date · " + formatDay(d.begins), [d.begins]);
  log(d.suppliedTopics?.length ? "Confirmed profile answers on file" : "Completed firm profile and handover details");
  log(
    "Set public holidays · " + officeRegions(d.profile).join(", "),
    Object.keys(schedule.holidays ?? {})
  );
  for (const h of schedule.trading)
    log(week[h.day_of_week] + " · " + hoursText(h), [], [h.day_of_week]);
  for (const b of schedule.blocks.filter((b2) => b2.is_recurring))
    log(
      "Every " + week[b.recur_day_of_week] + " · " + blockText(b.start_time, b.end_time),
      [],
      [b.recur_day_of_week]
    );
  for (const a of d.away.filter((a2) => a2.kind === "Dates"))
    log("Blocked " + awayLabel(a), awayDates(a));
  return reconcile(
    {
      ...s,
      profile: cleanProfile(d.profile),
      answers: cleanAnswers(d.profile, d.answers),
      confirmedAt: when,
      intake: void 0,
      schedule,
      history,
      settings: { ...d.settings },
      threshold: d.settings.balance ? Number(d.threshold) : s.threshold,
      version: s.version + 1
    },
    n
  );
}
var reviewStep, modeOptions, sampleInvite, validMinutes, timeOK, cleanProfile;
var init_setupModel = __esm({
  "mobile/src/setupModel.ts"() {
    "use strict";
    init_firmQuestions();
    init_stages();
    init_regions();
    init_firm_schedule();
    init_model();
    init_ids();
    reviewStep = stages_default.length - 1;
    modeOptions = ["In person", "Video", "Both"];
    sampleInvite = {
      firm: "Example Family Law",
      contacts: [{ name: people[0], email: "office@example.invalid", invite: true }],
      start: ""
    };
    validMinutes = (s, min, max) => /^\d+$/.test(s) && Number(s) >= min && Number(s) <= max;
    timeOK = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    cleanProfile = (p) => ({
      ...p,
      choices: { ...p.choices },
      offices: p.offices.map((o) => ({
        ...o,
        street: o.street.trim(),
        suburb: o.suburb.trim()
      })),
      contact: p.contact.trim(),
      email: p.email.trim().toLowerCase()
    });
  }
});

// mobile/src/practice.ts
function writePractice(next, expected) {
  let current;
  try {
    current = JSON.parse(localStorage.getItem(key) || "null");
    if (current && current.schedule?.firm_id !== "local-demo-only")
      throw Error();
  } catch {
    throw Error("Could not read your test calendar. Nothing was saved.");
  }
  if ((current?.version ?? 0) !== expected) throw Error(changed);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    throw Error(
      "Could not save on this device. Check browser storage and try again."
    );
  }
}
async function persistPractice(next, expected) {
  const commit = () => writePractice(next, expected);
  if (navigator.locks) await navigator.locks.request(key, commit);
  else commit();
}
function reportStep(step) {
  if (location.protocol !== "http:" || !/^\/practice\/[a-f0-9-]{36}$/.test(location.pathname) || !Number.isInteger(step) || step < 0 || step > stages_default.length)
    return;
  void fetch(location.pathname + "/progress/" + step, {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer"
  }).catch(() => {
  });
}
var key, changed;
var init_practice = __esm({
  "mobile/src/practice.ts"() {
    "use strict";
    init_setupModel();
    init_model();
    key = "bold.partners.practice.v1" + (typeof location !== "undefined" && location.pathname.startsWith("/ready/") ? location.pathname : "");
    changed = "Calendar changed in another window. Close and reopen to review the latest times.";
  }
});

// mobile/src/FirmIntro.tsx
import { useEffect as useEffect8, useLayoutEffect as useLayoutEffect7, useRef as useRef10, useState as useState16 } from "react";
import {
  Check as Check5,
  ChevronLeft as ChevronLeft5,
  ChevronRight as ChevronRight8,
  Plus as Plus3,
  Trash2 as Trash22,
  X as X7
} from "lucide-react";
function Chips({
  options,
  selected,
  choose,
  label: label2
}) {
  return <div role="group" aria-label={label2} className="chip-list">
      {options.map((opt) => <button
    key={opt}
    aria-pressed={selected.includes(opt)}
    onClick={() => choose(opt)}
  >
          {selected.includes(opt) && <Check5 size={14} />}
          {opt}
        </button>)}
    </div>;
}
function Amount({
  label: label2,
  value,
  set
}) {
  const field = useRef10(null);
  const selection = useRef10(null);
  useLayoutEffect7(() => {
    const input = field.current;
    if (input?.matches(":focus") && selection.current !== null)
      input.setSelectionRange(selection.current, selection.current);
    selection.current = null;
  });
  return <label>
      {label2}
      <div className="cash">
        <span>$</span>
        <input
    aria-label={label2}
    inputMode="decimal"
    autoComplete="off"
    placeholder="0"
    ref={field}
    value={displayAmount(value)}
    onChange={(e) => {
      const input = e.currentTarget;
      const next = editAmount(
        value,
        input.value,
        input.selectionStart ?? input.value.length,
        e.nativeEvent.inputType
      );
      selection.current = next.caret;
      set(next.raw);
    }}
  />
      </div>
    </label>;
}
function revealLast(selector2) {
  requestAnimationFrame(() => {
    const nodes = document.querySelectorAll(selector2);
    nodes[nodes.length - 1]?.scrollIntoView({ block: "nearest" });
  });
}
function Topic({ profile: p, answers: a, step, change }) {
  const patch = (changes) => change({ ...a, ...changes });
  const prompts = (key2, label2, options) => {
    const lines = a[key2].split("\n").filter((t) => t.trim());
    const pick = (v) => patch({
      [key2]: lines.includes(v) ? lines.filter((l) => l !== v).join("\n") : v === "None" ? v : [...lines.filter((l) => l !== "None"), v].join("\n")
    });
    return <div className="profile-field" data-empty={!lines.length}>
        {key2 !== "why" && <label htmlFor={key2}>{label2}</label>}
        {key2 === "meeting" && <button
      className="text all-steps"
      onClick={() => patch({
        meeting: [
          ...options,
          ...lines.filter((line) => !options.includes(line))
        ].join("\n")
      })}
    >
            Use all five steps
          </button>}
        <Chips
      label={label2 + " choices"}
      options={options}
      selected={lines}
      choose={pick}
    />
        {a[key2] !== "None" && <textarea
      aria-label={label2}
      id={key2}
      rows={Math.min(6, Math.max(2, lines.length))}
      maxLength={1500}
      placeholder="Or add your own words"
      value={a[key2]}
      onChange={(e) => patch({ [key2]: e.target.value })}
    />}
      </div>;
  };
  const reception = assignedReception(p, a).length > 0;
  switch (step) {
    case 7:
      return <BookingContacts profile={p} answers={a} change={change} />;
    case 8:
      return <>
          <div className="ob-card ob-stack">
            <button
        className="tick-row"
        role="checkbox"
        aria-checked={a.mainHandover}
        onClick={() => patch({ mainHandover: !a.mainHandover })}
      >
              <span className="tick">
                {a.mainHandover && <Check5 size={15} />}
              </span>
              <span className="grow">
                <b>{p.contact}</b>
                <small>{p.email}</small>
              </span>
            </button>
            {reception && <button
        aria-label="Include reception"
        className="tick-row local-copy"
        role="checkbox"
        aria-checked={a.receptionCopy}
        onClick={() => patch({ receptionCopy: !a.receptionCopy })}
      >
                <span className="tick">
                  {a.receptionCopy && <Check5 size={15} />}
                </span>
                <span className="grow">
                  {routesByOffice(p, a) ? <>
                      <b>Include local reception</b>
                      <small>
                        Each receptionist gets handovers for their own office
                        only.
                      </small>
                      {a.receptionCopy && p.offices.map((o) => <small className="local-recipient" key={o.id}>
                            <b>{officeLabel(p, o)}</b>
                            {a.officeBookings[o.id]?.team === "reception" ? a.officeBookings[o.id].receptionEmail : "No reception copy"}
                          </small>)}
                    </> : <>
                      <b>{a.receptionist} · Reception</b>
                      <small>{a.receptionEmail}</small>
                    </>}
                </span>
              </button>}
            {routesByOffice(p, a) && <small>
                Any extra email you add receives handovers for every office.
              </small>}
            {a.extras.map((email, i) => <div className="extra line" key={i}>
                <label className="grow">
                  Handover email {i + 1}
                  <input
        type="email"
        autoCapitalize="none"
        maxLength={200}
        value={email}
        onChange={(e) => patch({
          extras: a.extras.map(
            (v, j) => j === i ? e.target.value : v
          )
        })}
      />
                </label>
                <button
        aria-label={"Remove email " + (i + 1)}
        className="plain"
        onClick={() => patch({ extras: a.extras.filter((_, j) => i !== j) })}
      >
                  <Trash22 size={17} />
                </button>
              </div>)}
          </div>
          <button
        className="ob-add"
        onClick={() => {
          patch({ extras: [...a.extras, ""] });
          revealLast(".extra");
        }}
      >
            <Plus3 size={18} />
            Add another email
          </button>
        </>;
    case 9:
      return <div className="ob-card ob-stack">
          <label>
            Years in family law
            <input
        inputMode="decimal"
        value={a.years}
        maxLength={5}
        placeholder="e.g. 12"
        onChange={(e) => patch({ years: e.target.value })}
      />
          </label>
          {prompts("credentials", "Accreditations or experience", [
        "Mediator",
        "Accredited specialist",
        "Collaborative practitioner",
        "None"
      ])}
        </div>;
    case 10:
      return <div className="ob-card ob-stack">
          {prompts("why", "What sets you apart?", [
        "Settlement first",
        "Strategic negotiation",
        "Strong advocacy",
        "Clear costs",
        "Competitive fees",
        "Plain English",
        "Direct lawyer access",
        "Regular updates",
        "Easy to talk to",
        "Experience with similar cases",
        "AI-assisted work to reduce costs"
      ])}
        </div>;
    case 11:
      return <div className="ob-card ob-stack">
          <label>
            Who will clients meet?
            <input
        maxLength={180}
        value={a.lawyer ?? p.contact}
        onChange={(e) => patch({
          lawyer: e.target.value === p.contact ? null : e.target.value
        })}
      />
          </label>
          {(a.additionalLawyers ?? []).map((name, index, names) => <div key={index} className="another-lawyer">
              <label>
                Lawyer {index + 2}
                <input
        maxLength={180}
        value={name}
        autoComplete="off"
        onChange={(e) => patch({ additionalLawyers: names.map((item, i) => i === index ? e.target.value : item) })}
      />
              </label>
              <button
        type="button"
        className="text"
        aria-label={"Remove lawyer " + (index + 2)}
        onClick={() => patch({ additionalLawyers: names.filter((_, i) => i !== index) })}
      >
                <Trash22 size={19} />
              </button>
            </div>)}
          <button type="button" className="text" onClick={(e) => {
        const parent = e.currentTarget.parentElement;
        patch({ additionalLawyers: [...a.additionalLawyers ?? [], ""] });
        requestAnimationFrame(() => {
          const rows = parent?.querySelectorAll(".another-lawyer input");
          if (rows?.length) rows[rows.length - 1].focus({ preventScroll: true });
        });
      }}><Plus3 size={18} /> Add another lawyer</button>
          {prompts("meeting", "Tap in order or type your own steps", [
        "Hear their story",
        "Check documents",
        "Explain options",
        "Discuss fees",
        "Agree next steps"
      ])}
        </div>;
    case 12:
      return <div className="ob-card ob-stack">
          <Amount
        label="Hourly rate (AUD)"
        value={a.rate}
        set={(rate) => patch({ rate })}
      />
        </div>;
    case 13:
      return <>
          {stagesOfWork.map((key2) => {
        const f = a.fees[key2];
        const update2 = (values) => patch({ fees: { ...a.fees, [key2]: { ...f, ...values } } });
        return <div
          className="ob-card profile-field costs"
          key={key2}
          data-empty={!validPrice(f.low) || !validPrice(f.high) || Number(f.low) > Number(f.high)}
        >
                <b>{key2}</b>
                <div className="pair" role="group" aria-label={key2}>
                  <Amount
          label="From"
          value={f.low}
          set={(low) => update2({ low })}
        />
                  <Amount
          label="To"
          value={f.high}
          set={(high) => update2({ high })}
        />
                </div>
              </div>;
      })}
        </>;
    case 14:
      return <div className="ob-card ob-stack">
          <Chips
        label="Funding providers"
        options={providers}
        selected={a.funding}
        choose={(opt) => {
          const provider = providers.find((v) => v === opt);
          patch({
            funding: a.funding.includes(provider) ? a.funding.filter((v) => v !== provider) : provider === "No funding" ? [provider] : [
              ...a.funding.filter((v) => v !== "No funding"),
              provider
            ]
          });
        }}
      />
          {a.funding.includes("Other") && <label>
              Other provider
              <input
        value={a.other}
        maxLength={150}
        onChange={(e) => patch({ other: e.target.value })}
      />
            </label>}
        </div>;
    case 15:
      return <>
          {p.offices.map((o, i) => {
        const info = a.directions[o.id] ?? { parking: "", landmark: "" };
        const field = (key2, label2, options) => {
          const set = (v) => patch({
            directions: {
              ...a.directions,
              [o.id]: { ...info, [key2]: v }
            }
          });
          return <div className="profile-field" data-empty={!info[key2].trim()}>
                  <label htmlFor={key2 + o.id}>{label2}</label>
                  <Chips
            options={options}
            label={label2 + " choices"}
            selected={[info[key2]]}
            choose={set}
          />
                  <input
            value={info[key2]}
            id={key2 + o.id}
            maxLength={250}
            placeholder="Or enter details"
            onChange={(e) => set(e.target.value)}
          />
                </div>;
        };
        return <div
          id={"directions-" + o.id}
          role="group"
          aria-label={"Office " + (i + 1)}
          className="ob-card ob-stack"
          key={o.id}
        >
                <div className="intro-contact">
                  <b>
                    {o.suburb} · {o.region}
                  </b>
                  <small>{officeText(o)}</small>
                </div>
                {field("parking", "Where should clients park?", [
          "On-site parking",
          "Street parking",
          "No nearby parking"
        ])}
                {field("landmark", "Closest landmark", ["No landmark"])}
                {i < p.offices.length - 1 && info.parking.trim() && info.landmark.trim() && <button
          className="text"
          onClick={() => document.getElementById("directions-" + p.offices[i + 1].id)?.scrollIntoView({ block: "start" })}
        >
                      Next office · {p.offices[i + 1].suburb}
                      <ChevronRight8 size={15} />
                    </button>}
              </div>;
      })}
        </>;
  }
  return null;
}
var init_FirmIntro = __esm({
  "mobile/src/FirmIntro.tsx"() {
    "use strict";
    init_amountEntry();
    init_TypingTools();
    init_BookingContacts();
    init_useKeyboardLayout();
    init_firmQuestions();
    init_setupModel();
    init_regions();
    init_practice();
  }
});

// mobile/src/Locations.tsx
import { useState as useState17, useRef as useRef11, useLayoutEffect as useLayoutEffect8 } from "react";
import { Plus as Plus4, Check as Check6, ChevronDown as ChevronDown5, Trash2 as Trash23, Pencil } from "lucide-react";
import { useContext as useContext2 } from "react";
function Address({
  o,
  index,
  update: update2
}) {
  const live = useContext2(LiveSetup);
  const [query2, setQuery] = useState17("");
  const places2 = suggestions(query2);
  const hasMatches = places2.length > 0;
  const suburb = useRef11(null);
  const first = useRef11(null);
  function choose(t) {
    setQuery("");
    update2({ ...t, region: regionOf(t.postcode), manual: false });
    suburb.current?.blur();
  }
  useLayoutEffect8(() => {
    const input = suburb.current;
    const area = input?.closest(".ob-scroll");
    if (!hasMatches || !area || !input?.matches(":focus") || !first.current) return;
    const bounds = area.getBoundingClientRect();
    const room = input.getBoundingClientRect().top - bounds.top - 32;
    const overflow = first.current.getBoundingClientRect().bottom - bounds.bottom + 6;
    if (room > 0 && overflow > 0) area.scrollTop += Math.min(room, overflow);
  }, [hasMatches]);
  const manual = o.postcode.length === 4 && o.suburb.trim().length > 1 && !knownPlace(o);
  const lookup = (value) => {
    setQuery(value);
    update2({ suburb: value, postcode: "", manual: false });
  };
  return <>
      <div className="ob-place">
        <label htmlFor={o.id}>Street address</label>
        {!live && !o.street && <button
    className="text"
    onClick={() => {
      const [suburb2, postcode] = samples[index % samples.length];
      setQuery("");
      update2({
        street: (index + 1) * 10 + " Example Street",
        suburb: suburb2,
        postcode,
        region: regionOf(postcode),
        manual: false
      });
    }}
  >
            Use a sample address
          </button>}
      </div>
      <input
    id={o.id}
    placeholder="Suite 2, 10 Example Street"
    enterKeyHint="next"
    onKeyDown={(e) => {
      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
        e.preventDefault();
        suburb.current?.focus({ preventScroll: true });
      }
    }}
    autoComplete="off"
    value={o.street}
    maxLength={160}
    onChange={(e) => update2({ street: e.target.value })}
  />
      <div
    className="suburb-lookup"
    onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget))
        setQuery("");
    }}
  >
        <label htmlFor={"suburb-" + o.id}>Suburb</label>
        <input
    id={"suburb-" + o.id}
    ref={suburb}
    autoComplete="off"
    autoCorrect="off"
    spellCheck={false}
    placeholder="Search suburb or postcode"
    value={o.suburb}
    maxLength={80}
    aria-autocomplete="list"
    aria-controls={places2.length ? "matches-" + o.id : void 0}
    onChange={(e) => lookup(e.target.value)}
    onFocus={(e) => {
      if (!o.postcode) setQuery(o.suburb);
      else e.currentTarget.select();
    }}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
        e.currentTarget.blur();
      }
      if (e.key === "ArrowDown" && places2.length) {
        e.preventDefault();
        first.current?.focus();
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (places2.length === 1) choose(places2[0]);
        else if (places2.length) first.current?.focus();
        else e.currentTarget.blur();
      }
    }}
  />
        {!!places2.length && <div
    className="place-options"
    role="group"
    aria-label="Matching suburbs"
    id={"matches-" + o.id}
  >
            {places2.map((t, i) => <button
    type="button"
    key={t.suburb + t.postcode}
    ref={i === 0 ? first : null}
    aria-label={[t.suburb, regionOf(t.postcode), t.postcode].join(
      " "
    )}
    onMouseDown={(e) => e.preventDefault()}
    onClick={() => choose(t)}
    onKeyDown={(e) => {
      const node = e.currentTarget;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = e.key === "ArrowDown" ? node.nextElementSibling : node.previousElementSibling ?? suburb.current;
        if (next instanceof HTMLElement) next.focus();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        suburb.current?.focus({ preventScroll: true });
        setQuery("");
      }
    }}
  >
                <span>{t.suburb}</span>
                <strong>
                  {regionOf(t.postcode)} {t.postcode}
                </strong>
              </button>)}
          </div>}
      </div>
      <div className="pair">
        <label>
          State
          <select
    aria-label="State"
    value={o.region}
    onChange={(e) => update2({ region: e.target.value, manual: false })}
  >
            {regions.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label>
          Postcode
          <input
    inputMode="numeric"
    maxLength={4}
    value={o.postcode}
    autoComplete="off"
    onChange={(e) => update2({ postcode: e.target.value, manual: false })}
  />
        </label>
      </div>
      {manual && <button
    role="checkbox"
    aria-checked={!!o.manual}
    className="tick-row"
    onClick={() => update2({ manual: !o.manual })}
  >
          <span className="tick">{o.manual && <Check6 size={15} />}</span>Outside
          the suburb list · I’ve checked this suburb and postcode
        </button>}
    </>;
}
function Offices({ profile: p, change }) {
  const [draft, edit] = useState17(null);
  const [saved, setSaved] = useState17("");
  const [problem, setProblem] = useState17("");
  const position = p.offices.findIndex((o) => o.id === draft?.id);
  const adding = position < 0;
  const [removing, remove] = useState17("");
  const [warning, setWarning] = useState17("");
  const areas = officeRegions(p);
  let sampleIndex = 0;
  while (p.offices.some(
    (o) => o.street === (sampleIndex + 1) * 10 + " Example Street"
  ))
    sampleIndex++;
  function setOffices(offices) {
    const choices = officeRegions({ ...p, offices });
    change({ offices, base: choices.includes(p.base) ? p.base : choices[0] });
    setWarning("");
    remove("");
  }
  function start3(item) {
    remove("");
    setWarning("");
    setSaved("");
    setProblem("");
    edit({ ...item });
  }
  function save() {
    if (!draft) return;
    const error = officeProblem(draft);
    if (error) return setProblem(error);
    if (p.offices.some(
      (o) => o.id !== draft.id && officeKey(o) === officeKey(draft)
    ))
      return setProblem(
        "This address is already listed. Check the suite or street number."
      );
    setOffices(
      adding ? [...p.offices, draft] : p.offices.map((o) => o.id === draft.id ? draft : o)
    );
    setSaved(draft.id);
    edit(null);
    requestAnimationFrame(
      () => document.getElementById("location-" + draft.id)?.scrollIntoView({ block: "nearest" })
    );
  }
  function add() {
    const missing = p.offices.find((o) => officeProblem(o));
    if (missing) {
      if (p.offices.length === 1) {
        setWarning(officeProblem(missing));
        document.getElementById(missing.id)?.scrollIntoView({ block: "center" });
      } else start3(missing);
      return;
    }
    start3(emptyOffice(p.base));
  }
  return <div className="locations ob-stack">
      {p.mode !== "Video" && <>
          {p.offices.map((o, i) => {
    if (o.savedAddress) return <div key={o.id} className="office ob-stack" role="group" aria-label={"Saved office " + (i + 1)}>
              <div className="line"><b>{o.suburb} · {o.region}</b><small>On file</small></div>
              <span>{o.savedAddress}</span>
            </div>;
    const open = p.offices.length === 1 && !o.savedAddress;
    return <div
      id={"location-" + o.id}
      key={o.id}
      className={open ? "office ob-stack" : "office ob-stack compact-office"}
      role="group"
      aria-label={"Office " + (i + 1)}
    >
                <div className="line">
                  {open ? <b>Office address</b> : <>
                      <button
      className="address-preview grow"
      aria-label={"Edit office " + (i + 1)}
      onClick={() => start3(o)}
    >
                        <span className="grow">
                          <b>
                            {o.suburb + " · " + o.region}
                            {saved === o.id && <span className="office-saved" role="status">
                                <Check6 size={13} />
                                Saved
                              </span>}
                          </b>
                          <small>{o.street + " · " + o.postcode}</small>
                        </span>
                        <Pencil size={17} />
                      </button>
                      <button
      className="plain"
      aria-label={"Remove office " + (i + 1)}
      onClick={() => remove(o.id)}
    >
                        <Trash23 size={17} />
                      </button>
                    </>}
                </div>
                {removing === o.id ? <>
                    <b>
                      Remove this office, its directions and any booking contact
                      assigned to it?
                    </b>
                    <div className="pair">
                      <button className="text" onClick={() => remove("")}>
                        Cancel
                      </button>
                      <button
      className="text"
      onClick={() => {
        setOffices(p.offices.filter((v) => v.id !== o.id));
        setSaved("");
      }}
    >
                        Remove office
                      </button>
                    </div>
                  </> : open ? <>
                    <Address
      index={sampleIndex}
      o={o}
      update={(v) => setOffices(
        p.offices.map(
          (t) => t.id === o.id ? { ...t, ...v } : t
        )
      )}
    />
                    {warning && <div className="warning">{warning}</div>}
                  </> : null}
              </div>;
  })}
          {draft && <Editor
    title={adding ? "Add office " + (p.offices.length + 1) : "Edit office " + (position + 1)}
    subtitle={adding ? "Enter the new address. Your other " + (p.offices.length === 1 ? "office stays" : "offices stay") + " on the list." : officeText(p.offices[position])}
    label={adding ? "Save office" : "Save address"}
    cancel={() => edit(null)}
    problem={problem}
    save={save}
  >
              {adding && <div className="office-existing">
                  <Check6 size={18} />
                  <div>
                    <b>Already added</b>
                    <small>{p.offices.map((o) => o.suburb).join(" · ")}</small>
                  </div>
                </div>}
              <div className="ob-card ob-stack office">
                <Address
    o={draft}
    index={sampleIndex}
    update={(patch) => {
      setProblem("");
      edit({ ...draft, ...patch });
    }}
  />
              </div>
            </Editor>}
          <button className="ob-add" onClick={add}>
            <Plus4 size={18} />
            Add office
          </button>
        </>}
      {(p.mode === "Video" || areas.length > 1) && <label>
          {p.mode === "Video" ? "Firm state or territory" : "Which clock should the shared calendar use?"}
          <select
    value={p.base}
    onChange={(e) => change({ base: e.target.value })}
  >
            {(p.mode === "Video" ? regions : areas).map((r) => <option value={r} key={r}>
                {r} · {city(zones[r])}
              </option>)}
          </select>
        </label>}
      {areas.length > 1 && <small>
          One set of hours covers every office. Times are shown on the selected
          clock.
        </small>}
    </div>;
}
function HolidayPicker({
  profile: p,
  change,
  today,
  exceptions = []
}) {
  const areas = officeRegions(p);
  const [expanded, open] = useState17(null);
  return <div className="ob-stack holiday-list">
      <div>
        <b>Public holidays</b>
        <small>
          Tick dates to close{" "}
          {areas.length > 1 ? "the shared calendar for every office" : "your calendar"}
          . Untick to use weekly hours.
        </small>
      </div>
      {areas.map((r) => {
    const list = holidays(r, today), count = list.filter((h) => isChecked(p, h)).length;
    const towns = p.mode === "Video" ? [] : [
      ...new Set(
        p.offices.filter((o) => o.region === r).map((o) => o.suburb.trim()).filter(Boolean)
      )
    ];
    const shown = expanded === r;
    const bulk = (checked) => change({
      choices: {
        ...p.choices,
        ...Object.fromEntries(list.map((h) => [h.key, checked]))
      }
    });
    return <div key={r} className="ob-card">
            <button
      className="ob-holidays"
      aria-label={r + " public holidays"}
      aria-expanded={shown}
      onClick={() => open(shown ? null : r)}
    >
              <span className="grow">
                <b>
                  {r}
                  {towns.length > 0 && <span className="holiday-offices">
                      {" "}
                      · {towns.join(", ")}
                    </span>}
                </b>
                <small>
                  {count} of {list.length} selected
                </small>
              </span>
              <ChevronDown5 size={18} />
            </button>
            {shown && <>
                <div className="pair">
                  <button className="text" onClick={() => bulk(true)}>
                    Select all
                  </button>
                  <button className="text" onClick={() => bulk(false)}>
                    Clear all
                  </button>
                </div>
                {list.map((h) => {
      const checked = isChecked(p, h);
      const also = areas.filter(
        (t) => t !== r && holidays(t, today).some(
          (other) => h.date === other.date && isChecked(p, other)
        )
      );
      return <button
        key={h.key}
        className="tick-row"
        role="checkbox"
        aria-checked={checked}
        onClick={() => change({ choices: { ...p.choices, [h.key]: !checked } })}
      >
                      <span className="tick">
                        {checked && <Check6 size={16} />}
                      </span>
                      <span className="grow">
                        {h.name}
                        <small>
                          {formatDay(h.date)} {h.date.slice(0, 4)}
                          {h.from ? " · from " + timeLabel(hhmmToMin(h.from)) + " " + r : ""}
                        </small>
                        {exceptions.includes(h.date) ? <small>Custom hours override this date</small> : !!also.length && !checked && <small>Also selected in {also.join(", ")}</small>}
                      </span>
                    </button>;
    })}
              </>}
          </div>;
  })}
      <small>
        Dates through 2027. Add any other local closures as time off.
      </small>
    </div>;
}
var samples;
var init_Locations = __esm({
  "mobile/src/Locations.tsx"() {
    "use strict";
    init_Editor();
    init_regions();
    init_model();
    init_deskContext();
    samples = [
      ["Sydney", "2000"],
      ["Brisbane City", "4000"],
      ["Melbourne", "3000"],
      ["Perth", "6000"],
      ["Adelaide", "5000"],
      ["Hobart", "7000"],
      ["Darwin City", "0800"],
      ["Barton", "2600"]
    ];
  }
});

// mobile/src/Onboarding.tsx
import { useEffect as useEffect9, useState as useState18, useLayoutEffect as useLayoutEffect9, useRef as useRef12 } from "react";
import {
  ArrowRight,
  Check as Check7,
  ChevronLeft as ChevronLeft6,
  ChevronRight as ChevronRight9,
  ChevronDown as ChevronDown6,
  Plus as Plus5,
  Clock3 as Clock34,
  MapPin as MapPin2,
  Video as Video2,
  Building2 as Building22,
  CalendarDays as CalendarDays2,
  Bell as Bell2,
  CalendarCheck2,
  CheckCircle2 as CheckCircle25,
  Trash2 as Trash24,
  Pencil as Pencil2,
  LockKeyhole,
  UsersRound as UsersRound2,
  BadgeCheck,
  MessagesSquare,
  Wallet as Wallet3,
  ListChecks,
  Mail as Mail2
} from "lucide-react";
import wordmark2 from "@/legal/assets/prominent-wordmark.webp";
function Switch2({
  name,
  on,
  change
}) {
  return <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={name}
    className="switch"
    onClick={() => change(!on)}
  >
      <span />
    </button>;
}
function FirmFields({
  name,
  profile,
  set,
  includeMode = false
}) {
  const update2 = (patch) => set(name, { ...profile, ...patch });
  return <>
      <label>
        Firm name
        <input
    autoComplete="off"
    maxLength={100}
    value={name}
    onChange={(e) => set(e.target.value, profile)}
  />
      </label>
      <label>
        Primary contact
        <input
    autoComplete="off"
    maxLength={90}
    value={profile.contact}
    onChange={(e) => update2({ contact: e.target.value })}
  />
      </label>
      <label>
        Contact email
        <input
    type="email"
    autoCapitalize="none"
    autoComplete="off"
    maxLength={200}
    value={profile.email}
    onChange={(e) => update2({ email: e.target.value })}
  />
      </label>
      {includeMode && <Format profile={profile} change={update2} />}
    </>;
}
function Format({
  profile: p,
  change,
  standalone = false
}) {
  return <>
      <div>
        {!standalone && <b>How do you meet clients?</b>}
        <div className={standalone ? "ob-formats" : "seg ob-modes"}>
          {modeOptions.map((m) => <button
    key={m}
    aria-label={m}
    aria-pressed={p.mode === m}
    onClick={() => change({
      mode: m,
      base: m !== "Video" && !p.offices.some((o) => o.region === p.base) ? p.offices[0].region : p.base
    })}
  >
              {m === "Video" ? <Video2 size={15} /> : m === "In person" ? <MapPin2 size={15} /> : standalone ? <Building22 size={15} /> : null}
              <span className="grow">{m}</span>
            </button>)}
        </div>
      </div>
      <Offices profile={p} change={change} />
    </>;
}
function TimePair({
  from,
  to,
  change,
  labels = ["Starts", "Ends"]
}) {
  return <div className="pair">
      <label>
        {labels[0]}
        <input
    type="time"
    value={from}
    onChange={(e) => change(e.target.value, to)}
  />
      </label>
      <label>
        {labels[1]}
        <input
    type="time"
    value={to}
    onChange={(e) => change(from, e.target.value)}
  />
      </label>
    </div>;
}
function MinutePicker({
  label: label2,
  value,
  options,
  change,
  min,
  max
}) {
  const [custom, setCustom] = useState18(!options.map(String).includes(value));
  return <div>
      <div className="ob-choices" role="group" aria-label={label2}>
        {options.map((x) => <button
    aria-label={label2 + " " + x + " minutes"}
    key={x}
    aria-pressed={!custom && String(x) === value}
    onClick={() => {
      setCustom(false);
      change(String(x));
    }}
  >
            {x === 0 ? "No buffer" : x + " minutes"}
            {!custom && String(x) === value && <CheckCircle25 size={19} />}
          </button>)}
        <button
    aria-label={"Custom " + label2.toLowerCase()}
    aria-pressed={custom}
    onClick={() => setCustom(true)}
  >
          Other{custom && <CheckCircle25 size={19} />}
        </button>
      </div>
      {custom && <label className="ob-custom">
          {label2} in minutes
          <input
    type="number"
    inputMode="numeric"
    min={min}
    max={max}
    value={value}
    onChange={(e) => change(e.target.value)}
  />
        </label>}
    </div>;
}
function DayEditor({
  h,
  adjust,
  copy
}) {
  return <div className="ob-dayedit">
      <TimePair
    labels={["Opens", "Closes"]}
    from={h.open_time}
    to={h.close_time}
    change={(open_time, close_time) => adjust({ open_time, close_time })}
  />
      <div className="line">
        <b>Lunch break</b>
        <Switch2
    name="Lunch break"
    on={h.lunch}
    change={(lunch) => adjust({ lunch })}
  />
      </div>
      {h.lunch && <TimePair
    labels={["Break starts", "Break ends"]}
    from={h.start}
    to={h.end}
    change={(start3, end) => adjust({ start: start3, end })}
  />}
      <button className="text" onClick={copy}>
        Apply to all weekdays
      </button>
    </div>;
}
function AwayEditor({
  item,
  change,
  today,
  save,
  cancel
}) {
  return <div className="ob-card ob-stack">
      <div className="seg">
        {["Dates", "Weekly"].map((k) => <button
    key={k}
    aria-pressed={item.kind === k}
    onClick={() => change({ kind: k })}
  >
            {k === "Dates" ? "Specific dates" : "Every week"}
          </button>)}
      </div>
      {item.kind === "Dates" ? <>
          <label>
            First day
            <input
    type="date"
    value={item.from}
    min={today}
    onChange={(e) => {
      const from = e.target.value;
      if (from)
        change({
          from,
          to: item.from === item.to || item.to < from ? from : item.to
        });
    }}
  />
          </label>
          <label>
            Last day (inclusive)
            <input
    type="date"
    min={item.from}
    value={item.to}
    onChange={(e) => {
      if (e.target.value) change({ to: e.target.value });
    }}
  />
          </label>
        </> : <div className="ob-weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map((i) => <button
    key={i}
    aria-label={week[i]}
    aria-pressed={item.weekday === i}
    onClick={() => change({ weekday: i })}
  >
              {week[i].slice(0, 2)}
            </button>)}
        </div>}
      <div className="line">
        <b>All day</b>
        <Switch2
    name="All day"
    on={item.all}
    change={(all) => change({ all })}
  />
      </div>
      {!item.all && <TimePair
    from={item.start}
    to={item.end}
    change={(start3, end) => change({ start: start3, end })}
  />}
      <div className="pair">
        <button className="text" onClick={cancel}>
          Cancel
        </button>
        <button className="primary compact" onClick={save}>
          Save block
        </button>
      </div>
    </div>;
}
function Review({ schedule, now }) {
  const today = scheduleDate(now, schedule.zone);
  const soon = firstAvailable(schedule, now);
  const [date, setDate] = useState18(soon || today);
  const slots2 = futureScheduleSlots(schedule, date, now);
  const start3 = addDays(date, -((asDate(date).getDay() + 6) % 7));
  const [more, setMore] = useState18(false);
  const go = (d) => {
    setDate(d < today ? today : d);
    setMore(false);
  };
  const busy = blocksForDate(asDate(date), schedule.blocks);
  return <div className="ob-card ob-preview">
      <div className="line">
        <button
    className="plain"
    aria-label="Previous week"
    disabled={start3 <= today}
    onClick={() => go(addDays(date, -7))}
  >
          <ChevronLeft6 size={18} />
        </button>
        <b>
          {start3.slice(0, 7) !== addDays(start3, 6).slice(0, 7) ? asDate(start3).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short"
  }) + " – " + asDate(addDays(start3, 6)).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric"
  }) : asDate(date).toLocaleDateString("en-AU", {
    month: "long",
    year: "numeric"
  })}
        </b>
        <button
    className="plain"
    aria-label="Next week"
    onClick={() => go(addDays(date, 7))}
  >
          <ChevronRight9 size={18} />
        </button>
      </div>
      <div className="ob-weekdays">
        {Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start3, i);
    const available = futureScheduleSlots(schedule, d, now).length > 0;
    return <button
      key={d}
      disabled={d < today}
      aria-pressed={d === date}
      aria-label={formatDay(d) + (available ? ", available" : ", unavailable")}
      onClick={() => go(d)}
    >
              <small>{week[(i + 1) % 7].slice(0, 2)}</small>
              <b>{+d.slice(-2)}</b>
              <i className={available ? "yes" : ""} />
            </button>;
  })}
      </div>
      <div className="ob-previewDay">
        <b>
          {formatDay(date)} ·{" "}
          {busy.some((b) => b.start_time === "00:00" && b.end_time === "24:00") ? "Blocked all day" : hoursText(dayHours(schedule, date))}
          {holiday(schedule, date) && <small>{holiday(schedule, date)}</small>}
        </b>
        {slots2.length ? <>
            <small>Possible start times · {city(schedule.zone)}</small>
            <div className="ob-times">
              {slots2.slice(0, more ? slots2.length : 6).map((t) => <span key={t.time}>{t.label}</span>)}
            </div>
            {slots2.length > 6 && <button className="text" onClick={() => setMore(!more)}>
                {more ? "Show fewer times" : "Show all " + slots2.length + " start times"}
              </button>}
          </> : <small>No available start times</small>}
        {date !== soon && soon && <button className="text" onClick={() => go(soon)}>
            First available · {formatDay(soon)}
          </button>}
      </div>
    </div>;
}
function Onboarding({
  desk,
  initial,
  onComplete
}) {
  const [state, setState] = useState18(initial);
  const [saved, markSaved] = useState18(initial.version);
  const dirty = !!desk && saved !== state.version;
  const setDirty = desk?.onDirty;
  useEffect9(() => {
    setDirty?.(dirty);
  }, [dirty, setDirty]);
  useEffect9(() => {
    if (!dirty) return;
    function guard(e) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const latest = useRef12(initial);
  const d = state.intake;
  const [error, setError] = useState18("");
  const [issue, setIssue] = useState18("");
  const [expanded, setExpanded] = useState18(null);
  const [beforeCopy, setBeforeCopy] = useState18(null);
  const [saving, setSaving] = useState18(false);
  const [now, setNow] = useState18(() => /* @__PURE__ */ new Date());
  const today = scheduleDate(now, zones[d.profile.base]);
  const step = d.step;
  const Icon = symbols[step];
  const allTopics = availableTopics(d.profile);
  const supplied = desk?.preparing ? [] : allTopics.filter((i) => d.suppliedTopics?.includes(i));
  const topics = allTopics.filter((i) => !supplied.includes(i));
  const steps = [0, 1, 2, 3, 4, 5, 6, ...topics, reviewStep];
  const position = steps.indexOf(step);
  const section = step < firstTopic ? steps.slice(0, firstTopic) : topics;
  const sectionLabel = step < firstTopic ? "Calendar" : "Profile";
  const main = useRef12(null);
  useKeyboardLayout(main);
  const scroller = useRef12(null);
  const errorRef = useRef12(null);
  const reviewOffset = useRef12(0);
  const profileError = !!error && topics.includes(step);
  function fail3(message) {
    setError(message);
    requestAnimationFrame(() => {
      const missing = scroller.current?.querySelector(
        '.profile-field[data-empty="true"]'
      );
      if (missing && latest.current.intake?.step !== reviewStep) {
        missing.scrollIntoView({ block: "center" });
      } else if (errorRef.current)
        errorRef.current.scrollIntoView({ block: "center" });
      else scroller.current?.scrollTo(0, 0);
    });
  }
  function patch(fields2) {
    const prev = latest.current;
    if (!prev.intake || saving) return;
    const next = {
      ...prev,
      version: prev.version + 1,
      intake: { ...prev.intake, ...fields2 }
    };
    setError("");
    try {
      if (!desk) writePractice(next, prev.version);
      setIssue("");
    } catch (e) {
      next.version = prev.version;
      setIssue(e.message);
      scroller.current?.scrollTo(0, 0);
    }
    latest.current = next;
    setState(next);
  }
  function change(fields2) {
    patch(fields2);
  }
  function go(target, returnToReview = false) {
    if (step === reviewStep)
      reviewOffset.current = returnToReview ? scroller.current?.scrollTop ?? 0 : 0;
    setExpanded(null);
    setBeforeCopy(null);
    setNow(/* @__PURE__ */ new Date());
    patch({ step: target, returnToReview });
  }
  function back() {
    if (d.editing) {
      patch({ editing: null, editingIndex: -1 });
      return;
    }
    if (d.returnToReview && !stepProblem(d, step, today) && !reviewProblem(state, d, /* @__PURE__ */ new Date()))
      go(reviewStep);
    else if (step > 0) go(steps[position - 1]);
    else if (d.returnToReview)
      fail3(
        stepProblem(d, step, today) || "Check your details before returning to review."
      );
  }
  const editing = !!d.editing;
  useLayoutEffect9(() => {
    scroller.current?.scrollTo(
      0,
      step === reviewStep ? reviewOffset.current : 0
    );
    if (step === reviewStep) reviewOffset.current = 0;
  }, [step, editing]);
  useEffect9(() => {
    if (!issue && !desk) reportStep(step);
  }, [step, issue, desk]);
  useLayoutEffect9(() => {
    if (expanded !== null)
      scroller.current?.querySelector(".ob-dayedit")?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [expanded]);
  useEffect9(() => {
    const wake = () => setNow(/* @__PURE__ */ new Date());
    const timer = window.setInterval(wake, 3e4);
    window.addEventListener("focus", wake);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", wake);
    };
  }, []);
  useEffect9(() => {
    window.addEventListener("partner-back", back);
    return () => window.removeEventListener("partner-back", back);
  });
  const patchProfile = (values) => patch({ profile: { ...d.profile, ...values } });
  const problem = stepProblem(d, step, today);
  const editDay = (i, values) => {
    setBeforeCopy(null);
    patch({
      days: d.days.map((h) => h.day_of_week === i ? { ...h, ...values } : h)
    });
  };
  function saveAway() {
    const a = d.editing;
    const away = d.editingIndex === -1 ? [...d.away, a] : d.away.map((v, i) => i === d.editingIndex ? a : v);
    if (a.kind === "Dates" && !a.all && a.from === today && hhmmToMin(a.start) <= nowTime(/* @__PURE__ */ new Date(), zones[d.profile.base]))
      return fail3("Choose a later time for today.");
    const message = stepProblem({ ...d, away, editing: null }, 5, today);
    if (message) return fail3(message);
    patch({ away, editing: null, editingIndex: -1 });
  }
  function finish2() {
    if (saving) return;
    const n = /* @__PURE__ */ new Date();
    if (d.editing) {
      saveAway();
      return;
    }
    if (problem) {
      if (step === 4) {
        const bad2 = d.days.find((h) => problem.includes(week[h.day_of_week]));
        if (bad2) setExpanded(bad2.day_of_week);
      }
      fail3(problem);
      return;
    }
    if (step !== reviewStep && steps[position + 1] !== reviewStep && !d.returnToReview) {
      go(steps[position + 1]);
      return;
    }
    const bad = reviewProblem(state, d, n);
    if (bad) {
      go(bad.step, d.returnToReview || step === reviewStep);
      fail3(bad.message);
      return;
    }
    if (step !== reviewStep) {
      go(reviewStep);
      return;
    }
    setError("");
    setSaving(true);
    if (desk?.preparing) {
      void desk.save(d, true).catch(e => {
        setSaving(false);
        fail3(e.message);
      });
      return;
    }
    try {
      const next = confirmSetup(latest.current, d.profile.contact.trim(), n);
      void (desk ? desk.save(d, true, () => markSaved(state.version)) : persistPractice(next, latest.current.version)).then(() => onComplete(next)).catch((e) => {
        setSaving(false);
        fail3(e.message);
      });
    } catch (e) {
      setSaving(false);
      fail3(e.message);
    }
  }
  const actionLabel = saving ? "Saving…" : step === reviewStep ? desk?.preparing ? "Save draft and return" : desk ? "Complete firm setup" : "Confirm availability" : d.returnToReview ? "Back to review" : steps[position + 1] === reviewStep ? "Review setup" : step === 6 ? "Set up firm profile" : step === 5 ? "Next" : "Continue";
  const validReview = step === reviewStep && !reviewProblem(state, d, now);
  const address = d.profile.mode === "Video" ? "" : d.profile.offices.map(officeText).join("\n");
  const duration = Number(d.duration), gap = Number(d.gap);
  const enabled = Object.keys(d.settings).filter(
    (k) => d.settings[k]
  );
  const summary = [
    d.name + " · " + d.profile.contact + " · " + d.profile.email,
    d.duration + " minutes",
    gap ? d.gap + " minutes" : "No buffer",
    d.profile.mode + (address ? "\n" + address : ""),
    weeklySummary(d.days) + " · " + city(zones[d.profile.base]),
    [...d.away.map(awayLabel), holidaySummary(d.profile, today)].join("\n"),
    enabled.length ? enabled.map(
      (k) => k === "balance" ? "Low balance at " + d.threshold + " credits" : alerts2[k]
    ).join(", ") : "Off",
    ...firmTopics.map(
      (_, i) => topicSummary(d.profile, d.answers, i + firstTopic)
    )
  ];
  return <LiveSetup.Provider value={!!desk && !desk.sample}>
      {desk && <aside className="desk-side">
          {desk.exitPartner ? <button className="ob-exit" disabled={saving} onClick={desk.exitPartner}>
              <ChevronLeft6 aria-hidden="true" /> {desk.exitLabel || "Exit setup"}
            </button> : <strong>{desk.sample ? "Sample firm · Desktop" : "Set up for a firm"}</strong>}
          {desk.preparing && <p>Enter answers from the firm’s email. Saving a draft leaves weekly hours for the firm to confirm. No invitation will be sent.</p>}
          {!desk.exitPartner && <p>
            {desk.testFirm || desk.sample ? "Use fictional answers only." : "Use the answers from the firm’s email."}{" "}
            No invitation will be sent.
          </p>}
          <div className="desk-actions">
            <button
    className="primary"
    disabled={!dirty || saving}
    onClick={async () => {
      setSaving(true);
      try {
        await desk.save(d, false);
        markSaved(state.version);
        setError("");
      } catch (e) {
        fail3(e.message);
      } finally {
        setSaving(false);
      }
    }}
  >
              {saving ? "Saving…" : dirty ? "Save draft" : saved ? "Draft saved" : "Save draft"}
            </button>
          </div>
          <div className="desk-links" aria-label="Setup sections">
            {steps.map((i, j) => <button
    key={i}
    disabled={saving || editing}
    aria-current={i === step ? "step" : void 0}
    onClick={() => go(i)}
  >
                <span>
                  {i !== reviewStep && !stepProblem(d, i, today) ? <Check7 size={14} /> : j + 1}
                </span>
                {stages_default[i]}
              </button>)}
          </div>
        </aside>}
      <main ref={main} className="app ob" inert={saving}>
        <div className="ob-top">
          <div className="line">
            {step > 0 || d.returnToReview ? <button className="plain" aria-label="Back" onClick={back}>
                <ChevronLeft6 />
              </button> : <div className="ob-brand">
                {desk?.exitPartner ? <span>Firm setup</span> : <img src={wordmark2} alt="Prominent" />}
              </div>}
            <span className="ob-counter">
              {step === reviewStep ? "Review" : <>
                  {sectionLabel}
                  <small>
                    {section.indexOf(step) + 1} of {section.length}
                  </small>
                </>}
            </span>
            <TypingTools
    action={d.editing ? void 0 : {
      label: actionLabel,
      compactLabel: d.returnToReview ? "Review" : step === 6 ? "Continue" : void 0,
      run: finish2,
      disabled: saving || !!issue
    }}
  />
            <span className="ob-test">
              <LockKeyhole size={12} /> {!desk || desk.testFirm || desk.sample ? "Test firm" : desk.exitPartner ? "Firm setup" : "Staff"}
            </span>
          </div>
          <div className="ob-progress">
            {(step === reviewStep ? [reviewStep] : section).map((i) => <i key={i} className={i <= step ? "filled" : ""} />)}
          </div>
        </div>
        <div ref={scroller} className="ob-scroll">
          <section
    className={profileError ? "ob-body needs-answer" : "ob-body"}
    key={step}
  >
            {step > 0 && step !== reviewStep && <div className="ob-kicker">
                <Icon size={16} />
                {step === 10 ? "Firm strengths" : stages_default[step]}
              </div>}
            <h1>{desk && step === 0 ? "Firm details" : headings[step]}</h1>
            {!(desk && step === 0) && help[step] && <p className="soft">{help[step]}</p>}
            <div className="ob-stack">
              {issue && <div className="warning" role="alert">
                  {issue}{" "}
                  {issue.includes("another window") ? <button className="text" onClick={() => location.reload()}>
                      Load latest setup
                    </button> : <button className="text" onClick={() => patch({})}>
                      Retry save
                    </button>}
                </div>}
              {error && !profileError && <div className="warning" role="alert" ref={errorRef}>
                  {error}
                </div>}
              {step === 0 && desk?.canRecordEmail && <div className="ob-card email-summary">
                  <strong>Firm profile</strong>
                  <p>{supplied.length === allTopics.length ? "Already supplied. Only calendar setup remains." : "Skip the answers you’ve already received by email. The firm still sets its hours."}</p>
                  <label><input
    type="checkbox"
    checked={supplied.length === allTopics.length}
    onChange={(e) => patch({ suppliedTopics: e.target.checked ? firmTopics.map((_, i) => firstTopic + i) : [] })}
  />
                    All profile answers received</label>
                  <details>
                    <summary>Choose individual answers · {supplied.length} of {allTopics.length}</summary>
                    {allTopics.map((i) => <label key={i}><input
    type="checkbox"
    checked={supplied.includes(i)}
    onChange={(e) => patch({ suppliedTopics: e.target.checked ? [...supplied, i] : supplied.filter((t) => t !== i) })}
  />
                      {stages_default[i]}</label>)}
                  </details>
                </div>}
              {step === 0 && !desk?.canRecordEmail && supplied.length > 0 && <p className="ob-note">{supplied.length === allTopics.length ? "Your profile is on file. Confirm your details and set your availability." : "We’ll skip the profile questions you’ve already answered."}</p>}
              {step === 0 && <>
                  <div className="ob-card ob-stack">
                    <FirmFields
    name={d.name}
    profile={d.profile}
    set={(name, profile) => change({ name, profile })}
  />
                  </div>
                  {desk ? <div className="ob-card ob-stack">
                      <label>
                        First booking date
                        <input
    type="date"
    min={today}
    max={addDays(today, 365)}
    value={d.begins ?? ""}
    onChange={(e) => patch({ begins: e.target.value })}
  />
                      </label>
                      <small>
                        Earlier days will be blocked. Existing appointments are
                        protected.
                      </small>
                    </div> : <small className="ob-note">
                      Use sample details only. No emails will be sent.
                    </small>}
                </>}
              {step === 1 && <>
                  <div className="ob-card ob-stack">
                    <MinutePicker
    label="Consultation length"
    options={[30, 45, 60, 90]}
    value={d.duration}
    change={(duration2) => patch({ duration: duration2 })}
    min={5}
    max={240}
  />
                  </div>
                </>}
              {step === 2 && <>
                  <div className="ob-card ob-stack">
                    <MinutePicker
    label="Buffer between clients"
    options={[0, 10, 15, 30]}
    value={d.gap}
    change={(gap2) => patch({ gap: gap2 })}
    min={0}
    max={180}
  />
                    {validDuration(d) && <div className="ob-example">
                        <div>
                          <b>{rangeLabel(600, 600 + duration)}</b>First consult
                        </div>
                        <div className="ob-gap">
                          {gap ? gap + " min buffer" : "No buffer"}
                        </div>
                        <div>
                          <b>
                            {timeLabel(
    600 + Math.ceil((duration + gap) / 15) * 15
  )}
                          </b>
                          Next start
                        </div>
                        {(duration + gap) % 15 !== 0 && <small>Start times follow 15-minute intervals.</small>}
                      </div>}
                  </div>
                </>}
              {step === 3 && <div className="ob-card ob-stack">
                  <Format
    standalone
    profile={d.profile}
    change={patchProfile}
  />
                </div>}
              {step === 4 && <>
                  {beforeCopy && <div className="ob-copy" role="status">
                      Applied to Monday–Friday
                      <button
    className="text"
    onClick={() => {
      patch({ days: beforeCopy });
      setBeforeCopy(null);
    }}
  >
                        Undo
                      </button>
                    </div>}
                  <div className="ob-card ob-days">
                    {d.days.map((h) => {
    const i = h.day_of_week, active = expanded === i && !h.is_closed;
    return <div key={i}>
                          <div className="ob-day">
                            <Switch2
      name={week[i]}
      on={!h.is_closed}
      change={(v) => {
        editDay(i, { is_closed: !v });
        setExpanded(v ? i : null);
      }}
    />
                            <button
      aria-label={"Edit " + week[i]}
      aria-expanded={active}
      disabled={h.is_closed}
      onClick={() => {
        setExpanded(active ? null : i);
        setBeforeCopy(null);
      }}
    >
                              <b>{week[i]}</b>
                              <span>
                                {hoursText(h)}
                                {!h.is_closed && h.lunch && <small>
                                    Break{" "}
                                    {rangeLabel(
      hhmmToMin(h.start),
      hhmmToMin(h.end)
    )}
                                  </small>}
                              </span>
                              {!h.is_closed && (active ? <ChevronDown6 size={16} /> : <ChevronRight9 size={16} />)}
                            </button>
                          </div>
                          {active && <DayEditor
      h={h}
      adjust={(values) => editDay(i, values)}
      copy={() => {
        setBeforeCopy(d.days);
        patch({
          days: d.days.map(
            (x) => x.day_of_week > 0 && x.day_of_week < 6 ? { ...h, day_of_week: x.day_of_week } : x
          )
        });
        setExpanded(null);
        scroller.current?.scrollTo(0, 0);
      }}
    />}
                        </div>;
  })}
                  </div>
                </>}
              {step === 5 && <>
                  {!d.editing && <>
                      {d.away.map((a, i) => <div className="ob-card ob-away" key={i}>
                          <button
    className="grow"
    onClick={() => patch({ editing: a, editingIndex: i })}
  >
                            {awayLabel(a)} <Pencil2 size={15} />
                          </button>
                          <button
    className="plain"
    aria-label={"Remove " + awayLabel(a)}
    onClick={() => patch({ away: d.away.filter((_, j) => i !== j) })}
  >
                            <Trash24 size={17} />
                          </button>
                        </div>)}
                      <button
    className="ob-add"
    onClick={() => patch({
      editing: defaultAway(today),
      editingIndex: -1
    })}
  >
                        <Plus5 size={19} />
                        Add time off
                      </button>
                      <HolidayPicker
    profile={d.profile}
    today={today}
    change={patchProfile}
  />
                    </>}
                  {d.editing && <AwayEditor
    item={d.editing}
    today={today}
    change={(v) => patch({ editing: { ...d.editing, ...v } })}
    cancel={() => patch({ editing: null, editingIndex: -1 })}
    save={saveAway}
  />}
                </>}
              {step === 6 && <>
                  <div className="ob-card ob-days">
                    {Object.keys(alerts2).map((k) => <div key={k} className="line">
                        <b>{alerts2[k]}</b>
                        <Switch2
    name={alerts2[k]}
    on={d.settings[k]}
    change={(v) => patch({ settings: { ...d.settings, [k]: v } })}
  />
                      </div>)}
                    {d.settings.balance && <label className="ob-threshold">
                        Alert when credits fall to
                        <input
    type="number"
    min={0}
    max={99}
    inputMode="numeric"
    value={d.threshold}
    onChange={(e) => patch({ threshold: e.target.value })}
  />
                      </label>}
                  </div>
                  <div className="ob-zone">
                    <Bell2 size={20} />
                    <div>
                      <b>Notifications</b>
                      <small>
                        Tap the bell to see your alerts. You can change these preferences in Settings.
                      </small>
                    </div>
                  </div>
                </>}
              {topics.includes(step) && <Topic
    step={step}
    profile={d.profile}
    answers={d.answers}
    change={(answers) => patch({ answers })}
  />}
              {step === reviewStep && desk && d.begins && <div className="ob-card">
                  <b>First booking date · {formatDay(d.begins)}</b>
                  <p>
                    Once saved, the app opens to Consults. No email is sent.
                  </p>
                </div>}
              {step === reviewStep && <>
                  {validReview ? <Review
    schedule={previewSchedule(state, d, today)}
    now={now}
  /> : <p className="warning">
                      {reviewProblem(state, d, now)?.message}
                    </p>}
                  {[
    ["Calendar", steps.slice(0, firstTopic)],
    ["Firm profile", allTopics]
  ].map(([title2, group]) => <div key={title2} className="ob-stack review-group">
                      <h2>{title2}</h2>
                      <div className="ob-card ob-days">
                        {group.map((i) => supplied.includes(i) ? <div className="ob-summary" key={i}><span className="grow"><b>{stages_default[i]}</b><small>Already on file</small></span><Check7 size={16} /></div> : <button
    key={i}
    className="ob-summary"
    aria-label={"Edit " + stages_default[i]}
    onClick={() => go(i, true)}
  >
                            <span className="grow">
                              <b>{stages_default[i]}</b>
                              <small>{summary[i]}</small>
                            </span>
                            <Pencil2 size={16} />
                          </button>)}
                      </div>
                    </div>)}
                </>}
            </div>
          </section>
        </div>
        {!d.editing && <div className="ob-foot">
            {profileError && <div role="alert" className="answer-warning">
                {error}
              </div>}
            <button
    className="primary action"
    disabled={saving || !!issue}
    onClick={finish2}
  >
              {actionLabel}
              {step === reviewStep ? <Check7 size={18} /> : <ArrowRight size={18} />}
            </button>
            <small>
              {issue ? "Changes haven’t saved" : desk ? dirty ? "Save a draft before leaving" : desk.testFirm ? "Test only · No invitations will be sent" : desk.exitPartner ? "No invitations will be sent" : "No changes pending" : step === reviewStep ? "Test firm only · No live bookings" : <>
                  <CheckCircle25 size={13} />
                  {state.version > 0 ? step === 5 && !d.away.length && !Object.keys(d.profile.choices).length ? "Selected holidays will stay closed" : "Progress saved on this device" : "Progress saves on this device"}
                </>}
            </small>
          </div>}
      </main>
    </LiveSetup.Provider>;
}
function weeklySummary(days2) {
  const groups = [];
  for (const [i, h] of days2.entries()) {
    if (h.is_closed) continue;
    const hours2 = hoursText(h) + (h.lunch ? " · Break " + rangeLabel(hhmmToMin(h.start), hhmmToMin(h.end)) : "");
    const prev = groups.at(-1);
    if (prev && prev.hours === hours2 && prev.last === i - 1) prev.last = i;
    else groups.push({ first: i, last: i, hours: hours2 });
  }
  const label2 = (i) => week[days2[i].day_of_week].slice(0, 3);
  return groups.map(
    ({ first, last, hours: hours2 }) => label2(first) + (last === first ? "" : "–" + label2(last)) + " · " + hours2
  ).join("\n");
}
function validDuration(d) {
  return /^\d+$/.test(d.duration) && /^\d+$/.test(d.gap) && Number(d.duration) >= 5 && Number(d.duration) <= 240 && Number(d.gap) <= 180;
}
var headings, help, symbols;
var init_Onboarding = __esm({
  "mobile/src/Onboarding.tsx"() {
    "use strict";
    init_TypingTools();
    init_useKeyboardLayout();
    init_FirmIntro();
    init_firmQuestions();
    init_practice();
    init_deskContext();
    init_Locations();
    init_regions();
    init_firm_schedule();
    init_model();
    init_setupModel();
    init_practice();
    headings = [
      "Your firm details",
      "How long is a consultation?",
      "How long between clients?",
      "How do you meet clients?",
      "When are you open?",
      "Any time off?",
      "Choose your alerts",
      ...firmTopics.map((t) => t[0]),
      "Review your setup"
    ];
    help = [
      "Check your details, then set up your calendar and firm profile.",
      "Choose the time to set aside for each first appointment.",
      "This buffer applies only between consultations. It won’t add time to breaks or blocked dates.",
      "",
      "Tap a day to set hours and lunch, then copy it to the other weekdays.",
      "Add a break, block dates or check public holidays.",
      "You can change these later in Settings.",
      ...firmTopics.map((t) => t[1]),
      "Tap a date to check availability. Use Edit to change your answers before saving."
    ];
    symbols = [
      Building22,
      Clock34,
      Clock34,
      MapPin2,
      CalendarDays2,
      CalendarDays2,
      Bell2,
      UsersRound2,
      Mail2,
      BadgeCheck,
      MessagesSquare,
      ListChecks,
      Wallet3,
      Wallet3,
      Building22,
      MapPin2,
      CalendarCheck2
    ];
  }
});

// mobile/src/setupSave.ts
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => [k, ordered(v)])
  );
}
function sameAnswers(a, b) {
  return !!a && JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}
async function saveAndCheck(previous, draft, complete, write, read, onCalendarChange) {
  const matches = (next) => next.revision === previous.revision + 1 && !!next.completed === complete && sameAnswers(next.draft, draft);
  let message = "";
  try {
    const result = await write();
    if (matches(result)) return result;
  } catch (e) {
    message = e instanceof Error ? e.message : "";
  }
  let current;
  try {
    current = await read();
  } catch {
    throw Error(
      "We couldn’t check your save. Keep this screen open and try again when you’re connected."
    );
  }
  if (matches(current)) return current;
  if (current.completed || current.revision !== previous.revision)
    throw Error(
      "Setup was saved in another session. Reopen firm setup to see the latest answers. We haven’t overwritten them."
    );
  if (current.calendar !== previous.calendar) {
    onCalendarChange(current);
    throw Error(
      "The calendar changed. Your answers are still here. Check the hours and try again."
    );
  }
  if (message === "Setup save conflict" || /calendar changed|refresh before saving/i.test(message))
    throw Error(complete ? "The calendar couldn’t save your setup. Reopen setup and try again." : "Draft wasn’t saved. Your answers are still here. Try Save draft again.");
  if (/check weekly hours|adjust the hours|check the selected|check your|overlap|before saving|choose a|reopen setup/i.test(
    message
  ))
    throw Error(message);
  throw Error(
    complete ? "Setup wasn’t completed. Your answers are still here. Save a draft before leaving." : "Draft wasn’t saved. Your answers are still here. Tap Save draft to try again."
  );
}
var init_setupSave = __esm({
  "mobile/src/setupSave.ts"() {
    "use strict";
  }
});

// mobile/src/calendarDefaults.ts
function prefillCalendar(d, values) {
  const { duration, gap, settings, threshold } = values;
  if (duration && duration >= 5 && duration <= 240)
    d.duration = String(duration);
  if (gap != null && gap >= 0 && gap <= 180) d.gap = String(gap);
  if (settings) d.settings = { ...d.settings, ...settings };
  if (threshold != null && threshold >= 0 && threshold <= 99)
    d.threshold = String(threshold);
  d.days = d.days.map((day) => {
    const row = values.trading?.find((h) => h.day_of_week === day.day_of_week);
    if (!row) return day;
    return {
      ...day,
      is_closed: row.is_closed,
      open_time: row.open_time?.slice(0, 5) || day.open_time,
      close_time: row.close_time?.slice(0, 5) || day.close_time,
      consult_duration_mins: row.consult_duration_mins ?? day.consult_duration_mins
    };
  });
  const offices = (values.offices ?? []).flatMap((row) => {
    const match = row.address?.trim().match(/^(.+),\s*([^,]+?)\s+([A-Z]{2,3})\s+(\d{4})$/);
    const state = row.state?.trim().toUpperCase().match(/^([A-Z]{2,3})(?:\s+(\d{4}))?$/);
    const region = match?.[3] || state?.[1];
    if (!row.is_active || !row.id || !row.address?.trim() || !regions.includes(region))
      return [];
    const office = match ? {
      id: row.id,
      street: match[1].trim(),
      suburb: match[2].trim(),
      region,
      postcode: match[4],
      manual: true
    } : {
      id: row.id,
      street: row.address.trim(),
      savedAddress: state?.[2] ? void 0 : row.address.trim(),
      manual: !!state?.[2],
      suburb: row.city?.trim() ?? "",
      region,
      postcode: state?.[2] ?? ""
    };
    if (officeProblem(office)) return [];
    d.answers.directions[row.id] = {
      parking: row.parking_info ?? "",
      landmark: row.nearby_landmarks ?? ""
    };
    return [office];
  });
  if (offices.length) {
    d.profile.offices = offices;
    if (!offices.some((o) => o.region === d.profile.base))
      d.profile.base = offices[0].region;
  }
}
var init_calendarDefaults = __esm({
  "mobile/src/calendarDefaults.ts"() {
    "use strict";
    init_regions();
  }
});

// inline:mobile/src/styles.css
var styles_default;
var init_styles = __esm({
  "inline:mobile/src/styles.css"() {
    styles_default = '* {\n  box-sizing: border-box;\n  -webkit-tap-highlight-color: transparent;\n}\n:root {\n  --blue: #064aff;\n  --ink: #142135;\n  --muted: #586783;\n  --pale: #eef1ff;\n  --line: #e2e7ef;\n  --wash: #f5f7fb;\n  --bottom: env(safe-area-inset-bottom, 0px);\n  --top: env(safe-area-inset-top, 0px);\n  font:\n    16px/1.4 -apple-system,\n    BlinkMacSystemFont,\n    "Inter",\n    "Segoe UI",\n    Arial,\n    sans-serif;\n  color: var(--ink);\n  background: #e7ebf3;\n  -webkit-text-size-adjust: 100%;\n  font-variant-numeric: tabular-nums;\n}\nhtml,\nbody,\nh1,\nh2,\nh3,\np {\n  margin: 0;\n}\nbutton,\ninput,\ntextarea {\n  font: inherit;\n  color: inherit;\n}\nbutton {\n  appearance: none;\n  border: 0;\n  padding: 0;\n  background: none;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  cursor: pointer;\n  min-height: 44px;\n  touch-action: manipulation;\n  gap: 6px;\n  font-weight: 550;\n  text-align: left;\n}\nbutton:active:not(:disabled) {\n  filter: brightness(0.93);\n  opacity: 0.84;\n}\nbutton:disabled {\n  cursor: default;\n}\n.action:disabled {\n  opacity: 0.45;\n}\nbutton:focus-visible,\ninput:focus-visible,\ntextarea:focus-visible {\n  outline: 3px solid #576aff;\n  outline-offset: 2px;\n}\nsvg {\n  flex: none;\n  stroke-width: 1.9;\n}\nb {\n  display: block;\n  font-weight: 620;\n  letter-spacing: -0.025em;\n}\nh1,\nh2,\nh3 {\n  font-weight: 680;\n  letter-spacing: -0.04em;\n  line-height: 1.15;\n}\nh1 {\n  font-size: 1.85rem;\n  margin-bottom: 14px;\n}\nh2 {\n  font-size: 1.3rem;\n}\nh3 {\n  font-size: 1.05rem;\n}\nsmall,\n.muted,\n.soft,\n.copy {\n  color: var(--muted);\n}\nsmall {\n  display: block;\n  font-size: 0.83rem;\n  font-weight: 450;\n  line-height: 1.45;\n  margin-top: 2px;\n  letter-spacing: 0;\n}\n.soft,\n.copy {\n  font-size: 0.95rem;\n  line-height: 1.55;\n}\n.copy {\n  white-space: pre-line;\n  overflow-wrap: anywhere;\n  color: #34405c;\n}\n.app {\n  width: min(100%, 520px);\n  min-height: 100dvh;\n  margin: auto;\n  background: var(--wash);\n  position: relative;\n  isolation: isolate;\n  box-shadow: 0 0 70px #1019350d;\n}\nheader {\n  padding: calc(var(--top) + 12px) 12px 10px 20px;\n  display: flex;\n  align-items: center;\n  background: white;\n  gap: 0;\n}\nheader img {\n  display: block;\n  flex: none;\n  margin-right: 10px;\n}\nheader b {\n  font-size: 1rem;\n}\nheader small {\n  font-size: 0.79rem;\n  line-height: 1.15;\n}\nheader .grow {\n  min-width: 0;\n}\n.grow {\n  flex: 1;\n  min-width: 0;\n}\n.plain,\n.disc {\n  color: #273454;\n  width: 44px;\n  flex: none;\n}\n.plain svg {\n  width: 22px;\n}\n.bell {\n  position: relative;\n}\n.bell i {\n  position: absolute;\n  width: 11px;\n  height: 11px;\n  right: 9px;\n  top: 8px;\n  background: var(--blue);\n  border: 2px solid white;\n  border-radius: 50%;\n}\nmain {\n  padding-bottom: calc(92px + var(--bottom));\n}\n.calendar {\n  background: #fff;\n  padding: 0 13px 0;\n  border-bottom: 1px solid var(--line);\n  border-radius: 0 0 24px 24px;\n  box-shadow: 0 4px 12px #11235504;\n}\n.monthbar,\n.split,\n.line,\n.pair,\n.daystrip {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n}\n.monthbar {\n  padding: 0 0 4px 7px;\n  margin-right: -5px;\n}\n.month {\n  font-weight: 700;\n  letter-spacing: -0.045em;\n  font-size: clamp(1.3rem, 6.2vw, 1.7rem);\n  gap: 6px;\n}\n.month span {\n  font-weight: 440;\n  color: var(--muted);\n}\n.month svg {\n  color: var(--muted);\n}\n.today,\n.text {\n  color: var(--blue);\n  font-weight: 630;\n  font-size: 0.925rem;\n}\n.today {\n  padding: 0 8px;\n  min-width: 52px;\n}\n.monthbar > .plain {\n  width: 42px;\n}\n.dates {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr));\n  text-align: center;\n  touch-action: pan-y;\n}\n.weekday {\n  padding: 0 0 5px;\n  font-weight: 540;\n  color: #68758f;\n  font-size: 0.81rem;\n}\n.date {\n  height: clamp(44px, 5.35dvh, 49px);\n  font-size: 1.02rem;\n  position: relative;\n  font-weight: 490;\n}\n.date > span {\n  display: grid;\n  width: 42px;\n  height: 42px;\n  flex: none;\n  place-items: center;\n  border-radius: 50%;\n  position: relative;\n  padding-bottom: 4px;\n}\n.date.now {\n  color: var(--blue);\n  font-weight: 720;\n}\n.date.now:not(.selected) > span {\n  box-shadow: inset 0 0 0 1.5px #9aa7fa;\n}\n.date.closed {\n  color: #8993a8;\n}\n.date.other {\n  color: #a3acc0;\n}\n.date.selected > span {\n  background: var(--blue);\n  color: white;\n  font-weight: 670;\n  box-shadow: 0 3px 7px #273eee24;\n}\n\n.date.closed,\n.date.past {\n  color: #737f94;\n}\n.date.past.now,\n.date.closed.now {\n  color: var(--blue);\n}\n.date.other {\n  color: #96a1b7;\n}\n.date .mark {\n  position: absolute;\n  bottom: 4px;\n}\n.mark {\n  display: inline-block;\n  height: 6px;\n  width: 6px;\n  border-radius: 50%;\n  flex: none;\n}\n.mark.Open {\n  background: #138576;\n}\n.mark.Partial {\n  background: linear-gradient(90deg, #304eee 50%, transparent 50%);\n  border: 1px solid #304eee;\n  width: 8px;\n  height: 8px;\n}\n.mark.Full {\n  background: #c16326;\n  width: 10px;\n  border-radius: 2px;\n}\n.mark.Closed {\n  height: 2px;\n  width: 9px;\n  border-radius: 1px;\n  background: #8793a8;\n}\n.mark.pastBooked {\n  background: #a2adc0;\n}\n.date.selected .mark:not(.Past) {\n  background: white;\n}\n.date.selected .mark.Partial {\n  background: linear-gradient(90deg, white 50%, transparent 50%);\n  border-color: white;\n}\n.legend,\n.legend span {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n}\n.legend {\n  justify-content: space-between;\n  color: var(--muted);\n  font-size: 0.76rem;\n  line-height: 1;\n  padding-inline: 6px;\n  margin-top: 2px;\n  border-top: 1px solid #eef1f6;\n}\n.legend .text {\n  font-size: 0.82rem;\n  gap: 2px;\n}\n.legend .mark {\n  width: 9px;\n  height: 9px;\n}\n.legend .mark.Closed {\n  height: 2px;\n}\n.legend .mark.Full {\n  height: 6px;\n}\n.nextVisit,\n.exception {\n  width: 100%;\n  color: var(--blue);\n  font-size: 0.89rem;\n  margin-bottom: 8px;\n  gap: 8px;\n}\n.nextVisit {\n  background: #e8edff;\n  border-radius: 12px;\n  padding: 9px 12px;\n}\n.exception {\n  justify-content: flex-start;\n}\n.agenda,\n.page {\n  padding: 21px 20px 8px;\n}\n.agenda h2 {\n  font-size: 1.42rem;\n}\n.compact {\n  border-radius: 13px;\n  font-size: 0.92rem;\n  flex: none;\n  padding: 0 14px;\n  letter-spacing: -0.015em;\n  font-weight: 620;\n}\n.primary {\n  color: white;\n  background: var(--blue);\n  box-shadow: 0 2px 5px #192db218;\n}\n.primary svg {\n  stroke-width: 2.3;\n}\n.split {\n  gap: 10px;\n}\n.daystrip {\n  padding: 4px 0 7px;\n}\n.daystrip button {\n  font-size: 0.88rem;\n  font-weight: 540;\n  gap: 5px;\n  color: var(--muted);\n}\n.daystrip button + button {\n  color: var(--blue);\n  font-weight: 600;\n}\n.appointment,\n.buffer {\n  display: grid;\n  grid-template-columns: 73px minmax(0, 1fr);\n  width: 100%;\n  align-items: stretch;\n  gap: 7px;\n  margin-bottom: 10px;\n  justify-content: flex-start;\n  text-align: left;\n}\n.appointmentInfo {\n  display: flex;\n  gap: 10px;\n  align-items: center;\n  border-radius: 14px;\n  position: relative;\n  background: white;\n  border: 1px solid var(--line);\n  box-shadow: 0 3px 8px #172c5104;\n  padding: 15px 12px 15px 19px;\n  min-height: 74px;\n}\n.appointmentInfo:before {\n  content: "";\n  display: block;\n  height: calc(100% - 26px);\n  background: var(--blue);\n  width: 4px;\n  position: absolute;\n  left: 0;\n  border-radius: 0 3px 3px 0;\n}\n.video:before {\n  background: #0a9487;\n}\n.appointmentInfo b {\n  font-size: 1.02rem;\n  overflow-wrap: anywhere;\n}\n.appointmentInfo small,\n.buffer span + span,\n.reset,\n.toast,\n.privacy {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n.appointmentInfo > svg,\n.menurow > svg {\n  color: #7e8ca5;\n}\n.timecol {\n  padding-top: 13px;\n  line-height: 1.35;\n}\n.timecol b,\n.timecol small {\n  font-size: 0.88rem;\n}\n.timecol b {\n  font-weight: 600;\n  white-space: nowrap;\n}\n.timecol small {\n  font-size: 0.8rem;\n}\nem {\n  display: inline-block;\n  font-style: normal;\n  font-size: 0.8rem;\n  padding-top: 4px;\n  color: #137568;\n}\n.orange {\n  color: #a25411;\n}\n.buffer {\n  margin-top: -3px;\n  color: var(--muted);\n  font-size: 0.8rem;\n  align-items: center;\n  font-weight: 480;\n}\n.buffer span + span {\n  padding-left: 14px;\n}\n.blocked .appointmentInfo {\n  min-height: 57px;\n  background: repeating-linear-gradient(\n    125deg,\n    #e9edf5 0px,\n    #e9edf5 3px,\n    #edf0f6 3px,\n    #edf0f6 8px\n  );\n  color: #57647e;\n  padding: 11px 14px;\n}\n.blocked .appointmentInfo:before {\n  display: none;\n}\n.blocked .timecol {\n  padding-top: 8px;\n}\n.empty {\n  padding: 30px 8px;\n  text-align: center;\n  color: var(--muted);\n  font-size: 0.95rem;\n}\n.empty b {\n  color: var(--ink);\n  margin: 7px 0 4px;\n  font-size: 1.03rem;\n}\n.empty svg {\n  color: var(--blue);\n  width: 28px;\n  height: 28px;\n}\nnav {\n  position: fixed;\n  bottom: 0;\n  left: 50%;\n  transform: translateX(-50%);\n  width: min(100%, 520px);\n  background: #fff;\n  display: flex;\n  z-index: 3;\n  box-shadow:\n    0 -1px 0 var(--line),\n    0 -3px 20px #17263b04;\n  padding: 7px 4px calc(7px + var(--bottom));\n}\nnav button {\n  flex: 1;\n  flex-direction: column;\n  gap: 4px;\n  min-height: 50px;\n  font-size: 0.77rem;\n  letter-spacing: -0.01em;\n  font-weight: 500;\n  color: var(--muted);\n}\nnav button[aria-current] {\n  color: var(--blue);\n  font-weight: 660;\n}\n.page h2 {\n  margin: 12px 0;\n}\n.page .split {\n  margin-bottom: 2px;\n}\n.group {\n  border: 1px solid var(--line);\n  border-radius: 18px;\n  background: #fff;\n  padding: 0 15px;\n  margin: 4px 0 21px;\n}\n.group > .soft {\n  padding: 16px 0;\n}\n.line,\n.menurow {\n  width: 100%;\n  min-height: 48px;\n  gap: 12px;\n}\n.menurow {\n  padding: 14px 0;\n  min-height: 64px;\n}\n.line b {\n  font-size: 0.95rem;\n}\n.line > span {\n  font-size: 0.93rem;\n}\n.menurow + .menurow,\n.line + .line {\n  border-top: 1px solid var(--line);\n}\n.iconbox {\n  display: grid;\n  place-items: center;\n  background: var(--pale);\n  color: var(--blue);\n  border-radius: 11px;\n  height: 36px;\n  width: 36px;\n  flex: none;\n}\n.privacy {\n  align-items: flex-start;\n  gap: 11px;\n  line-height: 1.55;\n  font-size: 0.95rem;\n}\n.privacy svg {\n  margin-top: 2px;\n  color: var(--blue);\n}\n.privacy p {\n  color: var(--muted);\n  margin-top: 4px;\n}\n.reset {\n  margin: 18px auto;\n  color: #b0353e;\n  font-size: 0.94rem;\n}\nlabel {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  font-size: 0.9rem;\n  color: #465574;\n  font-weight: 540;\n  min-width: 0;\n}\ninput,\ntextarea {\n  display: block;\n  box-sizing: border-box;\n  font-family: inherit;\n  appearance: none;\n  min-width: 0;\n  max-width: 100%;\n  width: 100%;\n  padding: 11px 13px;\n  font-size: 1rem;\n  color: var(--ink);\n  border: 1px solid #d5dcea;\n  min-height: 48px;\n  background: #f9faff;\n  border-radius: 12px;\n  text-align: left;\n}\ninput::-webkit-date-and-time-value {\n  text-align: left;\n  min-height: 1.3em;\n}\ninput::-webkit-calendar-picker-indicator {\n  opacity: 0.65;\n}\n.pair {\n  gap: 12px;\n}\n.pair label {\n  flex: 1;\n}\n.search {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  background: white;\n  border-radius: 14px;\n  flex-direction: row;\n  padding: 0 13px;\n  border: 1px solid var(--line);\n  margin: 16px 0;\n}\n.search input {\n  padding: 0;\n  border: none;\n  background: none;\n  outline: none;\n}\n.seg {\n  display: flex;\n  background: #ebeff7;\n  border-radius: 13px;\n  padding: 4px;\n  gap: 2px;\n}\n.page .seg {\n  margin-bottom: 20px;\n  background: #e5eaf3;\n}\n.seg button {\n  flex: 1;\n  font-size: 0.89rem;\n  color: var(--muted);\n  text-align: center;\n  min-height: 40px;\n}\n.seg [aria-pressed="true"] {\n  background: white;\n  color: var(--ink);\n  border-radius: 10px;\n  box-shadow: 0 1px 4px #2a395b18;\n}\ndialog {\n  border: 0;\n  background: none;\n  width: min(100%, 520px);\n  max-width: 100%;\n  max-height: 100dvh;\n  overflow: visible;\n  margin: auto auto 0;\n  padding: 0;\n  color: inherit;\n}\ndialog::backdrop {\n  background: rgba(15, 26, 49, 0.4);\n  backdrop-filter: blur(3px);\n}\n.dialogInner {\n  background: white;\n  border-radius: 26px 26px 0 0;\n  max-height: calc(98dvh - var(--top));\n  overflow: auto;\n  overscroll-behavior: contain;\n  scroll-padding: 80px 0 18px;\n  animation: up 0.18s ease-out;\n}\n@keyframes up {\n  from {\n    transform: translateY(12px);\n    opacity: 0.6;\n  }\n  to {\n    transform: translateY(0);\n    opacity: 1;\n  }\n}\n.dialogTop {\n  padding: 16px 18px 12px 22px;\n  display: flex;\n  gap: 8px;\n  align-items: center;\n  justify-content: space-between;\n  position: sticky;\n  top: 0;\n  z-index: 2;\n  background: #fff;\n  border-bottom: 1px solid var(--line);\n}\n.dialogTop h2 {\n  font-size: 1.32rem;\n}\n.disc {\n  background: var(--wash);\n  border-radius: 50%;\n  width: 40px;\n  min-height: 40px;\n}\n.inside {\n  padding: 20px 22px calc(24px + var(--bottom));\n  display: flex;\n  flex-direction: column;\n  gap: 15px;\n  min-width: 0;\n}\n.inside h1 {\n  margin: 0 0 -9px;\n  font-size: 1.65rem;\n}\n.inside h3 {\n  margin-top: 3px;\n}\n.inside .text {\n  align-self: start;\n}\n.action {\n  border-radius: 14px;\n  min-height: 50px;\n  width: 100%;\n  font-size: 1.01rem;\n  font-weight: 630;\n  letter-spacing: -0.01em;\n  margin-top: 4px;\n}\n.secondary {\n  color: var(--blue);\n  background: var(--pale);\n}\n.danger {\n  color: #ae2935;\n  background: #fff0f0;\n}\n.switch {\n  width: 54px;\n  min-height: 44px;\n  position: relative;\n  flex: none;\n}\n.switch:before {\n  content: "";\n  position: absolute;\n  width: 51px;\n  height: 31px;\n  border-radius: 20px;\n  background: #c2cada;\n  transition: background 0.15s;\n}\n.switch span {\n  height: 27px;\n  width: 27px;\n  display: block;\n  position: absolute;\n  background: white;\n  border-radius: 20px;\n  box-shadow: 0 1px 5px #17244033;\n  transform: translateX(-10px);\n  transition: transform 0.15s;\n}\n.switch[aria-checked="true"]:before {\n  background: var(--blue);\n}\n.switch[aria-checked="true"] span {\n  transform: translateX(10px);\n}\n.weekly {\n  border-bottom: 1px solid var(--line);\n  padding-bottom: 12px;\n}\n.weekly .pair {\n  margin-top: 4px;\n}\n.notice,\n.warning {\n  background: var(--wash);\n  padding: 14px;\n  border-radius: 13px;\n  font-size: 0.94rem;\n}\n.notice p,\n.event p {\n  margin-top: 3px;\n  color: var(--muted);\n}\n.warning {\n  background: #fff0eb;\n  color: #973c1c;\n  line-height: 1.5;\n}\n.slots {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  gap: 9px;\n}\n.slots button,\n.slots span {\n  font-size: 0.94rem;\n  padding: 10px 0;\n  background: var(--pale);\n  color: var(--blue);\n  text-align: center;\n  border-radius: 11px;\n}\n.slots [aria-pressed="true"] {\n  background: var(--blue);\n  color: #fff;\n}\n.event {\n  border-top: 1px solid var(--line);\n  padding-top: 14px;\n}\n.event p {\n  font-size: 0.95rem;\n  color: var(--blue);\n}\n.toast {\n  margin: auto;\n  position: fixed;\n  top: calc(5px + var(--top));\n  left: max(6px, calc(50% - 226px));\n  margin: 0;\n  background: #172440;\n  color: white;\n  border-radius: 14px;\n  padding: 2px 6px 2px 13px;\n  font-size: 0.89rem;\n  width: max-content;\n  max-width: min(calc(100% - 104px), 356px);\n  box-shadow: 0 4px 14px #131b3520;\n  z-index: 5;\n  pointer-events: none;\n}\n.toast button {\n  min-width: 44px;\n  color: white;\n  pointer-events: auto;\n  padding: 0 6px;\n}\n.toast button:first-of-type {\n  color: #bbd6ff;\n}\n@media (min-width: 640px) {\n  .app {\n    max-width: 470px;\n  }\n  nav,\n  dialog {\n    max-width: 470px;\n  }\n  dialog {\n    margin: auto;\n  }\n  .dialogInner {\n    border-radius: 24px;\n    max-height: 90dvh;\n  }\n}\n@media (max-width: 370px) {\n  .agenda,\n  .page {\n    padding: 16px 13px 10px;\n  }\n  .calendar {\n    padding-inline: 7px;\n  }\n  .monthbar {\n    padding-left: 4px;\n  }\n  .monthbar > .plain {\n    width: 34px;\n  }\n  .month {\n    gap: 4px;\n    font-size: 1.21rem;\n  }\n  .month svg {\n    display: none;\n  }\n  .compact {\n    font-size: 0.85rem;\n    padding: 0 10px;\n  }\n  .date > span {\n    width: 39px;\n    height: 39px;\n  }\n  .agenda small {\n    font-size: 0.76rem;\n  }\n  header {\n    padding-inline: 12px 6px;\n  }\n  header img {\n    width: 32px;\n    height: 32px;\n  }\n  header b {\n    font-size: 0.9rem;\n  }\n  .appointment,\n  .buffer {\n    grid-template-columns: 65px minmax(0, 1fr);\n  }\n  .timecol b,\n  .daystrip button {\n    font-size: 0.81rem;\n  }\n  .appointmentInfo {\n    padding-inline: 14px 8px;\n  }\n  .inside {\n    padding-inline: 16px;\n  }\n  .pair {\n    gap: 8px;\n  }\n  input {\n    padding-inline: 9px;\n  }\n  .seg button {\n    font-size: 0.81rem;\n  }\n}\n@media (prefers-reduced-motion: reduce) {\n  *,\n  *:before {\n    transition: none !important;\n    animation: none !important;\n  }\n}\n.sticky {\n  position: sticky;\n  bottom: 0;\n  background: white;\n  border-top: 1px solid var(--line);\n  padding: 11px 0 calc(16px + var(--bottom));\n  z-index: 1;\n  margin-top: 2px;\n}\n.sticky .soft {\n  margin-bottom: 9px;\n}\n@media (max-height: 505px) {\n  .sticky {\n    position: static;\n    padding-bottom: 0;\n  }\n  .dialogTop {\n    padding-block: 8px;\n  }\n  .dialogInner {\n    max-height: 100dvh;\n  }\n}\n\n.inside:has(.sticky) {\n  padding-bottom: 0;\n}\n.inside .sticky {\n  padding: 10px 0 calc(12px + var(--bottom));\n}\n.contactButtons,\n.gaps > div {\n  display: flex;\n  gap: 8px;\n  flex-wrap: wrap;\n  margin-top: 9px;\n}\n.contactButtons button,\n.gaps button {\n  font-size: 0.89rem;\n  color: var(--blue);\n  background: var(--pale);\n  border-radius: 11px;\n  padding: 6px 11px;\n  flex: 1;\n  white-space: nowrap;\n}\n.contact .soft {\n  margin-top: 8px;\n}\n.gaps button {\n  background: white;\n  box-shadow: inset 0 0 0 1px #dde4f1;\n}\n.gaps button[aria-pressed="true"] {\n  background: var(--blue);\n  color: white;\n}\n.gaps p {\n  font-size: 0.84rem;\n}\n@media (max-height: 755px) {\n  header {\n    padding-block: calc(var(--top) + 4px) 3px;\n  }\n  .agenda {\n    padding-top: 12px;\n  }\n  .daystrip {\n    padding-block: 0 2px;\n  }\n  .appointmentInfo {\n    min-height: 62px;\n    padding-block: 9px;\n  }\n  .calendar {\n    border-radius: 0 0 18px 18px;\n  }\n  .date {\n    height: 39px;\n    min-height: 39px;\n  }\n  .date > span {\n    width: 37px;\n    height: 37px;\n  }\n  .date .mark {\n    bottom: 3px;\n  }\n  .date {\n    font-size: 0.96rem;\n  }\n  .weekday {\n    padding-bottom: 1px;\n  }\n  .legend {\n    margin-top: 3px;\n  }\n  .timecol {\n    padding-top: 8px;\n  }\n}\n@media (max-width: 370px) {\n  .legend {\n    font-size: 0.69rem;\n    gap: 3px;\n    padding-inline: 4px;\n  }\n  .legend span {\n    gap: 3px;\n  }\n  .legend button {\n    font-size: 0.77rem;\n  }\n  .contactButtons button {\n    font-size: 0.83rem;\n  }\n  .daystrip button {\n    gap: 3px;\n  }\n  .daystrip {\n    flex-wrap: wrap;\n  }\n  .month {\n    font-size: 1.13rem;\n  }\n  .agenda h2 {\n    font-size: 1.23rem;\n  }\n}\n\n.toast {\n  font-size: 0.84rem;\n  gap: 3px;\n  line-height: 1.18;\n}\n.toast button {\n  padding-inline: 4px;\n}\n.toast span {\n  overflow-wrap: anywhere;\n}\n@media (max-width: 370px) {\n  .toast > svg {\n    display: none;\n  }\n  .toast {\n    padding-left: 9px;\n  }\n}\n.dialogTop:has(.plain) {\n  padding-left: 9px;\n  gap: 2px;\n}\n.dialogTop .plain {\n  width: 38px;\n}\n@media (max-height: 505px) {\n  .inside:has(.sticky) {\n    padding-bottom: 12px;\n  }\n}\n\n.dateShort {\n  display: none;\n}\n@media (max-width: 375px) {\n  .dateShort {\n    display: inline;\n  }\n  .dateLong {\n    display: none;\n  }\n  .agenda small {\n    font-size: 0.75rem;\n  }\n}\n@media (max-height: 607px) {\n  header {\n    padding-block: calc(var(--top) + 1px) 1px;\n  }\n  .monthbar {\n    padding-block: 0;\n  }\n  .date {\n    height: 35px;\n    min-height: 35px;\n    font-size: 0.91rem;\n  }\n  .date > span {\n    width: 34px;\n    height: 34px;\n  }\n  .date .mark {\n    bottom: 2px;\n  }\n  .calendar .legend {\n    margin-top: 2px;\n  }\n  .calendar .legend .text {\n    min-height: 38px;\n  }\n  .agenda {\n    padding-top: 8px;\n  }\n  .agenda .split {\n    gap: 4px;\n  }\n  .appointmentInfo {\n    padding-block: 6px;\n    min-height: 56px;\n  }\n  .timecol {\n    padding-top: 6px;\n  }\n  .daystrip {\n    padding-block: 0;\n  }\n}\n\n.original {\n  font-size: 0.94rem;\n}\n@media (max-width: 370px) {\n  .original {\n    font-size: 0.87rem;\n  }\n}\n\nheader .firm-head {\n  display: flex;\n  align-items: flex-start;\n  flex-direction: column;\n  gap: 3px;\n  overflow: hidden;\n}\n.firm-head b {\n  white-space: nowrap;\n  max-width: 100%;\n  text-overflow: ellipsis;\n  overflow: hidden;\n}\n.firm-head small {\n  color: #54647f;\n  font-weight: 500;\n  white-space: normal;\n  text-wrap: balance;\n}\n.firm-head strong {\n  color: #0845cf;\n  font-weight: 660;\n  white-space: nowrap;\n}\n.firm-head strong.low {\n  color: #a34004;\n}\nheader .plain[aria-pressed="true"] {\n  color: var(--blue);\n  background: var(--pale);\n  border-radius: 14px;\n}\n.due-actions {\n  padding: 14px 14px 2px;\n  background: var(--wash);\n  border: 1px solid var(--line);\n  border-radius: 16px;\n}\n.due-actions .pair {\n  margin-top: 9px;\n}\n.due-actions .action {\n  font-size: 1rem;\n  min-height: 48px;\n  margin-top: 0;\n}\n.due-actions .text {\n  font-size: 0.9rem;\n  width: 100%;\n}\n.outcome-choice button {\n  min-height: 48px;\n  font-size: 0.95rem;\n}\n.dialogInner .copy {\n  font-size: 1rem;\n  line-height: 1.55;\n}\n@media (max-width: 357px) {\n  header img {\n    margin-right: 6px;\n  }\n  header .firm-head small {\n    font-size: 0.75rem;\n  }\n  .firm-head b {\n    font-size: 0.86rem;\n  }\n}\n.toast {\n  top: auto;\n  bottom: calc(74px + var(--bottom));\n  max-width: min(calc(100% - 24px), 430px);\n  left: 50%;\n  transform: translateX(-50%);\n  pointer-events: auto;\n}\n.app:has(> .toast) main {\n  padding-bottom: calc(150px + var(--bottom));\n}\nhtml:has(.toast) {\n  scroll-padding-bottom: calc(142px + var(--bottom));\n}\n\n.move-summary b {\n  font-size: 1.14rem;\n}\n.move-times {\n  border-radius: 15px;\n  border: 1px solid var(--line);\n  overflow: hidden;\n}\n.move-times > div {\n  padding: 13px 15px;\n}\n.move-times > div + div {\n  background: #f0f5ff;\n  color: #133271;\n}\n.move-times .line {\n  justify-content: space-between;\n}\n.move-times .line button {\n  padding-inline: 10px;\n  margin: -10px -10px -10px 0;\n}\n.move-times b {\n  font-size: 1.01rem;\n  margin-top: 2px;\n  letter-spacing: -0.02em;\n}\n.move-summary small,\n.move-times small,\n.move-choice small {\n  display: block;\n  font-size: 0.9rem;\n  line-height: 1.4;\n  color: #4a607e;\n  font-weight: 450;\n}\n.move-choice h3 {\n  font-size: 1.04rem;\n  margin-bottom: 11px;\n}\n.move-choice button {\n  justify-content: flex-start;\n  gap: 12px;\n  width: 100%;\n  padding: 11px 12px;\n  border-radius: 14px;\n  border: 1px solid #d8e0ee;\n  margin-top: 8px;\n}\n.move-choice i {\n  display: grid;\n  place-items: center;\n  flex: none;\n  width: 22px;\n  height: 22px;\n  border: 1.5px solid #a1afc4;\n  border-radius: 50%;\n  color: #fff;\n}\n.move-choice [aria-pressed="true"] {\n  border-color: var(--blue);\n  background: #f6f9ff;\n  box-shadow: 0 0 0 1px var(--blue);\n}\n.move-choice [aria-pressed="true"] i {\n  background: var(--blue);\n  border-color: var(--blue);\n}\n@media (max-height: 655px) {\n  .inside:has(.move-times) {\n    padding-top: 10px;\n    gap: 10px;\n  }\n  .move-times > div {\n    padding-block: 9px;\n  }\n  .move-choice button {\n    padding-block: 8px;\n  }\n}\n\n.move-times .line button {\n  align-self: center;\n}\n@media (max-height: 660px) {\n  .dialogInner:has(.move-times) .dialogTop {\n    padding-block: 6px;\n  }\n  .inside:has(.move-times) .sticky {\n    position: static;\n  }\n  .move-choice small {\n    font-size: 0.86rem;\n  }\n  .move-times .line {\n    min-height: 23px;\n  }\n}\ndialog.typing > .dialogInner > .inside > .sheet-save {\n  display: none;\n}\ndialog.typing:not(.editor) .dialogTop .typing-tools .typing-action {\n  padding-inline: 12px;\n  margin-left: 0;\n}\n';
  }
});

// inline:mobile/src/setup.css
var setup_default;
var init_setup = __esm({
  "inline:mobile/src/setup.css"() {
    setup_default = '/* The footer sits outside the scrolling surface. Moving the iPhone toolbar\n   or bouncing the form cannot detach the action from the layout. */\nmain.app.ob {\n  display: flex;\n  flex-direction: column;\n  height: 100vh;\n  height: 100dvh;\n  min-height: 0;\n  padding-bottom: 0;\n  overflow: hidden;\n  background: linear-gradient(180deg, #fff 0, #f4f7fc 310px);\n}\n.ob-scroll {\n  flex: 1;\n  min-height: 0;\n  overflow-y: auto;\n  overscroll-behavior-y: contain;\n  scroll-padding-block: 12px;\n}\n.ob-brand {\n  display: grid;\n  justify-items: center;\n  width: clamp(96px, 28vw, 125px);\n  font-size: 0.63rem;\n  font-weight: 700;\n  letter-spacing: 0.14em;\n  text-transform: uppercase;\n}\n.ob-brand img {\n  display: block;\n  width: 100%;\n  height: auto;\n  aspect-ratio: 768/257;\n}\n\n.ob-top {\n  padding: calc(var(--top) + 12px) 21px 0;\n}\n.ob-top .line {\n  min-height: 44px;\n  position: relative;\n}\n.ob-top .plain {\n  margin-left: -12px;\n}\n.ob-counter {\n  position: absolute;\n  left: 50%;\n  transform: translateX(-50%);\n  font-size: 0.86rem;\n  font-weight: 650;\n  color: #57647d;\n}\n.ob-test,\n.ob-kicker,\n.ob-zone,\n.ob-copy,\n.ob-foot small,\n.ob-away,\n.ob-holiday,\n.ob-day,\n.ob-progress {\n  display: flex;\n  align-items: center;\n}\n.ob-test {\n  font-size: 0.75rem;\n  border-radius: 20px;\n  background: #eff2ff;\n  color: #2439be;\n  gap: 5px;\n  padding: 6px 9px;\n  font-weight: 600;\n}\n.ob-progress {\n  margin: 14px 0 0;\n  gap: 5px;\n}\n.ob-progress i {\n  height: 4px;\n  border-radius: 4px;\n  background: #e5e8f3;\n  flex: 1;\n}\n.ob-progress .filled {\n  background: var(--blue);\n}\n.ob-body {\n  flex: 1;\n  padding: 26px 20px 20px;\n}\n.ob-kicker {\n  gap: 6px;\n  color: var(--blue);\n  font-size: 0.85rem;\n  font-weight: 650;\n  margin-bottom: 8px;\n}\n.ob-body h1 {\n  font-size: clamp(1.62rem, 7.5vw, 2.03rem);\n  margin: 0 0 9px;\n}\n.ob-body > .soft {\n  margin-bottom: 21px;\n  line-height: 1.44;\n}\n.ob-stack {\n  display: flex;\n  flex-direction: column;\n  gap: 15px;\n}\n.ob-card {\n  background: white;\n  border: 1px solid var(--line);\n  box-shadow: 0 3px 8px #0d154003;\n  border-radius: 20px;\n  padding: 17px 16px;\n}\n.ob-card b {\n  font-size: 0.95rem;\n}\n.ob-zone {\n  gap: 11px;\n  color: var(--ink);\n  line-height: 1.35;\n}\n.ob-zone > svg {\n  color: var(--blue);\n}\n.ob-zone small,\n.ob-note {\n  font-size: 0.82rem;\n}\n.ob-note {\n  text-align: center;\n  padding-inline: 5px;\n}\n.ob-foot {\n  background: #fff;\n  box-shadow: 0 -1px #101c3c0b;\n  flex: none;\n  padding: 10px 20px calc(var(--bottom) + 10px);\n}\n.ob-foot small {\n  justify-content: center;\n  gap: 5px;\n  font-size: 0.78rem;\n  margin-top: 8px;\n}\n.ob-foot .action {\n  margin-top: 0;\n}\n.ob-foot .action svg {\n  margin-left: 5px;\n}\n.ob-weekdays button {\n  border-radius: 11px;\n  background: var(--wash);\n  flex: 1;\n  color: #394767;\n  font-size: 0.82rem;\n  font-weight: 550;\n  text-align: center;\n  min-height: 45px;\n}\n.ob-weekdays button[aria-pressed="true"] {\n  background: var(--blue);\n  color: white;\n}\n.ob-custom,\n.ob-modes {\n  margin-top: 9px;\n}\n.ob-example {\n  border-radius: 14px;\n  padding: 12px 14px;\n  background: #eef2ff;\n  color: var(--muted);\n  font-size: 0.84rem;\n}\n.ob-example div:not(.ob-gap) {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n}\n.ob-example b {\n  font-size: 0.92rem;\n  color: var(--ink);\n}\n.ob-gap {\n  margin: 6px 0 6px 5px;\n  padding-left: 10px;\n  border-left: 2px dotted #8697db;\n  color: #4154ac;\n}\n.ob-days {\n  padding: 0 15px;\n}\n.ob-days > * + * {\n  border-top: 1px solid var(--line);\n}\n.ob-days > .line,\n.ob-day {\n  min-height: 56px;\n  gap: 10px;\n}\n.ob-day > button:not(.switch) {\n  flex: 1;\n  min-height: 55px;\n  padding: 7px 0;\n}\n.ob-day button:disabled {\n  color: var(--muted);\n}\n.ob-day button > span {\n  margin-left: auto;\n  color: #52617d;\n  font-size: 0.88rem;\n  text-align: right;\n  font-weight: 470;\n}\n.ob-day small {\n  font-size: 0.74rem;\n}\n.ob-dayedit {\n  padding: 3px 0 12px;\n}\n.ob-dayedit > .line {\n  margin: 4px 0;\n}\n.ob-dayedit .text {\n  margin-top: 4px;\n  justify-content: flex-start;\n}\n.ob-copy {\n  border-radius: 12px;\n  padding: 0 14px;\n  background: #e7f8f2;\n  color: #196652;\n  justify-content: space-between;\n  gap: 8px;\n  font-size: 0.87rem;\n}\n.ob-add {\n  color: var(--blue);\n  border: 1px dashed #a6b0f3;\n  min-height: 54px;\n  border-radius: 15px;\n  background: #f0f3ff;\n  font-size: 0.95rem;\n}\n.ob-away {\n  padding: 7px 7px 7px 16px;\n  gap: 9px;\n}\n.ob-away .grow {\n  justify-content: space-between;\n  font-size: 0.9rem;\n}\n.ob-away .plain {\n  color: #9e462e;\n}\n.ob-holidays {\n  width: 100%;\n}\n.ob-holiday {\n  font-size: 0.81rem;\n  justify-content: space-between;\n  gap: 10px;\n  border-top: 1px solid var(--line);\n  padding: 9px 0;\n}\n.ob-holiday span + span {\n  text-align: right;\n  flex: none;\n  color: var(--muted);\n}\n.ob-threshold {\n  padding: 14px 0;\n}\n.ob-summary {\n  width: 100%;\n  padding: 13px 0;\n  justify-content: space-between;\n  overflow-wrap: anywhere;\n}\n.ob-summary svg {\n  color: var(--blue);\n}\n.ob-weekdays {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr));\n  gap: 4px;\n}\n.ob-preview {\n  padding: 3px 12px 12px;\n}\n.ob-preview .plain:disabled {\n  opacity: 0.32;\n}\n.ob-preview .ob-weekdays button {\n  flex-direction: column;\n  gap: 3px;\n  min-height: 65px;\n}\n.ob-preview .ob-weekdays button:disabled {\n  opacity: 0.44;\n}\n.ob-weekdays i {\n  height: 5px;\n  width: 5px;\n  border-radius: 50%;\n}\n.ob-weekdays .yes {\n  background: #008077;\n}\n.ob-weekdays [aria-pressed="true"] small {\n  color: #fff;\n}\n.ob-weekdays [aria-pressed="true"] .yes {\n  background: #fff;\n}\n.ob-previewDay {\n  border-top: 1px solid var(--line);\n  margin-top: 12px;\n  padding: 12px 2px 0;\n}\n.ob-times {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  gap: 5px;\n  margin-top: 10px;\n}\n.ob-times span {\n  font-size: 0.84rem;\n  text-align: center;\n  color: #2c407b;\n  border-radius: 8px;\n  padding: 8px 0;\n  background: var(--wash);\n}\n.ob-previewDay .text {\n  font-size: 0.86rem;\n  margin-bottom: -6px;\n}\n.ob-stack label {\n  scroll-margin: 12px 0;\n}\n.app header b,\n.app header small {\n  overflow: hidden;\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n@media (max-width: 370px), (max-height: 720px) {\n  .ob-top {\n    padding: calc(var(--top) + 6px) 15px 0;\n  }\n  .ob-progress {\n    margin-top: 8px;\n  }\n  .ob-body {\n    padding: 17px 13px;\n  }\n  .ob-body > .soft {\n    font-size: 0.89rem;\n    margin-bottom: 14px;\n  }\n  .ob-days > .line,\n  .ob-day,\n  .ob-day > button:not(.switch) {\n    min-height: 48px;\n  }\n  .ob-stack {\n    gap: 12px;\n  }\n  .ob-card,\n  .ob-foot {\n    padding-inline: 12px;\n  }\n  .ob-day {\n    gap: 6px;\n  }\n  .ob-day button > span {\n    font-size: 0.8rem;\n  }\n  .ob-day small {\n    font-size: 0.7rem;\n  }\n  .ob-modes svg {\n    display: none;\n  }\n\n  .ob-foot {\n    padding-top: 8px;\n  }\n  .ob-foot small {\n    margin-top: 5px;\n  }\n}\n@media (max-height: 490px) {\n  .ob-foot small {\n    display: none;\n  }\n  .ob-foot {\n    padding-block: 6px calc(6px + var(--bottom));\n  }\n}\n\n.ob-success {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  padding: 7px 6px 7px 16px;\n  font-size: 0.9rem;\n  color: #126352;\n  background: #e8f8f2;\n}\n.ob-success .text {\n  font-size: 0.84rem;\n}\n.ob-success .plain {\n  width: 36px;\n}\n.ob-success small {\n  font-size: 0.76rem;\n}\n.ob-success .grow {\n  overflow-wrap: anywhere;\n}\n.menurow .grow,\n.app header .grow {\n  overflow-wrap: anywhere;\n}\n\n.ob-place {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 7px;\n  margin: -9px 0 4px;\n  min-height: 38px;\n}\n.ob-place button {\n  font-size: 0.8rem;\n}\n.ob-modes {\n  margin-bottom: -5px;\n}\n.ob-summary small {\n  white-space: pre-line;\n}\n.ob-day:has(+ .ob-dayedit) {\n  scroll-margin: 10px 0 100px;\n}\n.ob-days > div:has(.ob-dayedit) {\n  scroll-margin: 10px 0 100px;\n}\n.ob-preview .ob-weekdays button[aria-pressed="true"] small {\n  color: #fff;\n}\n@media (max-width: 370px) {\n  .ob-place button {\n    font-size: 0.74rem;\n  }\n  .ob-place label {\n    font-size: 0.82rem;\n  }\n}\n\n.ob-top .line > .ob-test {\n  font-size: 0.76rem;\n}\n.ob-choices,\n.ob-formats {\n  display: grid;\n  gap: 9px;\n}\n.ob-choices {\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n}\n.ob-choices button,\n.ob-formats button {\n  border: 1px solid var(--line);\n  border-radius: 14px;\n  padding: 12px;\n  font-size: 0.96rem;\n  background: #fff;\n  min-height: 58px;\n}\n.ob-choices button:last-child {\n  grid-column: 1/-1;\n  min-height: 46px;\n}\n.ob-choices button[aria-pressed="true"],\n.ob-formats button[aria-pressed="true"] {\n  background: #edf3ff;\n  border-color: var(--blue);\n  box-shadow: inset 0 0 0 1px var(--blue);\n  color: #003bcf;\n  font-weight: 650;\n}\n.ob-formats button {\n  gap: 12px;\n}\n.ob-formats svg {\n  width: 20px;\n  height: 20px;\n}\n.ob-formats + div {\n  padding-top: 4px;\n}\n.ob-choices button {\n  padding: 10px 5px;\n  gap: 5px;\n  text-align: center;\n}\n.ob-choices + label {\n  margin-top: 14px;\n}\n@media (max-width: 370px) {\n  .ob-choices button {\n    font-size: 0.85rem;\n    min-height: 52px;\n  }\n  .ob-choices button svg {\n    width: 15px;\n  }\n}\n.intro-contact {\n  overflow-wrap: anywhere;\n}\n.intro-contact small:first-child {\n  margin-bottom: 5px;\n}\n.intro .ob-summary {\n  gap: 8px;\n}\n\n.intro .ob-summary b {\n  font-size: 0.95rem;\n}\n.intro .ob-summary small {\n  font-size: 0.82rem;\n}\n.intro .line > .plain:last-child {\n  margin: 0 -12px 0 0;\n}\n.intro textarea {\n  resize: vertical;\n  line-height: 1.45;\n}\n.intro .ob-top .line {\n  min-height: 44px;\n}\n\n.ob-top .line > .ob-counter {\n  text-align: center;\n  font-size: 0.84rem;\n  color: #435271;\n  line-height: 1.1;\n}\n.ob-counter small {\n  margin: 2px 0 0;\n  font-size: 0.76rem;\n}\n.chip-list {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n.chip-list button {\n  min-height: 44px;\n  border: 1px solid #d6deea;\n  background: #fafbff;\n  padding: 8px 12px;\n  color: #3b4b69;\n  border-radius: 14px;\n  font-size: 0.86rem;\n  gap: 5px;\n}\n.profile-field {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n.profile-field + .profile-field {\n  border-top: 1px solid var(--line);\n  padding-top: 14px;\n}\n.profile-field label {\n  font-weight: 610;\n  color: var(--ink);\n  font-size: 0.95rem;\n  line-height: 1.4;\n}\n.profile-field textarea {\n  resize: vertical;\n  line-height: 1.4;\n}\n.ob-stack input::placeholder,\n.profile-field textarea::placeholder {\n  color: #64718b;\n  opacity: 1;\n}\n.team-card {\n  scroll-margin-top: 8px;\n}\n.team-card .line {\n  min-height: 32px;\n}\n.team-card .text,\n.ob-stack .text:disabled {\n  font-size: 0.84rem;\n}\n.ob-stack .text:disabled {\n  color: var(--muted);\n}\n.fee .profile-field {\n  display: grid;\n  gap: 7px;\n  grid-template-columns: 1fr auto;\n  align-items: center;\n}\n.fee .profile-field input {\n  grid-column: 1/-1;\n}\n.fee button {\n  padding: 6px 10px;\n  font-size: 0.81rem;\n}\n.ob-stack .chip-list {\n  max-width: 100%;\n}\n@media (max-width: 370px) {\n  .chip-list button {\n    font-size: 0.8rem;\n    padding: 6px 9px;\n  }\n  .fee .profile-field {\n    display: flex;\n    align-items: stretch;\n  }\n}\n.team-extra summary {\n  cursor: pointer;\n  color: var(--blue);\n  min-height: 44px;\n  padding: 11px 0;\n  font-size: 0.9rem;\n  font-weight: 580;\n}\n.team-extra[open] summary {\n  margin-bottom: 5px;\n}\n.team-card .chip-list {\n  gap: 8px;\n}\n.chip-list button {\n  position: relative;\n}\n.chip-list button svg {\n  position: absolute;\n  top: -5px;\n  right: -4px;\n  background: #fff8b4;\n  color: #12368e;\n  width: 16px;\n  height: 16px;\n  padding: 1px;\n  stroke-width: 3;\n  border-radius: 50%;\n}\n.chip-list button[aria-pressed="true"] {\n  background: #063feb;\n  color: white;\n  border-color: #063feb;\n}\n.answer-warning {\n  color: #98271e;\n  font-size: 0.89rem;\n  line-height: 1.35;\n  padding-bottom: 9px;\n}\n.needs-answer .profile-field[data-empty="true"] :is(input, textarea) {\n  border-color: #cf5d52;\n}\n.profile-field .edit-answer {\n  justify-content: flex-start;\n  font-size: 0.83rem;\n  min-height: 44px;\n}\n.review-group {\n  gap: 9px;\n}\n.review-group h2 {\n  font-size: 1.1rem;\n  margin: 7px 0 0 4px;\n}\n.ob-body .ob-kicker + h1 {\n  text-wrap: balance;\n}\n.ob-summary .grow {\n  overflow-wrap: anywhere;\n}\n.intro .ob-summary {\n  gap: 8px;\n}\n.ob-summary {\n  align-items: center;\n}\n.ob-top {\n  flex: none;\n  background: #fff;\n}\n.typing .ob-top {\n  padding-top: var(--top);\n}\n.typing .ob-progress,\n.typing .ob-foot small {\n  display: none;\n}\n.typing .ob-foot {\n  padding-block: 6px;\n}\n.typing .ob-body {\n  padding-top: 12px;\n}\n.ob-body:has(> h1 + .ob-stack) > h1 {\n  margin-bottom: 21px;\n}\n.app select {\n  font: inherit;\n  font-weight: 500;\n  font-size: 1rem;\n  min-width: 0;\n  display: block;\n  max-width: 100%;\n  width: 100%;\n  min-height: 48px;\n  border: 1px solid #d5dcea;\n  border-radius: 12px;\n  background-color: #f9faff;\n  color: var(--ink);\n  padding-inline: 10px;\n  text-overflow: ellipsis;\n}\n.office {\n  scroll-margin-top: 8px;\n  border-top: 1px solid var(--line);\n  padding-top: 14px;\n  gap: 10px;\n}\n.office > .line {\n  min-height: 24px;\n}\n.office .ob-place {\n  flex-wrap: wrap;\n  gap: 2px 6px;\n  margin-bottom: -6px;\n}\n.office .ob-place .text {\n  font-size: 0.82rem;\n  min-height: 44px;\n}\n.compact-office {\n  padding-top: 6px;\n}\n.locations.ob-stack:has(.compact-office) {\n  gap: 8px;\n}\n.address-preview.grow {\n  text-align: left;\n  gap: 8px;\n  min-height: 60px;\n  padding-block: 6px;\n}\n.address-preview b {\n  color: var(--ink);\n  font-size: 0.98rem;\n}\n.address-preview small {\n  margin-top: 4px;\n}\n.address-preview svg {\n  flex: none;\n}\n.local-copy {\n  align-items: flex-start;\n}\n.local-copy .tick {\n  margin-top: 1px;\n}\n.tick-row .local-recipient {\n  margin-top: 9px;\n}\n.local-recipient b {\n  display: block;\n  font-size: 0.82rem;\n}\n.contact-number {\n  display: inline-block;\n}\n\n.address-preview {\n  justify-content: flex-start;\n  overflow-wrap: anywhere;\n  font-weight: 450;\n  color: #40506b;\n}\n.place-options {\n  border-radius: 12px;\n  border: 1px solid #c9d5f8;\n  background: white;\n  overflow: hidden;\n}\n.place-options button {\n  padding: 8px 12px;\n  justify-content: flex-start;\n  font-size: 0.92rem;\n  width: 100%;\n  color: var(--blue);\n}\n.place-options button + button {\n  border-top: 1px solid var(--line);\n}\n.cash {\n  position: relative;\n}\n.cash span {\n  position: absolute;\n  top: 50%;\n  transform: translateY(-50%);\n  left: 11px;\n  color: #536785;\n  font-size: 1rem;\n}\n.cash input {\n  padding-left: 25px;\n  padding-right: 6px;\n}\n.costs {\n  padding-block: 10px 16px;\n}\n.tick-row {\n  text-align: left;\n  justify-content: flex-start;\n  gap: 12px;\n  width: 100%;\n  font-size: 0.94rem;\n  overflow-wrap: anywhere;\n  line-height: 1.4;\n}\n.tick {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  border: 1px solid #9caecb;\n  border-radius: 7px;\n  flex: 0 0 23px;\n  height: 23px;\n}\n[aria-checked="true"] > .tick {\n  background: var(--blue);\n  color: white;\n  border-color: var(--blue);\n}\n.holiday-list .tick-row {\n  padding-block: 13px;\n  border-top: 1px solid var(--line);\n}\n.holiday-list small,\n.tick-row small {\n  font-size: 0.84rem;\n  line-height: 1.45;\n  margin-top: 3px;\n}\n.holiday-list .ob-card {\n  padding-block: 12px;\n}\n.holiday-list [aria-expanded="true"] svg {\n  transform: rotate(180deg);\n}\n.holiday-list .pair {\n  padding-block: 6px;\n}\n.holiday-list .pair .text {\n  font-size: 0.91rem;\n}\n.extra .plain {\n  margin-top: 17px;\n}\n.ob-summary small {\n  white-space: pre-line;\n}\n.ob-stack .booking-team button {\n  min-height: 46px;\n}\n.ob-stack .intro-contact,\n.ob-card .grow {\n  overflow-wrap: anywhere;\n}\n@media (max-width: 370px) {\n  .office .ob-place .text {\n    min-height: 44px;\n  }\n  .ob-card.costs {\n    padding-inline: 12px;\n  }\n  .ob-stack .booking-team button {\n    padding-inline: 3px;\n  }\n}\n.ob-formats {\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  gap: 7px;\n}\n.ob-formats button {\n  flex-direction: column;\n  gap: 6px;\n  font-size: 0.88rem;\n  min-height: 69px;\n  padding: 9px 2px;\n}\n.ob-formats .grow {\n  flex: 0 0 auto;\n  white-space: nowrap;\n}\n@media (max-width: 360px) {\n  .ob-formats button {\n    font-size: 0.8rem;\n  }\n}\n.costs + .costs {\n  margin-top: -4px;\n}\n.ob-stack > .costs.profile-field {\n  padding-top: 14px;\n  gap: 9px;\n}\n.all-steps {\n  justify-content: flex-start;\n  font-size: 0.9rem;\n}\n.ob-stack .tick-row + .tick-row {\n  border-top: 1px solid var(--line);\n  padding-top: 13px;\n}\n\n/* A separate task with one primary action and an independent scroll area. */\ndialog.app.editor[open] {\n  position: fixed;\n  inset: 0;\n  margin: 0 auto;\n  padding: 0;\n  min-height: 0;\n  height: 100dvh;\n  max-height: 100dvh;\n  background: linear-gradient(180deg, #fff, #f4f7fc 310px);\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  isolation: isolate;\n}\n.editor-head {\n  flex: none;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: calc(var(--top) + 8px) 20px 8px 14px;\n  border-bottom: 1px solid var(--line);\n}\n.editor-head span {\n  color: #56667f;\n  font-size: 0.83rem;\n  font-weight: 560;\n}\n.editor .ob-body {\n  padding-top: 23px;\n}\n.editor .ob-body h1 {\n  overflow-wrap: anywhere;\n}\n.editor .ob-body .soft {\n  overflow-wrap: anywhere;\n  margin: 0 0 18px;\n}\n.editor .office {\n  padding-top: 12px;\n}\n.editor.typing .editor-head {\n  padding-block: 1px;\n}\n.office-existing,\n.office-saved,\n.video-contact {\n  display: flex;\n  align-items: center;\n  gap: 9px;\n}\n.office-existing {\n  background: #e5f6ef;\n  color: #0b694d;\n  border-radius: 15px;\n  padding: 12px 15px;\n  font-size: 0.9rem;\n  overflow-wrap: anywhere;\n}\n.office-existing small {\n  color: inherit;\n}\n.office-saved {\n  display: inline-flex;\n  vertical-align: middle;\n  background: #e5f6ef;\n  color: #086448;\n  gap: 3px;\n  font-size: 0.76rem;\n  border-radius: 20px;\n  padding: 4px 8px;\n  margin-left: 7px;\n}\n.ob-scroll {\n  overflow-anchor: none;\n  touch-action: pan-y pinch-zoom;\n}\n.ob-scroll :is(input, textarea) {\n  touch-action: pan-y pinch-zoom;\n  scroll-margin: 12px 0;\n}\n.contact-choice {\n  display: flex;\n  gap: 8px;\n  flex-direction: column;\n}\n.contact-choice .seg button {\n  min-height: 44px;\n  padding: 6px 3px;\n  font-size: 0.86rem;\n}\n.contact-choice small {\n  text-align: center;\n}\n.contact-choice b {\n  font-size: 0.9rem;\n  color: #465574;\n  font-weight: 540;\n}\n.contact-preview {\n  margin-top: -9px;\n  overflow-wrap: anywhere;\n}\n.ob-card.routes {\n  padding-block: 0;\n}\n.route {\n  width: 100%;\n  display: flex;\n  gap: 9px;\n  align-items: center;\n  justify-content: flex-start;\n  min-height: 78px;\n  padding-block: 15px;\n}\n.route + .route {\n  border-top: 1px solid var(--line);\n}\n.route .grow {\n  overflow-wrap: anywhere;\n  min-width: 0;\n}\n.route svg {\n  color: #546888;\n}\n.route .complete {\n  color: #08765a;\n}\n.route-action {\n  flex: none;\n  color: var(--blue);\n  font-weight: 600;\n  font-size: 0.87rem;\n}\n.copy-contact {\n  padding: 12px 15px;\n  border-radius: 16px;\n  background: #eaf0ff;\n}\n.copy-contact small {\n  margin-top: 8px;\n}\n.copy-contact select {\n  background: #fff;\n}\n.needs-answer .route[data-empty="true"] .route-action {\n  color: #ad301b;\n}\n.delivery-preview {\n  padding: 0 12px;\n  border-radius: 12px;\n  background: var(--wash);\n  overflow-wrap: anywhere;\n}\n.delivery-preview summary {\n  cursor: pointer;\n  min-height: 46px;\n  line-height: 1.4;\n  padding: 12px 0;\n  color: var(--blue);\n  font-size: 0.92rem;\n  font-weight: 580;\n}\n.delivery-preview b {\n  font-size: 0.9rem;\n  margin-bottom: 12px;\n}\n.delivery-preview[open] {\n  padding-bottom: 12px;\n}\n@media (max-width: 365px) {\n  .route {\n    gap: 6px;\n  }\n  .route b {\n    font-size: 0.88rem;\n  }\n  .route small {\n    font-size: 0.78rem;\n  }\n  .route .route-action {\n    font-size: 0.79rem;\n  }\n  .contact-choice .seg button {\n    font-size: 0.8rem;\n  }\n}\n\n.typing-tools {\n  display: none;\n}\n.typing > .ob-top .typing-tools,\n.typing > .editor-head .typing-tools,\ndialog.typing > .dialogInner > .dialogTop .typing-tools {\n  display: flex;\n  align-items: center;\n  gap: 0;\n  margin-left: auto;\n}\n.typing-tools button {\n  min-height: 44px;\n  min-width: 44px;\n  color: var(--blue);\n  font-size: 0.96rem;\n}\n.typing-tools button:disabled {\n  color: #bbc6d6;\n}\n.typing-tools button:last-child {\n  padding-inline: 8px;\n  font-weight: 620;\n}\n.typing > .ob-top .ob-counter,\n.typing > .ob-top .ob-test,\n.typing > .editor-head > span,\n.typing > .ob-top [aria-label="Close profile"],\n.typing > .ob-foot:not(:has(.answer-warning)),\n.typing > .ob-foot .action,\n.typing > .ob-scroll > .ob-body > .ob-kicker {\n  display: none;\n}\n.typing > .ob-top {\n  padding: var(--top) 12px 0 19px;\n  border-bottom: 1px solid var(--line);\n}\n.ob.typing:not(:has(.suburb-lookup)) > .ob-scroll > .ob-body {\n  padding: 12px 15px 18px;\n}\n.ob.typing:not(:has(.suburb-lookup)) > .ob-scroll > .ob-body h1 {\n  font-size: 1.17rem;\n  margin: 0 0 12px;\n}\n.ob.typing:not(:has(.suburb-lookup)) > .ob-scroll .ob-stack {\n  gap: 10px;\n}\n.ob.typing:not(:has(.suburb-lookup)) > .ob-scroll .ob-card {\n  padding: 12px;\n}\n.typing > .ob-scroll .costs {\n  gap: 4px;\n}\n.typing > .ob-scroll .costs .pair {\n  gap: 10px;\n}\n.typing > .ob-scroll .costs label {\n  gap: 3px;\n}\n.typing > .ob-scroll .costs input {\n  min-height: 44px;\n  padding-block: 8px;\n}\ndialog.typing:not(.editor) {\n  position: fixed;\n  inset: 0;\n  margin: 0 auto;\n  max-height: none;\n  display: flex;\n  align-items: flex-end;\n}\ndialog.typing > .dialogInner {\n  width: 100%;\n  max-height: 100%;\n  border-radius: 16px 16px 0 0;\n  animation: none;\n}\ndialog.typing > .dialogInner > .dialogTop {\n  padding: 0 10px;\n  min-height: 44px;\n  gap: 3px;\n}\ndialog.typing > .dialogInner > .dialogTop h2 {\n  font-size: 1rem;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\ndialog.typing > .dialogInner > .dialogTop .typing-tools {\n  order: 1;\n}\ndialog.typing > .dialogInner > .dialogTop .disc {\n  display: none;\n}\n/* Keep the primary action reachable without spending a second row on it. */\n.typing > .ob-top .ob-brand {\n  display: none;\n}\n.typing > .ob-top .line,\n.editor.typing .editor-head {\n  gap: 0;\n}\n.typing-tools {\n  flex-shrink: 0;\n}\n.typing-tools button.typing-action {\n  color: white;\n  background: var(--blue);\n  border-radius: 13px;\n  min-height: 44px;\n  padding: 0 13px;\n  margin-left: 7px;\n  font-weight: 650;\n  font-size: 0.94rem;\n  white-space: nowrap;\n}\n.typing-action:disabled {\n  opacity: 0.6;\n}\n.typing > .ob-foot:has(.answer-warning) {\n  padding: 4px 12px;\n}\n.typing > .ob-foot .answer-warning {\n  margin: 0;\n}\n@media (max-width: 365px) {\n  .editor.typing .editor-head {\n    padding-inline: 5px 8px;\n  }\n  .editor.typing .editor-head > .text {\n    gap: 1px;\n    font-size: 0.87rem;\n  }\n  .typing-tools button.typing-action {\n    margin-left: 1px;\n    padding-inline: 8px;\n    font-size: 0.86rem;\n  }\n}\n@media (max-width: 349px) {\n  .editor.typing .editor-head > .text svg {\n    display: none;\n  }\n}\n\n.suburb-lookup input {\n  margin-top: 6px;\n}\n.place-options {\n  margin-top: 6px;\n  box-shadow: 0 3px 12px #0b33740b;\n}\n.place-options button {\n  color: var(--ink);\n  justify-content: space-between;\n  min-height: 52px;\n  gap: 10px;\n}\n.place-options button:focus-visible {\n  outline-offset: -3px;\n}\n.place-options strong {\n  display: block;\n  border-radius: 8px;\n  font-size: 0.83rem;\n  font-weight: 650;\n  padding: 5px 8px;\n  white-space: nowrap;\n  color: #0646d2;\n  background: #eef3ff;\n}\n.place-options button:first-child {\n  scroll-margin-bottom: 58px;\n}\n\n.holiday-offices {\n  font-weight: 500;\n  font-size: 0.94rem;\n  overflow-wrap: anywhere;\n  color: #334865;\n}\n\n.another-lawyer { display: flex; align-items: flex-end; gap: 8px; }\n.another-lawyer label { flex: 1; min-width: 0; }\n.another-lawyer button.text { min-width: 44px; min-height: 48px; }\n';
  }
});

// inline:mobile/src/desk.css
var desk_default;
var init_desk = __esm({
  "inline:mobile/src/desk.css"() {
    desk_default = ".setup-desk {\n  display: grid;\n  grid-template-columns: minmax(225px, 280px) minmax(0, 640px);\n  justify-content: center;\n  gap: 20px;\n  padding: 16px;\n  margin: auto;\n  height: 100dvh;\n  max-width: 1000px;\n  background: #f4f7fc;\n}\n.setup-desk .desk-side,\n.setup-desk main.app.ob {\n  display: flex;\n  flex-direction: column;\n  max-width: 100%;\n  width: 100%;\n  min-width: 0;\n  min-height: 0;\n  height: 100%;\n  border-radius: 18px;\n  background: white;\n  border: 1px solid #e0e8f3;\n}\n.desk-side {\n  padding: 18px;\n  gap: 10px;\n}\n.desk-side strong {\n  font-size: 18px;\n  line-height: 1.3;\n}\n.desk-side p {\n  font-size: 14px;\n  color: #52617b;\n}\n.desk-actions button.primary {\n  min-height: 42px;\n  width: 100%;\n  padding: 8px;\n  border-radius: 12px;\n}\n.desk-actions button:disabled {\n  opacity: 0.55;\n}\n.desk-actions button.primary:disabled {\n  background: #dae3f4;\n  color: #29426c;\n  opacity: 1;\n}\n.desk-links {\n  display: flex;\n  flex-direction: column;\n  overflow: auto;\n  gap: 1px;\n}\n.desk-links button {\n  font-size: 14px;\n  text-align: left;\n  justify-content: flex-start;\n  gap: 8px;\n  padding: 6px;\n  min-height: 35px;\n  border-radius: 9px;\n}\n.desk-links button[aria-current],\n.desk-links button:hover {\n  background: #eef3ff;\n  color: #064aff;\n}\n.desk-links button span {\n  display: grid;\n  place-items: center;\n  width: 23px;\n  height: 23px;\n  background: #f1f5fa;\n  border-radius: 50%;\n  font-size: 12px;\n}\n.desk-links button[aria-current] span {\n  background: #064aff;\n  color: white;\n}\n.desk-result {\n  max-width: 460px;\n  text-align: center;\n  margin: 5vh auto;\n  padding: 24px;\n  display: grid;\n  gap: 16px;\n  background: white;\n  border: 1px solid #e0e8f3;\n  border-radius: 20px;\n}\n.desk-result img {\n  max-width: 100%;\n  width: 310px;\n  margin: auto;\n}\n.desk-result a {\n  color: #064aff;\n}\n@media (max-width: 740px) {\n  .setup-desk {\n    grid-template-columns: 100%;\n    grid-template-rows: auto minmax(0, 1fr);\n    padding: 0;\n    gap: 4px;\n  }\n  .desk-side {\n    padding: 8px 15px;\n    display: grid !important;\n    grid-template-columns: 1fr auto;\n    align-items: center;\n  }\n  .desk-side p,\n  .desk-side .desk-links {\n    display: none;\n  }\n  .desk-actions button.primary {\n    padding: 8px 14px;\n  }\n}\n.setup-desk .email-summary {display:grid;gap:8px}\n.setup-desk .email-summary p {font-size:14px;margin:0;color:#4f6484}\n.setup-desk .email-summary label,.setup-desk .email-summary summary {display:flex;align-items:center;flex-direction:row;gap:10px;min-height:44px;font-size:15px;cursor:pointer}\n.setup-desk .email-summary input[type=checkbox] {width:21px;min-height:21px;height:21px;flex:none;accent-color:#104bdf}\n.setup-desk .email-summary summary {color:#104bdf;font-weight:600;border-top:1px solid #e4ebf6}\n";
  }
});

// src/legal/components/firm-portal/PartnerSetup.tsx
var PartnerSetup_exports = {};
__export(PartnerSetup_exports, {
  default: () => PartnerSetup
});
import { useEffect as useEffect10, useState as useState19, useRef as useRef13 } from "react";
import { createPortal } from "react-dom";
import { useQueryClient as useQueryClient3 } from "@tanstack/react-query";
function setupState(r, firstDate = "") {
  const initial = newFirm(/* @__PURE__ */ new Date(), {
    firm: r.name,
    contacts: [{ name: r.contact || "", email: r.email || "", invite: true }],
    start: ""
  });
  if (r.draft) {
    initial.intake = restoreIntake(r.draft);
    if (firstDate && initial.intake.begins && initial.intake.begins < firstDate) {
      initial.intake.begins = firstDate;
      initial.intake.step = 0;
      initial.intake.returnToReview = false;
    }
  } else {
    initial.intake.begins = firstDate;
    if (regions.includes(r.region))
      initial.intake.profile.base = r.region;
    if (r.defaults) prefillCalendar(initial.intake, r.defaults);
  }
  initial.version = r.revision;
  return initial;
}
function PartnerSetup({
  firmId,
  onComplete,
  onDirty,
  firstDate,
  canRecordEmail = false,
  exitPartner,
  exitLabel = "Exit setup"
}) {
  const request = useServerFn(partnerSetup);
  const cache2 = useQueryClient3();
  const [record2, setRecord] = useState19();
  const [error, setError] = useState19("");
  const [attempt, retry] = useState19(0);
  const ref = useRef13(null);
  const [host, setHost] = useState19();
  useEffect10(() => {
    let disposed = false;
    const el = ref.current;
    setHost(el.shadowRoot ?? el.attachShadow({ mode: "open" }));
    setError("");
    void request({ data: { firmId, operation: "read" } }).then((r) => {
      if (!disposed) setRecord(r);
    }).catch(() => {
      if (!disposed) setError("Unable to load firm details. No changes were made.");
    });
    return () => {
      disposed = true;
    };
  }, [firmId, attempt, request]);
  const preparing = !!window.prepareFirmDraft;
  async function save(d2, complete, draftSaved) {
    const returnAfterDraft = preparing && complete;
    if (preparing) {
      // Only the firm can finish this flow. Its first login must start at
      // firm details and include calendar confirmation, even after prefill.
      d2 = { ...d2, step:0, returnToReview:false };
      complete = false;
    }
    const write = (source2, finish2) => saveAndCheck(source2, d2, finish2, () => request({
      data: {
        firmId,
        operation: finish2 ? "complete" : "draft",
        revision: source2.revision,
        calendar: source2.calendar,
        answers: JSON.stringify(d2)
      }
    }), () => request({ data: { firmId, operation: "read" } }), setRecord);
    let source = record2;
    if (complete && exitPartner && !sameAnswers(source.draft, d2)) {
      source = await write(source, false);
      setRecord(source);
      draftSaved?.();
    }
    let result;
    try {
      result = await write(source, complete);
    } catch (problem) {
      if (!complete || !exitPartner || !sameAnswers(source.draft, d2) || !(problem instanceof Error) || /another session|couldn’t check your save/.test(problem.message)) throw problem;
      const reason = problem.message.replace(" Your answers are still here. Save a draft before leaving.", "").replace(" Your answers are still here.", "");
      throw new Error(reason + " Your answers are saved as a draft.");
    }
    setRecord(result);
    if (returnAfterDraft) {
      await window.leaveFirmWorkspace?.();
      return;
    }
    if (complete) {
      for (const key2 of ["firm-offices", "firm-schedule"])
        void cache2.invalidateQueries({ queryKey: [key2, firmId] });
      onComplete();
    }
  }
  const d = record2?.draft;
  return <div>
      {exitPartner && (!record2 || error || record2.completed) && <header><button onClick={exitPartner}>‹ {exitLabel}</button></header>}
      <div ref={ref} />
      {error ? <p role="alert" className="p-4">
          {error} <button onClick={() => retry((n) => n + 1)}>Retry</button>
        </p> : !record2 ? <p role="status" className="p-4">
          Loading firm setup…
        </p> : record2.completed && d ? <section className="p-4 space-y-3">
          <h2 className="text-lg font-bold">Setup complete · {d.name}</h2>
          <p>
            Anyone with an existing firm login can open the calendar. Setup didn’t create a login or send an invitation.
          </p>
          <p>
            First booking date · {formatDay(d.begins)} · {d.duration} min
            consultations · {d.gap} min buffer
          </p>
          <details>
            <summary>View original answers</summary>
            <p>
              {d.profile.contact} · {d.profile.email} · {d.profile.mode}
            </p>
            {availableTopics(d.profile).map((i) => <div key={i} className="my-3">
                <b>{stages_default[i]}</b>
                <p className="whitespace-pre-line">
                  {d.suppliedTopics?.includes(i) ? "Already on file" : topicSummary(d.profile, d.answers, i)}
                </p>
              </div>)}
          </details>
        </section> : host && createPortal(
    <>
            <style>
              {styles_default.replaceAll(":root", ":host") + setup_default + desk_default + (exitPartner && !preparing ? `
                 .setup-desk{height:100dvh;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);padding:0;gap:0}
                 .setup-desk .desk-side{display:flex!important;flex-direction:row;align-items:center;justify-content:space-between;padding:4px 16px;border:0;border-radius:0}
                 .setup-desk .desk-actions button.primary{min-height:44px;font-size:15px;background:none;box-shadow:none;color:#104bdf;padding:0 4px}
                 .setup-desk .desk-actions button.primary:disabled{color:#62758f}
                 .desk-links,.desk-side p{display:none}
                 .desk-side .ob-exit{min-height:44px;font-size:15px;color:#104bdf;font-weight:600;padding:0}
                 .desk-side .ob-exit svg{width:18px}
                 .setup-desk .ob-counter{font-size:13px}
                 .setup-desk .ob-brand{max-width:32%;width:auto}
                 .setup-desk main.app.ob{border:0;border-radius:0}
                 .setup-desk .ob-brand span{font:650 14px system-ui;color:#104bdf}
                 .setup-desk input,.setup-desk textarea,.setup-desk select{font-size:16px!important}
                 .ob-top .line{min-height:44px}
                ` : ".setup-desk{height:clamp(540px,82dvh,900px)}")}
            </style>
            <div className="setup-desk">
              <Onboarding
      initial={setupState(record2, firstDate)}
      desk={{ save, preparing, canRecordEmail: canRecordEmail && !exitPartner, sample: false, testFirm: isTrialFirm(firmId), onDirty, exitPartner, exitLabel }}
      onComplete={() => {
      }}
    />
            </div>
          </>,
    host
  )}
    </div>;
}
var init_PartnerSetup = __esm({
  "src/legal/components/firm-portal/PartnerSetup.tsx"() {
    "use strict";
    init_transport();
    init_transport();
    init_Onboarding();
    init_setupModel();
    init_setupSave();
    init_calendarDefaults();
    init_regions();
    init_firmQuestions();
    init_styles();
    init_setup();
    init_desk();
    init_firm_portal_credits();
    init_firm_schedule();
  }
});

// mobile/ios/AppStore/Partner/entry.jsx
init_firm_schedule();
import React9, { useEffect as useEffect15, useState as useState24 } from "react";
import * as Discard from "@radix-ui/react-alert-dialog";
import { createRoot } from "react-dom/client";
import { QueryClient as QueryClient2, QueryClientProvider as QueryClientProvider2 } from "@tanstack/react-query";
import { Toaster as Toaster2, toast as toast5 } from "sonner";
import { Eye, ChevronRight as ChevronRight11, Building2 as Building24, CalendarDays as CalendarDays4 } from "lucide-react";

// src/legal/components/ui/button.tsx
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";

// src/legal/lib/utils.ts
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// src/legal/components/ui/button.tsx
var buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        outline: "border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline"
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-8",
        icon: "h-9 w-9"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
);
var Button = React.forwardRef(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

// src/legal/components/ui/textarea.tsx
import * as React2 from "react";
var Textarea = React2.forwardRef(
  ({ className, ...props }, ref) => {
    return <textarea
      className={cn(
        "flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props}
    />;
  }
);
Textarea.displayName = "Textarea";

// src/legal/components/ui/checkbox.tsx
import * as React3 from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
var Checkbox = React3.forwardRef(({ className, ...props }, ref) => <CheckboxPrimitive.Root
  ref={ref}
  className={cn(
    "grid place-content-center peer h-4 w-4 shrink-0 rounded-sm border border-primary shadow cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
    className
  )}
  {...props}
>
    <CheckboxPrimitive.Indicator className={cn("grid place-content-center text-current")}>
      <Check className="h-4 w-4" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>);
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

// src/legal/components/firm-portal/AttendanceControls.tsx
function AttendanceChoice({
  readOnly = false,
  setReview
}) {
  return <>
      <b>Did the client attend?</b>
      <div className="grid grid-cols-2 gap-2">
        <Button
    className="min-h-12"
    disabled={readOnly}
    onClick={() => !readOnly && setReview("attended")}
  >
          Showed up
        </Button>
        <Button
    className="min-h-12"
    variant="outline"
    disabled={readOnly}
    onClick={() => !readOnly && setReview("absent")}
  >
          No show
        </Button>
      </div>
    </>;
}
function AttendanceReview({
  testDeposit = false,
  review,
  attendanceNotes,
  setAttendanceNotes,
  savingShow,
  signed,
  setSigned,
  back,
  confirm: confirm2
}) {
  return <div className="pp-attendance-review">
      {review === "attended" ? <>
          <label className="pp-notes-field">
            <span>
              Consultation notes <small>Optional</small>
            </span>
            <Textarea
    aria-label="Consultation notes"
    maxLength={1500}
    value={attendanceNotes}
    disabled={savingShow}
    onChange={(e) => setAttendanceNotes(e.target.value)}
    placeholder="What did you discuss? Any next steps?"
    rows={3}
  />
          </label>
          <label className="pp-signed">
            <Checkbox
    checked={signed}
    disabled={savingShow}
    onCheckedChange={(v) => setSigned(v === true)}
  />
            The client signed
          </label>
          <p>Saving uses the reserved credit.</p>
          {testDeposit && <p>Peter Test will simulate a $75 deposit refund. No money will move.</p>}
        </> : <div role="status">
          <b>Confirm no-show?</b>
          <p>This returns the reserved credit to your balance.</p>
        </div>}
      <div className="pp-decision">
        <Button variant="outline" disabled={savingShow} onClick={back}>
          Go back
        </Button>
        <Button disabled={savingShow} onClick={confirm2}>
          {savingShow ? "Saving…" : review === "attended" ? "Save attendance" : "Confirm no-show"}
        </Button>
      </div>
    </div>;
}

// src/legal/lib/partner-sync.ts
function refreshQueue(run) {
  let disposed = false, running = false, requested = false;
  return {
    async request() {
      if (disposed) return;
      requested = true;
      if (running) return;
      running = true;
      try {
        while (requested && !disposed) {
          requested = false;
          await run();
        }
      } finally {
        running = false;
      }
    },
    dispose() {
      disposed = true;
    }
  };
}
function watchPartnerChanges(refresh2, listen, period) {
  let timer;
  const signal = () => {
    if (document.hidden || timer !== void 0) return;
    timer = window.setTimeout(() => {
      timer = void 0;
      if (!document.hidden) refresh2();
    }, 180);
  };
  const stop = listen(signal);
  const poll = window.setInterval(signal, period);
  document.addEventListener("visibilitychange", signal);
  window.addEventListener("focus", signal);
  window.addEventListener("online", signal);
  return () => {
    stop();
    window.clearTimeout(timer);
    window.clearInterval(poll);
    document.removeEventListener("visibilitychange", signal);
    window.removeEventListener("focus", signal);
    window.removeEventListener("online", signal);
  };
}
function watchReadNotices(key2, read, apply, target = window) {
  const sync = () => {
    const ids = read();
    if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) {
      apply(ids);
    }
  };
  const changed3 = (event) => {
    const changedKey = event.key;
    if (changedKey === key2 || changedKey === null) sync();
  };
  target.addEventListener("storage", changed3);
  target.addEventListener("focus", sync);
  sync();
  return () => {
    target.removeEventListener("storage", changed3);
    target.removeEventListener("focus", sync);
  };
}

// src/legal/lib/pilot-inbox.ts
var activePilotInbox;
var pilotInboxSession = 0;
function disconnectPilotInbox() {
  activePilotInbox = void 0;
  pilotInboxSession++;
}
function updatePilotInbox(firm2, receipts, record2) {
  if (!Array.isArray(receipts) || receipts.length > 512 || !receipts.every((v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) {
    disconnectPilotInbox();
    return;
  }
  const revision = receipts.join(",");
  if (activePilotInbox?.firm === firm2 && activePilotInbox.revision === revision) return;
  activePilotInbox = { firm: firm2, revision, opened: new Set(receipts), record: record2, session: pilotInboxSession };
}
function pilotInbox(firm2) {
  return activePilotInbox?.firm === firm2 ? activePilotInbox : void 0;
}
async function noticeFingerprint(firm2, id) {
  const key2 = firm2 + "/" + id.replace(/^(moved|created):/, "booking:");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key2));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function recordOpened(inbox, id) {
  const fingerprint = await noticeFingerprint(inbox.firm, id);
  const latest = pilotInbox(inbox.firm);
  if (!latest || latest.session !== inbox.session || latest.opened.has(fingerprint)) return;
  await latest.record(fingerprint);
  if (activePilotInbox === latest) latest.opened.add(fingerprint);
}

// src/legal/components/ui/PartnerDialogLayer.tsx
import {
  forwardRef as forwardRef4,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
var PartnerDialogLayer = forwardRef4(
  function PartnerDialogLayer2({ overlayClassName, ...props }, ref) {
    const node = useRef(null);
    const [native] = useState(
      () => !!props.className?.split(" ").some((c) => c === "portal-dialog" || c === "availability-dialog" || c === "pp-notices") && typeof window !== "undefined" && typeof HTMLDialogElement !== "undefined" && typeof HTMLDialogElement.prototype.showModal === "function" && window.matchMedia("(pointer: coarse)").matches
    );
    useLayoutEffect(() => {
      const el = node.current;
      if (!el) return;
      const title2 = el.querySelector("h2");
      if (title2?.id) el.setAttribute("aria-labelledby", title2.id);
      el.showModal();
      return () => el.close();
    }, []);
    if (!native)
      return <>
          <Dialog.Overlay className={overlayClassName} />
          <Dialog.Content {...props} ref={ref} />
        </>;
    return <dialog
      ref={node}
      role="dialog"
      data-state="open"
      style={{
        margin: 0,
        padding: 0,
        border: 0,
        position: "fixed",
        inset: 0,
        maxWidth: "none",
        maxHeight: "none",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "rgba(16,27,44,.34)",
        color: "inherit"
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && props.className?.includes("pp-notices"))
          e.currentTarget.querySelector('button[aria-label="Close notifications"]')?.click();
      }}
      onCancel={(e) => {
        e.preventDefault();
        node.current?.querySelector(
          "button[data-portal-dismiss],button[aria-label^='Close']"
        )?.click();
      }}
    >
        <div ref={ref} className={props.className} tabIndex={-1} autoFocus>
          {props.children}
        </div>
      </dialog>;
  }
);

// src/legal/components/CalendarHistory.tsx
import { useEffect, useRef as useRef2, useState as useState2 } from "react";
import * as Dialog2 from "@radix-ui/react-dialog";
import { ChevronRight, History, X } from "lucide-react";

// src/legal/lib/calendar-history.ts
init_firm_no_shows();
init_timezone();
var HISTORY_PAGE_SIZE = 50;
var historyTimestamp = (value, zone = APP_TIMEZONE) => new Date(value).toLocaleString("en-AU", {
  timeZone: zone,
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short"
}).replace(/\s([ap]m)\b/, "$1");
var days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var dateLabel = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().map(Number).join("/") : "no start date";
var timeLabel2 = (value) => {
  if (typeof value !== "string") return "not set";
  if (/^24:00(:00)?$/.test(value)) return "end of day";
  const seconds = appointmentTimeSeconds(value);
  if (seconds === null) return "not set";
  const hour = Math.floor(seconds / 3600);
  const minute = Math.floor(seconds / 60) % 60;
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour >= 12 ? "pm" : "am"}`;
};
var range = (start3, end) => `${timeLabel2(start3)}–${timeLabel2(end)}`;
var appointmentAt = (data) => `${timeLabel2(data["appointment_time"])} on ${dateLabel(data["appointment_date"])}`;
var blockAt = (data) => {
  const times = range(data["start_time"], data["end_time"]);
  if (!data["is_recurring"]) return `${times} on ${dateLabel(data["date"])}`;
  const weekdays = Array.isArray(data["recur_days_of_week"]) && data["recur_days_of_week"].length ? data["recur_days_of_week"] : [data["recur_day_of_week"]];
  const pattern = data["recur_pattern"] || "weekly";
  const repeats = pattern === "daily" ? "every day" : pattern === "monthly_date" ? `on day ${data["recur_day_of_month"]} each month` : pattern === "monthly_nth_dow" ? `on the ${["", "first", "second", "third", "fourth", "last"][Number(data["recur_nth_week"])]} ${days[Number(data["recur_day_of_week"])]} each month` : `every ${weekdays.map((day) => days[Number(day)]).join(", ")}`;
  return `${times} ${repeats}${data["date"] ? ` from ${dateLabel(data["date"])}` : ""}${data["recur_until"] ? ` until ${dateLabel(data["recur_until"])}` : ""}${Array.isArray(data["excluded_dates"]) && data["excluded_dates"].length ? `, except ${data["excluded_dates"].map(dateLabel).join(", ")}` : ""}`;
};
var hours = (data) => data["is_closed"] || ["blocked", "closed"].includes(String(data["override_type"])) ? "closed" : data["open_time"] || data["start_time"] ? range(data["open_time"] || data["start_time"], data["close_time"] || data["end_time"]) : "open";
function historySummary(entry) {
  if (entry.operation === "baseline") return null;
  const before = entry.before_data, after = entry.after_data, data = after || before;
  if (!data) return null;
  switch (entry.entity_type) {
    case "appointment": {
      if (data["reclassification_requested"] === true) {
        return `Reclassification requested for ${appointmentAt(data)}${data["client_name"] ? " · " + data["client_name"] : ""}`;
      }
      const client = data["client_name"] ? ` · ${data["client_name"]}` : "";
      if (entry.operation === "removed")
        return `Appointment removed: ${appointmentAt(data)}${client}`;
      if (!before) return `Appointment set: ${appointmentAt(data)}${client}`;
      const changes = [];
      if (after && before["outcome"] !== after["outcome"]) {
        const result = after["outcome"];
        const decision = result === "signed" ? "Attended and signed" : result === "show" ? "Attended" : result === "noshow" ? "No show" : null;
        if (decision) changes.push(`${decision} · ${appointmentAt(after)}`);
      }
      if (after && (before["appointment_date"] !== after["appointment_date"] || before["appointment_time"] !== after["appointment_time"])) {
        const from = before["appointment_date"] === after["appointment_date"] ? timeLabel2(before["appointment_time"]) : appointmentAt(before);
        changes.push(`Rescheduled from ${from} to ${appointmentAt(after)}`);
      }
      if (after && (before["location_id"] !== after["location_id"] || before["consult_mode"] !== after["consult_mode"])) {
        const place = (row) => row["consult_mode"] === "zoom" ? "Video" : row["location_name"] || "Office";
        changes.push(`Moved from ${place(before)} to ${place(after)}${changes.length ? "" : " for " + appointmentAt(after)}`);
      }
      if (after && before["calendar_status"] !== after["calendar_status"])
        changes.push(
          `${after["calendar_status"] === "disqualified" ? "Appointment disqualified" : after["calendar_status"] === "cancelled" ? "Appointment cancelled" : "Appointment restored"}: ${appointmentAt(after)}`
        );
      if (after && before["consultation_duration_minutes"] !== after["consultation_duration_minutes"])
        changes.push(
          `Appointment length changed from ${before["consultation_duration_minutes"]} to ${after["consultation_duration_minutes"]} minutes${changes.length ? "" : `: ${appointmentAt(after)}`}`
        );
      if (!changes.length) changes.push(`Appointment updated: ${appointmentAt(data)}`);
      return changes.join("; ") + client;
    }
    case "block": {
      if (!after) return `Unblocked time: ${blockAt(data)}`;
      if (!before) return `Blocked time: ${blockAt(data)}`;
      return `Blocked time changed from ${blockAt(before)} to ${blockAt(after)}`;
    }
    case "hours": {
      const day = dateLabel(data["override_date"]);
      if (!after) return `Custom hours removed for ${day}`;
      if (before && hours(before) === hours(after)) return `Updated custom hours for ${day} · ${hours(after)}`;
      return before ? `Working hours changed from ${hours(before)} to ${hours(after)} on ${day}` : `Working hours set: ${hours(after)} on ${day}`;
    }
    case "weekly_hours": {
      const day = days[Number(data["day_of_week"])];
      if (!after) return `${day} hours removed`;
      if (before && hours(before) === hours(after)) {
        if (before["consult_duration_mins"] !== after["consult_duration_mins"] && before["consult_duration_mins"] != null && after["consult_duration_mins"] != null)
          return `${day} start interval changed from ${before["consult_duration_mins"]} to ${after["consult_duration_mins"]} minutes`;
        return `Updated ${day} settings · ${hours(after)}`;
      }
      const label2 = before ? `${day} hours changed from ${hours(before)} to ${hours(after)}` : `${day} hours set: ${hours(after)}`;
      return before && before["consult_duration_mins"] !== after["consult_duration_mins"] ? `${label2}; start interval changed from ${before["consult_duration_mins"]} to ${after["consult_duration_mins"]} minutes` : label2;
    }
    case "settings": {
      const changes = [];
      for (const [key2, label2] of [
        ["consultation_duration_minutes", "Consultation length"],
        ["buffer_minutes", "Buffer"]
      ]) {
        if (!before || before[key2] !== after?.[key2])
          changes.push(
            before && after ? `${label2} changed from ${before[key2]} to ${after[key2]} minutes` : `${label2}: ${data[key2]} minutes`
          );
      }
      if (before && after && before["state"] !== after["state"])
        changes.push(
          `Firm state changed from ${before["state"] || "not set"} to ${after["state"] || "not set"}`
        );
      return changes.join("; ") || "Calendar settings updated";
    }
  }
}

// src/legal/components/CalendarHistory.tsx
function CalendarHistory({
  load,
  firmName,
  settings = false,
  onDismiss
}) {
  const [open, setOpen] = useState2(false);
  const [date, setDate] = useState2("");
  const [refresh2, setRefresh] = useState2(0);
  const [entries, setEntries] = useState2([]);
  const [hasMore, setHasMore] = useState2(false);
  const [loading, setLoading] = useState2(false);
  const [error, setError] = useState2("");
  const generation2 = useRef2(0);
  useEffect(() => {
    const current = ++generation2.current;
    if (!open) return;
    setLoading(true);
    setError("");
    setEntries([]);
    setHasMore(false);
    void load({ date: date || void 0 }).then((page) => {
      if (generation2.current !== current) return;
      setEntries(page.entries.slice(0, HISTORY_PAGE_SIZE));
      setHasMore(page.entries.length > HISTORY_PAGE_SIZE);
    }).catch(() => {
      if (generation2.current === current)
        setError("Could not load calendar history. Please try again.");
    }).finally(() => {
      if (generation2.current === current) setLoading(false);
    });
    return () => {
      ++generation2.current;
    };
  }, [open, date, refresh2, load]);
  async function more() {
    if (loading || !hasMore) return;
    const current = generation2.current;
    setLoading(true);
    setError("");
    try {
      const page = await load({ date: date || void 0, before: entries.at(-1)?.id });
      if (generation2.current !== current) return;
      setEntries((previous) => [...previous, ...page.entries.slice(0, HISTORY_PAGE_SIZE)]);
      setHasMore(page.entries.length > HISTORY_PAGE_SIZE);
    } catch {
      if (generation2.current === current)
        setError("Could not load older entries. Please try again.");
    } finally {
      if (generation2.current === current) setLoading(false);
    }
  }
  const changes = entries.filter((entry) => entry.operation !== "baseline");
  return <Dialog2.Root open={open} onOpenChange={(value) => {
    setOpen(value);
    if (!value) onDismiss?.();
  }}>
      <Dialog2.Trigger asChild>
        <button type="button" className={settings ? "pp-link pp-log" : "availability-history-trigger"} aria-label="Activity log">
          <History size={18} aria-hidden="true" />Activity log
          {settings && <ChevronRight size={18} />}
        </button>
      </Dialog2.Trigger>
      <Dialog2.Portal>
        <PartnerDialogLayer overlayClassName="availability-dialog-backdrop" className="availability-dialog availability-history-dialog">
          <div className="availability-dialog-title">
            <Dialog2.Title>Activity log</Dialog2.Title>
            <Dialog2.Close aria-label="Close activity log">
              <X size={18} />
            </Dialog2.Close>
          </div>
          <Dialog2.Description>{firmName} · Sydney time</Dialog2.Description>
          <div className="availability-history-filters">
            <label>
              Calendar date
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            {date && <button onClick={() => setDate("")}>All dates</button>}
            <button disabled={loading} onClick={() => setRefresh((value) => value + 1)}>
              Refresh log
            </button>
          </div>
          {error && <div className="availability-error" role="alert">
              {error}
              <button
    onClick={() => entries.length ? void more() : setRefresh((value) => value + 1)}
  >
                Retry
              </button>
            </div>}
          {!loading && !error && !changes.length && <p role="status" className="availability-history-empty">
              No recorded changes{date ? " for this date" : " yet"}.
            </p>}
          <ol className="availability-history-list">
            {changes.map((entry) => <li key={entry.id}>
                <p className="availability-history-summary">{historySummary(entry)}</p>
                <p className="availability-history-actor">Changed by {entry.actor_name?.trim() || "Unknown account"}</p>
                <time dateTime={entry.recorded_at}>{historyTimestamp(entry.recorded_at)}</time>
              </li>)}
          </ol>
          {loading && <p role="status">Loading activity…</p>}
          {hasMore && <div className="availability-actions">
              <button disabled={loading} onClick={() => void more()}>
                Load older entries
              </button>
            </div>}
        </PartnerDialogLayer>
      </Dialog2.Portal>
    </Dialog2.Root>;
}

// src/legal/components/firm-portal/PartnerPhone.tsx
init_transport();
init_transport();
init_transport();
import {
  useCallback as useCallback2,
  useEffect as useEffect4,
  useRef as useRef6,
  useState as useState8
} from "react";
import {
  CalendarDays,
  UsersRound,
  Clock3 as Clock32,
  ChartNoAxesColumn,
  Bell,
  ChevronLeft as ChevronLeft3,
  ChevronRight as ChevronRight5,
  Settings,
  RefreshCw,
  Wallet as Wallet2,
  Search,
  CircleCheck,
  CalendarClock,
  CalendarPlus,
  X as X5,
  Clock4,
  BookOpen as BookOpen2
} from "lucide-react";

// src/legal/lib/availability-week.ts
init_firm_schedule();
var weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
  (label2, n) => ({ label: label2, n })
);
var sundayOf = (date) => addDays(date, -asDate(date).getDay());

// src/legal/components/FirmAvailabilityCalendar.tsx
init_firm_schedule();
import {
  useCallback,
  useEffect as useEffect2,
  useLayoutEffect as useLayoutEffect2,
  useMemo,
  useRef as useRef3,
  useState as useState3
} from "react";
import { ChevronLeft, ChevronRight as ChevronRight2, GripVertical, RotateCcw, Settings2, X as X2 } from "lucide-react";
import * as Dialog3 from "@radix-ui/react-dialog";

// src/legal/lib/calendar-event-layout.ts
function calendarEventLayout(events) {
  const result = /* @__PURE__ */ new Map();
  let group = [], groupEnd = -Infinity;
  const flush = () => {
    const ends = [];
    for (const event of group) {
      let lane = ends.findIndex((end) => end <= event.start);
      if (lane < 0) lane = ends.length;
      ends[lane] = event.end;
      result.set(event.id, { lane, lanes: 1 });
    }
    for (const event of group) result.get(event.id).lanes = ends.length;
    group = [];
  };
  for (const event of [...events].sort(
    (a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id)
  )) {
    if (event.start >= groupEnd) flush();
    group.push(event);
    groupEnd = Math.max(groupEnd, event.end);
  }
  flush();
  return result;
}
function mergeCalendarBands(bands) {
  const merged = [];
  for (const [start3, end] of [...bands].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start3 <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start3, end]);
  }
  return merged;
}

// src/legal/lib/calendar-block-drag.ts
function blockDragScrollDelta(point, bounds, kind) {
  const edge = 28;
  const speed = (distance) => Math.min(4, Math.max(0, (edge - distance) / edge * 4));
  if (bounds.bottom <= bounds.top || bounds.right <= bounds.left) return { x: 0, y: 0 };
  const x = kind !== "move" || point.y < bounds.top || point.y > bounds.bottom ? 0 : point.directionX < 0 ? -speed(point.x - bounds.left) : point.directionX > 0 ? speed(bounds.right - point.x) : 0;
  const y = point.x < bounds.left || point.x > bounds.right ? 0 : point.directionY < 0 ? -speed(point.y - bounds.top) : point.directionY > 0 ? speed(bounds.bottom - point.y) : 0;
  return { x: x || 0, y: y || 0 };
}
function projectBlockDrag(kind, from, until, delta) {
  const snap = (minute) => Math.round(minute / 15) * 15;
  if (kind === "start")
    return { from: Math.max(0, Math.min(until - 15, snap(from + delta))), until };
  if (kind === "end")
    return { from, until: Math.min(1440, Math.max(from + 15, snap(until + delta))) };
  const duration = until - from;
  const start3 = Math.max(0, Math.min(1440 - duration, snap(from + delta)));
  return { from: start3, until: start3 + duration };
}

// src/legal/lib/calendar-visible-hours.ts
init_firm_schedule();
function calendarVisibleHours(schedule, dates) {
  const starts = [], ends = [];
  for (const date of dates) {
    const hours2 = effectiveHoursFor(
      asDate(date),
      schedule.trading,
      schedule.overrides,
      schedule.state
    );
    if (hours2 && !hours2.is_closed) {
      starts.push(hhmmToMin(hours2.open_time));
      ends.push(hhmmToMin(hours2.close_time));
    }
    for (const block of blocksForDate(asDate(date), schedule.blocks)) {
      const from = hhmmToMin(block.start_time), until = hhmmToMin(block.end_time);
      if (from === 0 && until === 1440) continue;
      starts.push(from === 0 ? Math.max(0, until - 30) : from);
      ends.push(until === 1440 ? Math.min(1440, from + 30) : until);
    }
  }
  for (const appointment2 of schedule.appointments.filter(
    (a) => dates.includes(a.appointment_date)
  )) {
    const start3 = hhmmToMin(appointment2.appointment_time);
    starts.push(start3);
    ends.push(start3 + appointmentDuration(appointment2) + schedule.buffer_minutes);
  }
  const firstMinute = Math.max(
    0,
    Math.floor(Math.min(...starts, ...starts.length ? [] : [540]) / 60) * 60
  );
  const lastMinute = Math.min(
    1440,
    Math.ceil(Math.max(firstMinute + 60, ...ends, ...ends.length ? [] : [1020]) / 30) * 30 + 30
  );
  return { firstMinute, lastMinute };
}

// src/legal/components/FirmAvailabilityCalendar.tsx
init_timezone();
var calendarTimeLabel = (minute) => timeLabel(minute).replace(/^(\d+)(am|pm)$/, "$1:00$2");
var phoneRangeLabel = (from, until) => until - from < 720 ? timeLabel(from).replace(/(am|pm)$/, "") + "–" + timeLabel(until) : rangeLabel(from, until);
var calendarRangeLabel = (from, until) => `${calendarTimeLabel(from)}–${calendarTimeLabel(until)}`;
function FirmAvailabilityCalendar({
  schedule,
  onSave,
  onRefresh,
  preview = false,
  initialDate,
  openBlock = false,
  onQuickClose,
  readOnly = false,
  mobile = false,
  editDates,
  onNavigate,
  loadHistory,
  practiceCancel
}) {
  const root = useRef3(null);
  const savedViewport = useRef3(null);
  const simple = mobile && !preview && !practiceCancel;
  const startDate = initialDate && validDate(initialDate) ? initialDate : sydneyTodayISO();
  const [focusDate, focusDay] = useState3(startDate);
  const [jump, setJump] = useState3(0);
  useLayoutEffect2(() => {
    if (mobile || !initialDate && !jump) return;
    const grid = root.current?.querySelector(".availability-week-scroll");
    const column = grid && Array.from(grid.querySelectorAll("[data-date]")).find((el) => el.dataset.date === focusDate);
    if (!grid || !column || grid.scrollWidth <= grid.clientWidth) return;
    const axis = grid.querySelector(".availability-axis")?.clientWidth ?? 0;
    grid.scrollLeft += column.getBoundingClientRect().left - grid.getBoundingClientRect().left - axis;
  }, [initialDate, focusDate, jump, mobile]);
  const base = sundayOf(focusDate);
  const [narrow, setNarrow] = useState3(false);
  const [timeline, showTimeline] = useState3(false);
  const columns = mobile ? narrow ? 2 : 3 : 7;
  const stepDays = columns;
  const [compact, setCompact] = useState3(false);
  function newBlock(day) {
    const today2 = sydneyTodayISO();
    const date = day < today2 ? today2 : day;
    const now = (/* @__PURE__ */ new Date()).toLocaleTimeString("en-GB", {
      timeZone: schedule.zone || "Australia/Sydney",
      hour12: false
    });
    const lower = date === today2 ? Math.ceil(hhmmToMin(now) / 15) * 15 : 0;
    const ranges = freeIntervals({ ...schedule, buffer_minutes: 0 }, date);
    const interval = ranges.find(([a, b]) => b - Math.max(a, lower) >= 30) ?? ranges.find(([a, b]) => b - Math.max(a, lower) >= 15);
    const start3 = Math.min(1425, Math.max(interval?.[0] ?? 600, lower));
    const end = Math.min(interval?.[1] ?? 1440, start3 + 30);
    return {
      kind: "block",
      date,
      start: practiceCancel ? "11:00" : minToHHMM(start3),
      end: practiceCancel ? "12:00" : minToHHMM(end),
      version: schedule.version
    };
  }
  function navigate(day) {
    setJump((value) => value + 1);
    focusDay(day);
    onNavigate?.(day);
  }
  const [editor, setEditor] = useState3(() => openBlock ? newBlock(focusDate) : null);
  const [pendingSettings, setPendingSettings] = useState3(null);
  const [settings, setSettings] = useState3(null);
  const [busy, setBusy] = useState3(false);
  const saveInFlight = useRef3(false);
  const editorTrigger = useRef3(null);
  const [reviewOpen, setReviewOpen] = useState3(false);
  const [confirmation, setConfirmation] = useState3(null);
  const message = confirmation?.version === schedule.version ? confirmation.text : "";
  const [error, setError] = useState3("");
  const [undo, setUndo] = useState3(null);
  const [dragPreview, setDragPreview] = useState3(
    null
  );
  const drag = useRef3(null);
  const blockDrag = useRef3(null);
  const blockPointer = useRef3(null);
  const blockScrollFrame = useRef3(null);
  const [blockPreview, setBlockPreview] = useState3(null);
  const suppressClick = useRef3(false);
  const clickResetTimer = useRef3(null);
  const today = sydneyTodayISO();
  const dates = Array.from({ length: columns }, (_, i) => addDays(mobile ? focusDate : base, i));
  const { firstMinute, lastMinute } = calendarVisibleHours(schedule, dates);
  const scale = 1.6;
  const warnings = useMemo(() => schedulingWarnings(schedule), [schedule]);
  const dayLayouts = dates.map((date) => {
    const booked = schedule.appointments.filter((a) => a.appointment_date === date);
    const blocks = blocksForDate(asDate(date), schedule.blocks);
    const layout = calendarEventLayout([
      ...booked.map((a) => ({
        id: `appointment:${a.id}`,
        start: hhmmToMin(a.appointment_time),
        end: hhmmToMin(a.appointment_time) + appointmentDuration(a)
      })),
      ...blocks.map((b, i) => ({
        id: `block:${i}`,
        start: hhmmToMin(b.start_time),
        end: hhmmToMin(b.end_time)
      }))
    ]);
    return { date, layout };
  });
  useLayoutEffect2(() => {
    const previous = savedViewport.current;
    if (!previous || busy || settings) return;
    const grid = root.current?.querySelector(".availability-week-scroll");
    savedViewport.current = null;
    if (!grid) return;
    if (previous.left !== null) grid.scrollLeft = previous.left;
    grid.scrollTop = Math.max(0, (previous.minute - firstMinute) * scale);
    const currentY = previous.container?.scrollTop ?? window.scrollY;
    const top = previous.visible ? currentY + grid.getBoundingClientRect().top - previous.top : previous.y;
    if (previous.container) previous.container.scrollTo({ top, behavior: "instant" });
    else window.scrollTo({ top, behavior: "instant" });
  }, [schedule, busy, settings, firstMinute]);
  useEffect2(() => {
    const element = root.current;
    if (!element) return;
    const resize = (width) => {
      setCompact(width < 800);
      setNarrow(width < 326);
    };
    resize(element.clientWidth - 30);
    const observer = new ResizeObserver(([entry]) => resize(entry?.contentRect.width ?? 800));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const position = (from, to) => ({
    top: (Math.max(from, firstMinute) - firstMinute) * scale,
    height: Math.max(0, Math.min(to, lastMinute) - Math.max(from, firstMinute)) * scale
  });
  function open(kind, date, start3, end, extra = {}) {
    editorTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError("");
    setEditor({ kind, date, start: start3, end, version: schedule.version, ...extra });
  }
  async function commit(command, version, success, isUndo = false) {
    if (readOnly) {
      setError("Read-only firm view.");
      return;
    }
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    const grid = root.current?.querySelector(".availability-week-scroll");
    if (grid) {
      let container = grid.parentElement;
      while (container && !(/auto|scroll/.test(getComputedStyle(container).overflowY) && container.scrollHeight > container.clientHeight))
        container = container.parentElement;
      const rect = grid.getBoundingClientRect(), viewport = container?.getBoundingClientRect();
      savedViewport.current = {
        container,
        y: container?.scrollTop ?? window.scrollY,
        top: rect.top,
        visible: rect.top < (viewport?.bottom ?? window.innerHeight) && rect.bottom > (viewport?.top ?? 0),
        left: grid.scrollLeft,
        minute: firstMinute + grid.scrollTop / scale
      };
    }
    setBusy(true);
    setConfirmation(null);
    setError("");
    try {
      applyScheduleCommand(schedule, command);
      const previous = configurationOf(schedule);
      const updated = await onSave(command, version);
      setUndo(
        isUndo || command.action === "settings" && command.apply_to_existing ? null : { command: undoScheduleCommand(previous, command, updated), version: updated.version }
      );
      setEditor(null);
      setSettings(null);
      setPendingSettings(null);
      if ("dates" in command && command.dates[0] && command.dates[0] !== focusDate) {
        if (savedViewport.current) savedViewport.current.left = null;
        navigate(command.dates[0]);
      }
      setConfirmation({ version: updated.version, text: success });
      if (command.action === "block") onQuickClose?.(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save. Please try again.");
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  }
  function refreshCalendar() {
    setEditor(null);
    setSettings(null);
    setPendingSettings(null);
    setError("");
    onRefresh?.();
  }
  function hoursEditor(date) {
    const hours3 = effectiveHoursFor(
      asDate(date),
      schedule.trading,
      schedule.overrides,
      schedule.state
    );
    open(
      "hours",
      date,
      hours3?.open_time.slice(0, 5) ?? "09:00",
      hours3?.close_time.slice(0, 5) ?? "15:00"
    );
  }
  function pointerDown(event, date) {
    if (event.button !== 0 || event.pointerType === "touch" || saveInFlight.current || date < today || !event.target.closest(".availability-empty"))
      return;
    const button = event.target.closest(".availability-empty");
    event.preventDefault();
    button.focus({ preventScroll: true });
    const from = Number(button.dataset["minute"]);
    drag.current = {
      date,
      from,
      to: Number(button.dataset["until"]),
      y: event.clientY,
      moved: false,
      pointerId: event.pointerId
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    const selected2 = drag.current;
    if (!selected2 || selected2.pointerId !== event.pointerId) return;
    if (Math.abs(event.clientY - selected2.y) <= 5 && !selected2.moved) return;
    selected2.moved = true;
    const at = Math.round(
      ((event.clientY - event.currentTarget.getBoundingClientRect().top) / scale + firstMinute) / 15
    ) * 15;
    selected2.to = Math.min(lastMinute, Math.max(firstMinute, at));
    setDragPreview({
      date: selected2.date,
      from: Math.min(selected2.from, selected2.to),
      to: Math.max(selected2.from + 15, selected2.to)
    });
  }
  function pointerUp(event) {
    const selected2 = drag.current;
    if (!selected2 || selected2.pointerId !== event.pointerId) return;
    pointerMove(event);
    drag.current = null;
    setDragPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    if (selected2) {
      suppressNextClick();
      open(
        "block",
        selected2.date,
        minToHHMM(Math.min(selected2.from, selected2.to)),
        minToHHMM(selected2.moved ? Math.max(selected2.from + 15, selected2.to) : selected2.to)
      );
    }
  }
  const suppressNextClick = useCallback(() => {
    if (clickResetTimer.current !== null) window.clearTimeout(clickResetTimer.current);
    suppressClick.current = true;
    clickResetTimer.current = window.setTimeout(() => {
      suppressClick.current = false;
      clickResetTimer.current = null;
    }, 0);
  }, []);
  const stopBlockAutoScroll = useCallback(() => {
    if (blockScrollFrame.current !== null) cancelAnimationFrame(blockScrollFrame.current);
    blockScrollFrame.current = null;
    blockPointer.current = null;
  }, []);
  function startBlockDrag(event, id, date, from, until, recurring) {
    if (!id || event.button !== 0 || saveInFlight.current || blockDrag.current || date < today)
      return;
    event.stopPropagation();
    event.preventDefault();
    event.target.closest("button")?.focus({ preventScroll: true });
    const edge = event.target.closest("[data-resize]")?.dataset["resize"];
    const day = event.currentTarget.closest(".availability-day");
    stopBlockAutoScroll();
    blockDrag.current = {
      id,
      date,
      from,
      until,
      kind: edge === "start" || edge === "end" ? edge : "move",
      x: event.clientX,
      y: event.clientY,
      anchorMinute: (event.clientY - day.getBoundingClientRect().top) / scale + firstMinute,
      moved: false,
      pointerId: event.pointerId,
      version: schedule.version,
      recurring,
      element: event.currentTarget
    };
    if (clickResetTimer.current !== null) window.clearTimeout(clickResetTimer.current);
    clickResetTimer.current = null;
    suppressClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function blockCandidate(x, y) {
    const selected2 = blockDrag.current;
    if (!selected2) return null;
    const scroll = root.current.querySelector(".availability-week-scroll");
    const viewport = scroll.getBoundingClientRect();
    const axisWidth = root.current.querySelector(".availability-axis").getBoundingClientRect().width;
    const headingBottom = root.current.querySelector(".availability-day-heads").getBoundingClientRect().bottom;
    const days2 = [...root.current.querySelectorAll(".availability-day")];
    const source = days2.find((day) => day.dataset["date"] === selected2.date);
    const target = selected2.kind === "move" ? days2.find((day) => {
      const r = day.getBoundingClientRect();
      return x >= Math.max(r.left, viewport.left + axisWidth) && x < Math.min(r.right, viewport.right) && y >= Math.max(r.top, headingBottom) && y <= Math.min(r.bottom, viewport.bottom);
    }) : source;
    const date = target?.dataset["date"] ?? selected2.date;
    const delta = (y - source.getBoundingClientRect().top) / scale + firstMinute - selected2.anchorMinute;
    const range2 = projectBlockDrag(selected2.kind, selected2.from, selected2.until, delta);
    let error2 = !target ? "Drop the block inside this week." : date < today ? "Choose today or a future day." : "";
    if (!error2)
      try {
        applyScheduleCommand(schedule, {
          action: "block",
          id: selected2.id,
          source_date: selected2.date,
          scope: "date",
          dates: [date],
          start: minToHHMM(range2.from),
          end: minToHHMM(range2.until)
        });
      } catch (failure) {
        error2 = failure instanceof Error ? failure.message : "That time cannot be blocked.";
      }
    return { id: selected2.id, sourceDate: selected2.date, date, ...range2, error: error2 };
  }
  function moveBlockDrag(event) {
    const selected2 = blockDrag.current;
    if (!selected2 || selected2.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (!selected2.moved && Math.hypot(event.clientX - selected2.x, event.clientY - selected2.y) < 6)
      return;
    selected2.moved = true;
    const previous = blockPointer.current;
    blockPointer.current = {
      x: event.clientX,
      y: event.clientY,
      directionX: Math.sign(event.clientX - (previous?.x ?? selected2.x)) || previous?.directionX || 0,
      directionY: Math.sign(event.clientY - (previous?.y ?? selected2.y)) || previous?.directionY || 0
    };
    const candidate = blockCandidate(event.clientX, event.clientY);
    setBlockPreview(
      (previous2) => JSON.stringify(previous2) === JSON.stringify(candidate) ? previous2 : candidate
    );
    if (blockScrollFrame.current === null)
      blockScrollFrame.current = requestAnimationFrame(scrollBlockDrag);
  }
  function scrollBlockDrag() {
    blockScrollFrame.current = null;
    const selected2 = blockDrag.current, point = blockPointer.current;
    if (!selected2 || !point || !root.current) return;
    const scroll = root.current.querySelector(".availability-week-scroll");
    const r = scroll.getBoundingClientRect();
    const axis = root.current.querySelector(".availability-axis").getBoundingClientRect().width;
    const oldLeft = scroll.scrollLeft, oldTop = scroll.scrollTop;
    const headerBottom = root.current.querySelector(".availability-day-heads").getBoundingClientRect().bottom;
    const delta = blockDragScrollDelta(
      point,
      {
        left: Math.max(0, r.left + axis),
        right: Math.min(r.right, window.innerWidth),
        top: Math.max(0, r.top, headerBottom),
        bottom: Math.min(r.bottom, window.innerHeight)
      },
      selected2.kind
    );
    if (scroll.scrollWidth > scroll.clientWidth) scroll.scrollLeft += delta.x;
    if (scroll.scrollHeight > scroll.clientHeight) scroll.scrollTop += delta.y;
    if (oldLeft !== scroll.scrollLeft || oldTop !== scroll.scrollTop) {
      const candidate = blockCandidate(point.x, point.y);
      setBlockPreview(
        (previous) => JSON.stringify(previous) === JSON.stringify(candidate) ? previous : candidate
      );
      blockScrollFrame.current = requestAnimationFrame(scrollBlockDrag);
    }
  }
  function finishBlockDrag(event) {
    const selected2 = blockDrag.current;
    if (!selected2) {
      suppressNextClick();
      return;
    }
    if (selected2.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const moved = selected2.moved || Math.hypot(event.clientX - selected2.x, event.clientY - selected2.y) >= 6;
    const candidate = moved ? blockCandidate(event.clientX, event.clientY) : null;
    stopBlockAutoScroll();
    blockDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    if (!candidate) return;
    suppressNextClick();
    if (candidate.error) {
      setError(candidate.error);
      setBlockPreview(null);
      return;
    }
    if (candidate.date === selected2.date && candidate.from === selected2.from && candidate.until === selected2.until) {
      setBlockPreview(null);
      return;
    }
    setBlockPreview(candidate);
    void commit(
      {
        action: "block",
        id: selected2.id,
        source_date: selected2.date,
        scope: "date",
        dates: [candidate.date],
        start: minToHHMM(candidate.from),
        end: minToHHMM(candidate.until)
      },
      selected2.version,
      `${selected2.kind === "move" ? "Blocked time moved." : "Blocked time resized."}${selected2.recurring ? " Only this date changed." : ""}`
    ).finally(() => setBlockPreview(null));
  }
  const cancelBlockDrag = useCallback(() => {
    const selected2 = blockDrag.current;
    if (!selected2) return;
    blockDrag.current = null;
    stopBlockAutoScroll();
    setBlockPreview(null);
    suppressNextClick();
    if (selected2.element.hasPointerCapture(selected2.pointerId))
      selected2.element.releasePointerCapture(selected2.pointerId);
  }, [stopBlockAutoScroll, suppressNextClick]);
  useEffect2(() => {
    const escape = (event) => {
      if (event.key === "Escape" && blockDrag.current) {
        event.preventDefault();
        cancelBlockDrag();
      }
    };
    window.addEventListener("keydown", escape);
    const blur = () => {
      cancelBlockDrag();
      drag.current = null;
      setDragPreview(null);
    };
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
      stopBlockAutoScroll();
      if (clickResetTimer.current !== null) window.clearTimeout(clickResetTimer.current);
    };
  }, [cancelBlockDrag, stopBlockAutoScroll]);
  const openWeekly = () => {
    setError("");
    setSettings(
      settings ? null : {
        duration: String(schedule.consultation_minutes),
        buffer: String(schedule.buffer_minutes),
        version: schedule.version,
        trading: Array.from({ length: 7 }, (_, index) => {
          const day_of_week = (index + 1) % 7;
          return {
            day_of_week,
            open_time: "09:00",
            close_time: "17:00",
            is_closed: day_of_week === 0 || day_of_week === 6,
            consult_duration_mins: 60,
            ...schedule.trading.find((h) => h.day_of_week === day_of_week)
          };
        })
      }
    );
  };
  const invalidHours = settings?.trading.find((h) => !h.is_closed && (!h.open_time || !h.close_time || hhmmToMin(h.open_time) >= hhmmToMin(h.close_time)));
  const selected = asDate(focusDate);
  const hours2 = effectiveHoursFor(selected, schedule.trading, schedule.overrides, schedule.state);
  const activeBlocks = blocksForDate(selected, schedule.blocks);
  const visits = schedule.appointments.filter((a) => a.appointment_date === focusDate);
  const allDay2 = activeBlocks.some((b) => hhmmToMin(b.start_time) === 0 && hhmmToMin(b.end_time) === 1440);
  const past = focusDate < today;
  const daily = simple && !timeline;
  const changeDay = (day) => {
    if (!validDate(day)) return;
    setConfirmation(null);
    setError("");
    navigate(day);
  };
  const dayLabel = (day) => asDate(day).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" });
  return <section className="availability-calendar" ref={root} aria-label="Firm availability">
      {preview && <div className="availability-preview-notice">
          <span className="availability-preview">
            Approval preview · changes stay in this preview
          </span>
        </div>}
      <Dialog3.Root
    open={!!settings}
    onOpenChange={(isOpen) => {
      if (!isOpen && !busy) {
        setSettings(null);
        setPendingSettings(null);
        setError("");
      }
    }}
  >
        <Dialog3.Portal>
          <PartnerDialogLayer
    overlayClassName="availability-dialog-backdrop"
    className="availability-dialog availability-settings-dialog"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      root.current?.querySelector(".availability-settings-trigger")?.focus({ preventScroll: true });
    }}
    onEscapeKeyDown={(e) => {
      if (busy) e.preventDefault();
    }}
    onPointerDownOutside={(e) => {
      if (busy) e.preventDefault();
    }}
  >
            <div className="availability-dialog-title">
              <Dialog3.Title>Weekly hours</Dialog3.Title>
              <Dialog3.Close aria-label="Close settings" disabled={busy}>
                <X2 size={18} />
              </Dialog3.Close>
            </div>
            <Dialog3.Description>{readOnly ? "Read only · " : ""}Set your usual week here. Use Block time for a one-off change.</Dialog3.Description>
            {!mobile && !preview && loadHistory && settings && !pendingSettings && <CalendarHistory key={schedule.firm_id} load={loadHistory} firmName={schedule.firm_name} />}
            {settings && pendingSettings ? <div>
                <p>
                  <strong>
                    Apply {pendingSettings.consultation_minutes}-minute consultations to all
                    existing clients?
                  </strong>
                </p>
                <p>
                  <strong>Warning:</strong> Existing appointments will use this length. Start times
                  stay unchanged. You may need to contact clients and reschedule any conflicts.
                </p>
                <p>Appointments that need attention will appear in the calendar’s review list.</p>
                {error && <div role="alert" className="availability-error">
                    {error}
                  </div>}
                <div className="availability-actions">
                  <button
    disabled={busy}
    onClick={() => {
      setPendingSettings(null);
      setError("");
    }}
  >
                    Back
                  </button>
                  <button
    className="availability-primary"
    disabled={busy || readOnly}
    onClick={() => void commit(
      { ...pendingSettings, apply_to_existing: true },
      settings.version,
      "Consultation lengths updated. Review any conflicts below."
    )}
  >
                    {busy ? "Saving…" : "Yes, update all appointments"}
                  </button>
                </div>
              </div> : settings && <form
    className="availability-settings-form"
    onChange={() => setError("")}
    onSubmit={(event) => {
      event.preventDefault();
      if (invalidHours) return;
      const command = {
        action: "settings",
        consultation_minutes: Number(settings.duration),
        buffer_minutes: Number(settings.buffer),
        trading: settings.trading
      };
      if (!mobile && command.consultation_minutes !== schedule.consultation_minutes) {
        try {
          applyScheduleCommand(schedule, { ...command, apply_to_existing: true });
          setError("");
          setPendingSettings(command);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Check settings.");
        }
      } else void commit(command, settings.version, "Settings saved.");
    }}
  >
                  <fieldset className="availability-operating-hours">
                    <legend>Open days</legend>
                    <p>Untick a day to close it every week.</p>
                    {settings.trading.map((h, day) => <div className="availability-operating-day" key={day}>
                        <label>
                          <input
    type="checkbox"
    checked={!h.is_closed}
    disabled={busy}
    onChange={(e) => setSettings({
      ...settings,
      trading: settings.trading.map(
        (row, i) => i === day ? { ...row, is_closed: !e.target.checked } : row
      )
    })}
  />
                          {[
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday"
  ][h.day_of_week]}
                        </label>
                        {h.is_closed ? <span>Closed</span> : <>
                            <label>
                              <span className="availability-sr-only">
                                {[
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday"
  ][h.day_of_week]}{" "}
                                from
                              </span>
                              <input
    type="time"
    required
    value={h.open_time.slice(0, 5)}
    disabled={busy}
    onChange={(e) => setSettings({
      ...settings,
      trading: settings.trading.map(
        (row, i) => i === day ? { ...row, open_time: e.target.value } : row
      )
    })}
  />
                            </label>
                            <label>
                              <span className="availability-sr-only">
                                {[
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday"
  ][h.day_of_week]}{" "}
                                until
                              </span>
                              <input
    type="time"
    required
    aria-invalid={invalidHours === h}
    value={h.close_time.slice(0, 5)}
    disabled={busy}
    onChange={(e) => setSettings({
      ...settings,
      trading: settings.trading.map(
        (row, i) => i === day ? { ...row, close_time: e.target.value } : row
      )
    })}
  />
                            </label>
                            {!readOnly && day === settings.trading.findIndex((row) => !row.is_closed && row.day_of_week >= 1 && row.day_of_week <= 5) && settings.trading.some((row) => !row.is_closed && row.day_of_week >= 1 && row.day_of_week <= 5 && (row.open_time.slice(0, 5) !== h.open_time.slice(0, 5) || row.close_time.slice(0, 5) !== h.close_time.slice(0, 5))) && <button
    type="button"
    className="availability-copy-hours"
    disabled={busy || !h.open_time || !h.close_time || h.open_time >= h.close_time}
    onClick={() => setSettings({
      ...settings,
      trading: settings.trading.map((row) => row.is_closed || row.day_of_week === 0 || row.day_of_week === 6 ? row : { ...row, open_time: h.open_time, close_time: h.close_time })
    })}
  >
                                Copy {["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"][h.day_of_week]}’s hours to other open weekdays
                              </button>}
                          </>}
                      </div>)}
                  </fieldset>
                  <label>
                    Consultation length{" "}
                    <span className="availability-input-unit">
                      <input
    aria-label="Consultation length in minutes"
    type="number"
    required
    min={5}
    max={240}
    step={1}
    value={settings.duration}
    onChange={(e) => setSettings({ ...settings, duration: e.target.value })}
    disabled={busy}
  />
                      <span>minutes</span>
                    </span>
                    <small>Time with each client.</small>
                  </label>
                  <label>
                    Buffer between clients{" "}
                    <span className="availability-input-unit">
                      <input
    aria-label="Buffer between clients in minutes"
    type="number"
    required
    min={0}
    max={180}
    step={1}
    value={settings.buffer}
    onChange={(e) => setSettings({ ...settings, buffer: e.target.value })}
    disabled={busy}
  />
                      <span>minutes</span>
                    </span>
                    <small>Added automatically. Use 0 for no buffer.</small>
                  </label>
                  <p>
                    {mobile ? "Consultation length applies to new bookings. Existing appointment times and lengths stay the same." : "Changing consultation length requires confirmation before existing appointments are updated."}
                  </p>
                  {invalidHours && <div role="alert" className="availability-error">
                      {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][invalidHours.day_of_week]} needs an end time after the start time.
                    </div>}
                  {error && <div className="availability-error" role="alert">{error}</div>}
                  <div className="availability-actions">
                    <button
    type="button"
    onClick={() => {
      setError("");
      setSettings(null);
      setPendingSettings(null);
    }}
    disabled={busy}
  >
                      Cancel
                    </button>
                    <button className="availability-primary" disabled={busy || readOnly || !!invalidHours}>
                      {busy ? "Saving…" : "Save settings"}
                    </button>
                  </div>
                </form>}
          </PartnerDialogLayer>
        </Dialog3.Portal>
      </Dialog3.Root>
      {simple && timeline && <button type="button" className="day-return" onClick={() => showTimeline(false)}><ChevronLeft size={17} />Back to availability</button>}
      {daily ? <div className="day-book">
          <div className="day-bar">
            <label>
              {selected.toLocaleDateString("en-AU", { month: "long", year: "numeric" })}
              <input aria-label="Go to date" type="date" value={focusDate} onChange={(e) => changeDay(e.target.value)} />
            </label>
            <button aria-label="Previous week" onClick={() => changeDay(addDays(focusDate, -7))}><ChevronLeft size={19} /></button>
            <button onClick={() => changeDay(today)}>Today</button>
            <button aria-label="Next week" onClick={() => changeDay(addDays(focusDate, 7))}><ChevronRight2 size={19} /></button>
          </div>
          <div className="day-picker" role="group" aria-label="Choose a day">
            {weekDays.map(({ label: label2, n }) => {
    const day = addDays(base, n);
    const hasBlocks = blocksForDate(asDate(day), schedule.blocks).length > 0;
    return <button
      key={day}
      onClick={() => changeDay(day)}
      aria-pressed={day === focusDate}
      aria-current={day === today ? "date" : void 0}
      aria-label={dayLabel(day) + (hasBlocks ? ", blocked time" : "")}
    >
                {label2}<b>{Number(day.slice(-2))}</b>{hasBlocks && <i />}
              </button>;
  })}
          </div>
          <div className="day-title">
            <h2>{dayLabel(focusDate)}</h2>
            <p>{past ? "Past date" : allDay2 ? "Blocked all day" : !hours2 || hours2.is_closed ? "Closed for bookings" : "Working hours · " + rangeLabel(hhmmToMin(hours2.open_time), hhmmToMin(hours2.close_time))}</p>
          </div>
          {!readOnly && !past && !allDay2 && <button className="day-add" disabled={busy} onClick={() => {
    const b = newBlock(focusDate);
    open("block", b.date, b.start, b.end);
  }}>Block time</button>}
          {past && <button className="day-add" onClick={() => changeDay(today)}>Return to today</button>}
          {message && <div className="day-result" role="status"><strong>{message}</strong>
            {undo && undo.version === schedule.version && <button aria-label="Undo last change" disabled={busy} onClick={() => void commit(undo.command, undo.version, "Last change undone.", true)}>Undo</button>}
          </div>}
          <div className="day-events">
            {[...visits.map((a) => {
    const start3 = hhmmToMin(a.appointment_time);
    return { start: start3, view: <div key={"visit" + a.id}><span>Consultation</span><strong>{rangeLabel(start3, start3 + appointmentDuration(a))}</strong></div> };
  }), ...activeBlocks.map((b) => {
    const start3 = hhmmToMin(b.start_time), end = hhmmToMin(b.end_time);
    return { start: start3, view: <button key={"block" + b.id} disabled={busy || readOnly || past} onClick={() => open("block", focusDate, minToHHMM(start3), minToHHMM(end), { id: b.id, recurring: b.is_recurring })}>
                <span>{b.is_recurring ? "Repeating block" : "Blocked"}</span><strong>{start3 === 0 && end === 1440 ? "All day" : rangeLabel(start3, end)}</strong>
                {!readOnly && !past && <ChevronRight2 size={17} />}
              </button> };
  })].sort((a, b) => a.start - b.start).map((item) => item.view)}
          </div>
          <div className="day-options">
            {!past && <button disabled={busy} onClick={() => hoursEditor(focusDate)}>Hours for this date<ChevronRight2 size={18} /></button>}
            <button className="availability-settings-trigger" disabled={busy} onClick={openWeekly}>Weekly hours<ChevronRight2 size={18} /></button>
            {editDates && <button disabled={busy} onClick={editDates}>Edit multiple dates<ChevronRight2 size={18} /></button>}
            <button disabled={busy} onClick={() => showTimeline(true)}>View timeline<ChevronRight2 size={18} /></button>
          </div>
        </div> : <>
      <div className="availability-toolbar">
        <div className="availability-date-navigation">
          <button aria-label={mobile ? `Previous ${columns} days` : "Previous week"} onClick={() => navigate(addDays(focusDate, -stepDays))}>
            <ChevronLeft size={18} />
          </button>
          <button className="availability-text-button" onClick={() => navigate(today)}>
            {mobile ? "Today" : "This week"}
          </button>
          <button aria-label={mobile ? `Next ${columns} days` : "Next week"} onClick={() => navigate(addDays(focusDate, stepDays))}>
            <ChevronRight2 size={18} />
          </button>
        </div>
        <label className="availability-date-jump">
          {!mobile && "Go to date"}
          <input
    type="date"
    aria-label="Go to date"
    value={focusDate}
    onChange={(e) => {
      if (validDate(e.target.value)) navigate(e.target.value);
    }}
  />
        </label>
        <div className="availability-toolbar-actions">
          <button
    className="availability-settings-trigger"
    aria-label="Weekly hours"
    aria-haspopup="dialog"
    aria-expanded={!!settings}
    onClick={openWeekly}
    disabled={busy}
  >
            <Settings2 size={15} />
            Weekly hours
          </button>
          {editDates && <button className="ac-edit-dates" onClick={editDates} disabled={busy}>Edit multiple dates</button>}
          {(!mobile || !!undo && undo.version === schedule.version) && <button
    aria-label="Undo last change"
    disabled={!undo || undo.version !== schedule.version || busy}
    onClick={() => undo && void commit(
      undo.command,
      undo.version,
      "Last change undone.",
      true
    )}
  >
            <RotateCcw size={15} />
            Undo
          </button>}
          <button
    className="availability-primary"
    disabled={busy}
    onClick={() => {
      const block = newBlock(focusDate);
      open("block", block.date, block.start, block.end);
    }}
  >
            Block time
          </button>
        </div>
      </div>
      <p className="availability-hint">
        {mobile ? "Tap a day to change its hours or a time to block it." : compact ? "Swipe across to see all seven days. Tap a time or block to edit it." : "Click or drag empty time to block it. Drag a block to move it; drag its edges to resize."}
      </p>
      <div className="availability-key" aria-label="Calendar key">
        <span>
          <i className="availability-key-booked" />
          Booked
        </span>
        <span>
          <i className="availability-key-blocked" />
          Blocked
        </span>
        <span>
          <i className="availability-key-buffer" />
          Buffer between clients
        </span>
      </div>
      {message && <div className="availability-message" role="status">
          <span>{message}</span>
          <button aria-label="Dismiss message" onClick={() => setConfirmation(null)}>
            <X2 size={14} />
          </button>
        </div>}
      </>}
      {error && !editor && !settings && <div className="availability-error" role="alert">
          {error}
          {onRefresh && <button onClick={refreshCalendar}>Refresh calendar</button>}
        </div>}
      {warnings.length > 0 && <div className="availability-warning">
          <strong>
            {warnings.length} appointment{warnings.length === 1 ? " needs" : "s need"} attention
          </strong>
          <button onClick={() => setReviewOpen(true)}>Review clients</button>
        </div>}
      <Dialog3.Root open={reviewOpen} onOpenChange={setReviewOpen}>
        <Dialog3.Portal>
          <PartnerDialogLayer
    overlayClassName="availability-dialog-backdrop"
    className="availability-dialog availability-review-dialog"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      root.current?.querySelector(".availability-warning button")?.focus({ preventScroll: true });
    }}
  >
            <div className="availability-dialog-title">
              <Dialog3.Title>Clients to review</Dialog3.Title>
              <Dialog3.Close aria-label="Close client review">
                <X2 size={18} />
              </Dialog3.Close>
            </div>
            <Dialog3.Description>
              Contact these clients to arrange new times where needed. Appointment start times have
              not changed.
            </Dialog3.Description>
            <ul>
              {warnings.map((w) => <li key={w.id}>{w.text}</li>)}
            </ul>
            <div className="availability-actions">
              <Dialog3.Close className="availability-primary">Done</Dialog3.Close>
            </div>
          </PartnerDialogLayer>
        </Dialog3.Portal>
      </Dialog3.Root>
      {!daily && <div
    className="availability-week-scroll"
    role="region"
    aria-label={mobile ? `Availability for ${columns} days` : "Weekly availability calendar"}
    tabIndex={0}
  >
        <div
    className="availability-week"
    style={{ "--availability-day-columns": `repeat(${columns},minmax(0,1fr))` }}
  >
          <div className="availability-day-heads">
            <div className="availability-axis-corner" />
            {dates.map((date) => {
    const h = effectiveHoursFor(
      asDate(date),
      schedule.trading,
      schedule.overrides,
      schedule.state
    );
    const off = blocksForDate(asDate(date), schedule.blocks).some((b) => hhmmToMin(b.start_time) === 0 && hhmmToMin(b.end_time) === 1440);
    return <button
      key={date}
      aria-current={date === focusDate ? "date" : void 0}
      aria-label={`Edit working hours for ${formatDay(date)}`}
      disabled={date < today || busy}
      onClick={() => hoursEditor(date)}
    >
                  <strong>
                    {asDate(date).toLocaleDateString("en-AU", { weekday: "short", day: "numeric" })}
                  </strong>
                  <span>
                    {off ? "Day off" : h && !h.is_closed ? rangeLabel(hhmmToMin(h.open_time), hhmmToMin(h.close_time)) : "Closed"}
                    {!mobile && date >= today ? " · Edit hours" : ""}
                  </span>
                </button>;
  })}
          </div>
          <div
    className="availability-time-grid"
    style={{ height: (lastMinute - firstMinute) * scale }}
  >
            <div className="availability-axis" aria-hidden="true">
              {Array.from({ length: Math.ceil((lastMinute - firstMinute) / 30) }, (_, i) => {
    const minute = firstMinute + i * 30;
    return <span
      key={minute}
      className={minute % 60 === 0 ? "availability-hour-label" : "availability-half-hour-label"}
      style={{ top: i * 30 * scale }}
    >
                    {calendarTimeLabel(minute)}
                  </span>;
  })}
            </div>
            {dates.map((date) => {
    const hours3 = effectiveHoursFor(
      asDate(date),
      schedule.trading,
      schedule.overrides,
      schedule.state
    );
    const working = hours3 && !hours3.is_closed;
    const startInterval = hours3?.consult_duration_mins ?? 15;
    const lastStart = working ? hhmmToMin(hours3.open_time) + Math.floor(
      (hhmmToMin(hours3.close_time) - hhmmToMin(hours3.open_time) - schedule.consultation_minutes) / startInterval
    ) * startInterval : null;
    const booked = schedule.appointments.filter((a) => a.appointment_date === date).sort((a, b) => hhmmToMin(a.appointment_time) - hhmmToMin(b.appointment_time));
    const layout = dayLayouts.find((day) => day.date === date).layout;
    const laneStyle = (id) => {
      const item = layout.get(id);
      return {
        left: `calc(${item.lane * 100 / item.lanes}% + 5px)`,
        right: "auto",
        width: `calc(${100 / item.lanes}% - 10px)`
      };
    };
    return <div
      className="availability-day"
      key={date}
      data-date={date}
      aria-label={formatDay(date)}
      onPointerDown={(e) => pointerDown(e, date)}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={() => {
        drag.current = null;
        setDragPreview(null);
      }}
    >
                  {working && <div
      className="availability-work"
      style={position(hhmmToMin(hours3.open_time), hhmmToMin(hours3.close_time))}
    />}
                  {!working && <div className="availability-closed">Blocked</div>}
                  {working && <>
                      {hhmmToMin(hours3.open_time) > firstMinute && <div className="availability-outside">Blocked</div>}
                      {freeIntervals(schedule, date).flatMap(
      ([start3, end]) => Array.from({ length: Math.ceil((end - start3) / 30) }, (_, i) => {
        const minute = start3 + i * 30, until = Math.min(minute + 30, end);
        return <button
          key={minute}
          className="availability-event availability-empty"
          style={position(minute, until)}
          data-minute={minute}
          data-until={until}
          aria-label={`Block time on ${formatDay(date)} at ${timeLabel(minute)}`}
          disabled={date < today || busy}
          onClick={() => {
            if (!suppressClick.current)
              open("block", date, minToHHMM(minute), minToHHMM(until));
          }}
        >
                              <span>{calendarRangeLabel(minute, until)}</span>
                            </button>;
      })
    )}
                      {blockedStartBands(schedule, date).map(([start3, end]) => <div
      className="availability-event availability-before-block"
      key={start3}
      style={position(start3, end)}
      aria-label="Would overlap blocked time"
    >
                          {(end - start3) * scale >= 30 && <strong>Would overlap blocked time</strong>}
                        </div>)}
                      {lastStart !== null && freeIntervals(schedule, date).map(
      ([start3, end]) => [
        Math.max(start3, lastStart + startInterval),
        Math.min(end, hhmmToMin(hours3.close_time))
      ]
    ).filter(([start3, end]) => end > start3).map(([start3, end]) => <div
      key={`closing:${start3}`}
      className="availability-event availability-before-block availability-closing-buffer"
      style={position(start3, end)}
      aria-label={lastStart < hhmmToMin(hours3.open_time) ? "No appointment fits" : `Last appointment: ${timeLabel(lastStart)}`}
    >
                              {(end - start3) * scale >= 30 && <strong>
                                  {lastStart < hhmmToMin(hours3.open_time) ? "No appointment fits" : `Last appointment: ${timeLabel(lastStart)}`}
                                </strong>}
                            </div>)}
                      {hhmmToMin(hours3.close_time) < lastMinute && <button
      className="availability-finish"
      style={{ top: (hhmmToMin(hours3.close_time) - firstMinute) * scale }}
      onClick={() => hoursEditor(date)}
      disabled={date < today || busy}
    >
                          Finish work · {timeLabel(hhmmToMin(hours3.close_time))}
                        </button>}
                    </>}
                  {booked.map((a) => {
      const from = hhmmToMin(a.appointment_time), until = from + appointmentDuration(a);
      return <div key={a.id}>
                        <button
        className="availability-event availability-booked"
        data-short={until - from < 30 || void 0}
        data-compact={mobile && until - from <= 30 || void 0}
        style={{ ...position(from, until), ...laneStyle(`appointment:${a.id}`) }}
        aria-label={`${a.client_name || "Booked client"}, ${formatDay(date)} ${rangeLabel(from, until)}`}
        onClick={() => open("appointment", date, minToHHMM(from), minToHHMM(until), {
          client: a.client_name ?? void 0,
          minutes: appointmentDuration(a)
        })}
      >
                          <strong>{a.client_name || "Booked client"}</strong>
                          <span>{mobile ? phoneRangeLabel(from, until) : rangeLabel(from, until)}</span>
                        </button>
                      </div>;
    })}
                  {mergeCalendarBands(booked.flatMap((a) => clientBufferBands(schedule, a))).map(
      ([bufferStart, bufferEnd]) => <button
        key={`buffer:${bufferStart}`}
        className="availability-event availability-buffer"
        style={position(bufferStart, bufferEnd)}
        aria-label={`Buffer between clients ${rangeLabel(bufferStart, bufferEnd)}`}
        onClick={() => open("buffer", date, minToHHMM(bufferStart), minToHHMM(bufferEnd))}
      >
                        {(bufferEnd - bufferStart) * scale >= 24 && <strong>Buffer between clients</strong>}
                        {(bufferEnd - bufferStart) * scale >= 44 && <span>{rangeLabel(bufferStart, bufferEnd)}</span>}
                      </button>
    )}
                  {blocksForDate(asDate(date), schedule.blocks).map((block, i) => {
      const from = hhmmToMin(block.start_time), until = hhmmToMin(block.end_time);
      const disabled = date < today || busy;
      const edit = () => {
        if (!disabled && !suppressClick.current)
          open("block", date, minToHHMM(from), minToHHMM(until), {
            id: block.id,
            recurring: block.is_recurring
          });
      };
      return <div
        key={block.id ?? i}
        data-short={until - from < 30 || void 0}
        data-compact={mobile && until - from <= 30 || void 0}
        className={`availability-event availability-blocked${blockPreview && blockPreview.id === block.id && blockPreview.sourceDate === date ? " availability-drag-origin" : ""}`}
        style={{ ...position(from, until), ...laneStyle(`block:${i}`) }}
        onClick={edit}
        onPointerDown={(e) => startBlockDrag(e, block.id, date, from, until, block.is_recurring)}
        onPointerMove={moveBlockDrag}
        onPointerUp={finishBlockDrag}
        onPointerCancel={cancelBlockDrag}
        onLostPointerCapture={cancelBlockDrag}
      >
                        <button
        className="availability-block-body"
        disabled={disabled}
        aria-label={`Blocked ${formatDay(date)} ${rangeLabel(from, until)}. Drag to move or click to edit.`}
      >
                          <strong>Blocked</strong>
                          {(until - from) * scale >= 40 && <span>{mobile ? phoneRangeLabel(from, until) : calendarRangeLabel(from, until)}</span>}
                          {!disabled && <GripVertical
        className="availability-block-grip"
        size={18}
        aria-hidden="true"
      />}
                        </button>
                        {!disabled && block.id && ["start", "end"].map((edge) => <button
        key={edge}
        className={`availability-resize availability-resize-${edge}`}
        data-resize={edge}
        aria-label={`Change ${edge} of blocked time on ${formatDay(date)}`}
        title={`Drag to change ${edge} time`}
      >
                              <span />
                            </button>)}
                      </div>;
    })}
                  {dragPreview?.date === date && <div
      className="availability-event availability-selection"
      style={position(dragPreview.from, dragPreview.to)}
    >
                      {calendarRangeLabel(dragPreview.from, dragPreview.to)}
                    </div>}
                  {blockPreview?.date === date && <div
      className={`availability-event availability-selection availability-block-preview${blockPreview.error ? " availability-invalid-drop" : ""}`}
      style={position(blockPreview.from, blockPreview.until)}
    >
                      <strong>Blocked</strong>
                      <span>{calendarRangeLabel(blockPreview.from, blockPreview.until)}</span>
                    </div>}
                </div>;
  })}
          </div>
        </div>
        {blockPreview && <div
    className={`availability-drag-feedback${blockPreview.error ? " availability-invalid-drop" : ""}`}
    role="status"
  >
            {blockPreview.error || `${formatDay(blockPreview.date)} · ${calendarRangeLabel(blockPreview.from, blockPreview.until)}${busy ? " · Saving…" : " · Release to save"}`}
          </div>}
      </div>}
      <Dialog3.Root
    open={!!editor}
    onOpenChange={(isOpen) => {
      if (!isOpen && !busy) {
        practiceCancel?.();
        onQuickClose?.(false);
        setEditor(null);
        setError("");
      }
    }}
  >
        <Dialog3.Portal>
          <PartnerDialogLayer
    overlayClassName="availability-dialog-backdrop"
    className="availability-dialog"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      if (document.querySelector(".availability-settings-dialog")) return;
      const target = editorTrigger.current?.isConnected ? editorTrigger.current : root.current?.querySelector(".availability-week-scroll");
      target?.focus({ preventScroll: true });
    }}
    onEscapeKeyDown={(e) => {
      if (busy) e.preventDefault();
    }}
    onPointerDownOutside={(e) => {
      if (busy) e.preventDefault();
    }}
  >
            {editor && <>
                <div className="availability-dialog-title">
                  <Dialog3.Title>
                    {editor.kind === "hours" ? "Working hours" : editor.kind === "buffer" ? "Buffer between clients" : editor.kind === "appointment" ? "Booked consultation" : editor.id ? "Blocked" : "Block time"}
                  </Dialog3.Title>
                  <Dialog3.Close disabled={busy} aria-label="Close editor">
                    <X2 size={18} />
                  </Dialog3.Close>
                </div>
                <Dialog3.Description>{readOnly ? "Read only · " : ""}{practiceCancel ? "Demo only · We’ve selected 11 am to noon. Tap Block time to try it. Your firm’s calendar won’t change." : editor.kind === "block" ? "Choose the date and time to keep free." : formatDay(editor.date)}</Dialog3.Description>
                {editor.kind === "appointment" ? <>
                    <p>{editor.client || "Booked client"}</p>
                    <p>
                      {rangeLabel(hhmmToMin(editor.start), hhmmToMin(editor.end))} ·{" "}
                      {editor.minutes} minutes
                    </p>
                    <p className="availability-help">
                      Appointment start times change only when you reschedule.
                    </p>
                    <Dialog3.Close>Close</Dialog3.Close>
                  </> : editor.kind === "buffer" ? <>
                    <p>{rangeLabel(hhmmToMin(editor.start), hhmmToMin(editor.end))}</p>
                    <p className="availability-help">Added automatically between clients.</p>
                    <button
    onClick={() => {
      setEditor(null);
      setSettings({
        duration: String(schedule.consultation_minutes),
        buffer: String(schedule.buffer_minutes),
        version: schedule.version,
        trading: Array.from({ length: 7 }, (_, index) => {
          const day_of_week = (index + 1) % 7;
          return {
            day_of_week,
            open_time: "09:00",
            close_time: "17:00",
            is_closed: day_of_week === 0 || day_of_week === 6,
            consult_duration_mins: 60,
            ...schedule.trading.find((h) => h.day_of_week === day_of_week)
          };
        })
      });
    }}
  >
                      Change buffer length
                    </button>
                  </> : <ScheduleEditor
    readOnly={readOnly}
    key={`${editor.kind}:${editor.id ?? "new"}:${editor.date}`}
    editor={editor}
    schedule={schedule}
    busy={busy}
    error={error}
    onCancel={() => {
      practiceCancel?.();
      onQuickClose?.(false);
      setEditor(null);
      setError("");
    }}
    onCommit={(command) => void commit(
      command,
      editor.version,
      command.action === "unblock" ? "Time unblocked." : editor.kind === "hours" ? "Working hours saved." : "Time blocked."
    )}
    onRefresh={onRefresh ? refreshCalendar : void 0}
  />}
              </>}
          </PartnerDialogLayer>
        </Dialog3.Portal>
      </Dialog3.Root>
    </section>;
}
function ScheduleEditor({
  editor,
  readOnly,
  schedule,
  busy,
  error,
  onCancel,
  onCommit,
  onRefresh
}) {
  const [date, setDate] = useState3(editor.date);
  const [start3, setStart] = useState3(editor.start);
  const [end, setEnd] = useState3(editor.end);
  const [closed, setClosed] = useState3(false);
  const lastStart = useRef3(editor.start === "00:00" && editor.end === "24:00" ? "09:00" : editor.start);
  const [repeat, setRepeat] = useState3(false);
  const [until, setUntil] = useState3(addDays(editor.date, 28));
  const [weekdays, setWeekdays] = useState3([]);
  const [scope, setScope] = useState3("date");
  const isHours = editor.kind === "hours";
  let command, validation = "";
  try {
    if (!validDate(date)) throw new Error("Choose a date.");
    if (date < sydneyTodayISO()) throw new Error("Choose today or a future date.");
    const dates = editor.id ? [date] : datesForEdit(date, weekdays, repeat ? until : void 0);
    command = isHours ? { action: "hours", dates, start: start3, end, closed } : {
      action: "block",
      dates,
      start: start3,
      end,
      id: editor.id,
      scope,
      ...editor.id && scope === "date" ? { source_date: editor.date } : {}
    };
    applyScheduleCommand(schedule, command);
  } catch (failure) {
    validation = failure instanceof Error ? failure.message : "Check the selected times.";
  }
  function changeStart(value) {
    if (!isHours && end !== "24:00") {
      const length = hhmmToMin(end) - hhmmToMin(start3), next = hhmmToMin(value);
      if (Number.isFinite(next) && length > 0) setEnd(minToHHMM(Math.min(1440, next + length)));
    }
    setStart(value);
  }
  return <form
    onSubmit={(event) => {
      event.preventDefault();
      if (!readOnly && command && !validation) onCommit(command);
    }}
  >
      {!isHours && <label>
          Date
          <input
    type="date"
    value={date}
    min={sydneyTodayISO()}
    required
    onChange={(e) => setDate(e.target.value)}
    disabled={busy || editor.recurring && scope === "series"}
  />
        </label>}
      {isHours && <label className="availability-checkbox">
          <input
    type="checkbox"
    checked={closed}
    onChange={(e) => setClosed(e.target.checked)}
    disabled={busy}
  />
          Block the whole day
        </label>}
      {!closed && <div className="availability-time-inputs">
          <label>
            {isHours ? "Start work" : "From"}
            <input
    type="time"
    value={start3}
    step={900}
    required
    onChange={(e) => changeStart(e.target.value)}
    disabled={busy}
  />
          </label>
          <label>
            {isHours ? "Finish work" : "Until"}
            {end === "24:00" ? <div className="availability-end-day">
                End of day{" "}
                <button type="button" aria-label="Change end time" onClick={() => setEnd("23:45")} disabled={busy}>
                  Change
                </button>
              </div> : <input
    type="time"
    value={end}
    step={900}
    required
    onChange={(e) => setEnd(e.target.value)}
    disabled={busy}
  />}
          </label>
        </div>}
      {!isHours && <div className="availability-shortcuts">
          {[
    { label: "30 min", length: 30 },
    { label: "1 hour", length: 60 },
    { label: "Rest of day", length: 1440 },
    { label: "All day", length: 0 }
  ].map((option) => <button
    type="button"
    key={option.label}
    disabled={busy}
    aria-pressed={option.length === 0 ? start3 === "00:00" && end === "24:00" : option.length === 1440 ? end === "24:00" && start3 !== "00:00" : end !== "24:00" && hhmmToMin(end) - hhmmToMin(start3) === option.length}
    onClick={() => {
      if (option.length === 0) {
        if (start3 !== "00:00") lastStart.current = start3;
        setStart("00:00");
        setEnd("24:00");
        return;
      }
      const from = start3 === "00:00" && end === "24:00" ? lastStart.current : start3;
      setStart(from);
      setEnd(option.length === 1440 ? "24:00" : minToHHMM(Math.min(1440, hhmmToMin(from) + option.length)));
    }}
  >
              {option.label}
            </button>)}
        </div>}
      <p className="availability-help">
        {isHours ? "Allow time for all booked consultations to finish." : "This won’t move any booked consultations."}
      </p>
      {editor.recurring ? <label>
          Apply to
          <select
    value={scope}
    onChange={(e) => setScope(e.target.value)}
    disabled={busy}
  >
            <option value="date">Only this date</option>
            <option value="series">All repeats</option>
          </select>
        </label> : !editor.id && <details className="availability-repeat">
            <summary>{isHours ? "Copy or repeat these hours" : "Repeat this block"}</summary>
            {isHours && <>
                <p>Also use these hours on:</p>
                <div className="availability-weekdays">
                  {weekDays.map((day) => <button
    type="button"
    key={day.n}
    disabled={busy || day.n === asDate(date).getDay()}
    aria-pressed={day.n === asDate(date).getDay() || weekdays.includes(day.n)}
    onClick={() => setWeekdays(
      weekdays.includes(day.n) ? weekdays.filter((n) => n !== day.n) : [...weekdays, day.n]
    )}
  >
                      {day.label}
                    </button>)}
                </div>
              </>}
            <label className="availability-checkbox">
              <input
    type="checkbox"
    checked={repeat}
    onChange={(e) => setRepeat(e.target.checked)}
    disabled={busy}
  />
              Repeat every week
            </label>
            {repeat && <label>
                Repeat until
                <input
    type="date"
    required
    min={date}
    max={addDays(date, 365)}
    value={until}
    onChange={(e) => setUntil(e.target.value)}
    disabled={busy}
  />
              </label>}
            <p className="availability-help">
              {isHours ? "Existing blocks and closed dates stay as they are." : "You can edit each repeated date separately."}
            </p>
          </details>}
      {(validation || error) && <div className="availability-error" role="alert">
          {validation || error}
          {error && onRefresh && <button type="button" onClick={onRefresh}>
              Refresh calendar
            </button>}
        </div>}
      <div className="availability-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button className="availability-primary" disabled={busy || !!validation || readOnly}>
          {busy ? "Saving…" : isHours ? "Save working hours" : editor.id ? "Save changes" : "Block time"}
        </button>
      </div>
      {editor.id && <button
    type="button"
    className="availability-unblock"
    disabled={busy || readOnly}
    onClick={() => onCommit({ action: "unblock", id: editor.id, date: editor.date, scope })}
  >
          {editor.recurring && scope === "series" ? "Unblock all repeats" : "Unblock this time"}
        </button>}
    </form>;
}

// src/legal/components/firm-portal/PackRequest.tsx
import { useEffect as useEffect3, useRef as useRef4, useState as useState4 } from "react";
import { Check as Check2, CheckCircle2, Plus, X as X3 } from "lucide-react";

// src/legal/lib/pack-request.ts
var packSizes = [10, 20, 40, 50];
function validPackSize(value) {
  return packSizes.some((n) => n === value);
}

// src/legal/components/firm-portal/PackRequest.tsx
function PackRequest(props) {
  const [open, show] = useState4(false);
  return <>
      <button
    type="button"
    className="credit-request-open"
    disabled={props.disabled}
    onClick={() => show(true)}
  >
        <Plus size={17} aria-hidden="true" />
        Add pack
      </button>
      {open && <RequestSheet {...props} key={props.firmId} close={() => show(false)} />}
    </>;
}
function RequestSheet({
  firmId,
  balance: balance2,
  send,
  close,
  test,
  simulate,
  ownerRequest,
  practice
}) {
  const modal = useRef4(null);
  const busy = useRef4(false);
  const key2 = "prominent.pack-request.v1." + firmId;
  const [draft] = useState4(() => {
    if (practice || simulate) return null;
    try {
      const value = JSON.parse(localStorage.getItem(key2) ?? "null");
      if (value?.firmId === firmId && validPackSize(value.quantity) && typeof value.requestId === "string")
        return value;
    } catch {
    }
    return null;
  });
  const [choice, select] = useState4(draft?.quantity ?? null);
  const [submission, setSubmission] = useState4(draft);
  const [error, warn] = useState4(false);
  const [existing, setExisting] = useState4(false);
  const [saving, save] = useState4(false);
  const [practised, finishPractice] = useState4(null);
  const [receipt, confirm2] = useState4(null);
  useEffect3(() => {
    const node = modal.current;
    node.showModal();
    return () => node.close();
  }, []);
  async function submit() {
    if (busy.current || choice === null || receipt) return;
    if (practice) {
      practice(choice);
      return;
    }
    if (simulate) {
      try {
        localStorage.removeItem(key2);
      } catch {
      }
      finishPractice(choice);
      return;
    }
    busy.current = true;
    save(true);
    warn(false);
    try {
      const data = submission ?? {
        firmId,
        quantity: choice,
        requestId: crypto.randomUUID()
      };
      setSubmission(data);
      try {
        localStorage.setItem(key2, JSON.stringify(data));
      } catch {
      }
      const result = await send(data);
      if (!result?.id || result.quantity !== data.quantity) throw Error();
      try {
        localStorage.removeItem(key2);
      } catch {
      }
      confirm2(result);
      window.dispatchEvent(new Event("pack-requests-changed"));
    } catch (error) {
      if (error instanceof Error && error.message==="PACK_PENDING") {
        try { localStorage.removeItem(key2); } catch { /* Private browsing. */ }
        setExisting(true);
      }
      warn(true);
    } finally {
      save(false);
      busy.current = false;
    }
  }
  return <dialog
    ref={modal}
    className="credit-request"
    data-state="open"
    role="dialog"
    aria-labelledby="pack-heading"
    onClick={(e) => {
      if (e.target === e.currentTarget && !busy.current) close();
    }}
    onCancel={(e) => {
      e.preventDefault();
      if (!busy.current) close();
    }}
  >
      <div className="cr-sheet">
        <header>
          <h2 id="pack-heading">
            {practised ? "Practice complete" : receipt ? "Request received" : "Add a pack"}
          </h2>
          <button
    aria-label="Close pack request"
    onClick={close}
    disabled={saving}
  >
            <X3 size={19} />
          </button>
        </header>
        {practised ? <div role="status" className="cr-confirm">
            <CheckCircle2 size={37} aria-hidden="true" />
            <strong>You selected {practised} credits</strong>
            <p>No request or email was sent. Your balance is unchanged.</p>
            <button className="cr-primary" onClick={close}>
              Done
            </button>
          </div> : receipt ? <div role="status" className="cr-confirm">
            <CheckCircle2 size={37} aria-hidden="true" />
            <strong>{receipt.quantity} consultation credits requested</strong>
            <p>
              {receipt.test ? "Saved as a test request. No email was sent." : ownerRequest ? "Saved in Owner activity for follow-up." : "BOLD will contact your firm to confirm the order."}{" "}
              Your balance is unchanged.
            </p>
            <button className="cr-primary" onClick={close}>
              Done
            </button>
          </div> : <>
            <p>
              {Math.abs(balance2)}{" "}
              {Math.abs(balance2) === 1 ? "credit" : "credits"}{" "}
              {balance2 < 0 ? "owing" : "available"} · One credit per attended
              consultation
            </p>
            <fieldset disabled={saving || !!submission}>
              <legend>Choose a pack size</legend>
              <div className="cr-sizes">
                {packSizes.map((n) => <button
    key={n}
    type="button"
    aria-pressed={choice === n}
    onClick={() => select(n)}
  >
                    <b>{n}</b> credits{" "}
                    {choice === n && <Check2 size={16} aria-hidden="true" />}
                  </button>)}
              </div>
            </fieldset>
            <p>
              {practice || simulate ? "Demo only. Choose a size, then tap Practise request. No email will be sent." : test ? "This test request stays in the app. No email will be sent." : ownerRequest ? "Your request will appear in Owner activity. No email will be sent." : "BOLD will review your request and contact you to confirm."}{" "}
              No payment is taken and no credits are added when you submit.
            </p>
            {(error || submission && !saving) && <p role="alert">
                {existing ? "There is already a pack request for your firm. No further request was sent." :
                  "Submission has not been confirmed. Retry the same request to avoid duplicates."}
              </p>}
            <button
    className="cr-primary"
    onClick={() => void submit()}
    disabled={existing || saving || choice === null}
  >
              {saving ? "Submitting…" : submission ? "Retry request" : practice || simulate ? "Practise request" : "Submit request"}
            </button>
          </>}
      </div>
    </dialog>;
}

// src/legal/components/firm-portal/PartnerGuide.tsx
import { useLayoutEffect as useLayoutEffect3, useRef as useRef5, useState as useState5 } from "react";
import {
  BookOpen,
  ChevronRight as ChevronRight3,
  ChevronLeft as ChevronLeft2,
  X as X4,
  CheckCircle2 as CheckCircle22
} from "lucide-react";
function cue(g) {
  const when = (/* @__PURE__ */ new Date(g.day + "T12:00:00Z")).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC"
  });
  const missed = g.attendance === "noshow";
  const lessons = [
    [
      1,
      "Find a booking",
      "Find the blue dot under " + when + " and tap the date. These are sample clients. Your calendar and credits won’t change.",
      "[data-example-day]"
    ],
    [
      2,
      "Block an hour",
      "You need 11 am to noon free. Tap Block time. John Citizen’s example booking is at 2 pm.",
      ".pp-block"
    ],
    [
      2,
      "Choose a time",
      "Check the start and end times, then tap Block time.",
      ""
    ],
    [
      3,
      "Time blocked",
      (g.blocked === "11:00–12:00" ? "11 am to noon" : g.blocked) + " is blocked. John Citizen’s 2 pm booking stays in place.",
      "[data-nav=Consults]"
    ],
    [
      3,
      "Find a past consultation",
      "Upcoming shows future bookings. Tap Due to find the consultations that still need an attendance decision.",
      "[data-due]"
    ],
    [
      3,
      "Open the client file",
      "Alex had a consultation yesterday. Tap Alex Example to read the handover before recording attendance.",
      ".pp-visit"
    ],
    [
      4,
      "Read the handover",
      "Scroll through Alex’s handover, then tap Back to attendance at the bottom.",
      "[data-handover]"
    ],
    [
      4,
      "Record the outcome",
      "Choose Showed up to add optional notes, or No show if Alex missed the appointment. Confirm your choice.",
      ".pg-attendance"
    ],
    [
      5,
      missed ? "The credit has been returned" : "Attendance recorded",
      missed ? "A no-show returns the reserved credit. Check your available balance in Reports." : "Alex’s reserved credit has been used. Check your available balance in Reports.",
      "[data-nav=Reports]"
    ],
    [
      5,
      "Request more credits",
      "Your available balance is at the top. Tap Add pack and try choosing a size. Nothing will be ordered.",
      ".credit-request-open"
    ],
    [
      6,
      "Check your updates",
      (g.quantity ? g.quantity + " credits selected in the demo. No order was placed. " : "") + "Tap the bell, then close it. You’ll stay on this page.",
      "[data-bell]"
    ],
    [
      7,
      "Demo complete",
      "Your bookings and credits haven’t changed. Finish to return to your firm’s Consults.",
      ""
    ]
  ];
  return lessons[g.step];
}
function PartnerGuide({
  guide: g,
  calendar
}) {
  const ref = useRef5(null);
  const lesson = cue(g);
  const step = g.step;
  useLayoutEffect3(() => {
    const bar = ref.current;
    const root = bar?.closest(".partner-phone");
    if (!bar || !root || !g.active) return;
    const target = lesson[3] ? root.querySelector(lesson[3]) : null;
    const muted = [];
    root.querySelectorAll("button,select,input,summary,a,textarea").forEach((el) => {
      if (bar.contains(el) || target?.contains(el) || el.closest("dialog,.pp-notices,.pg-attendance,.availability-dialog"))
        return;
      el.inert = true;
      muted.push(el);
    });
    let cleanup;
    if (target) {
      target.classList.add("pg-target");
      if (target.matches("button"))
        target.setAttribute("aria-describedby", "pg-direction");
      const reveal = () => {
        if (!target.isConnected || step === 6) return;
        const rect = target.getBoundingClientRect();
        const top = bar.getBoundingClientRect().bottom;
        if (step === 3) {
          const day = root.querySelector(".pp-day");
          if (day)
            window.scrollBy(
              0,
              Math.max(0, day.getBoundingClientRect().top - top - 35)
            );
        } else if (!target.closest(".pp-nav") && (rect.bottom > window.innerHeight - 108 || rect.top < top + 8)) {
          const y = step === 0 ? window.innerHeight - 110 - rect.height : top + 24;
          window.scrollBy(0, rect.top - Math.max(y, top + 12));
        }
      };
      reveal();
      const frame = requestAnimationFrame(reveal);
      window.addEventListener("resize", reveal);
      window.visualViewport?.addEventListener("resize", reveal);
      cleanup = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("resize", reveal);
        window.visualViewport?.removeEventListener("resize", reveal);
      };
    }
    return () => {
      cleanup?.();
      target?.classList.remove("pg-target");
      target?.removeAttribute("aria-describedby");
      muted.forEach((el) => el.inert = false);
    };
  }, [step]);
  if (!g.active)
    return calendar && (g.offering || g.resume >= 0) ? <div className="pg-start">
        <button onClick={() => g.start()}>
          <BookOpen size={19} />
          {g.resume >= 0 ? "Resume demo" : "Try the app demo"}
          <ChevronRight3 size={17} />
        </button>
        <button aria-label="Dismiss demo offer" onClick={g.dismiss}>
          <X4 size={18} />
        </button>
      </div> : null;
  const [part, title2, body] = lesson;
  return <div className="pg-coach" ref={ref}>
      <div className="pg-top">
        {step > 0 && step < 11 && <button
    aria-label="Previous demo step"
    onClick={() => g.setStep(step === 3 ? 1 : step === 8 ? 5 : step - 1)}
  >
            <ChevronLeft2 size={18} />
          </button>}
        <span>Demo · {part} of 7</span>
        {step < 11 && <button onClick={() => g.setStep(-1)}>Pause</button>}
        {step < 11 && <button onClick={() => g.finish()}>Exit demo</button>}
      </div>
      <div className="pg-track" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => <i key={i} className={i < part ? "filled" : ""} />)}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2>
          {step === 11 && <CheckCircle22 size={20} />}
          {title2}
        </h2>
        <p id="pg-direction">{body}</p>
      </div>
      {(step === 3 || step === 8) && <button className="pg-finish" onClick={() => g.setStep(step + 1)}>
          {step === 3 ? "Next · Find a past consultation" : "Next · View reports"}
          <ChevronRight3 size={17} />
        </button>}
      {step === 11 && <button className="pg-finish" onClick={() => g.finish()}>
          Finish demo <ChevronRight3 size={17} />
        </button>}
    </div>;
}
function PracticeFile({ guide: g }) {
  const [review, select] = useState5(null);
  const [notes, write] = useState5("");
  const [signed, sign] = useState5(false);
  return <section className="pg-file">
      <h2>Alex Example</h2>
      <p>Yesterday · 10:00 am · City office</p>
      {g.step === 6 ? <>
          <div className="pg-brief">
            <b>Client handover · Fictional example</b>
            <p>Alex wants to keep the family home so the children can stay at their school. The first question is whether Alex could refinance and buy out the other party’s share.</p>
            <b>Relationship and children</b>
            <p>Together 12 years, married for 9. Separated four months ago. The children, aged 7 and 10, live with Alex during the week. Weekend arrangements are informal.</p>
            <b>Property and finances</b>
            <p>Alex estimates the home is worth $1.45 million with $550,000 owing. That leaves about $900,000 in home equity. Joint savings are about $35,000. Super balances and other debts still need checking.</p>
            <b>What’s happening now</b>
            <p>The other party has asked to list the house next month. Alex says nothing has been signed and no court dates are set. Both parties are still paying the mortgage.</p>
            <b>For the consultation</b>
            <p>Alex wants to compare a buyout with a sale and understand fees and timing. Alex will bring the latest mortgage statement, bank statements and a recent agent appraisal.</p>
          </div>
          <button data-handover onClick={() => g.setStep(7)}>
            Back to attendance <ChevronRight3 size={18} />
          </button>
        </> : <>
          <div className="pg-attendance">
            {review ? <AttendanceReview
    review={review}
    attendanceNotes={notes}
    setAttendanceNotes={write}
    savingShow={false}
    signed={signed}
    setSigned={sign}
    back={() => select(null)}
    confirm={() => g.record(
      review === "absent" ? "noshow" : signed ? "signed" : "show"
    )}
  /> : <AttendanceChoice setReview={select} />}
          </div>
        </>}
    </section>;
}

// src/legal/components/firm-portal/usePartnerGuide.ts
init_firm_schedule();
init_slot_generation();
init_timezone();
import { useState as useState6 } from "react";
function sample() {
  const today = sydneyTodayISO();
  const trading = Array.from({ length: 7 }, (_, i) => ({
    day_of_week: i,
    is_closed: i === 0 || i === 6,
    open_time: "09:00",
    close_time: "17:00",
    consult_duration_mins: 60
  }));
  let day = addDays(today, 1);
  for (let i = 0; i < 31; i++) {
    const hours2 = effectiveHoursFor(asDate(day), trading, [], "NSW");
    if (hours2 && !hours2.is_closed) break;
    day = addDays(day, 1);
  }
  const rows = ["Alex Example", "John Citizen"].map((name, i) => ({
    firm_id: "walkthrough",
    id: "example-" + i,
    appointment_date: i ? day : addDays(today, -1),
    appointment_time: i ? "14:00" : "10:00",
    consultation_duration_minutes: 60,
    location_name: "City office",
    client_name: name,
    status: "booked",
    outcome: null
  }));
  const schedule = {
    firm_id: "walkthrough",
    firm_name: "Demo firm",
    state: "NSW",
    consultation_minutes: 60,
    buffer_minutes: 15,
    trading,
    overrides: [],
    appointments: rows,
    blocks: [],
    version: "practice"
  };
  return { rows, day, schedule };
}
function usePartnerGuide(account, firm2, preview) {
  const key2 = "prominent.guide.v3." + account + "." + firm2;
  const [demo, reset] = useState6(sample);
  const [step, set] = useState6(-1);
  const [record2, persist] = useState6(() => {
    if (preview) return "done";
    try {
      return localStorage.getItem(key2) ?? "";
    } catch {
      return "";
    }
  });
  const [attendance, recordAttendance] = useState6("show");
  const [blocked, block] = useState6("");
  const [quantity, select] = useState6(0);
  const offering = !preview && !record2;
  const [kind, index, result, range2, size] = record2.split("|");
  const resume = kind === "practice" && /^([0-9]|1[0-3])$/.test(index ?? "") ? Math.min(Number(index), 11) : -1;
  function remember(value) {
    persist(value);
    if (!preview)
      try {
        localStorage.setItem(key2, value);
      } catch {
      }
  }
  function setStep(next, outcome = attendance, hours2 = blocked, pack = quantity) {
    if (next >= 0) remember(["practice", next, outcome, hours2, pack].join("|"));
    set(next);
    window.scrollTo(0, 0);
  }
  function start3(restart = false) {
    if (preview) return;
    let next = restart || resume < 0 ? 0 : resume;
    const data = sample();
    let hours2 = "";
    const outcome = next >= 8 && (result === "noshow" || result === "signed") ? result : "show";
    const pack = next >= 10 && [10, 20, 40, 50].includes(Number(size)) ? Number(size) : 0;
    if (next >= 3) {
      const [start4, end] = (range2 ?? "").split("–");
      try {
        if (!start4 || !end) throw Error();
        data.schedule = applyScheduleCommand(data.schedule, {
          action: "block",
          dates: [data.day],
          start: start4,
          end
        });
        hours2 = start4 + "–" + end;
      } catch {
        next = 1;
      }
    }
    reset(data);
    recordAttendance(outcome);
    block(hours2);
    select(pack);
    setStep(next, outcome, hours2, pack);
  }
  function finish2() {
    remember("done");
    setStep(-1);
  }
  const schedule = demo.schedule;
  const rows = demo.rows.map(
    (row, i) => !i && step >= 8 ? {
      ...row,
      outcome: attendance,
      status: attendance === "noshow" ? "no_show" : "showed"
    } : row
  );
  return {
    step,
    setStep,
    active: step >= 0,
    offering,
    resume,
    start: start3,
    finish: finish2,
    dismiss: () => remember("done"),
    day: demo.day,
    rows,
    schedule,
    attendance,
    blocked,
    quantity,
    record: (value) => {
      recordAttendance(value);
      setStep(8, value);
    },
    requested: (n) => {
      select(n);
      setStep(10, attendance, blocked, n);
    },
    saveBlock: async (command) => {
      if (command.action !== "block" || command.dates.length !== 1 || command.dates[0] !== demo.day)
        throw Error("For this exercise, use the selected date only.");
      const updated = applyScheduleCommand(
        { ...schedule, blocks: [] },
        command
      );
      reset({ ...demo, schedule: updated });
      block(command.start + "–" + command.end);
      setStep(3, attendance, command.start + "–" + command.end);
      return updated;
    }
  };
}

// src/legal/components/firm-portal/PartnerPhone.tsx
import { toast } from "sonner";
import * as Dialog4 from "@radix-ui/react-dialog";
import bold from "@/assets/bold-logo.png";
import wordmark from "@/legal/assets/prominent-wordmark.webp";

// src/legal/components/firm-portal/FirmAddPackDialog.tsx
init_transport();
init_transport();
init_firm_portal_credits();
function FirmPackRequest({
  firmId,
  balance: balance2,
  disabled = false
}) {
  const request = useServerFn(requestFirmPackFn);
  const portalAction = React9.useContext(MemberAction) /* member request */;
  return <PackRequest
    firmId={firmId}
    balance={balance2}
    disabled={disabled}
    test={isTrialFirm(firmId)}
    ownerRequest={!portalAction && storesTrialRequests && !isTrialFirm(firmId)}
    simulate={isTrialFirm(firmId) && !storesTrialRequests}
    send={(data) => request({ data })}
  />;
}

// src/legal/components/firm-portal/PartnerReport.tsx
init_firm_portal_credits();
import { useState as useState7 } from "react";
import { ChevronRight as ChevronRight4, CircleAlert, Wallet, Clock3 } from "lucide-react";

// src/legal/lib/firm-show-rate.ts
init_timezone();
init_firm_portal_credits();
init_firm_no_shows();
function firmShowRate(appointments, firmId, now = /* @__PURE__ */ new Date(), zone = APP_TIMEZONE) {
  const today = now.toLocaleDateString("en-CA", { timeZone: zone });
  const time = now.toLocaleTimeString("en-GB", {
    timeZone: zone,
    hour12: false
  });
  const pastAppointments = [];
  for (const appointment2 of appointments) {
    if (appointment2.firm_id && appointment2.firm_id !== firmId) continue;
    if (sampleBooking(appointment2.client_name, firmId))
      continue;
    if (appointment2.status === "cancelled" || appointment2.disqualified_at || appointment2.outcome === "disqualified")
      continue;
    const date = appointment2.appointment_date;
    if (!date || date > today) continue;
    if (date === today) {
      const appointmentTime = appointmentTimeSeconds(
        appointment2.appointment_time
      );
      if (appointmentTime === null || appointmentTime >= appointmentTimeSeconds(time))
        continue;
    }
    if (!isNoShowAppointment(appointment2) && appointment2.outcome !== "show" && appointment2.outcome !== "signed" && appointment2.status !== "showed")
      continue;
    pastAppointments.push(appointment2);
  }
  const counted = deduplicateNoShows(pastAppointments);
  const past = counted.length;
  const noShows = counted.filter(isNoShowAppointment).length;
  return {
    past,
    noShows,
    percentage: past === 0 ? null : (past - noShows) / past * 100
  };
}

// src/legal/components/firm-portal/PartnerReport.tsx
init_timezone();
function PartnerReport({
  appointments,
  firmId,
  capacity,
  now,
  zone = APP_TIMEZONE,
  due,
  threshold = 3,
  hold,
  openDue,
  openCredits,
  packAction
}) {
  const [period, setPeriod] = useState7("all");
  const current = now.toLocaleDateString("en-CA", { timeZone: zone }).slice(0, 7);
  const [year, month] = current.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  const selected = period === "last" ? previous : current;
  const rows = period === "all" ? appointments : appointments.filter(
    (a) => a.appointment_date?.startsWith(selected + "-")
  );
  const { delivered, reserved, bookedSlots } = countPortalCredits(
    appointments,
    firmId
  );
  const left = creditBalance(capacity, bookedSlots);
  const { past, noShows, percentage } = firmShowRate(rows, firmId, now, zone);
  const attended = past - noShows;
  const used = capacity ? Math.min(100, 100 * delivered / capacity) : 0;
  const held = capacity ? Math.min(100 - used, 100 * reserved / capacity) : 0;
  return <section className="partner-report" aria-label="Firm reports">
      <h1>Reports</h1>
      <div className="pr-balance">
        <div className="pr-line">
          <div className="pr-label">
            <Wallet size={19} />{" "}
            {left < 0 ? "Credits owing" : "Credits available"}
          </div>
          {(hold || left <= threshold) && <span className="pr-status">
              {hold ? "On hold" : left <= 0 ? "None available" : "Low balance"}
            </span>}
        </div>
        <div className="pr-line pr-amount">
          <strong className="pr-total">{Math.abs(left)}</strong>
          {packAction}
        </div>
        <div className="pr-meter" aria-hidden="true">
          <i style={{ width: used + "%" }} />
          <i
    style={{
      width: held + "%",
      boxShadow: used ? "inset 2px 0 0 white" : "none"
    }}
  />
        </div>
        <dl className="pr-numbers">
          <div>
            <dt>Purchased</dt>
            <dd>{capacity}</dd>
          </div>
          <div>
            <dt>Used</dt>
            <dd>{delivered}</dd>
          </div>
          <div>
            <dt>Reserved</dt>
            <dd>{reserved}</dd>
          </div>
        </dl>
        {openCredits && <button className="pr-action" onClick={openCredits}>
            View credit details
            <ChevronRight4 size={17} />
          </button>}
      </div>
      {due > 0 && <button className="pr-due" onClick={openDue}>
          <Clock3 size={19} />
          <span>
            {due} {due === 1 ? "outcome" : "outcomes"} to record
          </span>
          <ChevronRight4 size={18} />
        </button>}
      <div className="pr-stat">
        <div className="pr-line pr-section">
          <h2>Attendance</h2>
          <select
    aria-label="Attendance period"
    value={period}
    onChange={(e) => setPeriod(e.target.value)}
  >
            <option value="all">All time</option>
            <option value="month">This month</option>
            <option value="last">Last month</option>
          </select>
        </div>
        <div className="pr-data">
          <div className="pr-ring">
            <div>
              <strong className="pr-rate">
                {percentage === null ? "—" : Math.round(percentage) + "%"}
              </strong>
              <span>Attendance rate</span>
            </div>
            <svg
    width="122"
    height="122"
    viewBox="0 0 68 68"
    aria-hidden="true"
  >
              <circle
    cx="34"
    cy="34"
    r="28"
    stroke="#e8eef9"
    strokeWidth="5"
    fill="none"
  />
              <circle
    cx="34"
    cy="34"
    r="28"
    fill="none"
    pathLength={100}
    stroke="#104bdf"
    strokeWidth="5"
    strokeLinecap={percentage ? "round" : "butt"}
    strokeDasharray={String(percentage ?? 0) + " 100"}
    transform="rotate(-90 34 34)"
  />
            </svg>
          </div>
          <dl className="pr-totals">
            {[
    ["Attended", attended],
    ["No-shows", noShows],
    ["Outcomes recorded", past]
  ].map(([key2, n]) => <div className="pr-line" key={key2}>
                <dt>{key2}</dt>
                <dd>{n}</dd>
              </div>)}
          </dl>
        </div>
        <p className="pr-summary">
          {past ? "Attended consultations · " + attended + " of " + past + " recorded outcomes" : "No outcomes recorded for this period."}
        </p>
      </div>
      <details>
        <summary>How credits and attendance are calculated</summary>
        <p>
          {capacity} purchased − {delivered} used − {reserved} reserved = {left}{" "}
          available. Each booking reserves one credit. A no-show returns that
          credit to the available balance. The balance covers all reporting
          periods.
        </p>
        <p>
          {past ? attended + " ÷ " + past + " × 100 = " + Math.round(percentage) + "% (rounded). " : ""}
          Only recorded outcomes for past consultations count. Clients who
          signed are included in attendance. Repeat no-shows for the same client
          count once per period.
        </p>
        {left < 0 && <p>
            <CircleAlert size={16} /> Your next pack covers the credits owing
            first.
          </p>}
      </details>
    </section>;
}

// src/legal/components/firm-portal/PartnerPhone.tsx
init_firm_portal_credits();
init_timezone();
init_firm_no_shows();

// src/legal/lib/partner-appointments.ts
init_timezone();
init_firm_no_shows();
init_firm_portal_credits();
function activeVisit(a, firm2) {
  return a.firm_id === firm2 && !sampleBooking(a.client_name, firm2) && a.status !== "cancelled" && !a.disqualified_at && a.outcome !== "disqualified";
}
function outcomeDue(a, now = /* @__PURE__ */ new Date()) {
  if (a.outcome || a.disqualified_at || a.status !== "booked" || !a.appointment_date)
    return false;
  const start3 = appointmentTimeSeconds(a.appointment_time);
  if (start3 === null) return false;
  const today = sydneyTodayISO(now);
  if (a.appointment_date !== today) return a.appointment_date < today;
  const time = appointmentTimeSeconds(
    now.toLocaleTimeString("en-GB", { timeZone: APP_TIMEZONE, hour12: false })
  );
  return time !== null && time >= start3 + 60 * (a.consultation_duration_minutes || 60);
}
function bookingAlertTitle(a, kind, now) {
  if (kind === "created") return "New booking";
  const name = a.client_name?.trim();
  const prefix = name ? name + " · " : "";
  if (kind === "moved") return prefix + "Rescheduled";
  const start3 = appointmentTimeSeconds(a.appointment_time);
  const clock2 = appointmentTimeSeconds(now.toLocaleTimeString("en-GB", { timeZone: APP_TIMEZONE, hour12: false }));
  if (!a.appointment_date || start3 === null || clock2 === null) return prefix + "Attendance due";
  const days2 = -daysUntilSydney(a.appointment_date, now) - (clock2 < start3 ? 1 : 0);
  return prefix + (days2 >= 6 ? "Final attendance reminder" : days2 >= 3 ? "Second attendance reminder" : days2 >= 1 ? "Attendance reminder" : "Attendance due");
}
function unmarkedWeek(a, now = /* @__PURE__ */ new Date()) {
  if (!outcomeDue(a, now) || !a.appointment_date) return false;
  const start3 = appointmentTimeSeconds(a.appointment_time);
  const clock2 = appointmentTimeSeconds(now.toLocaleTimeString("en-GB", { timeZone: APP_TIMEZONE, hour12: false }));
  if (start3 === null || clock2 === null) return false;
  const days2 = -daysUntilSydney(a.appointment_date, now);
  return (days2 - 7) * 86400 + clock2 >= start3 + (a.consultation_duration_minutes || 60) * 60;
}
function pilotBookingNotice(lastMove) {
  if (lastMove === null) return { kind: "created", at: 0 };
  if (typeof lastMove === "number" && Number.isSafeInteger(lastMove) && lastMove > 0)
    return { kind: "moved", at: lastMove };
  return void 0;
}
function appointmentStamp(a) {
  return [
    a.appointment_date,
    a.appointment_time,
    a.consultation_duration_minutes ?? 60,
    a.location_id ?? "",
    a.consult_mode ?? "in_person"
  ].join("|");
}
function bookingHasStarted(a, now = /* @__PURE__ */ new Date()) {
  const time = appointmentTimeSeconds(a.appointment_time);
  if (!a.appointment_date || time === null) return false;
  const today = sydneyTodayISO(now);
  const clock2 = now.toLocaleTimeString("en-GB", {
    timeZone: APP_TIMEZONE,
    hour12: false
  });
  return a.appointment_date < today || a.appointment_date === today && time <= appointmentTimeSeconds(clock2);
}
function statusText(a, now) {
  if (a.outcome === "noshow" || a.status === "no_show") return "No show";
  if (a.outcome === "signed") return "Signed";
  if (a.outcome === "show" || a.status === "showed") return "Attended";
  return outcomeDue(a, now) ? "Outcome due" : null;
}

// src/legal/components/firm-portal/PartnerPhone.tsx
init_firm_schedule();
init_slot_generation();
function readStored(key2, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key2) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function storeLocal(key2, value) {
  try {
    localStorage.setItem(key2, JSON.stringify(value));
  } catch {
  }
}
var allDay = (block) => hhmmToMin(block.start_time) === 0 && hhmmToMin(block.end_time) === 1440;
var tabs = [
  ["Consults", UsersRound],
  ["Calendar", CalendarDays],
  ["Availability", Clock32],
  ["Reports", ChartNoAxesColumn]
];
var alerts = {
  created: "New appointment",
  moved: "Appointment rescheduled",
  due: "Attendance reminders",
  low: "Low balance"
};
var iso = (d) => d.toISOString().slice(0, 10);
function shift(day, amount) {
  const date = /* @__PURE__ */ new Date(day + "T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + amount, 1);
  return iso(date);
}
var label = (day, month = false) => (/* @__PURE__ */ new Date(day + "T12:00:00Z")).toLocaleDateString(
  "en-AU",
  month ? { month: "long", year: "numeric", timeZone: "UTC" } : { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }
);
function clock(t) {
  const seconds = appointmentTimeSeconds(t);
  if (seconds === null) return "Time to be confirmed";
  const hour = Math.floor(seconds / 3600);
  return (hour % 12 || 12) + ":" + String(Math.floor(seconds / 60) % 60).padStart(2, "0") + (hour < 12 ? " am" : " pm");
}
function FirmWorkspaceSections(props) {
  const guide = usePartnerGuide(
    props.accountId,
    props.firmId,
    !!props.leavePreview || !!props.ownerBar
  );
  if (!guide.active) return <WorkspaceSections key="firm" {...props} guide={guide} />;
  if (props.paused) return null;
  const schedule = guide.schedule;
  return <WorkspaceSections
    key={"practice-" + guide.step}
    guide={guide}
    accountId="walkthrough"
    firmId={schedule.firm_id}
    firmName={schedule.firm_name}
    capacity={4}
    hold={false}
    paused={false}
    rows={guide.rows}
    state={schedule.state}
    trading={schedule.trading}
    exceptions={schedule.overrides}
    blocks={schedule.blocks}
    open={() => guide.setStep(6)}
    syncedAt={/* @__PURE__ */ new Date()}
    refresh={() => {
    }}
    settings={null}
    signOut={() => guide.setStep(-1)}
    exit={() => guide.setStep(-1)}
    availability={() => <FirmAvailabilityCalendar
      mobile
      schedule={schedule}
      initialDate={guide.day}
      openBlock
      practiceCancel={() => guide.setStep(1)}
      onSave={guide.saveBlock}
    />}
  />;
}
function DesktopProfile() {
  const [problem, report] = useState8(false);
  useEffect4(() => {
    let live = true;
    void bridge("profile").then(ok => { if (live && !ok) report(true); }).catch(() => {if (live) report(true);});
    return () => { live = false; };
  }, []);
  return <div id="desktop-firm-profile" className="text-foreground">{problem && <p role="alert">Couldn’t load the firm profile. Reopen this tab to try again.</p>}</div>;
}
function WorkspaceSections({
  revision,
  guide,
  paused,
  defaults: setup2,
  rows,
  blocks,
  trading,
  exceptions,
  state,
  header,
  movedTo,
  leavePreview,
  ownerBar,
  ownerPosition,
  ownerTools,
  switchFirm,
  settingsFooter,
  pendingRequests = 0,
  firmId,
  firmName,
  capacity,
  hold,
  open,
  availability,
  settings,
  signOut,
  exit,
  refresh: refresh2,
  accountId
}) {
  const preview = !!leavePreview;
  const { step, active: practice } = guide;
  const initialTab = practice ? step === 2 ? "Availability" : step < 4 ? "Calendar" : step < 9 ? "Consults" : "Reports" : "Consults";
  const setTourStep = guide.setStep;
  const [tab, setTab] = useState8(ownerPosition?.tab ?? (!practice && window.desktopSection || initialTab));
  useEffect4(() => {
    if (!practice) window.desktopSection = "";
  }, []);
  useEffect4(() => {
    if (practice || tab === "Consults") return;
    const task = requestAnimationFrame(() => document.querySelector(".desktop-workspace .portal-main-nav")?.scrollIntoView({block:"start"}));
    return () => cancelAnimationFrame(task);
  }, [tab, practice]);
  const [now, tick] = useState8(() => /* @__PURE__ */ new Date());
  const today = sydneyTodayISO(now);
  const [date, pick] = useState8(
    ownerPosition?.day ?? (practice ? step === 0 && guide.day.slice(0, 7) === today.slice(0, 7) ? today : guide.day : setup2?.starts_on && setup2.starts_on > today ? setup2.starts_on : today)
  );
  const [noticesOpen, showNotices] = useState8(false);
  const [blockMode, setBlockMode] = useState8(false);
  const lastTab = useRef6("Consults");
  const [startPlanning, plan] = useState8(false);
  const [search, find] = useState8(ownerPosition?.search ?? "");
  const [filter, limit] = useState8(ownerPosition?.filter ?? (practice && step >= 5 ? "Due" : "Upcoming"));
  useEffect4(() => {
    if (ownerPosition) Object.assign(ownerPosition, { tab, day: date, search, filter });
  }, [ownerPosition, tab, date, search, filter]);
  const localMove = useRef6(null);
  useEffect4(() => {
    if (!movedTo) return;
    pick(movedTo.day);
    localMove.current = movedTo.booking ?? null;
    if (movedTo.booking) {
      limit((current) => current === "Due" ? "Upcoming" : current);
    }
  }, [movedTo]);
  const remote = {
    created: setup2?.alerts?.new ?? true,
    moved: setup2?.alerts?.moved ?? true,
    due: setup2?.alerts?.pending ?? true,
    low: setup2?.alerts?.balance ?? true
  };
  const [pending2, setPending] = useState8({});
  const [saving, setSaving] = useState8(false);
  const [saveError, warn] = useState8(false);
  const prefs = { ...remote, ...pending2 };
  const awaitingSnapshot = useRef6(false);
  useEffect4(() => {
    if (!awaitingSnapshot.current) return;
    awaitingSnapshot.current = false;
    setPending({});
  }, [setup2]);
  async function toggle(k) {
    if (saving || !accountId || preview || practice || ownerBar) return;
    const name = {
      created: "new",
      moved: "moved",
      due: "pending",
      low: "balance"
    }[k];
    const value = !prefs[k];
    awaitingSnapshot.current = false;
    setPending((previous) => ({ ...previous, [k]: value }));
    setSaving(true);
    warn(false);
    try {
      const { data, error } = await supabase.rpc("set_partner_alert", {
        p_firm: firmId,
        p_key: name,
        p_on: value
      });
      if (error || data !== value) throw Error();
      awaitingSnapshot.current = true;
    } catch {
      setPending({});
      warn(true);
    } finally {
      setSaving(false);
      refresh2();
    }
  }
  const scope = "prominent.notices.v1." + accountId + "." + firmId + (preview ? ".preview" : ownerBar ? ".owner" : "");
  const [changes, notify] = useState8(
    () => readStored(scope, null)
  );
  const fixture2 = (id) => firmId === PILOT_FIRM && !practice && !preview && !ownerBar ? /^e2202612-2700-4000-8000-00000000000([1-6])$/.exec(id)?.[1] : void 0;
  const items = rows.filter((a) => activeVisit(a, firmId)).sort(
    (a, b) => (a.appointment_date ?? "").localeCompare(b.appointment_date ?? "") || (appointmentTimeSeconds(a.appointment_time) ?? -1) - (appointmentTimeSeconds(b.appointment_time) ?? -1)
  );
  useEffect4(() => {
    if (paused) return;
    const time = Date.now();
    notify((previous) => {
      const next = {};
      for (const a of rows) {
        if (!activeVisit(a, firmId) || a.outcome) continue;
        const stamp = appointmentStamp(a);
        const prior = previous?.[a.id];
        next[a.id] = !previous ? firmId === PILOT_FIRM && !practice && !preview && !ownerBar ? { stamp, kind: "created", at: time } : { stamp } : prior?.stamp === stamp ? prior : { stamp, kind: prior ? "moved" : "created", at: time };
      }
      return next;
    });
  }, [rows, firmId, paused]);
  useEffect4(() => {
    if (changes && !preview && !practice && !ownerBar) storeLocal(scope, changes);
  }, [changes, scope, preview]);
  useEffect4(() => {
    const poll = window.setInterval(() => tick(/* @__PURE__ */ new Date()), 3e4);
    return () => window.clearInterval(poll);
  }, []);
  useEffect4(() => {
    if (!signOut || paused) return;
    const back = (event) => {
      const dialogs = document.querySelectorAll(
        '[role="dialog"][data-state="open"]'
      );
      const top = dialogs[dialogs.length - 1];
      if (top) {
        event.preventDefault();
        top.querySelector(
          "button[data-portal-dismiss],button[aria-label^='Close']"
        )?.click();
      } else if (tab !== "Consults" || guide.step >= 0) {
        event.preventDefault();
        setTourStep(-1);
        setBlockMode(false);
        plan(false);
        setTab("Consults");
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener("prominent-back", back);
    return () => window.removeEventListener("prominent-back", back);
  }, [signOut, paused, tab, guide.step, setTourStep]);
  const { bookedSlots } = countPortalCredits(items, firmId);
  const left = creditBalance(capacity, bookedSlots);
  const due = items.filter((a) => outcomeDue(a, now));
  const history = useServerFn(getFirmCalendarHistory);
  const loadLog = useCallback2(
    (input) => history({ data: { firmId, ...input } }),
    [firmId, history]
  );
  const low = left <= (setup2?.threshold ?? 3);
  const memberInbox = !practice && !preview && !paused && !ownerBar &&
    firmId !== PILOT_FIRM && accountId.startsWith("member-") ? pilotInbox(firmId) : undefined;
  const notices = items.flatMap((a) => {
    if (a.outcome) return [];
    const cached = changes?.[a.id];
    const saved = (firmId === PILOT_FIRM || !!memberInbox) && !practice && !preview && !ownerBar ? pilotBookingNotice(a.pilot_last_move) : void 0;
    const change = saved ?? (cached?.stamp === appointmentStamp(a) ? cached : void 0);
    const kind = outcomeDue(a, now) ? "due" : change?.kind;
    if (!kind || !prefs[kind]) return [];
    return [
      {
        id: kind + ":" + a.id + ":" + appointmentStamp(a) +
            (kind === "due" ? ":" + bookingAlertTitle({appointment_date:a.appointment_date,appointment_time:a.appointment_time,client_name:null}, kind, now)
              : saved?.kind === "moved" ? ":" + saved.at : ""),
        booking: a.id,
        title: bookingAlertTitle(a, kind, now),
        kind,
        at: kind === "due" ? 0 : change?.at ?? 0,
        detail: (a.appointment_date ? label(a.appointment_date) + " · " : "") + clock(a.appointment_time),
        Icon: kind === "created" ? CalendarPlus : kind === "moved" ? CalendarClock : Clock32
      }
    ];
  }).reverse().sort((a, b) => b.at - a.at);
  const feed = [
    ...notices,
    ...prefs.low && low ? [
      {
        id: "low:" + left,
        title: alerts.low,
        booking: "",
        kind: "low",
        Icon: Wallet2,
        detail: Math.abs(left) + " " + (Math.abs(left) === 1 ? "credit" : "credits") + (left < 0 ? " owing." : " available.")
      }
    ] : []
  ];
  const inbox = memberInbox ?? (!practice && !preview && !paused && !ownerBar && firmId === PILOT_FIRM && accountId === "firm-member" ? pilotInbox(firmId) : void 0);
  function shareReceipt(id) {
    if (inbox) void recordOpened(inbox, id).catch(() => {
      toast.error("Read on this device. Couldn’t sync this alert. Open it again to retry.");
    });
  }
  const native = window.webkit?.messageHandlers?.partner;
  function acknowledge(id) {
    if (practice || preview || paused || ownerBar) return;
    const fresh = readStored(scope + ".seen", []);
    const saved = Array.isArray(fresh) ? fresh.filter((v) => typeof v === "string") : [];
    const merged = Array.from(/* @__PURE__ */ new Set([...saved, ...seen, id])).slice(-512);
    markSeen(merged);
    storeLocal(scope + ".seen", merged);
    shareReceipt(id);
    void native?.postMessage({ op: "openNotice", data: JSON.stringify({ firm: firmId, ids: [id] }) }).catch(() => {
    });
  }
  function visitNotice(n) {
    showNotices(false);
    if (practice) {
      if (step === 10) guide.setStep(11);
      return;
    }
    if (!feed.some((item) => item.id === n.id)) return;
    acknowledge(n.id);
    if (n.kind === "low") {
      go("Reports");
      return;
    }
    const appointment2 = items.find((a) => a.id === n.booking);
    if (appointment2) {
      find("");
      limit(n.kind === "due" ? "Due" : "Upcoming");
      go("Consults");
      open(appointment2);
    }
  }
  const [seen, markSeen] = useState8(() => {
    const ids = readStored(scope + ".seen", []);
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  });
  useEffect4(() => {
    if (preview || ownerBar || practice || paused) return;
    const key2 = scope + ".seen";
    return watchReadNotices(
      key2,
      () => readStored(key2, null),
      (ids) => markSeen(
        (current) => current.length === ids.length && current.every((id, i) => id === ids[i]) ? current : ids
      )
    );
  }, [scope, preview, practice, paused, ownerBar]);
  const signature = JSON.stringify(feed.map((n) => n.id));
  useEffect4(() => {
    if (!inbox || !inbox.opened.size) return;
    let active = true;
    const ids = JSON.parse(signature);
    void Promise.all(ids.map((id) => noticeFingerprint(firmId, id))).then((hashes) => {
      if (!active || pilotInbox(firmId) !== inbox) return;
      const matches = ids.filter((_, i) => inbox.opened.has(hashes[i]));
      if (!matches.length) return;
      const current = readStored(scope + ".seen", []);
      storeLocal(scope + ".seen", Array.from(/* @__PURE__ */ new Set([...Array.isArray(current) ? current : [], ...matches])).slice(-512));
      markSeen((prev) => Array.from(/* @__PURE__ */ new Set([...prev, ...matches])).slice(-512));
    }).catch(() => {
    });
    return () => {
      active = false;
    };
  }, [signature, scope, firmId, inbox]);
  useEffect4(() => {
    if (!native || practice || preview || ownerBar || paused) return;
    let active = true;
    const ids = JSON.parse(signature);
    for (let start3 = 0; start3 < ids.length; start3 += 512) {
      const batch = ids.slice(start3, start3 + 512);
      void native.postMessage({ op: "readNotices", data: JSON.stringify({ firm: firmId, ids: batch }) }).then((value) => {
        if (!active || typeof value !== "string" || !value) return;
        const matches = value.split(",").map((i) => batch[Number(i)]).filter(Boolean);
        if (!matches.length) return;
        for (const id of matches) shareReceipt(id);
        const current = readStored(scope + ".seen", []);
        storeLocal(scope + ".seen", Array.from(/* @__PURE__ */ new Set([...matches, ...Array.isArray(current) ? current : []])).slice(-512));
        markSeen((prev) => Array.from(/* @__PURE__ */ new Set([...matches, ...prev])).slice(-512));
      }).catch(() => {
      });
    }
    return () => {
      active = false;
    };
  }, [signature, scope, practice, preview, ownerBar, paused, firmId]);
  const priorAlerts = useRef6(null);
  useEffect4(() => {
    if (paused || !changes) return;
    const ids = JSON.parse(signature);
    const previous = priorAlerts.current;
    priorAlerts.current = { ids: new Set(ids), preferences: prefs, balance: left };
    if (!noticesOpen && previous && !preview && !ownerBar && !practice) {
      const added = feed.filter(
        (n) => previous.preferences[n.kind] && (n.kind !== "low" || left < previous.balance) && !previous.ids.has(n.id) && !seen.includes(n.id)
      );
      const announce = added.filter((n) => !localMove.current || !n.id.startsWith("moved:" + localMove.current + ":"));
      if (announce.length < added.length) localMove.current = null;
      if (announce.length)
        toast.info(
          announce.length === 1 ? announce[0].title : "New calendar updates",
          { action: { label: "View", onClick: () => announce.length === 1 ? latest.current(announce[0]) : showNotices(true) } }
        );
    }
  });
  const latest = useRef6(visitNotice);
  latest.current = visitNotice;
  const routeTap = useRef6(() => {
  });
  routeTap.current = (key2) => {
    const target = items.find((a) => fixture2(a.id) === key2 || a.id === key2);
    if (!target) return;
    const tapped = feed.find((n) => n.booking === target.id);
    if (tapped) {
      latest.current(tapped);
      return;
    }
    showNotices(false);
    find("");
    limit(outcomeDue(target, /* @__PURE__ */ new Date()) ? "Due" : target.outcome ? "Past" : "Upcoming");
    go("Consults");
    open(target);
  };
  const acceptsTaps = !paused && !!changes && !practice && !preview && !ownerBar && (firmId === PILOT_FIRM || !!memberInbox) && items.length > 0;
  useEffect4(() => {
    if (!acceptsTaps || !native) return;
    let disposed = false, reading = false, requested = false;
    let waiting = "";
    let observer;
    const blocked = () => document.querySelector('dialog[open], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');
    function drain() {
      if (disposed || document.hidden || reading) return;
      if (blocked()) {
        if (!observer) {
          observer = new MutationObserver(drain);
          observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["open", "data-state"]
          });
        }
        return;
      }
      observer?.disconnect();
      observer = void 0;
      if (requested) {
        reading = true;
        requested = false;
        void native.postMessage({ op: "exampleTap", data: "" }).then((key2) => {
          if (typeof key2 === "string" && key2) waiting = key2;
        }).catch(() => {
        }).finally(() => {
          reading = false;
          drain();
        });
      } else if (waiting) {
        const key2 = waiting;
        waiting = "";
        routeTap.current(key2);
      }
    }
    const receive = () => {
      requested = true;
      drain();
    };
    receive();
    window.addEventListener("pilot-notice", receive);
    document.addEventListener("visibilitychange", receive);
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener("pilot-notice", receive);
      document.removeEventListener("visibilitychange", receive);
    };
  }, [acceptsTaps, scope, native]);
  useEffect4(() => {
    if (acceptsTaps && native) window.dispatchEvent(new Event("pilot-notice"));
  }, [signature]);
  if (paused) return null;
  const showBalance = !practice && (tab === "Consults" || tab === "Calendar");
  const noticeCount = step >= 11 ? 0 : feed.filter((n) => !seen.includes(n.id)).length;
  const go = (next, planner = false, block = false) => {
    if (practice) {
      if (step === 1 && block) guide.setStep(2);
      else if (step === 3 && next === "Consults") guide.setStep(4);
      else if (step === 8 && next === "Reports") guide.setStep(9);
      return;
    }
    showNotices(false);
    if (tab !== "Settings") lastTab.current = tab;
    setBlockMode(block);
    plan(planner);
    setTab(next);
    requestAnimationFrame(() => document.querySelector(".desktop-workspace .portal-main-nav")?.scrollIntoView({block:"start"}));
  };
  const showDue = () => {
    limit("Due");
    find("");
    go("Consults");
  };
  const visible = items.filter(
    (a) => [a.client_name, a.location_name].join(" ").toLowerCase().includes(search.trim().toLowerCase()) && (filter === "Due" ? outcomeDue(a, now) : filter === "Upcoming" ? !statusText(a, now) : filter === "Past" ? !!statusText(a, now) && !outcomeDue(a, now) : true)
  );
  if (filter === "Past") visible.reverse();
  const first = /* @__PURE__ */ new Date(shift(date, 0) + "T12:00:00Z");
  const offset2 = first.getUTCDay();
  const days2 = new Date(
    (/* @__PURE__ */ new Date(shift(date, 1) + "T12:00:00Z")).getTime() - 864e5
  ).getUTCDate();
  const dayBlocks = blocksForDate(asDate(date), blocks).sort(
    (a, b) => a.start_time.localeCompare(b.start_time)
  );
  const dayOff = dayBlocks.some(allDay);
  const dayInfo = (d) => {
    const local2 = asDate(d);
    const hours3 = effectiveHoursFor(local2, trading, exceptions, state);
    const holiday3 = holidayLabelFor(local2, exceptions, state);
    const closed2 = !hours3 || hours3.is_closed || !!(setup2?.starts_on && d < setup2.starts_on);
    return { closed: closed2, holiday: holiday3, hours: hours3 };
  };
  const { closed, holiday: holiday2, hours: hours2 } = dayInfo(date);
  const hoursLine = dayOff ? "Blocked all day" : closed || !hours2 ? holiday2 ? "Closed · " + holiday2 : setup2?.starts_on && date < setup2.starts_on ? "Bookings start " + label(setup2.starts_on) : "Closed" : "Hours " + minToLabel(hhmmToMin(hours2.open_time)) + "–" + minToLabel(hhmmToMin(hours2.close_time));
  const dayItems = items.filter((a) => a.appointment_date === date);
  const nextVisit = items.find(
    (a) => a.appointment_date && a.appointment_date > date && a.appointment_date >= today && !statusText(a, now)
  );
  const list = (visits, showDate = true) => visits.length ? <div className="pp-list">
        {visits.map((a) => {
    const status = unmarkedWeek(a, now) ? "Overdue" : statusText(a, now) ?? (bookingHasStarted(a, now) && a.status === "booked" ? "In progress" : null);
    return <button className="pp-visit" key={a.id} onClick={() => open(a)}>
              <span className="pp-details">
                {showDate && a.appointment_date && <small className="pp-visit-date">
                    {label(a.appointment_date)}
                  </small>}
                <b>{a.client_name || "Consultation"}</b>
                <small>
                  {clock(a.appointment_time)}
                  {a.consult_mode === "zoom" ? " · Video" : a.consult_mode === "phone" ? " · Phone" : a.location_name ? " · " + a.location_name : ""}
                </small>
                {a.reclassification_pending && <span className="pp-review-status">Reclassification pending</span>}
              </span>
              <span className="pp-visit-meta">
                {status && <strong data-status={status}>{status}</strong>}
                {a.consultation_duration_minutes && <small>{a.consultation_duration_minutes} min</small>}
              </span>
              <ChevronRight5 size={19} />
            </button>;
  })}
      </div> : <div className="pp-empty" role="status">
        {tab === "Consults" ? search.trim() ? <>
              <Search size={21} />
              {filter === "All" ? "No matching clients or offices" : "No matches in " + filter.toLowerCase() + " consultations"}
              <button
    onClick={() => {
      if (filter === "All") find("");
      else limit("All");
    }}
  >
                {filter === "All" ? "Show all consultations" : "Search all consultations"}
              </button>
            </> : filter === "Due" ? <>
              <CircleCheck size={22} />
              All outcomes recorded
            </> : <>
              <CalendarDays size={22} />
              {filter === "All" ? "No consultations recorded" : "No " + filter.toLowerCase() + " consultations"}
            </> : <>
            <CalendarDays size={21} />
            No consultations scheduled
            {nextVisit?.appointment_date && <button onClick={() => pick(nextVisit.appointment_date)}>
                Next booking · {label(nextVisit.appointment_date)}{" "}
                <ChevronRight5 size={15} />
              </button>}
          </>}
      </div>;
  const controls = <>
            <Dialog4.Root
    open={noticesOpen}
    onOpenChange={(value) => {
      showNotices(value);
      if (!value && step === 10) guide.setStep(11);
    }}
  >
              <Dialog4.Trigger asChild>
                <button
    data-bell
    aria-label={"Notifications, " + noticeCount + " unread"}
  >
                  <Bell size={21} />
                  {!!noticeCount && <i>{noticeCount > 9 ? "9+" : noticeCount}</i>}
                </button>
              </Dialog4.Trigger>
              {noticesOpen && <PartnerDialogLayer
    overlayClassName="pp-notice-shade"
    className="pp-page pp-notices"
    aria-describedby={void 0}
  >
                  <div className="pp-row">
                    <Dialog4.Title>Notifications</Dialog4.Title>
                    <Dialog4.Close aria-label="Close notifications">
                      <X5 size={20} />
                    </Dialog4.Close>
                  </div>
                  {feed.length ? <ol className="pp-feed">
                      {feed.map((n) => <li key={n.id}>
                         <button
    className="pp-notice-link"
    data-priority={n.kind}
    data-unread={!seen.includes(n.id)}
    aria-label={n.title + ". " + n.detail + (seen.includes(n.id) ? ". Read" : ". Unread")}
    onClick={() => visitNotice(n)}
  >
                          <span data-kind={n.kind}>
                            <n.Icon size={18} aria-hidden="true" />
                          </span>
                          <div>
                            <b>{n.title}</b>
                            <p>{n.detail}</p>
                          </div>
                          {!seen.includes(n.id) && <i className="pp-unread-dot" aria-hidden="true" />}
                          <ChevronRight5 aria-hidden="true" size={17} />
                         </button>
                        </li>)}
                    </ol> : <p className="pp-muted">No new notifications.</p>}
                </PartnerDialogLayer>}
            </Dialog4.Root>
            <button
    data-settings
    aria-label="Open settings"
    onClick={() => go("Settings")}
  >
              <Settings size={22} />
              {!preview && pendingRequests > 0 && <i aria-hidden="true" data-pending>
                  {pendingRequests > 9 ? "9+" : pendingRequests}
                </i>}
            </button>
  </>;
  const reportPanel = <>
          {tab === "Reports" && <PartnerReport
    now={now}
    appointments={items}
    firmId={firmId}
    threshold={setup2?.threshold}
    capacity={capacity}
    hold={hold}
    due={due.length}
    packAction={practice ? <PackRequest
      practice={guide.requested}
      balance={left}
      firmId="practice"
      send={async () => {
        throw Error("Practice only");
      }}
    /> : <FirmPackRequest
      firmId={firmId}
      balance={left}
      disabled={preview || !!ownerBar}
    />}
    openDue={showDue}
  />}
  </>;
  if (!practice) return <div className="desktop-workspace">
    {ownerBar}
    <header className="portal-page-heading">
      <div className="desktop-heading">
        <div>
          <p className="portal-eyebrow">Your workspace</p>
          <h1 className="mt-2 break-words">{firmName}</h1>
        </div>
        <div className="desktop-tools">
          <button type="button" aria-label="Refresh calendar" onClick={refresh2}><RefreshCw size={18} /></button>
          {controls}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">Manage your consultations and keep your calendar up to date.</p>
    </header>
    <FirmPackBalanceCard firmId={firmId} isAdmin={false} threshold={setup2?.threshold} refreshKey={revision}
      readOnly={preview || !!ownerBar || paused} appointments={rows} />
    <div className="px-4 py-5 sm:px-6">{settings}</div>
    <nav className="portal-main-nav" aria-label="Firm sections">
      <div className="flex flex-wrap gap-1">
        <TabBtn active={tab === "Consults"} onClick={() => { limit("Upcoming"); go("Consults"); }} icon={<ClipboardList className="h-4 w-4" />}>Appointments</TabBtn>
        <TabBtn active={tab === "Availability"} onClick={() => go("Availability")} icon={<CalendarDays3 className="h-4 w-4" />}>Availability</TabBtn>
        {window.desktopProfile && <TabBtn active={tab === "Profile"} onClick={() => go("Profile")} icon={<BookOpen3 className="h-4 w-4" />}>Firm Profile</TabBtn>}
        <TabBtn active={tab === "Reports"} onClick={() => go("Reports")} icon={<Wallet2 size={16} />}>Reports</TabBtn>
        <TabBtn active={tab === "Settings"} onClick={() => go("Settings")} icon={<Settings size={16} />}>Settings</TabBtn>
      </div>
    </nav>
    {tab === "Consults" && <AppointmentsTab appts={items} tradingHours={trading} blockedSlots={blocks} overrides={exceptions}
        firmId={firmId} firmState={state} isAdmin={false} onChange={refresh2} onSelect={open}
        defaultFilter={filter === "Due" ? "due" : items.length && !items.some(a => !statusText(a, now)) ? "all" : "upcoming"}
        addAction={firmId === PILOT_FIRM && !preview && !paused && switchFirm && <Add suggest selected={date}
          onBooked={(day) => {pick(day); refresh2();}} />} />}
    {tab === "Availability" && !paused && availability(undefined, false, false, pick)}
    {tab === "Profile" && window.desktopProfile && !paused && <DesktopProfile />}
    {tab === "Reports" && <section className="desktop-panel">{reportPanel}</section>}
    {tab === "Settings" && <section className="desktop-panel">
          {!practice && tab === "Settings" && <div className="pp-page">
              <div className="pp-row pp-settings-heading">
                <h1>Settings</h1>
              </div>
              {!preview && ownerTools}
              <div data-log>
                <CalendarHistory
    settings
    firmName={firmName}
    key={firmId}
    load={loadLog}
  />
              </div>
              {!practice && !preview && !ownerBar && <button
    className="pp-link pp-guide-open"
    onClick={() => guide.start()}
  >
                  <BookOpen2 size={19} />
                  {guide.resume >= 0 ? "Resume demo" : "Try the app demo"}
                  <ChevronRight5 size={18} />
                </button>}
              {!practice && !preview && !ownerBar && guide.resume >= 0 && <button className="pp-link" onClick={() => guide.start(true)}>
                  Restart demo
                </button>}
              <h2>Notification types</h2>
              <p className="pp-muted">
                {preview || ownerBar ? "Showing firm defaults. Each team member can choose their own alerts." : "Choose which alerts you receive here. These settings also apply to any email and iPhone alerts you’ve enabled."}
              </p>
              <div className="pp-list">
                {Object.keys(alerts).map((k) => <button
    key={k}
    role="switch"
    aria-checked={prefs[k]}
    disabled={saving || preview || !!ownerBar}
    onClick={() => void toggle(k)}
  >
                    {alerts[k]}
                    <span className="pp-toggle" aria-hidden="true">
                      <span>{prefs[k] ? "On" : "Off"}</span>
                    </span>
                  </button>)}
              </div>
              {saveError && <p role="alert">
                  Unable to save your notification preference. Check your
                  connection and try again.
                </p>}

              {header && <p className="pp-muted">
                  This test account uses fictional clients and credits. Messages
                  and payments are disabled.
                </p>}
              {ownerBar ? null : leavePreview ? <button className="pp-link" onClick={leavePreview}>
                  Return to admin
                </button> : signOut && !window.isInvitedMember ? <button className="pp-link" onClick={signOut}>
                  All firms
                </button> : null}
              {settingsFooter}
              <img className="pp-prominent" src={wordmark} alt="Prominent" />
            </div>}
    </section>}
  </div>;
  return <div className="partner-phone" data-section={tab} data-practice={practice || void 0}>
      {practice && <PartnerGuide guide={guide} calendar={tab === "Calendar"} />}
      {step === 6 || step === 7 ? <PracticeFile guide={guide} /> : <>
          {ownerBar || leavePreview && <aside className="pp-viewing">
              <span>
                <b>{firmName}</b>Firm view · Read only
              </span>
              <button onClick={leavePreview}>Exit view</button>
            </aside>}
          <div className="pp-head">
            <img
    className="pp-bold-mark"
    src={bold}
    alt="Bold"
    width={40}
    height={40}
  />
            {!header && (switchFirm && tab !== "Settings" ? <button
    type="button"
    className="pp-identity pp-switch-firm"
    onClick={switchFirm}
    aria-label={"All firms, currently " + firmName}
  >
                <b className="pp-name" title={firmName}>{firmName}</b>
                <span>All firms <ChevronRight5 size={14} /></span>
              </button> : showBalance || tab === "Reports" ? <b className="pp-name" title={firmName}>{firmName}</b> : <button className="pp-identity" onClick={() => go("Reports")}>
                <b className="pp-name" title={firmName}>{firmName}</b>
                <span>{Math.abs(left)} {Math.abs(left) === 1 ? "credit" : "credits"} {left < 0 ? "owing" : "available"} <ChevronRight5 size={13} /></span>
              </button>)}
            {header?.(
    date,
    (day) => {
      pick(day);
      go("Calendar");
    },
    left
  )}
            {controls}
          </div>
          <div className="pp-nav" role="navigation" aria-label="Firm sections">
            {tabs.map(([t, Icon]) => <button
    key={t}
    data-nav={t}
    aria-description={t === "Consults" && !practice && due.length ? due.length + (due.length === 1 ? " outcome due" : " outcomes due") : void 0}
    aria-current={tab === t ? "page" : void 0}
    onClick={() => {
      if (t === "Consults" && tab !== "Consults") {
        limit("Upcoming");
        find("");
      }
      go(t);
    }}
  >
                <Icon size={22} />
                {t === "Consults" && !practice && due.length > 0 && <span aria-hidden="true" className="pp-due-count">{due.length > 9 ? "9+" : due.length}</span>}
                {t}
              </button>)}
          </div>
          {header && <div className="pp-account">
              <span>Private</span><b className="pp-name" title={firmName}>{firmName}</b>
              {!showBalance && <button onClick={() => go("Reports")}>
                <Wallet2 size={16} />
                {Math.abs(left)} {Math.abs(left) === 1 ? "credit" : "credits"}{" "}
                {left < 0 ? "owing" : "available"}
              </button>}
            </div>}
          {showBalance && <div className="pp-balance">
              <button className="pp-balance-summary" onClick={() => go("Reports")} aria-description="View credit report">
                <strong>{Math.abs(left)}</strong>
                <span>{Math.abs(left) === 1 ? "credit" : "credits"} {left < 0 ? "owing" : "available"}</span>
                <ChevronRight5 size={16} aria-hidden />
              </button>
              <FirmPackRequest firmId={firmId} balance={left} disabled={preview || !!ownerBar} />
            </div>}
          {!practice && <PartnerGuide guide={guide} calendar={showBalance} />}
          {guide.step < 0 && tab === "Settings" && <button
    className="pp-back"
    aria-label={"Back to " + lastTab.current}
    onClick={() => go(lastTab.current)}
  >
              <ChevronLeft3 size={19} />
              {lastTab.current}
            </button>}
          {tab === "Calendar" && <div className="pp-page">
              <section className="pp-date-card" aria-label="Monthly calendar">
                <div className="pp-row">
                  <h2 aria-live="polite">{label(date, true)}</h2>
                  <button className="pp-today" onClick={() => pick(today)}>
                    Today
                  </button>
                  <button
    aria-label="Previous month"
    onClick={() => pick(shift(date, -1))}
  >
                    <ChevronLeft3 />
                  </button>

                  <button
    aria-label="Next month"
    onClick={() => pick(shift(date, 1))}
  >
                    <ChevronRight5 />
                  </button>
                </div>
                <div className="pp-month">
                  {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d, i) => <small key={i}>{d}</small>)}
                  {Array.from({ length: days2 }, (_, i) => {
    const d = date.slice(0, 8) + String(i + 1).padStart(2, "0");
    const info = dayInfo(d);
    const off = blocksForDate(asDate(d), blocks);
    const marker = off.some(allDay) ? "Day off" : off.length ? "Time blocked" : "";
    const count = items.filter(
      (a) => a.appointment_date === d
    ).length;
    return <button
      key={d}
      style={i === 0 ? { gridColumnStart: offset2 + 1 } : void 0}
      aria-current={d === today ? "date" : void 0}
      aria-pressed={d === date}
      aria-label={label(d) + ", " + count + (count === 1 ? " booking" : " bookings") + (info.closed ? ", closed" + (info.holiday ? " " + info.holiday : "") : "") + (marker ? ", " + marker : "")}
      data-closed={info.closed || void 0}
      data-time-off={marker || void 0}
      data-example-day={practice && d === guide.day || void 0}
      onClick={() => practice ? d === guide.day && guide.setStep(1) : pick(d)}
    >
                        {i + 1}
                        {count > 0 && <i />}
                      </button>;
  })}
                </div>
              </section>
              <div className="desktop-agenda"><div className="pp-day">
                <div aria-live="polite">
                  <h2>
                    {date === today ? "Today · " : ""}
                    {label(date)}
                  </h2>
                  {!dayOff && <p>{hoursLine}</p>}
                </div>
                {date >= today && !dayOff && !closed && <button
    className="pp-block"
    aria-haspopup="dialog"
    aria-expanded={blockMode}
    onClick={() => practice ? go("Availability", false, true) : setBlockMode(true)}
  >
                    <Clock4 size={16} />
                    Block time
                  </button>}
              </div>
              {!!dayBlocks.length && <button
    className="pp-time-off"
    onClick={() => go("Availability")}
  >
                  <Clock32 size={18} />
                  <span>
                    <b>{dayOff ? "Blocked all day" : "Time blocked"}</b>
                    {!dayOff && dayBlocks.map((block) => <small key={block.id}>
                          {minToLabel(hhmmToMin(block.start_time))}–
                          {hhmmToMin(block.end_time) === 1440 ? "end of day" : minToLabel(hhmmToMin(block.end_time))}
                        </small>)}
                    <small>
                      {date < today ? "View availability" : "View or edit time off"}
                    </small>
                  </span>
                  <ChevronRight5 size={18} />
                </button>}
              {(!dayOff || dayItems.length > 0) && list(dayItems, false)}</div>
            </div>}
          {tab === "Consults" && <div className="pp-page">
              <h1>Consultations</h1>
              <div className="pp-search">
                <Search size={18} />
                <input
    type="search"
    aria-label="Search consultations"
    placeholder="Search clients or offices"
    value={search}
    onChange={(e) => {
      if (!search.trim() && e.target.value.trim() && filter === "Upcoming") limit("All");
      find(e.target.value);
    }}
  />
                {search && <button aria-label="Clear search" onClick={() => find("")}>
                    <X5 size={18} />
                  </button>}
              </div>
              <div className="pp-filter">
                {["Upcoming", "Due", "Past", "All"].map((f) => <button
    key={f}
    aria-pressed={filter === f}
    data-due={f === "Due" || void 0}
    onClick={() => practice ? f === "Due" && guide.setStep(5) : limit(f)}
  >
                    {f}
                    {f === "Due" && due.length ? " " + due.length : ""}
                  </button>)}
              </div>
              {filter === "Due" && visible.length > 0 && <p className="pp-filter-note">Select a consult to record attendance or reschedule.</p>}
              {filter === "Past" && visible.length > 0 && <p className="pp-filter-note">Consults with a recorded outcome. Unmarked consults are in Due.</p>}
              {visible.length > 0 && !practice && <div className="firm-columns" aria-hidden="true">
                <span>Client</span><span>Date</span><span>Time and location</span><span>Status</span><span />
              </div>}
              {list(visible)}
            </div>}
          {reportPanel}
          {tab === "Calendar" && blockMode && !practice && availability(date, false, true, pick, (saved) => {
    setBlockMode(false);
    if (saved) toast.success("Time blocked");
  })}
          {tab === "Availability" && availability(date, startPlanning, blockMode, pick)}
          {tab !== "Settings" && <button className="pp-refresh" onClick={refresh2}>
            <RefreshCw size={15} /> Refresh {tab === "Consults" ? "consultations" : tab.toLowerCase()}
          </button>}

        </>}
    </div>;
}

// src/legal/lib/reschedule-notice.ts
function noticeSummary(n) {
  const part = (label2, s) => s.status === "sent" ? `${label2} sent` : s.status === "already_sent" ? `${label2} already sent` : `${label2} NOT sent: ${s.error ?? "unknown"}`;
  return {
    ok: !["failed", "skipped"].includes(n.text.status) && !["failed", "skipped"].includes(n.email.status),
    message: `Rescheduled. ${part("Client text", n.text)}. ${part("Firm email", n.email)}.`
  };
}

// src/legal/components/firm-portal/ClientHandover.tsx
import { ChevronDown, Mail, Phone } from "lucide-react";
function ClientHandover({
  brief,
  phone,
  email
}) {
  return <section className="pp-client-handover" aria-label="Client handover">
      <div className="pp-client-contact">
        <span>
          <Phone size={16} aria-hidden="true" />
          {phone}
        </span>
        <span>
          <Mail size={16} aria-hidden="true" />
          {email}
        </span>
        <small>
          {brief.suburb} · Lawyer {brief.lawyer}
        </small>
      </div>
      <details open>
        <summary>
          Client brief <ChevronDown size={18} aria-hidden="true" />
        </summary>
        {brief.sections.map(({ category, title: title2, points }) => <div key={category} className="pp-intel-section">
            <h3>{title2}</h3>
            {points.map((point) => <p key={point}>{point}</p>)}
          </div>)}
      </details>
    </section>;
}

// src/legal/components/firm-portal/Reclassification.tsx
import { useEffect as useEffect5, useRef as useRef7, useState as useState9 } from "react";
import {
  ChevronDown as ChevronDown2,
  CheckCircle2 as CheckCircle23,
  ChevronRight as ChevronRight6,
  FileText,
  Clock3 as Clock33
} from "lucide-react";
function Reclassification({
  appointmentId,
  client,
  pilot,
  action: action2,
  practice,
  onSaving,
  editing,
  onEdit,
  onDone,
  onSubmitted
}) {
  const [confirming, confirm2] = useState9(false);
  const [expanded, setExpanded] = useState9(false);
  const [attempted, setAttempted] = useState9(false);
  const notes = useRef7(null);
  const check = useRef7(null);
  const heading = useRef7(null);
  const more = useRef7(null);
  const wasOpen = useRef7(false);
  const [reason, setReason] = useState9("");
  const [ack, setAck] = useState9(false);
  const [request, setRequest] = useState9();
  const [error, setError] = useState9("");
  const [saving, setSaving] = useState9(false);
  const [reload, retry] = useState9(0);
  const busy = useRef7(false);
  const anchor = useRef7(null);
  const latest = useRef7(action2);
  latest.current = action2;
  useEffect5(() => {
    let active = true;
    setError("");
    void latest.current().then((r) => {
      if (r && r.appointment_id !== appointmentId) throw Error();
      if (active) setRequest(r);
    }).catch(() => {
      if (active) setError("Unable to check for a previous request.");
    });
    return () => {
      active = false;
    };
  }, [appointmentId, reload]);
  function reveal() {
    requestAnimationFrame(
      () => anchor.current?.scrollIntoView({ block: "nearest" })
    );
  }
  useEffect5(() => {
    if (editing) {
      const area = anchor.current?.closest(
        ".pp-client-scroll, .portal-dialog"
      );
      if (area) area.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      more.current?.focus({ preventScroll: true });
      reveal();
    }
    wasOpen.current = editing;
  }, [editing, confirming, request]);
  const size = Array.from(reason.trim()).length;
  const tooShort = size < 20;
  const showReasonError = attempted && tooShort;
  const showAckError = attempted && !tooShort && !ack;
  function reviewRequest() {
    setAttempted(true);
    if (tooShort || !ack) {
      const field = tooShort ? notes.current : check.current;
      field?.focus({ preventScroll: true });
      requestAnimationFrame(() => field?.scrollIntoView({ block: "center" }));
      return;
    }
    confirm2(true);
    setError("");
  }
  function cancel() {
    if (busy.current) return;
    onEdit(false);
    confirm2(false);
    setAttempted(false);
    setExpanded(false);
    setReason("");
    setAck(false);
    setError("");
  }
  const valid = ack && size >= 20 && size <= 4e3;
  async function submit() {
    if (!confirming || !valid || busy.current || request !== null) return;
    busy.current = true;
    setSaving(true);
    onSaving?.(true);
    setError("");
    try {
      const saved = await action2(reason.trim());
      if (!saved || saved.appointment_id !== appointmentId) throw Error();
      setRequest(saved);
      onSubmitted(saved);
      setReason("");
      setAck(false);
    } catch {
      setError(
        "We could not confirm submission. Please try again. A repeat attempt will not create a duplicate request."
      );
    } finally {
      busy.current = false;
      setSaving(false);
      onSaving?.(false);
    }
  }
  return <section
    ref={anchor}
    className={editing ? "firm-review fr-flow" : "firm-review"}
    aria-label="Consultation review"
  >
      {request ? <div className="fr-receipt" role="status">
          <h3 tabIndex={-1} ref={heading}>
            <CheckCircle23 size={19} aria-hidden="true" /> {request.status === "pending" ? "Reclassification requested" : "Reclassification reviewed"}
          </h3>
          <p>Submitted {historyTimestamp(request.created_at)}</p>
          <p>
            {request.status === "pending" ? "Pending review. Allow 1–2 weeks for a response. Your credit balance is unchanged." : request.status === "approved" ? "Request approved" : "Request declined"}
          </p>
          <details>
            <summary>View submitted reason</summary>
            <p className="fr-reason">{request.reason}</p>
          </details>
          {practice && <small>Test request only. No email was sent.</small>}
          {pilot && <small>Peter Test · Only the BOLD owner is notified.</small>}
          {editing && <div className="fr-buttons">
              <button type="button" onClick={onDone}>
                Done
              </button>
            </div>}
        </div> : !editing ? <>
          <button
    type="button"
    ref={more}
    className="fr-more"
    aria-expanded={expanded}
    onClick={() => {
      setExpanded(!expanded);
      reveal();
    }}
  >
            More actions <ChevronDown2 aria-hidden="true" size={17} />
          </button>
          {expanded && (request === void 0 ? error ? <div role="alert">
                  {error}{" "}
                  <button
    className="fr-link"
    onClick={() => retry((v) => v + 1)}
  >
                    Retry
                  </button>
                </div> : <p role="status">Checking previous requests…</p> : <button
    type="button"
    className="fr-link fr-start"
    onClick={() => {
      confirm2(false);
      setAttempted(false);
      setError("");
      onEdit(true);
    }}
  >
                <FileText size={18} aria-hidden="true" />
                <span>Submit a reclassification request</span>
                <ChevronRight6 size={17} aria-hidden="true" />
              </button>)}
        </> : confirming ? <div
    className="fr-form"
    role="group"
    aria-label="Confirm reclassification request"
  >
          <h3 ref={heading} tabIndex={-1}>
            Submit this request?
          </h3>
          <p className="fr-who">{client}</p>
          <p className="fr-reason fr-summary">{reason.trim()}</p>
          <p>
            Please allow 1–2 weeks for review. Your classification and credit
            balance stay the same unless the request is approved.
          </p>
          {practice ? <small>Practice only. No email will be sent.</small> : <small>
              {pilot ? "Peter Test · " : ""}BOLD will receive an email. The
              client won’t be contacted.
            </small>}
          {error && <p role="alert">{error}</p>}
          <div className="fr-buttons">
            <button
    type="button"
    disabled={saving}
    onClick={() => {
      confirm2(false);
      setError("");
    }}
  >
              Go back
            </button>
            <button
    type="button"
    disabled={!valid || saving}
    onClick={() => void submit()}
  >
              {saving ? "Submitting…" : "Submit request"}
            </button>
          </div>
        </div> : <div className="fr-form">
          <h3 ref={heading} tabIndex={-1}>
            Request a reclassification
          </h3>
          <p className="fr-who">{client}</p>
          <label htmlFor="fr-notes">Reason and supporting details</label>
          <p id="fr-hint">
            Which requirement in your agreement wasn’t met? Include relevant
            facts and dates. Leave out confidential legal advice.
          </p>
          <textarea
    id="fr-notes"
    ref={notes}
    aria-describedby="fr-hint fr-limit"
    maxLength={4e3}
    aria-invalid={showReasonError}
    required
    rows={4}
    value={reason}
    onChange={(e) => setReason(e.target.value)}
  />
          <div className="fr-count">
            {showReasonError ? <small id="fr-limit" role="alert">
                Minimum 20 characters. Add {20 - size} more.
              </small> : <small id="fr-limit">
                {tooShort ? "Minimum 20 characters" : "Minimum met"}
              </small>}
            <small>{size.toLocaleString("en-AU")} / 4,000</small>
          </div>
          <div className="fr-time">
            <Clock33 aria-hidden="true" size={17} />
            Your credit balance stays the same during review.
          </div>
          <label className="fr-check">
            <input
    type="checkbox"
    ref={check}
    checked={ack}
    aria-invalid={showAckError}
    aria-describedby={showAckError ? "fr-ack-error" : void 0}
    onChange={(e) => setAck(e.target.checked)}
  />
            I understand the 1–2 week review time and that a credit or refund is
            not guaranteed.
          </label>
          {showAckError && <small id="fr-ack-error" role="alert">
              Tick the box to confirm before continuing.
            </small>}
          {practice && <small>Practice only. No email will be sent.</small>}
          <div className="fr-buttons">
            <button type="button" onClick={cancel}>
              Cancel
            </button>
            <button type="button" onClick={reviewRequest}>
              Review request
            </button>
          </div>
        </div>}
    </section>;
}
function ReviewInbox({
  load,
  decide
}) {
  const [open, setOpen] = useState9(false);
  const [rows, setRows] = useState9();
  const [failed, fail3] = useState9(false);
  const [choice, choose] = useState9();
  const [busy, saving] = useState9(false);
  const lock = useRef7(false);
  const [feedback, tell] = useState9("");
  async function confirmDecision(row) {
    if (!decide || !choice || choice.id !== row.appointment_id || lock.current) return;
    lock.current = true;
    saving(true);
    try {
      await decide(row, choice.decision);
      tell("Request " + choice.decision + " for " + row.client + ".");
      await refresh2();
    } catch {
      tell("We couldn’t confirm the decision. Refresh requests before trying again.");
    } finally {
      lock.current = false;
      saving(false);
      choose(void 0);
    }
  }
  const generation2 = useRef7(0);
  async function refresh2() {
    choose(void 0);
    const turn = ++generation2.current;
    setRows(void 0);
    fail3(false);
    try {
      const items = await load();
      if (turn === generation2.current) setRows(items);
    } catch {
      if (turn === generation2.current) fail3(true);
    }
  }
  return <section className="firm-review">
      <button
    className="fr-more"
    aria-expanded={open}
    disabled={busy}
    onClick={() => {
      if (!open) void refresh2();
      setOpen(!open);
    }}
  >
        Reclassification requests <ChevronDown2 size={18} aria-hidden="true" />
      </button>
      {open && <div className="fr-receipt">
          {!!rows?.length && <strong>Pending review · {rows.length}</strong>}
          {feedback && <p role="status">{feedback}</p>}
          {failed ? <p role="alert">Unable to load requests.</p> : !rows ? <p role="status">Loading requests…</p> : !rows.length ? <p>No requests are awaiting review.</p> : rows.map((row) => <details key={row.appointment_id}>
                <summary>
                  {row.client || "Consultation"} ·{" "}
                  {historyTimestamp(row.created_at)}
                </summary>
                <p className="fr-reason">{row.reason}</p>
                {decide && (choice?.id === row.appointment_id ? <div className="fr-decision">
                    <strong>{choice.decision === "approved" ? "Approve" : "Decline"} this request?</strong>
                    <p>Peter Test only. This records the decision. Attendance and credits stay the same.</p>
                    <div className="fr-buttons">
                      <button disabled={busy} onClick={() => choose(void 0)}>Cancel</button>
                      <button disabled={busy} onClick={() => void confirmDecision(row)}>{busy ? "Saving…" : "Confirm decision"}</button>
                    </div>
                  </div> : <div className="fr-buttons">
                    <button disabled={busy} onClick={() => {
    tell("");
    choose({ id: row.appointment_id, decision: "declined" });
  }}>Decline</button>
                    <button disabled={busy} onClick={() => {
    tell("");
    choose({ id: row.appointment_id, decision: "approved" });
  }}>Approve</button>
                  </div>)}

              </details>)}
          <button disabled={busy} className="fr-link" onClick={() => void refresh2()}>
            Refresh requests
          </button>
        </div>}
    </section>;
}

// src/legal/components/firm-portal/FirmPortalView.tsx
init_firm_portal_credits();

// src/legal/components/firm-portal/FirmOffices.tsx
import { useId, useState as useState10 } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, ExternalLink, Check as Check3 } from "lucide-react";

// src/legal/components/ui/input.tsx
import * as React4 from "react";
var Input = React4.forwardRef(
  ({ className, type, ...props }, ref) => {
    return <input
      type={type}
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props}
    />;
  }
);
Input.displayName = "Input";

// src/legal/lib/firm-offices-api.ts
init_transport();
async function fetchFirmOffices(firmId) {
  const { data, error } = await supabase.from("firm_locations").select("id,firm_id,name,address,city,state,parking_info,nearby_landmarks,is_active,sort_order").eq("firm_id", firmId).order("sort_order").order("name");
  if (error) throw new Error(error.message);
  return data ?? [];
}
async function saveFirmOffice(office) {
  const { id, ...values } = office;
  const payload = { ...values, name: values.name.trim(), address: values.address?.trim() || null };
  if (!payload.name || !payload.address) throw new Error("Office name and address are required");
  const query2 = id ? supabase.from("firm_locations").update(payload).eq("id", id).eq("firm_id", office.firm_id) : supabase.from("firm_locations").insert(payload);
  const { data, error } = await query2.select("*").single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Office was not saved. Please retry.");
  return data;
}

// src/legal/lib/firm-offices.ts
function officeAddress(office) {
  const line = office.address?.trim();
  const area = [office.city, office.state].filter(Boolean).join(" ").toLowerCase();
  if (line && area && line.toLowerCase().replace(/\s+\d{4}$/, "").endsWith(", " + area))
    return line;
  return [office.address, office.city, office.state].filter((v) => v?.trim()).join(", ");
}
function chosenOfficeId(offices, selected) {
  const active = offices.filter((office) => office.is_active);
  if (selected) return active.some((office) => office.id === selected) ? selected : null;
  return active.length === 1 ? active[0].id : null;
}

// src/legal/lib/firm-location.ts
function locationPoints(text) {
  return (text ?? "").split(/\r?\n/).map(
    (line) => line.trim().replace(/^(?:[-*•]\s*|\d+[.)]\s+)/, "").trim()
  ).filter(Boolean);
}
function locationNotes(text) {
  return locationPoints(text).join("\n") || null;
}

// src/legal/components/firm-portal/FirmOffices.tsx
function useFirmOffices(firmId) {
  return useQuery({
    queryKey: ["firm-offices", firmId],
    queryFn: () => fetchFirmOffices(firmId),
    enabled: Boolean(firmId)
  });
}
function OfficeCards({ offices, selectedId, onSelect, onEdit, disabled }) {
  return <div className="grid min-w-0 grid-cols-1 gap-3 @min-[36rem]:grid-cols-2">
      {offices.map((office) => {
    const selected = selectedId === office.id;
    const address = officeAddress(office);
    const placeholder = office.address === "Test office only";
    return <article
      key={office.id}
      aria-label={`${office.name} office`}
      className={`flex min-w-0 flex-col rounded-xl border p-4 ${selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card"}`}
    >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <MapPin className="size-4 shrink-0" aria-hidden="true" />
                {office.name}
              </h3>
              {!office.is_active && <span className="text-sm text-muted-foreground">Inactive</span>}
              {onEdit && <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(office)}>
                  Edit office
                </Button>}
            </div>
            <p className="mt-2 break-words text-sm leading-relaxed">
              {address || "Address not added yet."}
            </p>
            {address && !placeholder && <a
      className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-4"
      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
      target="_blank"
      rel="noopener noreferrer"
    >
                Open map <ExternalLink className="size-3" aria-hidden="true" />
              </a>}
            {office.parking_info && <OfficePoints label="Parking" text={office.parking_info} />}
            {office.nearby_landmarks && <OfficePoints label="Landmarks & getting here" text={office.nearby_landmarks} />}
            {onSelect && office.is_active && <div className="mt-auto pt-4">
                <Button
      className="w-full whitespace-normal"
      type="button"
      variant={selected ? "default" : "outline"}
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => onSelect(office.id)}
    >
                  {selected && <Check3 className="mr-1 size-4" aria-hidden="true" />}
                  {selected ? `${office.name} selected` : `Choose ${office.name}`}
                </Button>
              </div>}
          </article>;
  })}
    </div>;
}
function OfficePoints({ label: label2, text }) {
  const points = locationPoints(text);
  return <div className="mt-3">
      <h4 className="text-sm font-semibold">{label2}</h4>
      {points.length ? <ul className="mt-1 list-disc space-y-1 pl-4 text-sm leading-relaxed">
          {points.map((point, i) => <li className="break-words" key={i}>
              {point}
            </li>)}
        </ul> : <p className="mt-1 text-sm text-muted-foreground">Details awaiting confirmation.</p>}
    </div>;
}
function FirmOffices({
  firmId,
  canEdit = false,
  selectedId,
  onSelect,
  disabled = false
}) {
  const query2 = useFirmOffices(firmId);
  const client = useQueryClient();
  const [draft, setDraft] = useState10(null);
  const [saving, setSaving] = useState10(false);
  const [error, setError] = useState10("");
  const id = useId();
  const offices = (query2.data ?? []).filter((office) => canEdit || office.is_active);
  async function save() {
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      await saveFirmOffice({
        ...draft,
        parking_info: locationNotes(draft.parking_info ?? ""),
        nearby_landmarks: locationNotes(draft.nearby_landmarks ?? "")
      });
      await client.invalidateQueries({ queryKey: ["firm-offices", firmId] });
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save office");
    } finally {
      setSaving(false);
    }
  }
  return <section className="@container space-y-3" aria-label="Office locations">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Office locations</h2>
        {canEdit && !draft && <Button
    type="button"
    size="sm"
    variant="outline"
    onClick={() => {
      setError("");
      setDraft({
        firm_id: firmId,
        name: "",
        address: "",
        city: "",
        state: "",
        parking_info: "",
        nearby_landmarks: "",
        is_active: true
      });
    }}
  >
            Add office
          </Button>}
      </div>
      {query2.isPending ? <p role="status" className="text-sm">
          Loading offices…
        </p> : query2.isError ? <div role="alert" className="text-sm">
          Could not load offices.{" "}
          <Button type="button" variant="outline" size="sm" onClick={() => void query2.refetch()}>
            Retry offices
          </Button>
        </div> : offices.length ? <OfficeCards
    offices={offices}
    selectedId={onSelect ? chosenOfficeId(offices, selectedId) : selectedId}
    onSelect={onSelect}
    disabled={disabled}
    onEdit={canEdit ? (office) => {
      setError("");
      setDraft(office);
    } : void 0}
  /> : <p className="text-sm text-muted-foreground">No offices added yet.</p>}
      {draft && <form
    className="space-y-3 rounded-xl border bg-card p-4"
    onSubmit={(event) => {
      event.preventDefault();
      void save();
    }}
  >
          <h3 className="text-base font-semibold">
            {draft.id ? `Edit ${draft.name}` : "Add office"}
          </h3>
          {[
    ["name", "Office name"],
    ["address", "Street address (including level or suite)"],
    ["city", "City / suburb"],
    ["state", "State / postcode"]
  ].map(([key2, label2]) => <label
    key={key2}
    htmlFor={`${id}-${key2}`}
    className="block space-y-1 text-sm font-medium"
  >
              {label2}
              <Input
    id={`${id}-${key2}`}
    value={draft[key2] ?? ""}
    required={key2 === "name" || key2 === "address"}
    disabled={saving}
    onChange={(event) => setDraft({ ...draft, [key2]: event.target.value })}
  />
            </label>)}
          {[
    ["parking_info", "Parking"],
    ["nearby_landmarks", "Landmarks & getting here"]
  ].map(([key2, label2]) => <label
    key={key2}
    htmlFor={`${id}-${key2}`}
    className="block space-y-1 text-sm font-medium"
  >
              {label2}
              <Textarea
    id={`${id}-${key2}`}
    value={draft[key2] ?? ""}
    rows={3}
    disabled={saving}
    placeholder="One short point per line"
    onChange={(event) => setDraft({ ...draft, [key2]: event.target.value })}
  />
            </label>)}
          <label className="flex items-center gap-2 text-sm">
            <input
    type="checkbox"
    checked={draft.is_active}
    disabled={saving}
    onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
  />{" "}
            Available for new bookings
          </label>
          <p className="text-sm text-muted-foreground">
            These details are copied to new bookings. Existing bookings keep their saved directions.
          </p>
          {error && <p role="alert" className="text-sm text-destructive">
              {error}
            </p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save office"}
            </Button>
            <Button
    type="button"
    variant="outline"
    disabled={saving}
    onClick={() => setDraft(null)}
  >
              Cancel
            </Button>
          </div>
        </form>}
    </section>;
}

// src/legal/components/firm-portal/FirmPortalView.tsx
init_transport();
init_transport();
init_timezone();
import { lazy, Suspense, useEffect as useEffect11, useMemo as useMemo3, useRef as useRef14, useState as useState20 } from "react";
import {
  Calendar as CalendarIcon,
  ClipboardList,
  CalendarDays as CalendarDays3,
  List as ListIcon,
  Plus as Plus6,
  Trash2 as Trash25,
  AlertCircle,
  RefreshCw as RefreshCw2,
  CalendarClock as CalendarClock2,
  BookOpen as BookOpen3,
  CirclePlay
} from "lucide-react";
import { toast as toast3 } from "sonner";

// src/legal/lib/collect-pages.ts
async function collectPages(read, size = 500) {
  const result = [];
  for (let offset2 = 0; ; offset2 += size) {
    const { data, error } = await read(offset2, offset2 + size - 1);
    if (error) throw new Error(error.message);
    if (!data) throw new Error("The database returned no page data");
    result.push(...data);
    if (data.length < size) return result;
  }
}

// src/legal/components/firm-portal/FirmPortalView.tsx
init_slot_generation();
init_firm_portal_credits();
init_firm_no_shows();

// src/legal/components/firm-portal/FirmPackBalanceCard.tsx
init_firm_portal_credits();
init_transport();
init_transport();
init_timezone();
import { useCallback as useCallback3, useEffect as useEffect6, useMemo as useMemo2, useState as useState11 } from "react";
import { Plus as Plus2, Trash2, ChevronDown as ChevronDown3, ChevronUp, Info } from "lucide-react";
import { toast as toast2 } from "sonner";
init_transport();

// src/legal/components/ui/switch.tsx
import * as React5 from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";
var Switch = React5.forwardRef(({ className, ...props }, ref) => <SwitchPrimitives.Root
  className={cn(
    "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input",
    className
  )}
  {...props}
  ref={ref}
>
    <SwitchPrimitives.Thumb
  className={cn(
    "pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
  )}
/>
  </SwitchPrimitives.Root>);
Switch.displayName = SwitchPrimitives.Root.displayName;

// src/legal/components/ui/dialog.tsx
import * as React6 from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X as X6 } from "lucide-react";
var Dialog5 = DialogPrimitive.Root;
var DialogPortal = DialogPrimitive.Portal;
var DialogOverlay = React6.forwardRef(({ className, ...props }, ref) => <DialogPrimitive.Overlay
  ref={ref}
  className={cn(
    "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
    className
  )}
  {...props}
/>);
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;
var DialogContent = React6.forwardRef(({ className, children, ...props }, ref) => <DialogPortal>
    <PartnerDialogLayer
  overlayClassName="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
  ref={ref}
  className={cn(
    "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:rounded-lg",
    className
  )}
  {...props}
>
      {children}
      <DialogPrimitive.Close data-portal-dismiss="" className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background cursor-pointer transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
        <X6 className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </PartnerDialogLayer>
  </DialogPortal>);
DialogContent.displayName = DialogPrimitive.Content.displayName;
var DialogHeader = ({ className, ...props }) => <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)} {...props} />;
DialogHeader.displayName = "DialogHeader";
var DialogFooter = ({ className, ...props }) => <div
  className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
  {...props}
/>;
DialogFooter.displayName = "DialogFooter";
var DialogTitle = React6.forwardRef(({ className, ...props }, ref) => <DialogPrimitive.Title
  ref={ref}
  className={cn("text-lg font-semibold leading-none tracking-tight", className)}
  {...props}
/>);
DialogTitle.displayName = DialogPrimitive.Title.displayName;
var DialogDescription = React6.forwardRef(({ className, ...props }, ref) => <DialogPrimitive.Description
  ref={ref}
  className={cn("text-sm text-muted-foreground", className)}
  {...props}
/>);
DialogDescription.displayName = DialogPrimitive.Description.displayName;

// src/legal/components/firm-portal/FirmPackBalanceCard.tsx
init_firm_portal_credits();
function FirmPackBalanceCard({
  firmId,
  isAdmin,
  threshold = 3,
  refreshKey = 0,
  appointments,
  readOnly = false
}) {
  const setPackOnHold = useServerFn(Unavailable);
  const [packs, setPacks] = useState11([]);
  const { delivered, bookedSlots, noShows } = countPortalCredits(appointments, firmId);
  const [now, setNow] = useState11(() => /* @__PURE__ */ new Date());
  useEffect6(() => {
    const timer = window.setInterval(() => setNow(/* @__PURE__ */ new Date()), 6e4);
    return () => window.clearInterval(timer);
  }, []);
  const attendance = firmShowRate(appointments, firmId, now);
  const [loading, setLoading] = useState11(true);
  const [loadError, setLoadError] = useState11(false);
  const [showAdd, setShowAdd] = useState11(false);
  const [showHistory, setShowHistory] = useState11(false);
  const load = useCallback3(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const packRows = await collectPages(
        (from, to) => (isAdmin ? supabase.from("firm_packs").select("id,firm_id,pack_size,purchased_at,status,on_hold") : supabase.from("partner_credits").select("id,firm_id,pack_size,purchased_at,status,on_hold")).eq("firm_id", firmId).order("purchased_at", { ascending: true }).order("id").range(from, to)
      );
      setPacks(packRows ?? []);
    } catch {
      setLoadError(true);
      setLoading(false);
      return;
    }
    setLoading(false);
  }, [firmId, isAdmin]);
  useEffect6(() => {
    void load();
  }, [load, refreshKey]);
  const { activePack, totalRemaining, totalCapacity } = useMemo2(() => {
    const sorted = packs.filter(isCountedPack).sort(comparePackDates);
    let remaining = delivered;
    let active = null;
    let deliveredIn = 0;
    for (const p of sorted) {
      if (remaining >= p.pack_size) {
        remaining -= p.pack_size;
        continue;
      }
      active = p;
      deliveredIn = remaining;
      remaining = 0;
      break;
    }
    if (!active && sorted.length > 0) {
      active = sorted[sorted.length - 1] ?? null;
      deliveredIn = active?.pack_size ?? 0;
    }
    const totalCap = sorted.reduce((s, p) => s + p.pack_size, 0);
    const totalRem = creditBalance(totalCap, bookedSlots);
    return {
      activePack: active,
      deliveredInActive: deliveredIn,
      sizeOfActive: active?.pack_size ?? 0,
      totalRemaining: totalRem,
      totalCapacity: totalCap
    };
  }, [packs, delivered, bookedSlots]);
  const reserved = Math.max(0, bookedSlots - delivered);
  const noPacks = !packs.some(isCountedPack);
  const low = !noPacks && totalRemaining <= threshold;
  const holdPack = packs.find((pack) => pack.status === "active" && pack.on_hold) ?? activePack;
  const activeOnHold = packs.some((pack) => pack.status === "active" && pack.on_hold);
  const toggleHold = async () => {
    if (!holdPack) return;
    try {
      await setPackOnHold({ data: { packId: holdPack.id, onHold: !holdPack.on_hold } });
      toast2.success(holdPack.on_hold ? "Pack resumed" : "Pack put on hold");
      void load();
    } catch (e) {
      toast2.error(e instanceof Error ? e.message : "Failed to update pack");
    }
  };
  return <section className="portal-credits" aria-label="Pack credit">
      <div className="portal-credits-heading">
        <div className="flex items-center gap-3">
          <h2>Credits</h2>
          {!loading && !loadError && (activeOnHold || low) && <span className="portal-credit-status">
              <span aria-hidden="true">●</span>{" "}
              {activeOnHold ? "On hold" : totalRemaining < 0 ? "Credits owing" : totalRemaining === 0 ? "Empty" : "Low"}
            </span>}
        </div>
        {isAdmin && firmId !== PILOT_FIRM && <div className="flex flex-wrap items-center gap-2">
            {activePack && <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={activeOnHold} onCheckedChange={() => void toggleHold()} />
                On hold
              </label>}
            <Button
    size="sm"
    variant="outline"
    onClick={() => setShowHistory((v) => !v)}
    aria-expanded={showHistory}
  >
              History{" "}
              {showHistory ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown3 className="ml-1 h-3.5 w-3.5" />}
            </Button>
            <Button size="sm" onClick={() => setShowAdd(true)}>
              <Plus2 className="mr-1 h-3.5 w-3.5" />
              Add pack
            </Button>
          </div>}
        {!isAdmin && <FirmPackRequest firmId={firmId} balance={totalRemaining} disabled={readOnly || loading || loadError} />}
      </div>
      {loading ? <div
    className="h-24 animate-pulse rounded-lg bg-muted"
    aria-label="Loading credits"
    role="status"
  /> : loadError ? <div role="alert" className="py-5 text-sm text-destructive">
          Could not load your credits.{" "}
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div> : <>
          <div className="portal-credit-grid">
            <div className={`portal-credit-available ${low ? "is-low" : ""}`}>
              <strong>{totalRemaining.toLocaleString()}</strong>
              <span>credits available</span>
            </div>
            <dl className="portal-credit-stats">
              <div>
                <dt>Reserved</dt>
                <dd>{reserved.toLocaleString()}</dd>
                <span>booked consultations</span>
              </div>
              <div>
                <dt>Used</dt>
                <dd>{delivered.toLocaleString()}</dd>
                <span>attended</span>
              </div>
              <div>
                <dt>Purchased</dt>
                <dd>{totalCapacity.toLocaleString()}</dd>
                <span>all time</span>
              </div>
              <div>
                <dt>Attendance rate</dt>
                <dd>
                  {attendance.percentage === null ? "—" : `${Math.round(attendance.percentage)}%`}
                </dd>
                <span>{attendance.past ? "recorded outcomes" : "no outcomes yet"}</span>
              </div>
            </dl>
          </div>
          <details className="portal-credit-help">
            <summary>
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              How attendance is calculated
            </summary>
            <p>
              {attendance.past ? `${attendance.past - attendance.noShows} of ${attendance.past} recorded consultations attended, ${attendance.noShows} marked no-show. ` : "Your attendance rate appears after the first recorded outcome. "}
              Unmarked, upcoming, cancelled,
              disqualified and test appointments are excluded. This does not change your credit
              balance. Repeat no-shows for the same client at this firm count once in both the
              no-show total and the attendance rate.
            </p>
          </details>
          {noShows > 0 && <p className="mt-3 text-xs text-muted-foreground">
              {noShows} no-show{noShows === 1 ? "" : "s"} · no credits used
            </p>}
          {(activeOnHold || noPacks || low) && <p className="portal-credit-notice">
              {activeOnHold ? "Bookings are paused while this pack is on hold." : totalRemaining < 0 ? `${-totalRemaining} ${totalRemaining === -1 ? "credit is" : "credits are"} owing. Your next purchased pack first covers these advance bookings.` : firmId === PILOT_FIRM ? "Test calendar. Pack requests use fictional credits and won’t charge anyone." : noPacks ? isAdmin ? "Add a pack to make credits available for bookings." : "Select Add pack to request your first pack. BOLD will confirm the rate with your firm." : totalRemaining === 0 ? isAdmin ? "No credits available — add a pack to continue bookings." : "Select Add pack to request additional consultation credits." : `${totalRemaining} ${totalRemaining === 1 ? "credit" : "credits"} available. Please arrange additional credits to continue accepting bookings.`}
            </p>}
          <details className="portal-credit-help">
            <summary>
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              How credits work
            </summary>
            <p>
              Each booked consultation reserves one credit. Once the client attends, it moves to
              Used. Cancelled, no-show and disqualified appointments do not use a credit.
              Appointments awaiting an outcome remain reserved. Advance bookings can take the
              balance below zero. New credits cover any outstanding balance first.
            </p>
          </details>
          {showHistory && isAdmin && <PackHistoryList packs={packs} delivered={delivered} onChange={load} />}
        </>}
      {showAdd && isAdmin && <AddPackModal
    firmId={firmId}
    onClose={() => setShowAdd(false)}
    onSaved={() => {
      setShowAdd(false);
      void load();
    }}
  />}
    </section>;
}
function PackHistoryList({
  packs,
  delivered,
  onChange
}) {
  const sorted = [...packs].sort(comparePackDates);
  let remaining = delivered;
  const rows = sorted.map((p) => {
    const del2 = isCountedPack(p) ? Math.min(p.pack_size, remaining) : 0;
    remaining -= del2;
    return { p, delivered: del2 };
  });
  const del = async (id) => {
    if (!confirm("Delete this pack? This affects the balance calculation.")) return;
    const { error } = await supabase.from("firm_packs").delete().eq("id", id);
    if (error) {
      toast2.error(error.message);
      return;
    }
    toast2.success("Pack deleted");
    onChange();
  };
  return <div className="mt-6 border-t border-border pt-4">
      <div className="mb-3 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        Pack history
      </div>
      <div className="flex flex-col gap-2">
        {rows.map(({ p, delivered: d }) => <div
    key={p.id}
    className="flex items-center justify-between rounded-lg bg-muted px-3.5 py-2.5 text-sm"
  >
            <div>
              <strong className="text-foreground">
                {d} / {p.pack_size}
              </strong>{" "}
              delivered
              <span className="ml-2.5 text-muted-foreground">
                {isCountedPack(p) ? "purchased" : "voided — not purchased"}{" "}
                {packDateLabel(p)}
              </span>
              {p.on_hold && <span className="ml-2.5 text-destructive">· on hold</span>}
            </div>
            <button
    onClick={() => void del(p.id)}
    className="p-1 text-destructive"
    title="Delete pack"
  >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>)}
      </div>
    </div>;
}
function AddPackModal({
  firmId,
  onClose,
  onSaved
}) {
  const [sizeStr, setSizeStr] = useState11("10");
  const [purchasedAt, setPurchasedAt] = useState11(sydneyTodayISO());
  const [pricePerShow, setPricePerShow] = useState11("");
  const [saving, setSaving] = useState11(false);
  const size = parseInt(sizeStr, 10);
  const save = async () => {
    if (!Number.isFinite(size) || size <= 0) {
      toast2.error("Pack size must be greater than 0");
      return;
    }
    setSaving(true);
    const price = parseFloat(pricePerShow);
    const { error } = await supabase.from("firm_packs").insert({
      firm_id: firmId,
      pack_size: size,
      purchased_at: purchasedAt,
      ...Number.isFinite(price) ? { price_per_show: price } : {}
    });
    setSaving(false);
    if (error) {
      toast2.error(error.message);
      return;
    }
    toast2.success(`Added ${size}-client pack`);
    onSaved();
  };
  return <Dialog5
    open
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
      <DialogContent className="firm-portal-ui portal-dialog">
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "var(--font-heading)" }}>Add client pack</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          The firm will see this balance in their portal. A credit is consumed each time a client
          shows up.
        </p>

        <label className="mb-1 block text-sm font-semibold text-foreground">
          Pack size (number of clients)
        </label>
        <div className="mb-3 flex flex-wrap gap-2">
          {[10, 20, 30, 50].map((n) => <Button
    key={n}
    type="button"
    size="sm"
    variant={size === n ? "default" : "outline"}
    onClick={() => setSizeStr(String(n))}
  >
              {n}
            </Button>)}
        </div>
        <Input
    type="number"
    min={1}
    value={sizeStr}
    onChange={(e) => setSizeStr(e.target.value.replace(/[^0-9]/g, ""))}
    className="mb-4"
  />

        <label className="mb-1 block text-sm font-semibold text-foreground">Date of purchase</label>
        <Input
    type="date"
    value={purchasedAt}
    onChange={(e) => setPurchasedAt(e.target.value)}
    className="mb-4"
  />

        <label className="mb-1 block text-sm font-semibold text-foreground">
          Price per show (optional)
        </label>
        <Textarea
    value={pricePerShow}
    onChange={(e) => setPricePerShow(e.target.value.replace(/[^0-9.]/g, ""))}
    placeholder="e.g. 150"
    rows={1}
  />

        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Add pack"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog5>;
}

// src/legal/components/firm-portal/FirmPortalView.tsx
init_transport();
init_transport();

// src/legal/components/firm-portal/WeekPlanner.tsx
init_firm_schedule();
init_slot_generation();
import { useState as useState12 } from "react";
function WeekPlanner({
  schedule,
  initial,
  readOnly = false,
  onSave
}) {
  const today = scheduleDate(/* @__PURE__ */ new Date(), schedule.zone);
  const [version, setVersion] = useState12(schedule.version);
  const [from, start3] = useState12(initial && initial > today ? initial : today);
  const [weeks, span] = useState12(3);
  const [selected, select] = useState12([]);
  const [mode, switchTo] = useState12("hours");
  const [hours2, setHours] = useState12(["09:00", "17:00"]);
  const [meeting, setMeeting] = useState12(["12:00", "13:00"]);
  const [error, warn] = useState12("");
  const [busy, saving] = useState12(false);
  const dates = validDate(from) && from >= today ? Array.from({ length: weeks * 7 }, (_, i) => addDays(from, i)) : [];
  const [a, b] = mode === "closed" ? ["00:00", "24:00"] : mode === "hours" ? hours2 : meeting;
  const set = mode === "hours" ? setHours : setMeeting;
  function details(d) {
    const date = asDate(d);
    const exception = schedule.overrides.find((o) => o.override_date === d);
    const holiday2 = schedule.holidays?.[d]?.name || holidayLabelFor(date, schedule.overrides, schedule.state);
    const blocks = blocksForDate(date, schedule.blocks);
    const unavailable = holiday2 || (exception && exception.override_type !== "open" ? "Closed" : blocks.some(
      (x) => hhmmToMin(x.start_time) === 0 && hhmmToMin(x.end_time) === 1440
    ) ? "Blocked" : "");
    const booked = schedule.appointments.some((x) => x.appointment_date === d);
    return { unavailable, booked, exception, blocked: blocks.length > 0 };
  }
  const eligible = dates.filter((d) => !details(d).unavailable);
  const days2 = dates.filter((d) => selected.includes(d));
  const changed3 = days2.filter((d) => details(d).exception).length;
  const command = mode === "hours" ? { action: "hours", dates: days2, start: a, end: b, closed: false } : { action: "block", dates: days2, start: a, end: b };
  const needsReview = days2.length > 0 && version !== schedule.version;
  let problem = "";
  if (needsReview)
    problem = "The calendar changed. Review your dates before applying.";
  else if (!dates.length) problem = "Choose today or a future date.";
  else if (days2.some((d) => !eligible.includes(d)))
    problem = "A selected day is closed. Clear your selection and choose open dates.";
  else if (days2.length) {
    try {
      if (!a || !b || a >= b)
        throw Error("Choose an end time after the start.");
      if (mode === "hours" && hhmmToMin(b) - hhmmToMin(a) < schedule.consultation_minutes)
        throw Error(
          "Allow at least " + schedule.consultation_minutes + " minutes for one consultation."
        );
      applyScheduleCommand(schedule, command, () => "preview");
    } catch (e) {
      problem = e.message;
    }
  }
  async function save() {
    if (readOnly || busy || !days2.length || problem) return;
    saving(true);
    try {
      await onSave(command, version);
    } catch (e) {
      warn(e.message);
    } finally {
      saving(false);
    }
  }
  function pick(values) {
    if (!selected.length || !values.length) setVersion(schedule.version);
    select(values);
    warn("");
  }
  return <fieldset className="week-plan" disabled={busy}>
      <p className="wp-intro">
        Apply one change to several dates. Your regular week stays the same.
      </p>
      <strong>1. What changes on these days?</strong>
      <div className="wp-mode">
        {["hours", "block", "closed"].map((m, i) => <button
    key={m}
    aria-pressed={mode === m}
    onClick={() => {
      switchTo(m);
      warn("");
    }}
  >
            {["Set hours", "Block time", "Full day off"][i]}
          </button>)}
      </div>
      {mode !== "closed" && <div className="wp-pair">
          <label>
            From
            <input
    type="time"
    value={a}
    onChange={(e) => {
      set([e.target.value, b]);
      warn("");
    }}
  />
          </label>
          <label>
            To
            <input
    type="time"
    value={b}
    onChange={(e) => {
      set([a, e.target.value]);
      warn("");
    }}
  />
          </label>
        </div>}
      <strong>2. Choose your dates</strong>
      <div className="wp-pair">
        <label>
          Starting from
          <input
    type="date"
    min={today}
    value={from}
    onChange={(e) => {
      start3(e.target.value);
      pick([]);
    }}
  />
        </label>
        <label>
          Show
          <select
    value={weeks}
    onChange={(e) => {
      span(Number(e.target.value));
      pick([]);
    }}
  >
            {[2, 3, 4, 6].map((n) => <option value={n} key={n}>
                {n} weeks
              </option>)}
          </select>
        </label>
      </div>
      <div className="wp-preset">
        <button
    onClick={() => pick(
      eligible.filter((d) => {
        const n = asDate(d).getDay();
        return n > 0 && n < 6;
      })
    )}
  >
          Mon–Fri
        </button>
        <button onClick={() => pick(eligible)}>All dates</button>
        <button onClick={() => pick([])}>Clear</button>
      </div>
      <div className="wp-grid">
        {dates.length > 0 && weekDays.map(({ n, label: label2 }) => <span key={n}>{label2}</span>)}
        {dates.map((d, i) => {
    const { booked, unavailable, blocked } = details(d);
    const on = days2.includes(d);
    const marker = booked ? "Appointment" : blocked ? "Blocked time" : "";
    return <button
      key={d + "day"}
      style={i === 0 ? { gridColumnStart: asDate(d).getDay() + 1 } : void 0}
      title={unavailable || marker || formatDay(d)}
      aria-label={[formatDay(d), unavailable, marker].filter(Boolean).join(", ")}
      disabled={!!unavailable}
      aria-pressed={on}
      onClick={() => pick(on ? days2.filter((v) => v !== d) : [...days2, d])}
    >
              {(i === 0 || d.endsWith("-01")) && <small>
                  {asDate(d).toLocaleDateString("en-AU", { month: "short" })}
                </small>}
              {Number(d.slice(-2))}
              {marker && <i />}
            </button>;
  })}
      </div>
      <p>Dots mark bookings or blocks. Crossed-out dates are protected.</p>
      <p>
        {mode === "hours" ? (changed3 ? "Replaces special hours on " + changed3 + " selected " + (changed3 === 1 ? "date." : "dates.") + " " : "") + "Existing blocks and all other dates stay the same." : mode === "closed" ? "The selected dates will be blocked all day. Existing bookings won’t move." : "The same time will be blocked on each selected date."}
      </p>
      {problem || error ? <>
          <p role="alert">{problem || error}</p>
          {needsReview && <button
    onClick={() => {
      setVersion(schedule.version);
      warn("");
    }}
  >
              Review updated dates
            </button>}
        </> : days2.length > 0 && <p aria-live="polite">
            <b>
              {mode === "closed" ? "Full day off" : (mode === "hours" ? "Open " : "Blocked ") + rangeLabel(hhmmToMin(a), hhmmToMin(b))}
            </b>{" "}
            ·{" "}
            {days2.map(
    (d) => asDate(d).toLocaleDateString("en-AU", {
      day: "numeric",
      month: "short"
    })
  ).join(", ")}
          </p>}
      <button
    className="wp-apply"
    disabled={readOnly || !days2.length || !!problem || busy}
    onClick={() => void save()}
  >
        {busy ? "Saving…" : days2.length ? "Apply to " + days2.length + (days2.length === 1 ? " date" : " dates") : "Select dates above"}
      </button>
    </fieldset>;
}

// src/legal/components/firm-portal/FirmAvailabilityPanel.tsx
init_transport();
init_transport();
init_transport();
import { useCallback as useCallback4, useEffect as useEffect7, useState as useState13 } from "react";
import { useQuery as useQuery2, useQueryClient as useQueryClient2 } from "@tanstack/react-query";
function FirmAvailabilityPanel({
  firmId,
  initialDay,
  readOnly = false,
  ownerHandle,
  onDay,
  openBlock = false,
  onQuickClose,
  startPlanning = false,
  onChange
}) {
  const load = useServerFn(getFirmSchedule), save = useServerFn(saveFirmSchedule), history = useServerFn(getFirmCalendarHistory), cache2 = useQueryClient2();
  const [weekDay, setWeekDay] = useState13(initialDay);
  const selectDay = (day) => {
    setWeekDay(day);
    onDay?.(day);
  };
  const [quick, setQuick] = useState13(openBlock);
  const [plan, setPlan] = useState13(startPlanning);
  const [updatedVersion, setUpdatedVersion] = useState13(null);
  const key2 = ["firm-schedule", firmId];
  const { data, error, isPending, refetch } = useQuery2({
    queryKey: key2,
    queryFn: () => load({ data: { firmId } }),
    refetchInterval: 8e3,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always"
  });
  useEffect7(() => {
    const refresh2 = () => {
      void cache2.invalidateQueries({ queryKey: ["firm-schedule", firmId] });
    };
    const channel = supabase.channel(`firm-schedule-${firmId}`);
    for (const table of [
      "firm_trading_hours",
      "partner_changes",
      "firm_availability"
    ])
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `firm_id=eq.${firmId}` },
        refresh2
      );
    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [firmId, cache2]);
  const loadHistory = useCallback4(
    (input) => history({ data: { firmId, ...input } }),
    [firmId, history]
  );
  if (!data)
    return <div role={error ? "alert" : "status"} className={onQuickClose ? "pp-block-progress" : "p-6"}>
        {onQuickClose && <button onClick={() => onQuickClose(false)}>Cancel</button>}
        {isPending ? "Loading availability…" : error?.message}
        {!isPending && <button className="ml-3 underline" onClick={() => void refetch()}>
            Retry
          </button>}
      </div>;
  const editDates = () => {
    setQuick(false);
    if (initialDay) window.scrollTo(0, 0);
    setPlan(!plan);
    setUpdatedVersion(null);
  };
  return <div hidden={!!onQuickClose} style={{ display: onQuickClose ? "none" : "contents" }}>
      {error && <p role="alert">
          Availability could not refresh.{" "}
          <button onClick={() => void refetch()}>Retry</button>
        </p>}
      <div className="pp-availability-head p-3" data-planning={plan}>
        {initialDay && <h1>{plan ? "Edit multiple dates" : "Availability"}</h1>}
        {(plan || !initialDay) && <button
    className="min-h-11 w-full rounded-xl bg-blue-700 px-4 py-2 text-white font-semibold"
    onClick={editDates}
  >
            {plan ? "Back" : "Edit multiple dates"}
          </button>}
        {updatedVersion === data.version && <p role="status" className="pt-2 text-sm">
            Availability updated
          </p>}
      </div>
      {plan ? <div className="px-3 pb-6">
          <WeekPlanner
    readOnly={readOnly}
    initial={weekDay}
    schedule={data}
    onSave={async (command, version) => {
      if (readOnly) throw Error("Read-only firm view.");
      const updated = await save({
        data: { firmId, version, command, ...ownerHandle ? { ownerHandle } : {} }
      });
      cache2.setQueryData(key2, updated);
      onChange();
      if ("dates" in command && command.dates.length)
        selectDay(command.dates[0]);
      if (initialDay) window.scrollTo(0, 0);
      setPlan(false);
      setUpdatedVersion(updated.version);
    }}
  />
        </div> : <FirmAvailabilityCalendar
    mobile={!!initialDay}
    {...initialDay ? { editDates } : {}}
    readOnly={readOnly}
    key={firmId}
    initialDate={weekDay}
    openBlock={quick}
    onQuickClose={onQuickClose}
    onNavigate={selectDay}
    schedule={data}
    onRefresh={() => void refetch()}
    loadHistory={loadHistory}
    onSave={async (command, version) => {
      if (readOnly) throw Error("Read-only firm view.");
      const updated = await save({ data: { firmId, version, command, ...ownerHandle ? { ownerHandle } : {} } });
      cache2.setQueryData(key2, updated);
      onChange();
      return updated;
    }}
  />}
    </div>;
}

// src/legal/components/firm-portal/FirmPortalView.tsx
var PartnerSetup2 = lazy(() => Promise.resolve().then(() => (init_PartnerSetup(), PartnerSetup_exports)));
var CHASE_LABELS = {
  requested: "Bold following up",
  rebooked: "Bold: rebooked",
  not_proceeding: "Bold: not proceeding",
  no_answer: "Bold: no answer",
  voicemail: "Bold: voicemail left"
};
var CHASE_CLASSES = {
  requested: "bg-amber-500/10 text-amber-600 border-amber-500/30",
  rebooked: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30",
  not_proceeding: "bg-muted text-muted-foreground border-border",
  no_answer: "bg-destructive/10 text-destructive border-destructive/30",
  voicemail: "bg-primary/10 text-primary border-primary/30"
};
var OUTCOME_META = {
  upcoming: { label: "Upcoming", classes: "bg-primary/10 text-primary border-primary/30" },
  show: { label: "Showed up", classes: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" },
  noshow: { label: "No show", classes: "bg-destructive/10 text-destructive border-destructive/30" },
  signed: { label: "Signed", classes: "bg-violet-500/10 text-violet-500 border-violet-500/30" },
  disqualified: { label: "Disqualified", classes: "bg-muted text-muted-foreground border-border" }
};
var MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
function SkeletonBlock({ className = "" }) {
  return <div className={`animate-pulse rounded-md bg-muted ${className}`} />;
}
function PortalSkeleton() {
  return <div className="p-6" aria-busy="true" aria-live="polite">
      <div className="mb-4 flex flex-wrap gap-2.5">
        <SkeletonBlock className="h-9 w-44" />
        <SkeletonBlock className="h-9 w-36" />
        <SkeletonBlock className="h-9 w-36" />
      </div>
      <div className="overflow-hidden rounded-xl border border-border">
        <div className="border-b border-border bg-muted px-4 py-2.5">
          <SkeletonBlock className="h-3 w-24" />
        </div>
        {[0, 1, 2, 3].map((i) => <div
    key={i}
    className="flex items-center gap-3.5 border-b border-border px-4 py-4 last:border-0"
  >
            <SkeletonBlock className="h-10 w-10 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <SkeletonBlock className="h-3.5 w-1/2" />
              <SkeletonBlock className="h-3 w-1/3" />
            </div>
            <SkeletonBlock className="h-5 w-20 rounded-full" />
          </div>)}
      </div>
    </div>;
}
function PortalErrorCard({ message, onRetry }) {
  return <div className="p-6" role="alert">
      <div className="mx-auto mt-10 max-w-lg rounded-xl border border-border bg-card p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
          <AlertCircle className="h-7 w-7 text-destructive" />
        </div>
        <div className="mb-2 text-lg font-bold" style={{ fontFamily: "var(--font-heading)" }}>
          Couldn't load your portal
        </div>
        <div className="mb-6 text-sm leading-relaxed text-muted-foreground">{message}</div>
        <Button onClick={onRetry}>
          <RefreshCw2 className="mr-2 h-3.5 w-3.5" /> Retry
        </Button>
      </div>
    </div>;
}
function AppointmentsEmptyState({
  variant,
  tab
}) {
  const tabLabel = tab === "upcoming" ? "upcoming appointments" : tab === "past" ? "past appointments" : tab === "noshow" ? "no-shows" : "disqualified clients";
  const title2 = variant === "no-filter-match" ? "No matching appointments" : variant === "empty-tab" ? `No ${tabLabel}` : "No appointments yet";
  const body = variant === "no-filter-match" ? "Try clearing your filters or picking a different date range." : variant === "empty-tab" ? tab === "upcoming" ? "You're all caught up — nothing booked in yet. New bookings will appear here automatically." : `Nothing in ${tabLabel} right now.` : "When clients are booked in, they'll appear here so you can manage them.";
  return <div className="px-8 py-14 text-center">
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
        <CalendarClock2 className="h-7 w-7 text-primary" />
      </div>
      <div className="mb-1.5 text-base font-bold" style={{ fontFamily: "var(--font-heading)" }}>
        {title2}
      </div>
      <div className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">{body}</div>
    </div>;
}
function ymd(d) {
  return ymdLocal(d);
}
function parseDateOnly(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year ?? 1970, (month || 1) - 1, day || 1);
}
function parseTimeParts(t) {
  const m = /^(\d{1,2}):(\d{2})\s*(am|pm)?/i.exec((t ?? "").trim());
  if (!m) return null;
  let h = parseInt(m[1] ?? "0", 10);
  const suffix = m[3]?.toLowerCase();
  if (suffix === "pm" && h < 12) h += 12;
  if (suffix === "am" && h === 12) h = 0;
  return { h, min: m[2] ?? "00" };
}
function parseAppointmentDateTime(dateStr, timeStr) {
  const base = parseDateOnly(dateStr);
  const parts = parseTimeParts(timeStr);
  if (parts) base.setHours(parts.h, Number(parts.min), 0, 0);
  return base;
}
function fmtTime(t) {
  const parts = parseTimeParts(t);
  if (!parts) return t;
  const ampm = parts.h >= 12 ? "pm" : "am";
  const h = parts.h % 12 || 12;
  return `${h}:${parts.min}${ampm}`;
}
function FirmPortalView({
  accountId,
  firmId,
  mobileHeader,
  leavePreview,
  ownerTools,
  settingsFooter,
  pendingRequests,
  cancelTrial,
  onSignOut,
  switchFirm,
  ownerBar,
  onBehalf,
  ownerPosition,
  calendarEditor,
  startManaging,
  firmName,
  isAdmin = false
}) {
  const [tab, setTab] = useState20("appointments");
  const [setupDirty, setSetupDirty] = useState20(false);
  function switchTab(next) {
    if (tab === "setup" && next !== tab && setupDirty && !window.confirm("Leave without saving this draft? Your changes since the last save will be lost.")) return;
    if (next !== tab) setSetupDirty(false);
    setTab(next);
  }
  const [defaults, setDefaults] = useState20({});
  const [appts, setAppts] = useState20([]);
  const [tradingHours, setTradingHours] = useState20([]);
  const [blockedSlots, setBlockedSlots] = useState20([]);
  const [overrides, setOverrides] = useState20([]);
  const [loading, setLoading] = useState20(true);
  const [loadError, setLoadError] = useState20(null);
  const inDashboard = !!accountId;
  const [packs, updatePacks] = useState20({ capacity: 0, hold: false, revision: 0 });
  const [syncedAt, sync] = useState20(null);
  const reloadRef = useRef14(() => {
  });
  const reload = () => reloadRef.current();
  const [selected, setSelected] = useState20(null);
  const [movedTo, setMovedTo] = useState20(null);
  const [firmState, setFirmState] = useState20(null);
  useEffect11(() => {
    let cancelled = false;
    let previousPacks = "";
    const queue = refreshQueue(async () => {
      try {
        const results = await Promise.all([
          collectPages(
            (from, to) => (isAdmin ? supabase.from("firm_appointments").select("*") : supabase.from("partner_visits").select("id,firm_id,lead_id,client_name,client_phone,client_email,ex_partner_name,appointment_date,appointment_time,consultation_duration_minutes,status,conflict_status,outcome,consult_summary,consult_mode,location_id,location_name,location_address,location_parking_info,location_nearby_landmarks")).eq("firm_id", firmId).order("appointment_date").order("id").range(from, to)
          ).then((data) => ({ data, error: null })),
          supabase.from("firm_trading_hours").select("*").eq("firm_id", firmId),
          collectPages(
            (from, to) => supabase.from("partner_blocks").select(
              "id, date, start_time, end_time, is_recurring, recur_pattern, recur_day_of_week, recur_days_of_week, recur_day_of_month, recur_nth_week, recur_until, excluded_dates"
            ).eq("firm_id", firmId).order("id").range(from, to)
          ).then((data) => ({ data, error: null })),
          collectPages(
            (from, to) => supabase.from("firm_availability").select("id, override_date, override_type, start_time, end_time").eq("firm_id", firmId).order("id").range(from, to)
          ).then((data) => ({ data, error: null })),
          (isAdmin ? supabase.from("firms").select("state") : supabase.from("partner_firms").select("state,starts_on,alerts,threshold")).eq("id", firmId).maybeSingle(),
          collectPages((from, to) => (isAdmin ? supabase.from("firm_packs").select("id,firm_id,status,on_hold,pack_size") : supabase.from("partner_credits").select("id,firm_id,status,on_hold,pack_size")).eq("firm_id", firmId).order("id").range(from, to))
        ]);
        if (cancelled) return;
        const [
          { data: a, error: aErr },
          { data: th, error: thErr },
          { data: bs, error: bsErr },
          { data: ov, error: ovErr },
          { data: firm2, error: firmErr },
          packRows
        ] = results;
        const firstErr = aErr || thErr || bsErr || ovErr || firmErr;
        if (firstErr) throw new Error(firstErr.message);
        if (!firm2 || packRows.some((r) => r.firm_id !== firmId) || (a ?? []).some((row) => row.firm_id !== firmId)) throw Error("Check your firm access and sign in again.");
        const fingerprint = JSON.stringify(packRows);
        if (previousPacks !== fingerprint) {
          previousPacks = fingerprint;
          updatePacks((current) => ({ capacity: packRows.filter(isCountedPack).reduce((sum, r) => sum + r.pack_size, 0), hold: packRows.some((r) => r.status === "active" && r.on_hold), revision: current.revision + 1 }));
        }
        setLoadError(null);
        sync(/* @__PURE__ */ new Date());
        setAppts(a ?? []);
        setTradingHours(
          (th ?? []).map((h) => ({
            day_of_week: h.day_of_week,
            open_time: String(h.open_time ?? "09:00"),
            close_time: String(h.close_time ?? "17:00"),
            is_closed: !h.is_open,
            consult_duration_mins: Number(h.consult_duration_mins ?? 60) || 60,
            slot_times: h.slot_times ?? null
          }))
        );
        setBlockedSlots(bs ?? []);
        setOverrides(ov ?? []);
        if (!isAdmin) setDefaults(firm2);
        setFirmState(firm2?.state ?? null);
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setSelected(null);
        const accessLost = e instanceof Error && /sign in|permission|unauthori[sz]ed|access denied|jwt/i.test(e.message);
        if (accessLost) {
          sync(null);
          setAppts([]);
          setDefaults({});
          previousPacks = "";
        }
        setLoadError(accessLost ? "Check your firm access and sign in again." : "We couldn’t refresh your calendar. Check your connection and try again.");
        setLoading(false);
      }
    });
    reloadRef.current = () => {
      void queue.request();
    };
    void queue.request();
    const stop = watchPartnerChanges(reloadRef.current, (signal) => {
      const channel = supabase.channel("partner-updates-" + firmId);
      for (const table of [...isAdmin ? ["firm_appointments", "firm_packs", "firm_blocked_slots"] : ["partner_changes"], "firm_trading_hours", "firm_availability"]) {
        channel.on("postgres_changes", { event: "*", schema: "public", table, filter: "firm_id=eq." + firmId }, signal);
      }
      channel.subscribe();
      return () => {
        void supabase.removeChannel(channel);
      };
    }, isAdmin ? 2e4 : isPilotFirm(firmId) ? 3500 : 8e3);
    return () => {
      cancelled = true;
      queue.dispose();
      stop();
    };
  }, [firmId, isAdmin]);
  useEffect11(() => {
    if (selected) {
      const fresh = appts.find((a) => a.id === selected.id);
      if (!fresh || fresh.status === "cancelled" || fresh.disqualified_at || fresh.outcome !== selected.outcome || appointmentStamp(fresh) !== appointmentStamp(selected)) {
        setSelected(null);
        toast3.info("This consultation changed. Open it again for the latest details.");
      } else if (fresh !== selected) setSelected(fresh);
    }
  }, [appts]);
  return <div className="bold-portal firm-portal-ui portal-workspace">
      {inDashboard ? <>
        {ownerBar && (loadError || !syncedAt) && ownerBar}
        {!ownerBar && leavePreview && (loadError || !syncedAt) && <button className="partner-open-mobile" onClick={leavePreview}>Exit view</button>}
        {loadError && <><PortalErrorCard message={loadError} onRetry={reload} />{!leavePreview && onSignOut && <button className="partner-open-mobile" onClick={onSignOut}>Sign out</button>}</>}
        {!loadError && !syncedAt && <p role="status">Loading your calendar…</p>}
        {syncedAt && <FirmWorkspaceSections
    key={accountId + ":" + firmId}
    switchFirm={switchFirm}
    ownerBar={ownerBar}
    ownerPosition={ownerPosition}
    paused={!!loadError}
    leavePreview={leavePreview}
    ownerTools={ownerTools}
    settingsFooter={settingsFooter}
    pendingRequests={pendingRequests}
    defaults={defaults}
    rows={appts}
    blocks={blockedSlots}
    trading={tradingHours}
    exceptions={overrides}
    state={firmState}
    header={mobileHeader}
    movedTo={movedTo}
    firmName={firmName}
    firmId={firmId}
    accountId={accountId}
    capacity={packs.capacity}
    hold={packs.hold}
    syncedAt={syncedAt}
    revision={packs.revision}
    open={setSelected}
    signOut={onSignOut}
    exit={switchFirm}
    refresh={reload}
    settings={<FirmOffices key={firmId} firmId={firmId} canEdit={false} />}
    availability={(day, planning, block, selectDay, finish2) => <FirmAvailabilityPanel onQuickClose={finish2} ownerHandle={onBehalf?.handle} readOnly={!!leavePreview && !calendarEditor} initialDay={day} onDay={selectDay} openBlock={block} startPlanning={planning} firmId={firmId} onChange={reload} />}
  />}
      </> : <>
      <div className="portal-page-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="portal-eyebrow">Your workspace</p>
          <a
    href="/portal-guide"
    target="_blank"
    rel="noopener noreferrer"
    className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
  >
            <CirclePlay className="h-4 w-4" aria-hidden="true" />
            Watch portal guide
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
        <h1 className="mt-2 break-words text-2xl font-bold tracking-tight sm:text-3xl">
          {firmName}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Manage your consultations and keep your calendar up to date.
        </p>
      </div>
      {isAdmin && !loading && !loadError && <ReviewInbox key={firmId} load={async () => {
    const { data, error } = await supabase.rpc("partner_review_inbox", { p_firm: firmId });
    if (error || !Array.isArray(data)) throw Error("Unable to load requests");
    return data;
  }} />}
      {!loading && !loadError && <FirmPackBalanceCard
    firmId={firmId}
    isAdmin={isAdmin}
    threshold={defaults.threshold}
    refreshKey={packs.revision}
    appointments={appts}
  />}
      <div className="px-4 pb-5 sm:px-6"><FirmOffices key={firmId} firmId={firmId} canEdit={isAdmin} /></div>
      <div className="portal-main-nav">
        <div className="flex gap-1">
          <TabBtn
    active={tab === "appointments"}
    onClick={() => switchTab("appointments")}
    icon={<ClipboardList className="h-4 w-4" />}
  >
            Appointments
          </TabBtn>
          <TabBtn
    active={tab === "availability"}
    onClick={() => switchTab("availability")}
    icon={<CalendarDays3 className="h-4 w-4" />}
  >
            Availability
          </TabBtn>
          {isAdmin && <TabBtn active={tab === "setup"} onClick={() => setTab("setup")} icon={<CalendarClock2 className="h-4 w-4" />}>Firm setup</TabBtn>}
          {isAdmin && <TabBtn
    active={tab === "profile"}
    onClick={() => switchTab("profile")}
    icon={<BookOpen3 className="h-4 w-4" />}
  >
              Firm Profile
            </TabBtn>}
        </div>
      </div>

      {loading ? <PortalSkeleton /> : loadError ? <PortalErrorCard message={loadError} onRetry={reload} /> : tab === "setup" && isAdmin ? <Suspense fallback={<p>Opening setup…</p>}><PartnerSetup2 key={firmId} firmId={firmId} onDirty={setSetupDirty} onComplete={() => {
    setSetupDirty(false);
    reload();
  }} /></Suspense> : tab === "profile" ? isAdmin ? <Unavailable firmId={firmId} /> : null : tab === "appointments" ? <AppointmentsTab
    appts={appts}
    tradingHours={tradingHours}
    blockedSlots={blockedSlots}
    overrides={overrides}
    firmId={firmId}
    firmState={firmState}
    isAdmin={isAdmin}
    onChange={reload}
    onSelect={setSelected}
  /> : <FirmAvailabilityPanel firmId={firmId} onChange={reload} />}

      <div className="p-4 text-center text-xs text-muted-foreground">Bold · Partner portal</div>

      </>}
      {selected && !loadError && <AppointmentDetailModal
    connectedPilot={accountId === "firm-member"}
    cancelTrial={cancelTrial}
    onBehalf={onBehalf}
    managingName={onBehalf ? firmName : void 0}
    key={selected.id}
    appt={selected}
    readOnly={!!leavePreview}
    startManaging={startManaging}
    onMove={(day) => {
      if (inDashboard) setMovedTo({ day, booking: selected.id });
    }}
    appointments={appts}
    onSelect={setSelected}
    onUpdate={(updated) => setAppts((rows) => rows.map((a) => a.id === updated.id ? updated : a))}
    onDelete={(id) => setAppts((rows) => rows.filter((a) => a.id !== id))}
    isAdmin={isAdmin}
    onClose={() => setSelected(null)}
    onChange={() => reload()}
  />}
    </div>;
}
function TabBtn({
  active,
  onClick,
  icon,
  children
}) {
  return <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`flex min-w-0 flex-1 items-center justify-center gap-2 border-b-2 px-2 py-4 sm:flex-none sm:px-5 text-sm font-medium transition-colors ${active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
  >
      {icon} {children}
    </button>;
}
function AppointmentsTab({
  addAction, defaultFilter,
  appts,
  tradingHours,
  blockedSlots,
  overrides,
  firmId,
  firmState,
  isAdmin,
  onChange,
  onSelect
}) {
  const [view, setView] = useState20("list");
  const [showAdd, setShowAdd] = useState20(false);
  const [officeFilter, setOfficeFilter] = useState20("all");
  const offices = useFirmOffices(firmId);
  const officeOptions = new Map((offices.data ?? []).map((office) => [office.id, office.name]));
  for (const appt of appts) if (appt.location_id && !officeOptions.has(appt.location_id)) officeOptions.set(appt.location_id, appt.location_name ?? "Previous office");
  const visibleAppts = officeFilter === "all" ? appts : appts.filter((appt) => officeFilter === "zoom" ? appt.consult_mode === "zoom" : appt.consult_mode !== "zoom" && appt.location_id === officeFilter);
  return <div className="portal-appointments">
      <div className="portal-section-heading">
        <div className="flex flex-wrap items-center gap-2">
          <div className="portal-view-switch inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5">
            <ViewToggleBtn
    active={view === "list"}
    onClick={() => setView("list")}
    icon={<ListIcon className="h-3.5 w-3.5" />}
  >
              List
            </ViewToggleBtn>
            <ViewToggleBtn
    active={view === "calendar"}
    onClick={() => setView("calendar")}
    icon={<CalendarIcon className="h-3.5 w-3.5" />}
  >
              Calendar
            </ViewToggleBtn>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">Office
            <select aria-label="Filter appointments by office" className="rounded-md border bg-card px-3 py-2" value={officeFilter} onChange={(e) => setOfficeFilter(e.target.value)}>
              <option value="all">All offices</option>
              {[...officeOptions].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              <option value="zoom">Zoom</option>
            </select>
          </label>
          {addAction}{isAdmin && <Button size="sm" onClick={() => setShowAdd(true)}>
              <Plus6 className="mr-1 h-3.5 w-3.5" /> Add appointment
            </Button>}
        </div>
      </div>

      {view === "list" ? <ListView defaultFilter={defaultFilter} appts={visibleAppts} onSelect={onSelect} isAdmin={isAdmin} /> : <CalendarView
    appts={visibleAppts}
    tradingHours={tradingHours}
    blockedSlots={blockedSlots}
    overrides={overrides}
    firmState={firmState}
    onSelect={onSelect}
  />}

      {showAdd && isAdmin && <AddAppointmentModal
    firmId={firmId}
    onClose={() => setShowAdd(false)}
    onSaved={() => {
      setShowAdd(false);
      onChange();
    }}
  />}
    </div>;
}
function ViewToggleBtn({
  active,
  onClick,
  icon,
  children
}) {
  return <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
  >
      {icon} {children}
    </button>;
}
function ListView({
  defaultFilter,
  appts,
  onSelect,
  isAdmin
}) {
  const [tab, setTab] = useState20(defaultFilter || "upcoming");
  const [query2, setQuery] = useState20("");
  const startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const today = startOfDay(parseDateOnly(sydneyTodayISO()));
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const dow = today.getDay();
  const daysToEndOfWeek = dow === 0 ? 0 : 7 - dow;
  const endOfThisWeek = new Date(today);
  endOfThisWeek.setDate(today.getDate() + daysToEndOfWeek);
  const endOfNextWeek = new Date(endOfThisWeek);
  endOfNextWeek.setDate(endOfThisWeek.getDate() + 7);
  const now = /* @__PURE__ */ new Date();
  const isNoShow = isNoShowAppointment;
  const listedAppts = deduplicateNoShows(appts);
  const isDisqualified = (a) => a.outcome === "disqualified";
  const dueNow = (a) => outcomeDue(a, now);
  const isPastAppointment = (a) => !dueNow(a) && (Boolean(a.outcome) || a.status === "cancelled");
  const q = query2.trim().toLowerCase();
  const filtered = listedAppts.filter((a) => {
    const noShow = isNoShow(a);
    const disq = isDisqualified(a);
    const isPast = isPastAppointment(a);
    if (tab === "due" && !dueNow(a)) return false;
    if (tab === "upcoming" && (dueNow(a) || isPast || noShow || disq)) return false;
    if (tab === "past" && (!isPast || noShow || disq)) return false;
    if (tab === "noshow" && !noShow) return false;
    if (tab === "disqualified" && !disq) return false;
    if (!isAdmin && tab === "disqualified") return false;
    if (q) {
      const hay = `${a.client_name ?? ""} ${a.client_phone ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const sorted = [...filtered].sort((a, b) => {
    const cmp = a.appointment_date.localeCompare(b.appointment_date);
    if (cmp !== 0) return tab === "upcoming" ? cmp : -cmp;
    const ta = parseTimeParts(a.appointment_time);
    const tb = parseTimeParts(b.appointment_time);
    return (ta ? ta.h * 60 + Number(ta.min) : 0) - (tb ? tb.h * 60 + Number(tb.min) : 0);
  });
  const bucketOf = (appt) => {
    if (dueNow(appt)) return "Attendance due";
    if (tab === "noshow" || isNoShow(appt)) return "No shows";
    if (tab === "disqualified") return "Disqualified";
    if (tab === "past" || isPastAppointment(appt)) return "Past";
    const d = startOfDay(parseDateOnly(appt.appointment_date));
    if (d < today) return "Past";
    if (d.getTime() === today.getTime()) return "Today";
    if (d.getTime() === tomorrow.getTime()) return "Tomorrow";
    if (d <= endOfThisWeek) return "This week";
    if (d <= endOfNextWeek) return "Next week";
    return "Later";
  };
  const order = ["Today", "Tomorrow", "This week", "Next week", "Later", "Attendance due", "Past", "No shows", "Disqualified"];
  const groups = /* @__PURE__ */ new Map();
  for (const a of sorted) {
    const b = bucketOf(a);
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b)?.push(a);
  }
  const noShowCount = listedAppts.filter(isNoShow).length;
  const disqualifiedCount = appts.filter(isDisqualified).length;
  const dueCount = listedAppts.filter(dueNow).length;
  const upcomingCount = listedAppts.filter(
    (a) => !dueNow(a) && !isPastAppointment(a) && !isNoShow(a) && !isDisqualified(a)
  ).length;
  const pastCount = listedAppts.filter(
    (a) => isPastAppointment(a) && !isNoShow(a) && !isDisqualified(a)
  ).length;
  return <div>
      <div className="portal-list-toolbar">
        <div className="portal-view-switch inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5">
          <ViewToggleBtn active={tab === "upcoming"} onClick={() => setTab("upcoming")} icon={null}>
            Upcoming ({upcomingCount})
          </ViewToggleBtn>
          <ViewToggleBtn active={tab === "due"} onClick={() => setTab("due")} icon={null}>Due ({dueCount})</ViewToggleBtn>
          <ViewToggleBtn active={tab === "past"} onClick={() => setTab("past")} icon={null}>
            Past ({pastCount})
          </ViewToggleBtn>
          <ViewToggleBtn active={tab === "noshow"} onClick={() => setTab("noshow")} icon={null}>
            No shows ({noShowCount})
          </ViewToggleBtn>
          <ViewToggleBtn active={tab === "all"} onClick={() => setTab("all")} icon={null}>All ({listedAppts.length})</ViewToggleBtn>
          {isAdmin && <ViewToggleBtn
    active={tab === "disqualified"}
    onClick={() => setTab("disqualified")}
    icon={null}
  >
              Disqualified ({disqualifiedCount})
            </ViewToggleBtn>}
        </div>

        <Input
    type="text"
    aria-label="Search appointments by name or phone"
    placeholder="Search name or phone…"
    value={query2}
    onChange={(e) => setQuery(e.target.value)}
    className="min-w-40 flex-1 basis-52 text-sm"
  />
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {sorted.length === 0 && tab === "due" && !query2.trim() ? <p className="p-8 text-center text-sm">No attendance to record.</p> : sorted.length === 0 && tab === "all" ? <p className="p-8 text-center text-sm">{query2.trim() ? "No appointments match your search." : "No appointments yet."}</p> : sorted.length === 0 ? <AppointmentsEmptyState
    tab={tab}
    variant={appts.length === 0 ? "empty-all" : query2.trim() ? "no-filter-match" : "empty-tab"}
  /> : order.filter((b) => groups.has(b)).map((bucket) => {
    const rows = groups.get(bucket) ?? [];
    return <div key={bucket}>
                  <div className="flex items-center justify-between border-b border-border bg-muted px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-foreground">
                    <span>{bucket}</span>
                    <span className="font-semibold text-muted-foreground">{rows.length}</span>
                  </div>
                  {rows.map((a) => {
      const c = dueNow(a) ? {label:unmarkedWeek(a, now) ? "Overdue" : "Attendance due", classes:"bg-amber-50 border-amber-200 text-amber-900"} : OUTCOME_META[a.outcome ?? "upcoming"] ?? OUTCOME_META["upcoming"];
      const d = parseDateOnly(a.appointment_date);
      return <button
        key={a.id}
        onClick={() => onSelect(a)}
        className="grid w-full grid-cols-[3rem_minmax(0,1fr)] items-center gap-3 border-b border-border p-4 text-left last:border-0 hover:bg-muted/50 sm:grid-cols-[4rem_minmax(0,1fr)_auto]"
      >
                        <div className={`rounded-lg border px-2 py-2 text-center ${c.classes}`}>
                          <div className="text-xl font-bold leading-none">{d.getDate()}</div>
                          <div className="text-[10px] font-semibold uppercase">
                            {MONTHS[d.getMonth()]?.slice(0, 3)}
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-semibold text-foreground">
                            {a.client_name}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {fmtTime(a.appointment_time)}{a.client_phone && " · " + a.client_phone}
                            {a.reclassification_pending && <span className="block font-medium text-amber-900">Reclassification pending</span>}
                            <span className="mt-1 block font-medium text-foreground">{a.consult_mode === "zoom" ? "Zoom" : a.consult_mode === "phone" ? "Phone" : a.location_name || "Office not recorded"}</span>
                          </div>
                        </div>
                        <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-1.5 sm:col-start-auto sm:justify-end">
                          <span
        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${c.classes}`}
      >
                            {c.label}
                          </span>
                          {a.conflict_status === "flagged" && <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                              Conflict flagged
                            </span>}
                          {isAdmin && a.chase_status && <span
        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CHASE_CLASSES[a.chase_status]}`}
      >
                              {CHASE_LABELS[a.chase_status]}
                            </span>}
                        </div>
                      </button>;
    })}
                </div>;
  })}
      </div>
    </div>;
}
function CalendarView({
  appts,
  tradingHours,
  blockedSlots,
  overrides,
  firmState,
  onSelect
}) {
  const [view, setView] = useState20(() => {
    const d = /* @__PURE__ */ new Date();
    d.setDate(1);
    return d;
  });
  const monthLabel = `${MONTHS[view.getMonth()]} ${view.getFullYear()}`;
  const days2 = useMemo3(() => buildMonthGrid(view), [view]);
  const apptsByDate = useMemo3(() => {
    const map = /* @__PURE__ */ new Map();
    for (const a of appts) {
      const arr = map.get(a.appointment_date) ?? [];
      arr.push(a);
      map.set(a.appointment_date, arr);
    }
    return map;
  }, [appts]);
  const todayStr = ymd(/* @__PURE__ */ new Date());
  const [selectedDay, setSelectedDay] = useState20(todayStr);
  const selectedAppointments = [...apptsByDate.get(selectedDay) ?? []].sort(
    (a, b) => parseAppointmentDateTime(a.appointment_date, a.appointment_time).getTime() - parseAppointmentDateTime(b.appointment_date, b.appointment_time).getTime()
  );
  const changeMonth = (offset2) => {
    const next = new Date(view.getFullYear(), view.getMonth() + offset2, 1);
    setView(next);
    setSelectedDay(ymd(next));
  };
  return <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 rounded-xl border border-border bg-card p-3 sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <Button
    variant="outline"
    size="sm"
    aria-label="Previous month"
    onClick={() => changeMonth(-1)}
  >
            ‹
          </Button>
          <h2 className="text-sm font-semibold sm:text-base">{monthLabel}</h2>
          <Button
    variant="outline"
    size="sm"
    aria-label="Next month"
    onClick={() => changeMonth(1)}
  >
            ›
          </Button>
        </div>
        <div className="mb-2 grid grid-cols-7 gap-1 text-center">
          {DAY_SHORT.map((d) => <div key={d} className="text-xs text-muted-foreground">
              {d}
            </div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {days2.map((d, i) => {
    if (!d) return <div key={`empty-${i}`} />;
    const dateStr = ymd(d);
    const summary = summarizeDay(d, tradingHours, blockedSlots, [], overrides, firmState);
    const count = apptsByDate.get(dateStr)?.length ?? 0;
    return <button
      key={dateStr}
      aria-label={`${d.toLocaleDateString("en-AU", { day: "numeric", month: "long" })}, ${count} ${count === 1 ? "appointment" : "appointments"}`}
      aria-pressed={selectedDay === dateStr}
      aria-current={dateStr === todayStr ? "date" : void 0}
      onClick={() => setSelectedDay(dateStr)}
      className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border py-2 text-sm ${selectedDay === dateStr ? "border-primary bg-primary text-primary-foreground" : dateStr === todayStr ? "border-primary bg-primary/5" : summary.closed ? "border-transparent bg-muted text-muted-foreground" : "border-border bg-card hover:bg-muted"}`}
    >
                <span>{d.getDate()}</span>
                <span
      className={`h-1 w-1 rounded-full ${count ? "bg-current" : "bg-transparent"}`}
    />
              </button>;
  })}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Tap a date to see appointments. A dot means there is a booking.
        </p>
        <Button
    variant="ghost"
    className="mt-2"
    onClick={() => {
      setView(new Date((/* @__PURE__ */ new Date()).getFullYear(), (/* @__PURE__ */ new Date()).getMonth(), 1));
      setSelectedDay(todayStr);
    }}
  >
          Back to today
        </Button>
      </div>
      <section
    aria-label="Selected day appointments"
    className="min-w-0 rounded-xl border bg-card p-4 sm:p-5"
  >
        <h2 className="font-semibold">
          {parseDateOnly(selectedDay).toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long"
  })}
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">
          {selectedAppointments.length} {selectedAppointments.length === 1 ? "appointment" : "appointments"}
        </p>
        {selectedAppointments.length === 0 ? <p className="rounded-lg bg-muted p-5 text-sm text-muted-foreground">
            No appointments on this day. Choose another date.
          </p> : <div className="space-y-2">
            {selectedAppointments.map((a) => {
    const meta = OUTCOME_META[a.outcome ?? "upcoming"] ?? OUTCOME_META["upcoming"];
    return <button
      key={a.id}
      onClick={() => onSelect(a)}
      className="w-full rounded-xl border p-4 text-left hover:bg-muted/50"
    >
                  <span className="text-xs font-medium text-muted-foreground">
                    {fmtTime(a.appointment_time)}
                  </span>
                  <span className="mt-1 block break-words font-semibold">{a.client_name}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{a.consult_mode === "zoom" ? "Zoom" : a.consult_mode === "phone" ? "Phone" : a.location_name || "Office not recorded"}</span>
                  <span
      className={`mt-2 inline-block rounded-full border px-2 py-1 text-xs ${meta.classes}`}
    >
                    {a.status === "cancelled" ? "Cancelled" : meta.label}
                  </span>
                </button>;
  })}
          </div>}
      </section>
    </div>;
}
function buildMonthGrid(monthStart) {
  const first = new Date(monthStart);
  first.setDate(1);
  const dow = first.getDay();
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < dow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++)
    cells.push(new Date(first.getFullYear(), first.getMonth(), d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}
function NotesTrail({ appointmentId, isAdmin }) {
  const addAppointmentNote = useServerFn(Unavailable);
  const [notes, setNotes] = useState20([]);
  const [draft, setDraft] = useState20("");
  const [saving, setSaving] = useState20(false);
  const [loading, setLoading] = useState20(true);
  const load = async () => {
    const { data, error } = await supabase.from("firm_appointment_notes").select("*").eq("appointment_id", appointmentId).order("created_at", { ascending: false });
    if (!error) setNotes(data ?? []);
    setLoading(false);
  };
  useEffect11(() => {
    void load();
  }, [appointmentId]);
  const addNote = async () => {
    const body = draft.trim();
    if (!body) return;
    setSaving(true);
    const { data: userRes } = await supabase.auth.getUser();
    const authorName = userRes?.user?.user_metadata?.["full_name"] ?? userRes?.user?.email ?? void 0;
    try {
      await addAppointmentNote({
        data: { appointmentId, body, ...authorName ? { authorName } : {} }
      });
      setDraft("");
      void load();
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Failed to add note");
    } finally {
      setSaving(false);
    }
  };
  const fmtStamp = (iso2) => new Date(iso2).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
  return <div className="mb-3.5 border-t border-border pt-3.5">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Notes trail
      </div>

      <div className="mb-2.5 flex flex-col gap-2">
        <Textarea
    value={draft}
    onChange={(e) => setDraft(e.target.value)}
    placeholder={isAdmin ? "Add an admin note…" : "Add a firm note…"}
    rows={3}
  />
        <div className="flex justify-end">
          <Button size="sm" onClick={() => void addNote()} disabled={saving || !draft.trim()}>
            {saving ? "Adding…" : "Add note"}
          </Button>
        </div>
      </div>

      {loading ? <div className="flex flex-col gap-1.5" aria-busy="true">
          <SkeletonBlock className="h-2.5 w-3/5" />
          <SkeletonBlock className="h-2.5 w-2/5" />
        </div> : notes.length === 0 ? <div className="text-xs italic text-muted-foreground">No notes yet.</div> : <div className="flex flex-col gap-2">
          {notes.map((n) => {
    const isAdminNote = n.author_type === "admin";
    return <div
      key={n.id}
      className={`rounded-lg border p-2.5 ${isAdminNote ? "border-amber-500/30 bg-amber-500/5" : "border-primary/30 bg-primary/5"}`}
    >
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white ${isAdminNote ? "bg-amber-500" : "bg-primary"}`}
    >
                    {isAdminNote ? "Admin" : "Firm"}
                  </span>
                  {n.author_name && <span className="text-[11px] font-semibold">{n.author_name}</span>}
                  <span className="text-[11px] text-muted-foreground">
                    {fmtStamp(n.created_at)}
                  </span>
                </div>
                <div className="whitespace-pre-wrap text-sm leading-relaxed">{n.body}</div>
              </div>;
  })}
        </div>}
    </div>;
}
function ChaseSection({
  appt,
  isAdmin,
  onChange
}) {
  const requestChase = useServerFn(Unavailable);
  const resolveChase = useServerFn(Unavailable);
  const [expanded, setExpanded] = useState20(false);
  const [note, setNote] = useState20("");
  const [saving, setSaving] = useState20(false);
  const status = appt.chase_status ?? null;
  const resolve = async (result) => {
    setSaving(true);
    try {
      await resolveChase({ data: { appointmentId: appt.id, result } });
      toast3.success("Updated");
      onChange();
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSaving(false);
    }
  };
  if (status) {
    return <div className={`mt-3.5 rounded-lg border p-3 ${CHASE_CLASSES[status]}`}>
        <div className="text-xs font-bold">{CHASE_LABELS[status]}</div>
        {appt.chase_note && <div className="mt-1 whitespace-pre-wrap text-xs">“{appt.chase_note}”</div>}
        {appt.chase_requested_at && <div className="mt-1.5 text-[10px] text-muted-foreground">
            Requested{" "}
            {new Date(appt.chase_requested_at).toLocaleString("en-AU", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit"
    })}
          </div>}
        {isAdmin && status === "requested" && <div className="mt-2 flex flex-wrap gap-1.5">
            <Button
      size="sm"
      variant="outline"
      disabled={saving}
      onClick={() => void resolve("rebooked")}
    >
              Rebooked
            </Button>
            <Button
      size="sm"
      variant="outline"
      disabled={saving}
      onClick={() => void resolve("not_proceeding")}
    >
              Not proceeding
            </Button>
            <Button
      size="sm"
      variant="outline"
      disabled={saving}
      onClick={() => void resolve("no_answer")}
    >
              No answer
            </Button>
            <Button
      size="sm"
      variant="outline"
      disabled={saving}
      onClick={() => void resolve("voicemail")}
    >
              Voicemail
            </Button>
          </div>}
      </div>;
  }
  const submit = async () => {
    setSaving(true);
    try {
      await requestChase({
        data: { appointmentId: appt.id, ...note.trim() ? { note: note.trim() } : {} }
      });
      toast3.success("Bold has been asked to chase");
      setExpanded(false);
      setNote("");
      onChange();
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSaving(false);
    }
  };
  return <div className="mt-3.5">
      {!expanded ? <Button variant="outline" className="w-full" onClick={() => setExpanded(true)}>
          Ask Bold to chase
        </Button> : <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          <div className="mb-2 text-xs font-semibold">Ask Bold to chase this client</div>
          <Textarea
    value={note}
    onChange={(e) => setNote(e.target.value.slice(0, 2e3))}
    placeholder="Anything we should know? (optional)"
    rows={3}
  />
          <div className="mt-2.5 flex justify-end gap-2">
            <Button
    size="sm"
    variant="ghost"
    disabled={saving}
    onClick={() => {
      setExpanded(false);
      setNote("");
    }}
  >
              Cancel
            </Button>
            <Button size="sm" disabled={saving} onClick={() => void submit()}>
              {saving ? "Sending…" : "Send"}
            </Button>
          </div>
        </div>}
    </div>;
}
// The parent checks the currently open workspace and authenticates the read.
async function readVisitDeposit({ data }) {
  return JSON.parse(await bridge("depositStatus", JSON.stringify(data)));
}
function AppointmentDetailModal({
  connectedPilot,
  appt,
  onMove,
  readOnly,
  cancelTrial,
  onBehalf,
  managingName,
  startManaging,
  appointments,
  onSelect,
  isAdmin,
  onClose,
  onChange,
  onUpdate,
  onDelete
}) {
  const markNoShow = useServerFn(markNoShowFn);
  const resetNoShowCall = useServerFn(Unavailable);
  const [resettingNoShow, setResettingNoShow] = useState20(false);
  const deleteTestAppointment = useServerFn(Unavailable);
  const [deleting, setDeleting] = useState20(false);
  const clearConflict = useServerFn(Unavailable);
  const cancelAppointment = useServerFn(Unavailable);
  const disqualifyAppointment = useServerFn(Unavailable);
  const processConsultOutcome = useServerFn(processConsultOutcomeFn);
  const [attendanceNotes, setAttendanceNotes] = useState20("");
  const [discardNotes, askDiscard] = useState20(null);
  const [signed, setSigned] = useState20(false);
  const [rescheduleMode, setRescheduleMode] = useState20(false);
  const [requestOpen, openRequest] = useState20(false);
  const requestSaved = useRef14(false);
  const [flagMode, setFlagMode] = useState20(false);
  const [savingShow, setSavingShow] = useState20(false);
  const c = OUTCOME_META[appt.outcome ?? "upcoming"] ?? OUTCOME_META["upcoming"];
  const noShowHistory = appt.lead_id ? appointments.filter(
    (a) => a.lead_id === appt.lead_id && a.firm_id === appt.firm_id && isNoShowAppointment(a)
  ).sort((a, b) => b.appointment_date.localeCompare(a.appointment_date)) : [];
  const isUpcoming = !appt.outcome && !appt.disqualified_at && appt.status === "booked" && !bookingHasStarted(appt);
  const [review, setReview] = useState20(null);
  const [cancelling, setCancelling] = useState20(false);
  const [attendanceError, setAttendanceError] = useState20("");
  const bookingKey = appt.id + ":" + appointmentStamp(appt);
  useEffect11(() => {
    setReview(null);
    askDiscard(null);
    setCancelling(false);
    setAttendanceNotes("");
    setSigned(false);
    setAttendanceError("");
  }, [bookingKey]);
  const testDeposit = isPilotFirm(appt.firm_id) && !appt.lead_id && !onBehalf;
  const markShowed = async () => {
    setAttendanceError("");
    if (readOnly || savingShow || review !== "attended" || !outcomeDue(appt)) return;
    setSavingShow(true);
    try {
      const summary = attendanceNotes.trim();
      await processConsultOutcome({
        data: {
          ...onBehalf ? { onBehalf } : {},
          appointmentId: appt.id,
          expected: appointmentStamp(appt),
          signed,
          ...summary ? { summary } : {}
        }
      });
      if (testDeposit) {
        const receipt = toast3.loading("Test · Refunding $75 deposit…");
        window.setTimeout(() => toast3.success("Test complete · $75 deposit refunded", {
          id: receipt,
          description: "Simulation only. No money moved.",
          duration: 4500
        }), 1100);
      } else toast3.success("Attendance recorded");
      onChange();
      onClose();
    } catch (e) {
      onChange();
      setAttendanceError(e instanceof Error ? e.message : "Could not confirm attendance. Refresh before trying again.");
    } finally {
      setSavingShow(false);
    }
  };
  const noShow = async () => {
    if (readOnly || savingShow || review !== "absent" || !outcomeDue(appt)) return;
    setSavingShow(true);
    setAttendanceError("");
    const notification = toast3.loading("Saving no-show…");
    try {
      await markNoShow({ data: { ...onBehalf ? { onBehalf } : {}, appointmentId: appt.id, expected: appointmentStamp(appt) } });
      onChange();
      onClose();
      toast3.success("Marked as no-show", { id: notification });
    } catch (e) {
      onChange();
      toast3.dismiss(notification);
      setAttendanceError(e instanceof Error ? e.message : "Could not confirm the outcome. Refresh before trying again.");
    } finally {
      setSavingShow(false);
    }
  };
  const resetNoShow = async () => {
    const note = window.prompt(
      `Reset ${appt.client_name ?? "this client"}'s no-show? They go back to an upcoming appointment and you can pick a new time.

Note (optional, e.g. "Client attended, firm wasn't ready"):`,
      ""
    );
    if (note === null) return;
    setResettingNoShow(true);
    try {
      await resetNoShowCall({ data: { appointmentId: appt.id, note } });
      onUpdate({ ...appt, outcome: null, consult_summary: null });
      toast3.success("No-show reset. Pick the new time.");
      onChange();
      setRescheduleMode(true);
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Could not reset the no-show");
    } finally {
      setResettingNoShow(false);
    }
  };
  const deleteDemo = async () => {
    if (!confirm(
      "Delete this test appointment? This permanently removes it from Test Family Law Firm."
    ))
      return;
    setDeleting(true);
    try {
      await deleteTestAppointment({ data: { appointmentId: appt.id } });
      onDelete(appt.id);
      onClose();
      toast3.success("Test appointment deleted");
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Could not delete test appointment");
    } finally {
      setDeleting(false);
    }
  };
  const markClear = async () => {
    try {
      await clearConflict({ data: { appointmentId: appt.id } });
      toast3.success("Marked clear");
      onChange();
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Failed");
    }
  };
  const cancelAppt = async () => {
    if (!confirm("Cancel this appointment?")) return;
    try {
      await cancelAppointment({ data: { appointmentId: appt.id } });
      toast3.success("Appointment cancelled");
      onChange();
      onClose();
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Failed");
    }
  };
  const disqualify = async () => {
    const reason = window.prompt(
      `Disqualify ${appt.client_name}?

Reason (required — will be logged):`,
      ""
    );
    if (reason == null) return;
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      toast3.error("Reason must be at least 5 characters");
      return;
    }
    try {
      await disqualifyAppointment({ data: { appointmentId: appt.id, reason: trimmed } });
      toast3.success("Marked disqualified");
      onChange();
      onClose();
    } catch (e) {
      toast3.error(e instanceof Error ? e.message : "Failed");
    }
  };
  const finishReview = (action2) => {
    askDiscard(null);
    setAttendanceNotes("");
    setSigned(false);
    setAttendanceError("");
    setReview(null);
    if (action2 === "close") onClose();
  };
  const leaveReview = (action2) => {
    if (savingShow) return;
    if (review === "attended" && (attendanceNotes.trim() || signed)) askDiscard(action2);
    else finishReview(action2);
  };
  const starts = parseTimeParts(appt.appointment_time);
  const duration = appt.consultation_duration_minutes;
  const until = starts && duration ? starts.h * 60 + Number(starts.min) + duration : null;
  const fileTitle = appt.pilot_handover ? appt.client_name || "Consultation" : "";
  if (rescheduleMode) return <RescheduleModal
    managingName={managingName}
    onBehalf={onBehalf}
    isAdmin={isAdmin}
    appt={appt}
    onClose={() => setRescheduleMode(false)}
    onSaved={(day) => {
      onMove(day);
      setRescheduleMode(false);
      onChange();
      onClose();
    }}
  />;
  if (flagMode) return <FlagConflictModal
    managingName={managingName}
    onBehalf={onBehalf}
    appt={appt}
    onClose={() => setFlagMode(false)}
    onSaved={() => {
      setFlagMode(false);
      onChange();
    }}
  />;
  if (discardNotes) {
    return <ModalShell onClose={() => askDiscard(null)} fileTitle={fileTitle}>
        <section className="pp-attendance-discard" aria-label="Discard attendance changes?">
          <h3 role="alert">Discard attendance changes?</h3>
          <p>Your notes and attendance choices haven’t been saved.</p>
          <button autoFocus onClick={() => askDiscard(null)}>Keep editing</button>
          <button onClick={() => finishReview(discardNotes)}>Discard changes</button>
        </section>
      </ModalShell>;
  }
  return <ModalShell onClose={() => {
    if (savingShow) return;
    if (requestOpen && !requestSaved.current) openRequest(false);
    else leaveReview("close");
  }} fileTitle={fileTitle}>
      {!requestOpen && <>
      {managingName && <p className="pp-view-note">Managing {managingName} as BOLD</p>}
      {appt.pilot_handover ? <div className="pp-matter" tabIndex={-1}>{appt.pilot_handover.matter}</div> : <div className="pp-visit-title mb-1 break-words pr-6 text-xl font-semibold">{appt.client_name || "Consultation"}</div>}
      <div className="pp-when mb-2 text-xs text-muted-foreground">
        {parseDateOnly(appt.appointment_date).toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long"
  })}{" "}
        <br />{fmtTime(appt.appointment_time)}
        {until !== null && "–" + fmtTime(Math.floor(until / 60) % 24 + ":" + String(until % 60).padStart(2, "0"))} Sydney time
        {appt.consult_mode === "zoom" ? " · Video" : appt.consult_mode === "phone" ? " · Phone" : appt.location_name ? " · " + appt.location_name : ""}
      </div>
      {readOnly && !appt.pilot_handover && <div>{[appt.client_phone, appt.client_email].filter(Boolean).join(" · ")}</div>}
      {appt.outcome && <div className="pp-outcome">{c.label}</div>}
      {unmarkedWeek(appt) && <div className="pp-week-warning" role="note">
        <strong>Attendance overdue</strong>
        <p>It’s been at least 7 days since this consult ended. No one has marked it as attended or a no-show. Please check the outcome.</p>
      </div>}
      {readOnly && <div className="pp-view-note">
        <p>Preview only. {startManaging ? "Act as this firm to update consultations." : "Changes are disabled in this view."}</p>
        {startManaging && <Button className="mt-2 w-full min-h-11" onClick={startManaging}>Act as firm</Button>}
      </div>}
      {!isAdmin && !readOnly && appt.outcome === "noshow" && <p className="pp-view-note">This no-show is recorded. Contact BOLD to arrange a new booking and deposit.</p>}
      {attendanceError && <p className="pp-problem" role="alert">{attendanceError}</p>}
      {!readOnly && !appt.outcome && appt.status === "booked" && !appt.disqualified_at && <section className="my-4 grid gap-2">
        {!readOnly && review && outcomeDue(appt) ? <AttendanceReview
    testDeposit={testDeposit}
    review={review}
    attendanceNotes={attendanceNotes}
    setAttendanceNotes={setAttendanceNotes}
    savingShow={savingShow}
    signed={signed}
    setSigned={setSigned}
    back={() => leaveReview("back")}
    confirm={() => void (review === "attended" ? markShowed() : noShow())}
  /> : <>
            {outcomeDue(appt) ? <AttendanceChoice readOnly={readOnly} setReview={setReview} /> : <p className="text-sm">Record attendance after the consultation ends.</p>}
            {isUpcoming && cancelTrial && !readOnly && isTrialFirm(appt.firm_id) && (cancelling ? <div className="grid gap-2" role="group" aria-label="Confirm cancellation">
                <p>Cancel this test consultation and return its reserved credit? No message will be sent.</p>
                <Button disabled={savingShow} variant="outline" onClick={() => setCancelling(false)}>Keep booking</Button>
                <Button disabled={savingShow} variant="destructive" onClick={async () => {
    setSavingShow(true);
    try {
      await cancelTrial(appt.id, appointmentStamp(appt));
      onChange();
      onClose();
      toast3.success("Test consultation cancelled");
    } catch {
      setAttendanceError("Check the calendar before trying again.");
      onChange();
    } finally {
      setSavingShow(false);
    }
  }}>Confirm cancellation</Button>
              </div> : <Button variant="outline" className="min-h-11" onClick={() => setCancelling(true)}>Cancel consultation</Button>)}

          </>}
      </section>}
      {appt.consult_mode !== "zoom" && appt.consult_mode !== "phone" && appt.location_name && <section className="my-4 space-y-2 rounded-xl border p-4 text-sm" aria-label="Booked office directions">
        <h3 className="font-semibold">{appt.location_name} office</h3>
        <p>{appt.location_address}</p>
        {appt.location_parking_info && <p className="whitespace-pre-line"><strong>Parking: </strong>{appt.location_parking_info}</p>}
        {appt.location_nearby_landmarks && <p className="whitespace-pre-line"><strong>Getting here: </strong>{appt.location_nearby_landmarks}</p>}
        {appt.location_address && <a className="text-primary underline" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(appt.location_address)}`}>Open map</a>}
      </section>}
      {appt.pilot_handover && <ClientHandover brief={appt.pilot_handover} phone={appt.client_phone} email={appt.client_email} />}
      {!appt.pilot_handover && !readOnly && appt.client_phone && /[0-9]/.test(appt.client_phone) && <a
    href={`tel:${appt.client_phone}`}
    className="mb-1 block text-sm font-medium text-primary"
  >
          {appt.client_phone}
        </a>}
      {!appt.pilot_handover && !readOnly && appt.client_email && <a
    href={`mailto:${appt.client_email}`}
    className="mb-2.5 block break-all text-sm font-medium text-primary"
  >
          {appt.client_email}
        </a>}
      {isNoShowAppointment(appt) && noShowHistory.length > 1 && <details className="mb-3.5 rounded-lg border border-border p-3 text-xs">
          <summary className="cursor-pointer font-semibold">
            Booking history · counted as 1 no-show client
          </summary>
          <p className="mt-2 text-muted-foreground">
            These missed bookings belong to the same client. Select a booking to view its notes.
          </p>
          <ul className="mt-2 space-y-1">
            {noShowHistory.map((a) => <li key={a.id}>
                <button
    type="button"
    className="text-primary underline"
    disabled={a.id === appt.id}
    onClick={() => onSelect(a)}
  >
                  {parseDateOnly(a.appointment_date).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "long",
    year: "numeric"
  })}{" "}
                  · {fmtTime(a.appointment_time)}
                </button>
              </li>)}
          </ul>
        </details>}

      {isAdmin && appt.intel_notes && <div className="mb-3.5 rounded-lg bg-primary/5 p-3">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Client brief
          </div>
          <div className="whitespace-pre-wrap text-xs leading-relaxed">{appt.intel_notes}</div>
        </div>}

      {appt.outcome !== "noshow" && appt.consult_summary && <div className="mb-3.5 rounded-lg bg-primary/5 p-3">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Consultation summary
          </div>
          <div className="whitespace-pre-wrap text-xs leading-relaxed">{appt.consult_summary}</div>
        </div>}

      {isAdmin && appt.outcome === "disqualified" && appt.disqualified_reason && <div className="mb-3.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-destructive">
            Disqualified by admin
          </div>
          <div className="whitespace-pre-wrap text-xs leading-relaxed">
            {appt.disqualified_reason}
          </div>
        </div>}

      {(isAdmin || appt.ex_partner_name || ["pending", "flagged", "conflict", "cleared"].includes(appt.conflict_status ?? "")) && <div className="mb-3.5 rounded-lg border border-border p-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Conflict check
        </div>
        {appt.ex_partner_name && <div className="mb-2 text-xs">
          Ex-partner: <span className="font-medium">{appt.ex_partner_name}</span>
        </div>}
        {appt.conflict_status === "flagged" || appt.conflict_status === "conflict" ? <div className="rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
            Conflict flagged — Bold is reviewing
            {isAdmin && appt.conflict_reason && <div className="mt-1 whitespace-pre-wrap italic">“{appt.conflict_reason}”</div>}
            {isAdmin && <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void markClear()}>
                  Mark clear
                </Button>
                <Button size="sm" variant="destructive" onClick={() => void cancelAppt()}>
                  Cancel appointment
                </Button>
              </div>}
          </div> : isUpcoming && appt.conflict_status === "pending" ? <Button disabled={readOnly} size="sm" variant="outline" onClick={() => setFlagMode(true)}>
            Flag conflict
          </Button> : <div className="text-xs text-muted-foreground">{["clear", "cleared"].includes(appt.conflict_status ?? "") ? "No conflict flagged." : "Check pending."}</div>}
      </div>}

      {appt.pilot_handover && !appt.outcome && !readOnly && outcomeDue(appt) && <Button variant="outline" className="w-full" onClick={(e) => {
    const scroller = e.currentTarget.closest(".pp-client-scroll");
    scroller?.scrollTo({ top: 0 });
    scroller?.querySelector(".pp-matter")?.focus({ preventScroll: true });
  }}>Back to attendance</Button>}
      {isAdmin && <NotesTrail appointmentId={appt.id} isAdmin />}

      {isAdmin && <ChaseSection appt={appt} isAdmin onChange={onChange} />}

      {isAdmin && <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3.5">
          {appt.outcome === "noshow" && appt.status !== "cancelled" && <Button size="sm" disabled={resettingNoShow} onClick={() => void resetNoShow()}>
              {resettingNoShow ? "Resetting…" : "↩︎ Reset no-show & reschedule"}
            </Button>}
          {appt.outcome !== "disqualified" && <Button variant="outline" size="sm" onClick={() => void disqualify()}>
              Disqualify client
            </Button>}
          {appt.status !== "cancelled" && <Button
    variant="outline"
    size="sm"
    className="text-destructive"
    onClick={() => void cancelAppt()}
  >
              Cancel appointment
            </Button>}
        </div>}


      {!readOnly && !onBehalf && appt.firm_id === TEST_FIRM_ID && <Button
    variant="outline"
    className="mt-4 w-full text-destructive"
    disabled={deleting}
    onClick={() => void deleteDemo()}
  >
          {deleting ? "Deleting…" : "Delete test appointment"}
        </Button>}
      {!testDeposit && !isPilotFirm(appt.firm_id) && appt.status === "booked" && <DepositStatus visit={appt} load={readVisitDeposit} />}
      {testDeposit && (appt.outcome === "show" || appt.outcome === "signed") && <p className="pp-view-note">Test refund complete · $75 deposit. No money moved.</p>}
      {!readOnly && !appt.outcome && appt.status === "booked" && !appt.disqualified_at && !review && !cancelling && (isUpcoming || outcomeDue(appt)) && <Button
    variant={isUpcoming ? "default" : "outline"}
    className="mt-4 w-full min-h-11 pp-move"
    disabled={savingShow}
    onClick={() => setRescheduleMode(true)}
  >Reschedule</Button>}
      </>}
      {!isAdmin && !readOnly && !onBehalf && appt.status === "booked" && !appt.disqualified_at && appt.outcome !== "disqualified" && !review && !cancelling && <Reclassification
    key={appt.id}
    appointmentId={appt.id}
    client={appt.client_name || "This consultation"}
    practice={isTrialFirm(appt.firm_id) && !connectedPilot}
    pilot={connectedPilot && isPilotFirm(appt.firm_id)}
    editing={requestOpen}
    onEdit={openRequest}
    onDone={onClose}
    onSubmitted={(receipt) => {
      requestSaved.current = true;
      onUpdate({ ...appt, reclassification_pending: receipt.status === "pending" });
      onChange();
    }}
    onSaving={setSavingShow}
    action={async (reason) => {
      const { data, error } = await supabase.rpc("partner_reclassification", {
        p_appointment: appt.id,
        ...reason ? { p_reason: reason, p_acknowledged: true } : {}
      });
      if (error || !data && reason) throw Error("Request unavailable");
      return data;
    }}
  />}
      {!requestOpen && (readOnly || appt.outcome) && <Button variant="outline" className="mt-4 w-full" onClick={onClose}>Done</Button>}

    </ModalShell>;
}
function FlagConflictModal({
  appt,
  onBehalf,
  managingName,
  onClose,
  onSaved
}) {
  const flagConflict = useServerFn(flagConflictFn);
  const [reason, setReason] = useState20("");
  const [saving, setSaving] = useState20(false);
  const [error, setError] = useState20("");
  const save = async () => {
    if (saving) return;
    setError("");
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setError("Enter at least 5 characters.");
      return;
    }
    setSaving(true);
    try {
      await flagConflict({ data: { ...onBehalf ? { onBehalf } : {}, appointmentId: appt.id, expected: appointmentStamp(appt), reason: trimmed } });
      toast3.success("Conflict flagged");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save this conflict. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  return <Dialog5
    open
    onOpenChange={(open) => {
      if (!open && !saving) onClose();
    }}
  >
      <DialogContent className="bold-portal firm-portal-ui portal-dialog z-[80]">
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "var(--font-heading)" }}>Flag a conflict</DialogTitle>
        </DialogHeader>
        <Textarea
    aria-label="Reason for conflict"
    disabled={saving}
    aria-invalid={!!error}
    value={reason}
    onChange={(e) => {
      setError("");
      setReason(e.target.value);
    }}
    placeholder="Describe the potential conflict…"
    rows={4}
  />
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <DialogFooter className="mt-3">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : managingName ? "Flag conflict for " + managingName : "Flag conflict"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog5>;
}
function RescheduleModal({
  appt,
  onBehalf,
  managingName,
  isAdmin,
  onClose,
  onSaved
}) {
  const rescheduleAppointment = useServerFn(rescheduleAppointmentFn);
  const loadSlots = useServerFn(availableSlotsFn);
  const afterVisit = outcomeDue(appt);
  const [date, setDate] = useState20(afterVisit ? sydneyTodayISO() : appt.appointment_date);
  const timeInit = parseTimeParts(appt.appointment_time);
  const originalTime = timeInit ? `${String(timeInit.h).padStart(2, "0")}:${timeInit.min}` : "";
  const [time, setTime] = useState20(afterVisit ? "" : originalTime);
  const inFlight = useRef14(false);
  const [saveError, report] = useState20("");
  const [locationId, setLocationId] = useState20(appt.location_id ?? null);
  const offices = useFirmOffices(appt.firm_id);
  const selectedOffice = chosenOfficeId(offices.data ?? [], locationId);
  const [saving, setSaving] = useState20(false);
  const [slots2, setSlots] = useState20([]);
  const [loadingSlots, setLoadingSlots] = useState20(true);
  const [slotError, setSlotError] = useState20("");
  const [slotRetry, setSlotRetry] = useState20(0);
  const hasOffice = !isPilotFirm(appt.firm_id) && appt.consult_mode !== "zoom" && appt.consult_mode !== "phone";
  const officeChanged = hasOffice && selectedOffice !== (appt.location_id ?? null);
  const legacyOffice = !appt.location_id && offices.data?.length === 0;
  const unchanged = date === appt.appointment_date && time === originalTime && !officeChanged;
  const ready = !!date && !!time && !loadingSlots && !saving && !unchanged && (!hasOffice || !offices.isPending && !offices.isError && (!!selectedOffice || legacyOffice)) && slots2.some((slot) => slot.available && slot.time === time);
  useEffect11(() => {
    let cancelled = false;
    setLoadingSlots(true);
    setSlotError("");
    setSlots([]);
    if (!date || date < sydneyTodayISO()) {
      setSlotError("Choose today or a future date.");
      setLoadingSlots(false);
      return;
    }
    loadSlots({ data: { firmId: appt.firm_id, date, ignoreAppointmentId: appt.id } }).then((values) => {
      if (!cancelled) setSlots(values.filter((slot) => slot.available));
    }).catch(() => {
      if (!cancelled) setSlotError("Could not load available times. Try again.");
    }).finally(() => {
      if (!cancelled) setLoadingSlots(false);
    });
    return () => {
      cancelled = true;
    };
  }, [appt.firm_id, appt.id, date, loadSlots, slotRetry]);
  const oldLabel = `${parseDateOnly(appt.appointment_date).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })} ${fmtTime(appt.appointment_time)}`;
  const save = async () => {
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    report("");
    setSaving(true);
    try {
      const result = await rescheduleAppointment({ data: {
        ...onBehalf ? { onBehalf } : {},
        appointmentId: appt.id,
        expected: appointmentStamp(appt),
        date,
        time,
        ...officeChanged ? { locationId: selectedOffice } : {}
      } });
      if (result.notices) {
        const summary = noticeSummary(result.notices);
        if (summary.ok) toast3.success(summary.message);
        else toast3.warning(summary.message);
      } else toast3.success("Rescheduled", { description: parseDateOnly(date).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) + " · " + fmtTime(time) });
      onSaved(date);
    } catch (e) {
      report(e instanceof Error ? e.message : "Couldn’t confirm the change. Check the booking before trying again.");
      setSlotRetry((retry) => retry + 1);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  return <Dialog5
    open
    onOpenChange={(open) => {
      if (!open && !saving) onClose();
    }}
  >
      <DialogContent
    className="bold-portal firm-portal-ui portal-dialog z-[80]"
    onOpenAutoFocus={(event) => event.preventDefault()}
  >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "var(--font-heading)" }}>
            Reschedule appointment
          </DialogTitle>
        </DialogHeader>
        <div className="pp-when mb-3 text-xs text-muted-foreground">
          {appt.client_name}<br />{oldLabel} · Sydney time{appt.consult_mode === "phone" ? " · Phone" : appt.consult_mode === "zoom" ? " · Video" : ""}
          {afterVisit && <p className="pp-late-move">Use this if the consult was postponed. The original time stays in Activity. For a missed appointment, go back and mark No show.</p>}
        </div>
        <div className="flex flex-col gap-3">
          {hasOffice && !legacyOffice && <FirmOffices firmId={appt.firm_id} selectedId={selectedOffice} onSelect={setLocationId} disabled={saving} />}
          {hasOffice && !legacyOffice && !selectedOffice && !offices.isPending && !offices.isError && <p role="alert">{offices.data?.some((office) => office.is_active) ? "Choose the office for this consultation." : "No active office is available. Contact support to check this booking."}</p>}
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              New date
            </span>
            <Input
    type="date"
    value={date}
    min={sydneyTodayISO()}
    disabled={saving}
    onChange={(e) => {
      setDate(e.target.value);
      setSlots([]);
      setTime("");
      report("");
    }}
  />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              New time
            </span>
            <select
    aria-label="New time"
    className="rounded-md border border-border bg-background px-3"
    value={slots2.some((slot) => slot.time === time) ? time : ""}
    disabled={loadingSlots || saving || !slots2.length}
    onChange={(e) => {
      setTime(e.target.value);
      report("");
    }}
  >
              <option value="">
                {loadingSlots ? "Loading available times…" : "Select an available time"}
              </option>
              {slots2.map((slot) => <option value={slot.time} key={slot.time}>
                  {slot.label}
                </option>)}
            </select>
          </label>
          {slotError ? <p role="alert">
              {slotError} <button onClick={() => setSlotRetry((n) => n + 1)}>Retry</button>
            </p> : !loadingSlots && slots2.length === 0 && <p className="text-sm text-muted-foreground">
                No times available on this date. Choose another day.
              </p>}
        </div>
        <div className="pp-review mt-3 text-xs leading-relaxed text-muted-foreground">
          {unchanged ? hasOffice ? "Choose a new time, date or office." : "Choose a new date or time." : ready ? "New appointment · " + parseDateOnly(date).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) + " at " + fmtTime(time) : ""}
        </div>
        {managingName && <p className="pp-view-note">Managing {managingName} as BOLD</p>}
        {!isAdmin && <p className="text-sm">Confirm the change with your client. No immediate text will be sent.</p>}
        {saveError && <p role="alert" className="mt-2 text-sm text-destructive">{saveError}</p>}
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
    onClick={() => void save()}
    disabled={!ready}
  >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog5>;
}
function AddAppointmentModal({
  firmId,
  onClose,
  onSaved
}) {
  const notifyBooking = useServerFn(Unavailable);
  const [locationId, setLocationId] = useState20(null);
  const offices = useFirmOffices(firmId);
  const selectedOffice = chosenOfficeId(offices.data ?? [], locationId);
  const [name, setName] = useState20("");
  const [phone, setPhone] = useState20("");
  const [email, setEmail] = useState20("");
  const [date, setDate] = useState20("");
  const [time, setTime] = useState20("09:00");
  const [exPartner, setExPartner] = useState20("");
  const [notes, setNotes] = useState20("");
  const [saving, setSaving] = useState20(false);
  const save = async () => {
    if (!name.trim() || !date || !time || !selectedOffice || offices.isPending || offices.isError) {
      toast3.error("Name, office, date and time are required");
      return;
    }
    setSaving(true);
    const { data: saved, error } = await supabase.from("firm_appointments").insert({
      firm_id: firmId,
      location_id: selectedOffice,
      client_name: name.trim(),
      client_phone: phone.trim() || null,
      client_email: email.trim() || null,
      ex_partner_name: exPartner.trim() || null,
      appointment_date: date,
      appointment_time: time,
      intel_notes: notes.trim() || null
    }).select("id").single();
    setSaving(false);
    if (error) {
      toast3.error(error.message);
      return;
    }
    toast3.success("Appointment added");
    onSaved();
    const result = await notifyBooking({ data: { appointmentId: saved.id } }).catch(() => null);
    if (!result?.ok) toast3.warning("Appointment saved. Check the booking email before resending.");
  };
  return <Dialog5
    open
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
      <DialogContent className="bold-portal firm-portal-ui portal-dialog z-[80]">
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "var(--font-heading)" }}>Add appointment</DialogTitle>
        </DialogHeader>
        <div className="flex max-h-[65vh] flex-col gap-2.5 overflow-y-auto">
          <FirmOffices firmId={firmId} selectedId={selectedOffice} onSelect={setLocationId} disabled={saving} />
          <Input
    placeholder="Client name *"
    value={name}
    onChange={(e) => setName(e.target.value)}
  />
          <Input placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input
    placeholder="Email"
    type="email"
    value={email}
    onChange={(e) => setEmail(e.target.value)}
  />
          <Input
    placeholder="Ex-partner full name"
    value={exPartner}
    onChange={(e) => setExPartner(e.target.value)}
  />
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
    aria-label="Appointment date"
    type="date"
    value={date}
    onChange={(e) => setDate(e.target.value)}
    className="min-w-0 w-full"
  />
            <Input
    type="time"
    value={time}
    onChange={(e) => setTime(e.target.value)}
    className="min-w-0 w-full"
  />
          </div>
          <Textarea
    placeholder="Internal notes for BOLD staff only"
    value={notes}
    onChange={(e) => setNotes(e.target.value)}
    rows={3}
  />
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Add appointment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog5>;
}
function ModalShell({ onClose, children, fileTitle }) {
  const contentRef = useRef14(null);
  return <Dialog5
    open
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
      <DialogContent
    ref={contentRef}
    tabIndex={-1}
    onOpenAutoFocus={(event) => {
      event.preventDefault();
      contentRef.current?.focus();
    }}
    className={`bold-portal firm-portal-ui portal-dialog z-[70] block ${fileTitle ? "pp-client-file" : ""}`}
  >
        {fileTitle ? <>
          <DialogTitle className="pp-file-title">{fileTitle}<span>Fictional client</span></DialogTitle>
          <div className="pp-client-scroll">{children}</div>
        </> : <><DialogTitle className="sr-only">Appointment details</DialogTitle>{children}</>}
      </DialogContent>
    </Dialog5>;
}

// src/legal/components/firm-portal/PackInbox.tsx
import { useEffect as useEffect12, useState as useState21, useRef as useRef15 } from "react";
import { ChevronDown as ChevronDown7, PackagePlus } from "lucide-react";
var displayTime = (iso2) => new Date(iso2).toLocaleString("en-AU", {
  timeZone: "Australia/Sydney",
  dateStyle: "medium",
  timeStyle: "short"
});
var changed2 = "pack-requests-changed";
function PackInbox({
  query: query2,
  test = false
}) {
  const [target] = useState21(
    () => test ? null : new URLSearchParams(
      typeof window === "undefined" ? "" : window.location.search
    ).get("packRequest")
  );
  const [open, expand] = useState21(!!target);
  const [rows, show] = useState21();
  const [history, toggle] = useState21(false);
  const [selected, choose] = useState21(null);
  const [action2, pick] = useState21("approve");
  const [confirmed, check] = useState21(false);
  const [rate, setRate] = useState21();
  const [busy, save] = useState21(false);
  const [error, fail3] = useState21(false);
  const [feedback, report] = useState21("");
  const [rev, refresh2] = useState21(0);
  const generation2 = useRef15(0);
  const focus = useRef15(null);
  const sent = useRef15(false);
  useEffect12(() => {
    if (test || busy) return;
    function showPending() {
      toggle(false);
      expand(true);
      choose(null);
      report("");
      focus.current?.scrollIntoView({ block: "start" });
    }
    window.addEventListener("open-pending-packs", showPending);
    return () => window.removeEventListener("open-pending-packs", showPending);
  }, [test, busy]);
  useEffect12(() => {
    if (busy) return;
    const load = async () => {
      const id = ++generation2.current;
      try {
        const result = await query2("list");
        if (id !== generation2.current) return;
        show(result);
        fail3(false);
        if (target && !sent.current) {
          sent.current = true;
          const entry = result.find((r) => r.id === target);
          if (entry) toggle(!!entry.decision);
          else if (target !== "pending")
            report(
              "This request is unavailable. Check the pending requests below."
            );
          requestAnimationFrame(
            () => focus.current?.scrollIntoView({ block: "start" })
          );
        }
      } catch {
        if (id === generation2.current) fail3(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 3e4);
    window.addEventListener(changed2, load);
    return () => {
      generation2.current++;
      window.clearInterval(timer);
      window.removeEventListener(changed2, load);
    };
  }, [query2, target, busy, rev]);
  const pending2 = rows?.filter((r) => !r.decision) ?? [];
  const list = history ? rows?.filter((r) => r.decision) ?? [] : pending2;
  async function finish2(row) {
    if (busy || !confirmed || error || action2 === "approve" && row.rate !== rate)
      return;
    generation2.current++;
    save(true);
    report("");
    try {
      show(await query2(action2, row));
      choose(null);
      check(false);
      report(
        action2 === "approve" ? row.quantity + " " + (test ? "test " : "") + "credits added to " + row.firm_name + "." : "Request closed without adding credits."
      );
      window.dispatchEvent(new Event(changed2));
    } catch {
      report(
        test ? "Unable to confirm this practice request. Check the request history before retrying." : "Unable to confirm this decision. Review the latest request and payment status before retrying."
      );
      choose(null);
      check(false);
    } finally {
      save(false);
    }
  }
  return <section
    ref={focus}
    className={"pk-inbox" + (test ? " pk-private" : "")}
    aria-label="Owner pack requests"
  >
      <button
    className="pk-title"
    aria-expanded={open}
    onClick={() => expand(!open)}
  >
        <PackagePlus size={19} /> Pack requests
        {!!pending2.length && <span className="pk-count">{pending2.length}</span>}
        <ChevronDown7 size={17} />
      </button>
      {error && <button onClick={() => refresh2(rev + 1)}>
          Refresh unavailable requests
        </button>}
      {open && <div className="pk-body">
          <div className="pk-options">
            {["Pending", "History"].map((label2, index) => <button
    key={label2}
    disabled={busy}
    aria-pressed={history === !!index}
    onClick={() => {
      toggle(!!index);
      choose(null);
      report("");
    }}
  >
                {label2}
              </button>)}
          </div>
          <p role="status">
            {feedback || (!rows ? "Loading…" : !list.length ? history ? "No processed requests." : "No pending requests." : "")}
          </p>
          {[...list].sort((a, b) => Number(b.id === target) - Number(a.id === target)).map((row) => <article
    key={row.id}
    data-requested={row.id === target || void 0}
  >
                <b>{row.firm_name}</b>
                <strong>{row.quantity} credits</strong>
                <p>
                  {row.requester} · {displayTime(row.created_at)}
                </p>
                {row.balance != null && <p>
                    Balance at submission · {row.balance}{" "}
                    {Math.abs(row.balance) === 1 ? "credit" : "credits"}
                  </p>}
                {row.decision ? <p>
                    {row.decision === "approved" ? "Approved" : "Closed without credits"}{" "}
                    · {displayTime(row.reviewed_at)}
                  </p> : <>
                    <p>
                      {test ? "Practice request · No email or payment" : row.sent_at ? "Owner email sent" : "Owner email pending"}
                    </p>
                    {selected === row.id && action2 === "approve" && row.rate !== rate && <p role="alert">
                          The agreed rate has changed. Please review payment
                          again.
                        </p>}
                    {selected === row.id && (action2 === "close" || row.rate === rate) ? <div className="pk-confirm">
                        <label>
                          <input
    type="checkbox"
    disabled={busy}
    checked={confirmed}
    onChange={(e) => check(e.target.checked)}
  />
                          {action2 === "close" ? "Close this request without adding any credits." : test ? "Add " + row.quantity + " test credits to this test firm." : "I have confirmed payment for " + row.quantity + " credits at the agreed rate of $" + (row.rate / 100).toFixed(2) + " per credit."}
                        </label>
                        <button
    disabled={busy || !confirmed || error}
    onClick={() => void finish2(row)}
  >
                          {busy ? "Saving…" : action2 === "approve" ? test ? "Add test credits" : "Approve and add credits" : "Confirm closure"}
                        </button>
                        <button disabled={busy} onClick={() => choose(null)}>
                          Cancel
                        </button>
                      </div> : <>
                        {!(test || row.rate) && <p>
                            Set up the first pack and agreed rate in the firm
                            portal. Then close this request without adding
                            another pack.
                          </p>}
                        <div className="pk-options">
                          {(test || !!row.rate) && <button
    disabled={busy || error}
    onClick={() => {
      choose(row.id);
      setRate(row.rate);
      pick("approve");
      check(false);
      report("");
    }}
  >
                              {test ? "Review test request" : "Review payment"}
                            </button>}
                          <button
    disabled={busy || error}
    onClick={() => {
      choose(row.id);
      pick("close");
      check(false);
      report("");
    }}
  >
                            Close request
                          </button>
                        </div>
                      </>}
                  </>}
              </article>)}
        </div>}
    </section>;
}

// mobile/ios/AppStore/Partner/entry.jsx
init_PartnerSetup();
init_firm_portal_credits();

// mobile/pilot/AddBooking.jsx
init_firm_schedule();
init_transport();
import React7, { useEffect as useEffect13, useState as useState22, useRef as useRef16 } from "react";
import { toast as toast4 } from "sonner";
function Add({ selected, onBooked, remaining, suggest = false }) {
  const [next, setNext] = useState22("");
  const [balance2, setBalance] = useState22(null);
  const available = suggest ? balance2 : remaining;
  const dialog = useRef16(null);
  const [slots2, set] = useState22([]), [date, pick] = useState22(""), [message, say] = useState22(""), [busy, save] = useState22(false), [retry, reload] = useState22(0), [failed, problem] = useState22(false);
  const today = scheduleDate();
  useEffect13(() => {
    if (!date) return;
    let current = true;
    problem(false);
    say("Finding available times…");
    setNext("");
    setBalance(null);
    api("slots", suggest ? { date, suggest: true } : { date }).then((result) => {
      const s = suggest ? result.times : result;
      if (current) {
        set(s);
        if (suggest) {
          setNext(result.next ?? "");
          setBalance(result.remaining);
        }
        say(s.length || suggest && result.remaining <= 0 ? "" : result.next ? "No times available on this day." : "No free times. Choose another date.");
      }
    }).catch(() => {
      if (current) {
        problem(true);
        say("Couldn’t load available times.");
      }
    });
    return () => {
      current = false;
    };
  }, [date, retry, suggest]);
  const change = (day) => {
    if (day !== date) {
      set([]);
      setNext("");
      setBalance(null);
      pick(day);
      say("");
    }
  };
  async function book(e) {
    e.preventDefault();
    if (busy || !slots2.length) return;
    const slot = slots2.find(
      (s) => s.time === e.currentTarget.elements.time.value
    );
    if (!slot) return;
    save(true);
    try {
      await api("add", { date, time: slot.time });
      refresh();
      dialog.current.close();
      onBooked(date);
      const day = (/* @__PURE__ */ new Date(date + "T12:00:00")).toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short"
      });
      toast4.success("Test booking saved", {
        description: day + " · " + slot.label + " · Video"
      });
    } catch (e2) {
      set([]);
      problem(true);
      say(e2.message);
    } finally {
      save(false);
    }
  }
  return <>
      <button
    className="qa-add"
    onClick={() => {
      change(
        selected >= today && selected <= addDays(today, 365) ? selected : today
      );
      dialog.current.showModal();
    }}
  >
        + Add appointment
      </button>
      <dialog
    ref={dialog}
    className="qa-tools"
    aria-labelledby="qa-heading"
    onClose={() => change("")}
    onCancel={(e) => {
      if (busy) e.preventDefault();
    }}
  >
        <form onSubmit={book}>
          <h2 tabIndex={-1} autoFocus id="qa-heading">
            New test booking
          </h2>
          <p>
            Fictional video consultation. Reserves one test credit. No messages
            or charges.
          </p>
          {suggest && balance2 > 0 && <p>{balance2} test {balance2 === 1 ? "credit" : "credits"} available</p>}
          {available != null && available <= 0 && <p role="alert">
              No test credits left. Check your balance in Reports.
            </p>}
          <label>
            Date
            <input
    type="date"
    required
    min={today}
    max={addDays(today, 365)}
    value={date}
    disabled={busy}
    onChange={(e) => change(e.target.value)}
  />
          </label>
          {!!slots2.length && <label>
              Available time · Sydney
              <select required name="time" disabled={busy}>
                {slots2.map((s) => <option key={s.time} value={s.time}>
                    {s.label}
                  </option>)}
              </select>
            </label>}
          <div role="status">{message}</div>
          {next && !busy && <button type="button" className="qa-next" onClick={() => change(next)}>
              Next available · {(/* @__PURE__ */ new Date(next + "T12:00:00")).toLocaleDateString("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short"
  })}
            </button>}
          {failed && <button type="button" onClick={() => reload((n) => n + 1)}>
              Refresh times
            </button>}
          <button
    className="qa-save"
    disabled={busy || !slots2.length || available != null && available <= 0}
  >
            {busy ? "Saving…" : "Book a test consultation"}
          </button>
          <button
    disabled={busy}
    type="button"
    onClick={() => dialog.current.close()}
  >
            Cancel
          </button>
        </form>
      </dialog>
    </>;
}

// mobile/ios/AppStore/Partner/entry.jsx
init_transport();
init_ids();

// src/legal/lib/handover-intel-format.ts
var SECTION_TITLES = {
  Situation: "Background and current proceedings",
  Assets: "Assets, liabilities and contributions",
  "Income / work": "Employment and income",
  "Other side": "Other party and legal representation",
  Goal: "What the client wants to achieve",
  Funding: "Funding for legal costs",
  Pricing: "Pricing discussed",
  "Why now": "Timing and urgency",
  "Question for the lawyer": "Questions raised by the client",
  "Objections / risks": "Client concerns",
  "Case details": "Case details"
};
function intelSections(raw) {
  const sections = /* @__PURE__ */ new Map();
  let current = "Case details";
  for (const line of raw.split("\n")) {
    const text = line.replace(/^\s*(?:[-•]\s*|#{1,3}\s*)?/, "").trim();
    if (!text) continue;
    const heading = Object.entries(SECTION_TITLES).find(
      ([label2, title2]) => [label2, title2].some((value) => value.toLowerCase() === text.replace(/:$/, "").toLowerCase())
    );
    if (heading) {
      current = heading[0];
      continue;
    }
    const tagged = Object.keys(SECTION_TITLES).find(
      (label2) => text.toLowerCase().startsWith(`${label2.toLowerCase()}:`)
    );
    const category = tagged ?? current;
    const point = tagged ? text.slice(tagged.length + 1).trim() : text;
    if (!point) continue;
    if (category === "Pricing" && /^(?:(?:legal |lawyer(?:'s)? |hourly |pricing |fees? |rates? )*(?:was |were |is |are )?(?:not |never )(?:discussed|confirmed|mentioned|provided|identified|recorded|stated)|no (?:legal |lawyer(?:'s)? |hourly )?(?:pricing|fees?|rates?)\b|unknown\b|n\/a\b|—$)/i.test(
      point
    ))
      continue;
    if (!sections.has(category))
      sections.set(category, { category, title: SECTION_TITLES[category] ?? category, points: [] });
    const points = sections.get(category).points;
    if (!points.includes(point)) points.push(point);
  }
  const order = Object.keys(SECTION_TITLES);
  return [...sections.values()].sort(
    (a, b) => (order.indexOf(a.category) < 0 ? 99 : order.indexOf(a.category)) - (order.indexOf(b.category) < 0 ? 99 : order.indexOf(b.category))
  );
}

// mobile/pilot/example-client.js
var exampleClient = row => row;
var files = [
  [
    "Sophie Bennett",
    "Jordan Bennett",
    "Property settlement",
    "Ryde NSW",
    "Separated in March. Sophie remains in the family home and is covering the loan repayments. Both parties have agreed to exchange financial records.",
    "A joint home, two super accounts and a work vehicle. The mortgage statement is current. The last home valuation is eighteen months old.",
    "Compare refinancing with selling the home and discuss what is needed to formalise a buyout.",
    "Jordan has proposed listing the property in January. Sophie has the proposed sale agreement and recent bank statements."
  ],
  [
    "Ethan Patel",
    "Taylor Patel",
    "Parenting arrangements",
    "Parramatta NSW",
    "The parents have followed a fortnightly routine since July. School pickups and holiday travel are arranged by text and there are no current orders.",
    "Ethan has kept the shared calendar and school correspondence. The other parent has proposed changing midweek pickups next term.",
    "Agree on predictable changeovers, notice for travel and a plan for school holidays.",
    "A change of working hours starts in February. Ethan wants to discuss mediation before the next school term."
  ],
  [
    "Liam Chen",
    "Casey Chen",
    "Property and business interests",
    "Chatswood NSW",
    "Liam separated in August after a twelve-year relationship. A jointly owned retail business is still trading and both parties remain directors.",
    "The family home has a mortgage. There is also a business loan with personal guarantees. The accountant is preparing year-end figures.",
    "Understand the documents needed to value the business and discuss a possible transfer of shares.",
    "A lease renewal is due in January. Liam has a copy of the lease, the loan agreement and the last two sets of accounts."
  ],
  [
    "Amelia Wright",
    "Sam Wright",
    "Parenting and relocation",
    "Sutherland NSW",
    "The children currently spend five nights a fortnight with Amelia. A proposed move would change school travel and the current handover location.",
    "Amelia has the parenting plan, recent correspondence and two school timetables. There are no signed changes to the plan.",
    "Discuss options for keeping the current routine and preparing a response to the proposed move.",
    "The other parent wants an answer before school resumes. Amelia has asked which issues could be resolved at mediation."
  ],
  [
    "Daniel Brooks",
    "Riley Brooks",
    "Property settlement",
    "Bankstown NSW",
    "Daniel and Riley separated in February and agreed to sell their apartment. Sale proceeds are being held pending an agreement.",
    "The apartment sale has settled. Two super accounts, a vehicle loan and savings still need to be reconciled.",
    "Agree on the remaining financial disclosure and a timetable for settlement.",
    "The bank has supplied the final loan payout. Daniel would like to review the proposed division before responding."
  ]
];
function pilotClient(a) {
  if (a.firm_id !== document.documentElement.dataset.workspace || a.lead_id) return a;
  const suffix = /^e2202612-2700-4000-8000-00000000000([1-5])$/.exec(a.id)?.[1];
  if (!suffix) return a;
  const [name, other, matter, suburb, situation, documents, goal, why] = files[Number(suffix) - 1];
  if (a.client_name !== name + " (Example)") return a;
  return {
    ...a,
    ex_partner_name: other + " (Example)",
    client_phone: "Example only",
    client_email: name.toLowerCase().replace(" ", ".") + "@example.com",
    pilot_handover: { matter, suburb, lawyer: "Peter Test", sections: intelSections(
      [
        "Situation: " + situation,
        "Other side: " + other + " (Example)",
        "Case details: " + documents,
        "Goal: " + goal,
        "Why now: " + why
      ].join("\n")
    ) }
  };
}

// mobile/ios/AppStore/Partner/desk.js
init_firm_portal_credits();
init_au_public_holidays();
init_firm_schedule();

// mobile/pilot/calendar.js
init_firm_portal_credits();
init_firm_schedule();
var title = "Prominent · Peter Test";
var nowDate = () => (/* @__PURE__ */ new Date()).toISOString();
var visit = (name, date, time) => ({
  id: crypto.randomUUID(),
  firm_id: PILOT_FIRM,
  client_name: name + " · Test",
  appointment_date: date,
  appointment_time: time,
  consultation_duration_minutes: 60,
  consult_mode: "zoom",
  status: "booked",
  outcome: null,
  conflict_status: "clear",
  lead_id: null
});
var denied = () => {
  throw Error("This action is unavailable in the private pilot.");
};
function appointment(s, id) {
  const v = s.appointments.find((a) => a.id === id && a.firm_id === PILOT_FIRM);
  if (!v || v.outcome || v.disqualified_at || v.status !== "booked")
    throw Error("This booking has changed. Open it again.");
  return v;
}
function slots(state, d) {
  const s = state.schedule, v = d.ignoreAppointmentId ? appointment(s, d.ignoreAppointmentId) : null;
  if (!validDate(d.date) || d.date > addDays(scheduleDate(), 365)) return [];
  return futureScheduleSlots(
    { ...s, appointments: s.appointments.filter((a) => a !== v) },
    d.date,
    /* @__PURE__ */ new Date(),
    v?.consultation_duration_minutes
  );
}
function record(state, kind, old, item) {
  state.history.unshift({
    id: String((Number(state.history[0]?.id) || 0) + 1),
    actor_name: "Test owner",
    actor_role: "staff",
    recorded_at: nowDate(),
    entity_type: kind,
    entity_id: item?.id || old?.id || PILOT_FIRM,
    operation: !old ? "added" : !item ? "removed" : "changed",
    before_data: old || null,
    after_data: item || null
  });
  state.history = state.history.slice(0, 500);
}
function update(state, op, d) {
  const s = state.schedule;
  if (s.firm_id !== PILOT_FIRM || d?.firmId && d.firmId !== PILOT_FIRM) return denied();
  if (op === "alert") {
    if (!["new", "moved", "balance", "pending"].includes(d.key) || typeof d.value !== "boolean")
      return denied();
    state.alerts[d.key] = d.value;
  } else if (op === "schedule") {
    if (d.version !== s.version)
      throw Error(
        "Your calendar changed. Review the latest dates and try again."
      );
    const c = d.command;
    if (!["hours", "settings", "block", "unblock", "restore"].includes(c?.action))
      return denied();
    if (c.dates?.some(
      (day) => !validDate(day) || day < scheduleDate() || day > addDays(scheduleDate(), 365)
    ))
      throw Error("Select future dates within one year.");
    const next = applyScheduleCommand(s, c);
    for (const [list, kind, key2] of [
      ["blocks", "block", "id"],
      ["overrides", "hours", "override_date"],
      ["trading", "weekly_hours", "day_of_week"]
    ]) {
      const before = new Map(s[list].map((b) => [b[key2], b])), after = new Map(next[list].map((b) => [b[key2], b]));
      for (const k of /* @__PURE__ */ new Set([...before.keys(), ...after.keys()]))
        if (JSON.stringify(before.get(k)) !== JSON.stringify(after.get(k)))
          record(state, kind, before.get(k), after.get(k));
    }
    const settings = (x) => ({
      consultation_duration_minutes: x.consultation_minutes,
      buffer_minutes: x.buffer_minutes
    });
    if (JSON.stringify(settings(s)) !== JSON.stringify(settings(next)))
      record(state, "settings", settings(s), settings(next));
    state.schedule = next;
  } else if (op === "add") {
    if (countPortalCredits(s.appointments, PILOT_FIRM).bookedSlots >= state.capacity)
      throw Error("No test credits are available.");
    if (!slots(state, { date: d.date }).some((slot) => slot.time === d.time))
      throw Error("That slot is unavailable.");
    const names = ["Taylor", "Casey", "Charlie", "Morgan", "Riley", "Avery"];
    const name = names.find(
      (n) => !s.appointments.some((a) => a.client_name === n + " · Test")
    ) ?? "Client " + (s.appointments.length + 1);
    const v = visit(name, d.date, d.time);
    v.consultation_duration_minutes = s.consultation_minutes;
    s.appointments.push(v);
    record(state, "appointment", null, v);
  } else if (op === "cancel") {
    const v = appointment(s, d.appointmentId);
    if (appointmentStamp(v) !== d.expected || bookingHasStarted(v))
      throw Error("The booking has changed. Refresh your calendar.");
    record(state, "appointment", { ...v }, { ...v, status: "cancelled" });
    s.appointments = s.appointments.filter((a) => a.id !== v.id);
  } else if (["show", "noshow", "move"].includes(op)) {
    const a = appointment(s, d.appointmentId), before = { ...a };
    if (appointmentStamp(a) !== d.expected)
      throw Error("The booking changed. Reopen it and try again.");
    if (op === "move") {
      if (bookingHasStarted(a) && !outcomeDue(a) || a.appointment_date === d.date && a.appointment_time === d.time || !slots(state, { date: d.date, ignoreAppointmentId: a.id }).some(
        (v) => v.time === d.time
      ))
        throw Error("That time is no longer available.");
      a.appointment_date = d.date;
      a.appointment_time = d.time;
    } else {
      if (!outcomeDue(a))
        throw Error("Record attendance after the consultation ends.");
      a.outcome = op === "show" && d.signed ? "signed" : op;
      a.consult_summary = op === "show" && typeof d.summary === "string" ? d.summary.trim().slice(0, 1500) || null : null;
    }
    record(state, "appointment", before, { ...a });
  } else return denied();
  if (op !== "alert") state.schedule.version = crypto.randomUUID();
  return state;
}
function transact(state, op, d = {}) {
  if (state.schedule.firm_id !== PILOT_FIRM || d.firmId && d.firmId !== PILOT_FIRM)
    return denied();
  let receipt;
  function respond(data, status = 200) {
    if (status !== 200)
      throw Object.assign(
        Error(data.error || "Check your request and try again."),
        { status }
      );
    return { data, changed: false };
  }
  const profile = () => ({
    schedule: {
      ...state.schedule,
      appointments: state.schedule.appointments.map((a) => {
        const row = a.id === state.attendanceExample ? exampleClient(a) : a;
        return state.reviews?.some((r) => r.appointment_id === row.id && r.status === "pending") ? { ...row, reclassification_pending: true } : row;
      })
    },
    offices: state.offices,
    setupComplete: state.setup?.completed === true,
    alerts: state.alerts,
    capacity: state.capacity,
    threshold: state.threshold
  });
  if (op === "snapshot") return respond(profile());
  if (op === "open-preview") return respond(profile());
  if (op === "history")
    return respond({
      started_at: state.created,
      entries: state.history.filter(
        (e) => (!d.before || Number(e.id) < Number(d.before)) && (!d.date || JSON.stringify([e.before_data, e.after_data]).includes(d.date))
      ).slice(0, 51).map((entry) => {
        const safe = (value) => {
          if (!value) return null;
          const { consult_summary, ...fields2 } = value;
          if (entry.entity_type === "appointment" && entry.entity_id === state.attendanceExample)
            fields2.client_name = "Jamie Bennett";
          return fields2;
        };
        return {
          ...entry,
          before_data: safe(entry.before_data),
          after_data: safe(entry.after_data),
          actor_name: entry.actor_role === "firm" ? entry.actor_name : "Bold Admin Team",
          actor_role: entry.actor_role === "firm" ? "firm" : "staff"
        };
      })
    });
  if (op === "slots") return respond(slots(state, d));
  const inbox = () => [...state.packRequests ?? []].reverse().map((r) => ({ ...r, firm_name: title, requester: "Peter · Test firm" }));
  if (op === "pack-inbox") return respond(inbox());
  if (op === "pack-review") {
    const item = state.packRequests?.find((r) => r.id === d.id);
    if (!item || !["approve", "close"].includes(d.action))
      return respond({}, 400);
    const decision = d.action === "approve" ? "approved" : "closed";
    if (item.decision)
      return item.decision === decision ? respond(inbox()) : respond({}, 409);
    if (decision === "approved") {
      if (d.confirmed !== true || !validPackSize(item.quantity))
        return respond({}, 400);
      state.capacity += item.quantity;
    }
    item.decision = decision;
    item.reviewed_at = nowDate();
    receipt = inbox();
  } else if (op === "pack-request") {
    if (d.firmId !== PILOT_FIRM || !validPackSize(d.quantity) || typeof d.requestId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      d.requestId
    ))
      return respond({ error: "Choose a valid pack size." }, 400);
    const requests = state.packRequests ??= [];
    const prior = requests.find((r) => r.id === d.requestId);
    if (prior)
      return prior.quantity === d.quantity ? respond(prior) : respond({}, 409);
    const recent = requests.find(
      (r) => r.quantity === d.quantity && Date.now() - Date.parse(r.created_at) < 6e4
    );
    if (recent) return respond(recent);
    receipt = {
      id: d.requestId,
      quantity: d.quantity,
      balance: state.capacity - countPortalCredits(state.schedule.appointments, PILOT_FIRM).bookedSlots,
      created_at: nowDate(),
      test: true
    };
    requests.push(receipt);
  } else if (op === "review-inbox") {
    return respond(
      [...state.reviews ?? []].reverse().flatMap((row) => {
        const visit2 = state.schedule.appointments.find(
          (a) => a.id === row.appointment_id && a.firm_id === PILOT_FIRM
        );
        return visit2 && row.status === "pending" ? [
          {
            ...row,
            client: visit2.id === state.attendanceExample ? "Jamie Bennett" : visit2.client_name
          }
        ] : [];
      })
    );
  } else if (op === "review") {
    const a = state.schedule.appointments.find(
      (row) => row.id === d.appointmentId && row.firm_id === PILOT_FIRM
    );
    if (!a || a.status !== "booked" || a.disqualified_at || a.outcome === "disqualified")
      return respond(
        { error: "This consultation is unavailable." },
        403
      );
    const requests = state.reviews ??= [];
    const prior = requests.find((item) => item.appointment_id === a.id);
    if (d.reason === void 0) return respond(prior ?? null);
    const reason = typeof d.reason === "string" ? d.reason.trim() : "";
    if (d.acknowledged !== true || Array.from(reason).length < 20 || reason.length > 4e3)
      return respond(
        { error: "Enter a reason and acknowledge the review terms." },
        400
      );
    if (prior) return respond(prior);
    receipt = {
      appointment_id: a.id,
      created_at: nowDate(),
      reason,
      status: "pending"
    };
    requests.push(receipt);
    record(state, "appointment", null, {
      id: a.id,
      client_name: a.client_name,
      appointment_date: a.appointment_date,
      appointment_time: a.appointment_time,
      reclassification_requested: true
    });
  } else update(state, op, d);
  return {
    data: receipt ?? (op === "schedule" ? state.schedule : { ok: true }),
    changed: true
  };
}

// mobile/ios/AppStore/Partner/workspace.js
init_firm_portal_credits();
init_setupModel();
init_regions();
init_firm_schedule();
var reject = () => {
  throw Error("This action is unavailable for this account.");
};
var conflict = () => {
  throw Error("This calendar changed. Reopen it before saving.");
};
function setupOffices(draft, target = PILOT_FIRM) {
  if (draft.profile.mode === "Video") return [];
  return draft.profile.offices.map((o) => {
    const info = draft.answers?.directions?.[o.id];
    return {
      firm_id: target,
      id: o.id,
      name: o.suburb,
      city: o.suburb,
      state: o.region,
      address: officeText(o),
      is_active: true,
      parking_info: info?.parking?.trim() || null,
      nearby_landmarks: info?.landmark?.trim() || null
    };
  });
}
function officesForSetup(draft, target, existing = []) {
  const clean = (s) => (s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const rows = existing.filter((r) => r.firm_id === target && r.is_active);
  const used = /* @__PURE__ */ new Set();
  return setupOffices(draft, target).map((out, i) => {
    const o = draft.profile.offices[i];
    const matches = rows.filter((r) => {
      if (clean(r.address) === clean(out.address)) return true;
      if (!o.postcode || clean(r.address) !== clean(o.street)) return false;
      if (clean(r.state) !== clean(o.region + " " + o.postcode)) return false;
      const city2 = (s) => clean(s).replace(/ city$/, "");
      return city2(r.city) === city2(o.suburb);
    });
    const row = matches[0];
    const key2 = clean(row?.name || out.name);
    if (matches.length > 1 || used.has(key2) || !row && rows.some((r) => clean(r.name) === key2))
      throw Error("Check your office in " + o.suburb + ". That office name is already in use. Check the street and postcode before saving.");
    used.add(key2);
    return row ? { ...out, id: row.id, name: row.name, address: row.address } : out;
  });
}
function setup(state, d, ownerInvite = false) {
  const current = state.setup ?? {
    name: "Peter Test",
    contact: "Peter Test",
    email: "office@example.invalid",
    region: "NSW",
    revision: 0
  };
  const schedule = state.schedule;
  if (d.operation === "read")
    return { data: { ...current, calendar: schedule.version, ...!current.draft ? {
      defaults: {
        offices: state.offices ?? [],
        trading: schedule.trading,
        duration: schedule.consultation_minutes,
        gap: schedule.buffer_minutes,
        settings: state.alerts,
        threshold: state.threshold
      }
    } : {} } };
  // This is a separate owner-only operation. A partner's regular draft
  // save can never change which questions are already on file.
  if (ownerInvite && d.operation === "invite") {
    if (current.completed || d.revision !== current.revision || d.calendar !== schedule.version)
      return conflict();
    const topics = firmTopics.map((_, i) => firstTopic + i);
    if (!Array.isArray(d.supplied) || d.supplied.some(id => !topics.includes(id)))
      return reject();
    const read = setup(state, {operation:"read"}).data;
    const draft = setupState(read, scheduleDate()).intake;
    draft.suppliedTopics = topics.filter(id => d.supplied.includes(id));
    // Keep every saved answer, including a partially completed profile. If the
    // previous step was just hidden, resume with the calendar, never on review.
    draft.step = 0;
    draft.returnToReview = false;
    state.setup = { ...current, completed:false, revision:current.revision + 1, draft };
    return { changed:true, data:state.setup };
  }
  if (current.completed || !["draft", "complete"].includes(d.operation))
    return reject();
  if (d.revision !== current.revision || d.calendar !== schedule.version)
    return conflict();
  const draft = restoreIntake(JSON.parse(d.answers));
  if (JSON.stringify(draft.suppliedTopics ?? []) !== JSON.stringify(current.draft?.suppliedTopics ?? [])) return reject();
  const completed = d.operation === "complete";
  if (completed && draft.profile.mode !== "Video") {
    for (const office of draft.profile.offices) {
      if (office.savedAddress && !state.offices?.some((row) => row.firm_id === schedule.firm_id && row.id === office.id && row.is_active && row.address?.trim() === office.savedAddress && row.city?.trim() === office.suburb && row.state?.toUpperCase() === office.region)) return conflict();
    }
  }
  if (completed) {
    const seed = newFirm();
    seed.intake = draft;
    const result = confirmSetup(seed, current.name);
    const proposed = {
      ...schedule,
      ...result.schedule,
      firm_id: schedule.firm_id,
      version: crypto.randomUUID(),
      appointments: schedule.appointments,
      overrides: schedule.overrides,
      blocks: [...schedule.blocks, ...result.schedule.blocks]
    };
    const warning = schedulingWarnings(proposed)[0];
    if (warning)
      throw Error(
        warning.text + " Adjust the hours or move the booking first."
      );
    const fields2 = (s) => ({
      consultation_duration_minutes: s.consultation_minutes,
      buffer_minutes: s.buffer_minutes
    });
    record(state, "settings", fields2(schedule), fields2(proposed));
    state.schedule = proposed;
    state.alerts = result.settings;
    state.threshold = result.threshold;
    state.offices = setupOffices(draft, schedule.firm_id);
  }
  state.setup = {
    ...current,
    draft,
    completed,
    revision: current.revision + 1,
    calendar: state.schedule.version
  };
  return { changed: true, data: state.setup };
}

// mobile/ios/AppStore/Partner/desk.js
function bookingOptions(state, date) {
  const remaining = state.capacity - countPortalCredits(state.schedule.appointments, PILOT_FIRM).bookedSlots;
  const today = scheduleDate();
  const last = addDays(today, 365);
  if (remaining <= 0 || !validDate(date) || date < today || date > last)
    return { times: [], remaining };
  const times = slots(state, { date });
  if (!times.length) {
    for (let n = 1; n <= 28; ++n) {
      const next = addDays(date, n);
      if (next > last) break;
      if (slots(state, { date: next }).length) return { times, remaining, next };
    }
  }
  return { times, remaining };
}
function sameHours(stored, intended) {
  const time = (value) => value?.replace(/^(\d\d:\d\d):00(?:\.0+)?$/, "$1");
  return stored.is_closed === intended.is_closed && (stored.is_closed || time(stored.open_time) === time(intended.open_time) && time(stored.close_time) === time(intended.close_time));
}
function configureSetupHours(stored, configuration) {
  const proposed = configuration.trading;
  if (!Array.isArray(stored) || !Array.isArray(proposed) || proposed.length !== 7) return;
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  let unchanged = true;
  const repeated = [];
  for (let day = 0; day < 7; ++day) {
    const target = proposed.find((row) => row.day_of_week === day);
    if (!target) return;
    const rows = stored.filter((row) => row.day_of_week === day);
    if (rows.length > 1) {
      repeated.push(weekdays[day]);
      const original = rows[0];
      if (rows.some((row) => !sameHours(row, original) || row.consult_duration_mins !== original.consult_duration_mins || JSON.stringify(row.slot_times ?? []) !== JSON.stringify(original.slot_times ?? [])))
        throw Error("Check weekly hours. " + weekdays[day] + " has conflicting entries. Contact support to check them before changing the calendar.");
    }
    if (!rows.length || !rows.every((row) => sameHours(row, target))) unchanged = false;
  }
  if (unchanged) delete configuration.trading;
  else if (repeated.length)
    throw Error("Check weekly hours. " + repeated.join(", ") + " has more than one entry. Keep the existing weekly hours or contact support to change them.");
}
function setupCommand(before, proposed, profile, today = scheduleDate()) {
  const configuration = configurationOf(proposed);
  configureSetupHours(before.trading, configuration);
  const existing = new Set(before.blocks.map((b) => b.id));
  configuration.blocks = configuration.blocks.map((block) => existing.has(block.id) ? block : { ...block, id: crypto.randomUUID() });
  const exceptions = new Set(before.overrides.map((o) => o.override_date));
  const last = addDays(today, 365);
  for (const day of Object.keys(proposed.holidays ?? {})) {
    if (day < today || day > last || exceptions.has(day)) continue;
    const changes = calendarOverrides(proposed, day);
    if (changes !== proposed.overrides) {
      configuration.overrides.push(...changes);
      exceptions.add(day);
    }
  }
  for (const [key2, checked] of Object.entries(profile?.choices ?? {})) {
    const day = key2.slice(-10);
    if (checked !== false || !validDate(day) || day < today || day > last || !key2.startsWith(before.state + "-") || !isPublicHoliday(day, before.state) || proposed.holidays?.[day] || exceptions.has(day)) continue;
    const h = proposed.trading.find((t) => t.day_of_week === asDate(day).getDay());
    if (h && !h.is_closed) configuration.overrides.push({
      override_date: day,
      override_type: "open",
      start_time: h.open_time,
      end_time: h.close_time
    });
  }
  return { action: "restore", configuration };
}
var fail = () => {
  throw Error("Close this screen and check your firm access.");
};
function firmDesk(bridge2, onEnd) {
  let handle, pending2 = Promise.resolve(), epoch = 0, role;
  const call = async (op, fields2 = {}, renew = false) => {
    const current = epoch;
    const payload = await bridge2("desk", JSON.stringify({ ...fields2, op, firm: PILOT_FIRM, handle }));
    if (current !== epoch) return fail();
    const r = JSON.parse(payload);
    if (r?.ended && renew && op === "read" && role === "owner" && handle) {
      handle = void 0;
      try {
        await open(PILOT_FIRM);
      } catch (error) {
        if (current === epoch) {
          ++epoch;
          handle = void 0;
          onEnd();
        }
        throw error;
      }
      if (current !== epoch) return fail();
      return call("read");
    }
    if (r?.ended) {
      ++epoch;
      handle = void 0;
      disconnectPilotInbox();
      onEnd();
      return fail();
    }
    if (r?.changed) throw Error("This booking or calendar changed. Reopen it before saving.");
    if (!r) return fail();
    return r;
  };
  async function directory(checked) {
    const d = checked ?? await call("directory");
    if (!["owner", "member"].includes(d.role) || d.firms?.length !== 1 || d.firms[0].id !== PILOT_FIRM) return fail();
    role = d.role;
    return d;
  }
  async function open(id) {
    if (id !== PILOT_FIRM || role !== "owner") return fail();
    disconnectPilotInbox();
    const preview = await call("view");
    if (preview.firm !== PILOT_FIRM || !preview.handle) return fail();
    handle = preview.handle;
    const view = await call("manage");
    if (view.firm !== PILOT_FIRM || !view.handle || view.handle === handle) return fail();
    handle = view.handle;
  }
  async function close() {
    ++epoch;
    disconnectPilotInbox();
    try {
      if (handle) await call("close");
    } finally {
      handle = void 0;
    }
  }
  async function run(op, d = {}) {
    if (!role || role === "owner" && !handle || d.firmId && d.firmId !== PILOT_FIRM || !["snapshot", "history", "slots", "setup", "restart-setup", "schedule", "alert", "show", "noshow", "move", "conflict", "review", "pack-request", "pack-inbox", "pack-review", "review-inbox", "review-decision", "add"].includes(op) || role !== "owner" && ["restart-setup", "pack-inbox", "pack-review", "review-inbox", "review-decision", "add"].includes(op)) return fail();
    const raw = await call("read", {}, true);
    if (raw.schedule?.firm_id !== PILOT_FIRM || !raw.schedule.version) return fail();
    if (op === "snapshot" && role === "owner") {
      const session = epoch;
      updatePilotInbox(PILOT_FIRM, raw.openedNotices, async (fingerprint) => {
        if (session !== epoch || !handle || role !== "owner") return fail();
        const receipt = await call("notice-open", { fingerprint });
        if (receipt.opened !== true) return fail();
      });
    }
    const existing = raw.existingOffices ?? [];
    if (!Array.isArray(existing) || existing.some((row) => row.firm_id !== PILOT_FIRM || !row.is_active)) return fail();
    const state = {
      capacity: 5,
      threshold: 2,
      alerts: { new: true, moved: true, pending: true, balance: true },
      ...raw.details,
      offices: raw.details?.setup?.completed ? raw.details.offices : existing.length ? existing : raw.details?.offices ?? [],
      schedule: raw.schedule,
      history: raw.history,
      created: raw.history.at(-1)?.recorded_at ?? (/* @__PURE__ */ new Date()).toISOString()
    };
    if (op === "snapshot" && state.setup?.completed && state.setup.draft?.profile)
      state.offices = setupOffices(state.setup.draft);
    if (op === "slots" && d.suggest === true && role === "owner" && !d.ignoreAppointmentId)
      return bookingOptions(state, d.date);
    if (op === "setup" && d.operation !== "read" && role !== "owner" && JSON.stringify(JSON.parse(d.answers).suppliedTopics ?? []) !== JSON.stringify(state.setup?.draft?.suppliedTopics ?? [])) return fail();
    const version = state.schedule.version;
    if (op === "restart-setup") {
      if (d.firmId !== PILOT_FIRM || !state.setup?.completed || !Number.isInteger(state.setup.revision)) return fail();
      const restart = {
        ...state.setup,
        completed: false,
        revision: state.setup.revision + 1,
        previousDraft: state.setup.draft,
        draft: null
      };
      const next2 = await call("setup", { version, details: { setup: restart } });
      if (next2.schedule?.firm_id !== PILOT_FIRM || next2.details?.setup?.completed !== false || next2.details.setup.revision !== restart.revision) return fail();
      return { ok: true };
    }
    if (op === "review-decision") {
      const { appointmentId, decision, submitted } = d;
      const item = state.reviews?.find((row) => row.appointment_id === appointmentId);
      if (!item || item.status !== "pending" || item.created_at !== submitted || !["approved", "declined"].includes(decision))
        throw Error("Request changed. Refresh and check the decision.");
      const saved = await call(op, { version, visit: appointmentId, decision, submitted });
      if (saved.schedule?.firm_id !== PILOT_FIRM || !saved.details?.reviews?.some((row) => row.appointment_id === appointmentId && row.status === decision && row.created_at === submitted)) return fail();
      return;
    }
    const result = op === "setup" ? setup(state, d, role === "owner") : op === "conflict" ? { changed: true, data: { ok: true } } : transact(state, op, d);
    if (op === "snapshot") result.data.schedule.appointments = result.data.schedule.appointments.map(pilotClient);
    if (!result.changed) return result.data;
    const { schedule, history, created, ...details } = state;
    let command = d.command;
    if (op === "setup" && d.operation === "complete") {
      command = setupCommand(raw.schedule, schedule, details.setup.draft.profile);
    }
    const next = await call(op, {
      version,
      command,
      visit: d.appointmentId,
      date: d.date,
      time: d.time,
      summary: d.summary,
      signed: d.signed,
      reason: d.reason,
      acknowledged: d.acknowledged,
      details: op === "setup" && d.operation === "invite" ? { setup:details.setup } :
        ["setup", "alert", "review", "pack-request", "pack-review"].includes(op) ? details : void 0
    });
    if (next.schedule?.firm_id !== PILOT_FIRM || !next.schedule.version) return fail();
    if (op === "setup") return { ...next.details?.setup, calendar: next.schedule.version };
    if (op === "review") {
      const receipt = next.details?.reviews?.find((r) => r.appointment_id === d.appointmentId);
      if (!receipt) return fail();
      return receipt;
    }
    return op === "schedule" ? next.schedule : result.data;
  }
  function workspace(op, d) {
    const id = epoch;
    const job = pending2.then(() => id === epoch ? run(op, d) : fail());
    pending2 = job.catch(() => {
    });
    return job;
  }
  return { directory, open, close, workspace };
}

// mobile/ios/AppStore/Partner/owner.js
init_firm_schedule();
init_firm_portal_credits();
var uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
var fail2 = () => {
  throw Error("Choose a firm again.");
};
function ownerPortals(bridge2, ended2) {
  let active, epoch = 0, permitted = /* @__PURE__ */ new Map();
  async function request(op, fields2 = {}) {
    const res = JSON.parse(await bridge2("desk", JSON.stringify({ ...fields2, op: "owner-" + op })));
    if (!res) fail2();
    if (res.changed) {
      if (op === "setup") throw Error("Setup save conflict");
      throw Error("The calendar changed. Refresh before saving.");
    }
    return res;
  }
  async function firms() {
    const r = await request("list");
    if (r.role !== "owner" || !Array.isArray(r.firms) || !r.firms.some((t) => t.id === PILOT_FIRM) || r.firms.some((t) => !uuid.test(t.id) || !t.name?.trim() || typeof t.active !== "boolean") || new Set(r.firms.map((t) => t.id)).size !== r.firms.length) fail2();
    permitted = new Map(r.firms.map((t) => [t.id, t]));
    return r.firms;
  }
  function reset() {
    epoch++;
    active = void 0;
  }
  async function close() {
    const previous = active;
    reset();
    if (previous) await request("close", { firm: previous.firm, handle: previous.handle });
  }
  async function open(firm2, editing = false, previous) {
    const info = permitted.get(firm2);
    if (!info || firm2 === PILOT_FIRM) fail2();
    reset();
    const generation2 = epoch;
    const check = () => {
      if (generation2 !== epoch) fail2();
    };
    const started = Date.now();
    const operation = editing ? "manage" : previous ? "stop" : "view";
    if (editing && !previous) fail2();
    const grant = await request(operation, { firm: firm2, handle: previous });
    check();
    if (grant.firm !== firm2 || grant.name !== info.name || grant.operation !== "owner-" + operation || !uuid.test(grant.handle) || grant.handle === previous) fail2();
    const handle = grant.handle;
    const expires = started + (editing ? 15 : 30) * 6e4;
    active = { firm: firm2, handle };
    const stop = () => {
      check();
      reset();
      ended2();
      fail2();
    };
    const call = async (op, fields2 = {}) => {
      check();
      if (Date.now() >= expires) stop();
      const value = await request(op, { ...fields2, firm: firm2, handle });
      check();
      if (value.ended || Date.now() >= expires) stop();
      if (op === "history") {
        if (value.firm !== firm2 || !Array.isArray(value.entries)) fail2();
        return value;
      }
      const s = value.schedule;
      if (s?.firm_id !== firm2 || !s.version || !Array.isArray(s.appointments) || !Array.isArray(value.credits) || !Array.isArray(value.offices) || [...s.appointments, ...s.blocks, ...value.credits, ...value.offices].some((r) => r.firm_id !== firm2)) fail2();
      return value;
    };
    const workspace = async (op, d = {}) => {
      check();
      if (!d || d.firmId && d.firmId !== firm2) fail2();
      if (op === "snapshot") return call("read");
      if (op === "history") return call("history", { before: d.before, date: d.date });
      if (!editing || !["schedule", "setup", "alert", "pack-request", "slots", "show", "noshow", "move", "review", "conflict"].includes(op)) fail2();
      if (op === "schedule") {
        if (!d.version || !d.command || d.command.apply_to_existing) fail2();
        const { apply_to_existing, ...command } = d.command;
        return (await call("calendar", { version: d.version, command })).schedule;
      }
      const booking = ["show", "noshow", "move", "conflict", "review"].includes(op);
      if (booking && !uuid.test(d.appointmentId)) fail2();
      const current = await call("read");
      const s = current.schedule;
      const version = s.version;
      if (op === "alert") {
        await call(op, { version, key: d.key, value: d.value });
        return { ok: true };
      }
      if (op === "pack-request") {
        if (d.firmId !== firm2 || !uuid.test(d.requestId) || !validPackSize(d.quantity)) fail2();
        return (await call(op, { version, quantity: d.quantity, requestId: d.requestId })).receipt;
      }
      if (op === "setup") {
        const state = { ...current, history: [] };
        const result = setup(state, d, true);
        if (!result.changed) return result.data;
        const fields2 = state.setup.completed ? {
          command: setupCommand(s, state.schedule, state.setup.draft.profile),
          offices: officesForSetup(state.setup.draft, firm2, current.offices),
          alerts: state.alerts,
          threshold: state.threshold
        } : {};
        const saved = await call(op, { version, setup: state.setup, ...fields2 });
        return { ...saved.setup, calendar: saved.schedule.version };
      }
      const visit2 = op === "slots" ? d.ignoreAppointmentId : d.appointmentId;
      const a = s.appointments.find((row) => row.id === visit2);
      if (!a || a.status !== "booked" || op !== "review" && a.outcome) throw Error("This booking changed. Open it again.");
      if (op === "review") {
        const value = await call(op, { version, visit: visit2, reason: d.reason, acknowledged: d.acknowledged });
        return value.receipt ?? null;
      }
      if (op === "conflict") {
        await call(op, { version, visit: visit2, reason: d.reason });
        return { ok: true };
      }
      if (op !== "slots" && appointmentStamp(a) !== d.expected) throw Error("The booking changed. Open it again.");
      if (op === "slots" || op === "move") {
        const times = validDate(d.date) && d.date <= addDays(scheduleDate(), 365) && (!bookingHasStarted(a) || outcomeDue(a)) ? futureScheduleSlots({ ...s, appointments: s.appointments.filter((r) => r.id !== visit2) }, d.date, /* @__PURE__ */ new Date(), a.consultation_duration_minutes) : [];
        if (op === "slots") return times;
        if (!times.some((t) => t.available && t.time === d.time)) throw Error("That time is no longer available.");
        await call("move", { version, visit: visit2, date: d.date, time: d.time, locationId: d.locationId });
      } else {
        if (!outcomeDue(a)) throw Error("Record attendance after the consultation ends.");
        await call(op, { version, visit: visit2, summary: d.summary, signed: d.signed });
      }
      return { ok: true };
    };
    return { firm: firm2, editing, handle, expires, workspace, active: info.active, name: info.name };
  }
  async function history(before) {
    const r = await request("log", { before });
    if (!Array.isArray(r.entries)) fail2();
    return r.entries;
  }
  return { open, close, firms, history, reset };
}

// mobile/ios/AppStore/Partner/OwnerScreens.jsx
init_firm_portal_credits();
import React8, { useState as useState23, useEffect as useEffect14, useRef as useRef17 } from "react";
import { ChevronRight as ChevronRight10, Building2 as Building23, LogOut, Search as Search2, X as X8, ArrowLeft } from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";

// mobile/ios/AppStore/Partner/history.js
function withHistoryLabels(workspace) {
  return async (op, ...args) => {
    const result = await workspace(op, ...args);
    if (op !== "history") return result;
    return {
      ...result,
      entries: result.entries.map((row) => {
        if (row.entity_type !== "appointment" || row.operation !== "changed" || row.before_data?.status !== "booked" || row.after_data?.status !== "cancelled" || row.before_data.calendar_status != null || row.after_data.calendar_status != null)
          return row;
        return {
          ...row,
          after_data: { ...row.after_data, calendar_status: "cancelled" }
        };
      })
    };
  };
}

// mobile/ios/AppStore/Partner/OwnerScreens.jsx
init_transport();
var actions = {
  "owner-stop": "Stopped editing",
  "owner-view": "Opened firm",
  "owner-close": "Closed firm",
  "owner-manage": "Started acting as firm",
  "owner-show": "Recorded attendance",
  "owner-noshow": "Recorded no-show",
  "owner-move": "Rescheduled consultation",
  "owner-conflict": "Flagged conflict",
  conflict: "Flagged conflict",
  "owner-setup": "Saved firm setup",
  "owner-alert": "Changed notifications",
  "owner-review": "Requested reclassification",
  "owner-pack-request": "Requested credits",
  "calendar-hours": "Changed hours",
  "calendar-block": "Blocked time",
  "calendar-unblock": "Unblocked time",
  "calendar-settings": "Changed weekly hours or booking settings",
  "calendar-restore": "Restored availability",
  view: "Opened firm",
  manage: "Enabled editing",
  close: "Closed firm",
  attendance: "Recorded attendance",
  no_show: "Recorded no-show",
  move: "Rescheduled consultation",
  schedule: "Changed availability",
  setup: "Updated firm setup",
  alert: "Updated notifications",
  add: "Assigned a test client",
  "pack-request": "Requested credits",
  "review-approved": "Approved reclassification",
  "review-declined": "Declined reclassification",
  "pack-review": "Reviewed credit request",
  review: "Requested reclassification"
};
function Audit({ access, back }) {
  const [rows, set] = useState23([]), [more, page] = useState23(true), [busy, wait] = useState23(false), [failed, error] = useState23(false);
  async function load() {
    if (busy) return;
    wait(true);
    error(false);
    try {
      const next = await access.history(rows.at(-1)?.id);
      set([...rows, ...next.slice(0, 50)]);
      page(next.length > 50);
    } catch {
      error(true);
    } finally {
      wait(false);
    }
  }
  useEffect14(() => {
    void load();
  }, []);
  return <div className="flp-activity">
  <button onClick={back}><ArrowLeft size={16} /> All firms</button>
  <h1>Owner activity</h1><p>Actions taken with your owner login. Times are shown in Sydney time.</p>
  {rows.map((row) => <article key={row.id}><b>{row.name.replace(/^Prominent · /, "")}</b>
    <span>{actions[row.operation] || "Updated portal"}{row.quantity ? " · " + row.quantity + " credits" : ""}{row.status ? " · " + row.status : ""}</span>
    {row.reason && <details><summary>Review reason</summary><p>{row.reason}</p></details>}
    <time>{new Date(row.created_at).toLocaleString("en-AU", { timeZone: "Australia/Sydney", dateStyle: "medium", timeStyle: "short" })}</time>
  </article>)}
  {failed && <p role="alert">Couldn’t load activity. Try again.</p>}
  {!more && !rows.length && <p>No activity yet.</p>}
  {more && !rows.length && !failed ? <p role="status">Loading activity…</p> : more && <button disabled={busy} onClick={load}>{busy ? "Loading…" : failed ? "Retry" : "Load more"}</button>}
 </div>;
}
// The native dashboard owns search, filters and selection. Check the
// requested ID against the current grant again before opening its diary.
function DesktopFirm({access, enter, busy, issue}) {
  const [failed, setFailed] = useState23(false);
  useEffect14(() => {
    const requested = window.initialOwnerFirm;
    if (!requested) return;
    delete window.initialOwnerFirm;
    let live = true;
    void access.firms().then(rows => {
      if (!live) return;
      const row = rows.find(f => f.id === requested);
      if (!row) { setFailed(true); return; }
      return enter(row.id, row.id === PILOT_FIRM ? "firm" : "live", row.active);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  if (failed || issue) return <div className="desktop-retry">
    {failed && <p role="alert">This firm is no longer available.</p>}
    <button disabled={busy} onClick={()=>bridge("directory")}>All firms</button>
  </div>;
  return <p role="status">Opening firm…</p>;
}
function SelectedFirm({ selection, leave, change, bridge: bridge2, Setup: Setup2, ReminderSettings: ReminderSettings2 }) {
  const [client] = useState23(() => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }));
  const { name, firm: firm2, editing, active, expires, position } = selection;
  const [required, requireSetup] = useState23(selection.needsSetup);
  const [setup2, showSetup] = useState23(selection.needsSetup);
  const reminders = editing && firm2 === TEST_FIRM_ID;
  useEffect14(() => {
    if (reminders && !setup2 && selection.allowReminders) {
      void bridge2("attendancePermission", "request").catch(() => {
      });
    }
  }, [reminders, setup2, selection, bridge2]);
  useEffect14(() => {
    const expire = () => {
      if (Date.now() >= expires) leave();
    };
    const timer = window.setTimeout(expire, Math.max(0, expires - Date.now()) + 10);
    document.addEventListener("visibilitychange", expire);
    return () => {
      client.clear();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [client, expires]);
  function manage() {
    change(firm2, "live", !editing, position);
  }
  const bar = <aside className="flp-switch">
    <button onClick={leave}><ArrowLeft size={16} />Switch firm</button>
    <span>{active ? "View only" : "Inactive"}</span>
    <button onClick={manage}>Act as firm</button>
 </aside>;
  return <QueryClientProvider client={client}>
   <Toaster position="bottom-center" />
   {setup2 && editing ? <Setup2
    target={firm2}
    exit={required ? leave : void 0}
    exitLabel={required ? "Switch firm" : void 0}
    close={() => {
      requireSetup(false);
      showSetup(false);
    }}
  /> : <FirmPortalView
    firmId={firm2}
    firmName={name}
    accountId={"owner-" + firm2}
    isAdmin={false}
    startManaging={editing ? void 0 : manage}
    ownerBar={editing ? void 0 : bar}
    ownerPosition={position}
    leavePreview={editing ? void 0 : leave}
    switchFirm={editing ? leave : void 0}
    onSignOut={editing ? () => bridge2("signOut") : void 0}
    ownerTools={editing ? <><section aria-label="Firm settings">
       <h2>Firm settings</h2><p className="pp-muted">Acting as {name} · Changes save to this firm.</p>
       <button className="pp-link" onClick={() => showSetup(true)}><Building23 size={19} />Firm setup<ChevronRight10 size={18} /></button>
       <button className="pp-link" onClick={leave}><Building23 size={19} />Switch firm<ChevronRight10 size={18} /></button>
       <button className="pp-link" onClick={manage}><ArrowLeft size={19} />Return to view only</button>
     </section>{reminders && <ReminderSettings2 />}</> : void 0}
    settingsFooter={<div className="flp-support"><button onClick={() => bridge2("help")}>Get help</button><button onClick={() => bridge2("privacy")}>Privacy</button></div>}
  />}
 </QueryClientProvider>;
}
function useOwnerSelection(access, desk, workspace, staff, setMode, cache2, report, wait) {
  const [selection, set] = useState23(null);
  const active = useRef17(null);
  const pending2 = useRef17(false);
  function clear() {
    active.current = null;
    access.reset();
    useWorkspace(workspace, false);
    set(null);
    cache2.clear();
    setMode("choose");
    window.scrollTo(0, 0);
  }
  async function leave() {
    if (!staff || pending2.current) return;
    pending2.current = true;
    wait(true);
    report("");
    const task = active.current ? access.close() : desk.close();
    clear();
    try {
      await task;
    } catch {
      report("This session ended. Choose a firm again.");
    } finally {
      pending2.current = false;
      wait(false);
    }
  }
  async function enter(id, next, editing = false, position = {}) {
    if (pending2.current || !staff) return;
    const previous = active.current?.firm === id ? active.current.handle : void 0;
    pending2.current = true;
    wait(true);
    report("");
    clear();
    try {
      if (id === PILOT_FIRM && ["firm", "assign"].includes(next)) {
        await desk.open(id);
        setMode(next);
      } else if (next === "live" && id !== PILOT_FIRM) {
        const handle = editing && !previous ? (await access.open(id)).handle : previous;
        const value = await access.open(id, editing, handle);
        const initial = editing ? await value.workspace("snapshot", { firmId: id }) : null;
        const user = {
          ...value,
          position,
          needsSetup: editing && !initial?.setup?.completed,
          allowReminders: editing && initial.alerts?.pending !== false
        };
        active.current = user;
        useWorkspace(withHistoryLabels(value.workspace), false, id);
        set(user);
        setMode("live");
      } else throw Error("Choose a firm");
    } catch {
      clear();
      report("Couldn’t open this firm. Check your connection and try again.");
    } finally {
      pending2.current = false;
      wait(false);
    }
  }
  useEffect14(() => {
    const expired = () => {
      clear();
      report("This firm view has closed. If you opened another tab, use that tab or choose the firm again here.");
    };
    window.addEventListener("firm-ended", expired);
    return () => window.removeEventListener("firm-ended", expired);
  }, []);
  return { enter, leave, selection };
}

// mobile/ios/AppStore/Partner/entry.jsx
if (!crypto.randomUUID)
  Object.defineProperty(crypto, "randomUUID", { value: practiceId });
var bridge = (op, data = "") => window.webkit.messageHandlers.partner.postMessage({ op, data });
var cache = new QueryClient2({ defaultOptions: { queries: { retry: 1 } } });
var query = async (action2, item) => {
  if (action2 === "list") return api("pack-inbox");
  const data = await api("pack-review", {
    id: item.id,
    action: action2,
    confirmed: true
  });
  refresh();
  return data;
};
function Setup({ close, exit = close, exitLabel, target = PILOT_FIRM }) {
  const [dirty, change] = useState24(false);
  const [discard, warn] = useState24(false);
  return <section className="flp-setup">
      <Discard.Root open={discard} onOpenChange={warn}>
        <Discard.Portal>
          <Discard.Overlay className="pp-discard-shade" />
          <Discard.Content className="pp-discard">
            <Discard.Title>Leave setup?</Discard.Title>
            <Discard.Description>
              Unsaved changes will be lost. To save a draft, keep editing and
              tap Save draft.
            </Discard.Description>
            <Discard.Cancel>Keep editing</Discard.Cancel>
            <Discard.Action onClick={exit}>Discard changes</Discard.Action>
          </Discard.Content>
        </Discard.Portal>
      </Discard.Root>
      <PartnerSetup
    exitLabel={exitLabel}
    exitPartner={() => dirty ? warn(true) : exit()}
    firstDate={scheduleDate()}
    firmId={target}
    onDirty={change}
    onComplete={() => {
      refresh();
      close();
      toast5.success("Firm setup saved");
    }}
  />
    </section>;
}
var WorkspaceBoundary = class extends React9.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  // Every entry point (including the owner picker) has now committed its first screen.
  componentDidMount() {
    if (!this.state.failed) void bridge("ready");
  }
  componentDidCatch() {
    void bridge("failed");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
};
function RestartSetup({ onRestart }) {
  const [open, setOpen] = useState24(false), [saving, setSaving] = useState24(false), [failed, setFailed] = useState24(false);
  async function restart() {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await api("restart-setup", { firmId: PILOT_FIRM });
      setOpen(false);
      onRestart();
    } catch {
      setSaving(false);
      setFailed(true);
    }
  }
  return <Discard.Root open={open} onOpenChange={(v) => {
    if (!saving) {
      setOpen(v);
      setFailed(false);
    }
  }}>
    <Discard.Trigger className="pp-link"><Building24 size={19} />Restart Peter Test setup<ChevronRight11 size={18} /></Discard.Trigger>
    <Discard.Portal><Discard.Overlay className="pp-discard-shade" />
      <Discard.Content className="pp-discard">
        <Discard.Title>Restart Peter Test setup?</Discard.Title>
        <Discard.Description>Start again from the first question on both devices. Bookings, credits and the current calendar stay in place. Finish setup to return to Consults.</Discard.Description>
        {failed && <p role="alert">Couldn’t confirm the restart. Reopen Peter Test to check before trying again.</p>}
        <Discard.Cancel disabled={saving}>Cancel</Discard.Cancel>
        <button disabled={saving} onClick={restart}>{saving ? "Restarting…" : "Restart setup"}</button>
      </Discard.Content>
    </Discard.Portal>
  </Discard.Root>;
}
function ReminderSettings({ canPreview = false }) {
  const [samples2, show] = useState24("");
  const preview = async () => {
    if (samples2 === "waiting" || samples2 === "scheduled") return;
    show("waiting");
    try {
      if (await bridge("attendancePreview") !== "scheduled") throw Error();
      show("scheduled");
      window.setTimeout(() => show(""), 26e3);
    } catch {
      show("error");
    }
  };
  const [state, set] = useState24("");
  const check = async (ask = false) => {
    try {
      set(await bridge("attendancePermission", ask ? "request" : "status"));
    } catch {
      set("error");
    }
  };
  useEffect15(() => {
    const refresh2 = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    document.addEventListener("visibilitychange", refresh2);
    return () => document.removeEventListener("visibilitychange", refresh2);
  }, []);
  if (!state || state === "browser") return null;
  return <section aria-label="Attendance reminders">
    <h2>Attendance reminders</h2>
    <p className="pp-muted">When enabled, your iPhone uses the last synced calendar to remind you about unmarked attendance 1, 3 and 6 days after the appointment starts.</p>
    {state === "denied" ? <p role="status">Allow notifications in iPhone Settings → Notifications → Family Law Portal.</p> : state === "enabled" ? <p className="pp-muted">Notifications allowed on this iPhone.</p> : <button className="pp-link" onClick={() => void check(true)}>Allow notifications</button>}
    {canPreview && state === "enabled" && <>
      <button className="pp-link" disabled={samples2 === "waiting" || samples2 === "scheduled"} onClick={preview}>Preview all 3 reminders</button>
      <p className="pp-muted" role="status">{samples2 === "scheduled" ? "Scheduled for 5, 15 and 25 seconds from now. Stay in Peter Test." : samples2 === "error" ? "Couldn’t schedule the previews. Check your notification settings." : "See the day 1, 3 and 6 alerts on this iPhone. No attendance or charges change."}</p>
    </>}
  </section>;
}
function App({ owner = false, workspace, synced, connected = false, leave, manageTools }) {
  const [mode, change] = useState24("home");
  const [required, requireSetup] = useState24(connected);
  const permissionChecked = React9.useRef(false);
  const [name, setName] = useState24("");
  const [error, fail3] = useState24(false);
  const [attempt, retry] = useState24(0);
  const [count, setCount] = useState24(0);
  const preview = mode === "preview";
  const setup2 = mode === "setup";
  const enter = (next) => {
    cache.clear();
    setName("");
    fail3(false);
    useWorkspace(
      (op, data) => workspace(op, data, next === "preview"),
      next === "preview"
    );
    window.scrollTo(0, 0);
    change(next);
    retry((v) => v + 1);
  };
  useEffect15(() => {
    if (setup2) return;
    let active = true;
    async function start3() {
      try {
        const s = await api(preview ? "open-preview" : "snapshot", {
          firmId: PILOT_FIRM
        });
        if (s.schedule.firm_id !== PILOT_FIRM) throw Error();
        if (active && connected) {
          requireSetup(!s.setupComplete);
          if (!s.setupComplete) {
            change("setup");
            return;
          }
        }
        if (active) {
          setName(s.schedule.firm_name.replace(/^Prominent · /, ""));
          if (connected && s.alerts?.pending !== false && !permissionChecked.current) {
            permissionChecked.current = true;
            void bridge("attendancePermission", "request").catch(() => {
            });
          }
        }
      } catch {
        if (active) fail3(true);
      }
    }
    const update2 = async () => {
      try {
        const rows = await query("list");
        if (active) setCount(rows.filter((i) => !i.decision).length);
      } catch {
        if (active) setCount(0);
      }
    };
    void start3();
    let refreshOwner;
    if (owner && !preview) {
      void update2();
      if (synced)
        refreshOwner = window.setInterval(() => {
          if (document.visibilityState === "visible") void update2();
        }, 3e4);
      window.addEventListener("pack-requests-changed", update2);
    }
    return () => {
      active = false;
      window.clearInterval(refreshOwner);
      window.removeEventListener("pack-requests-changed", update2);
    };
  }, [attempt, setup2, preview, owner, synced]);
  const signOut = () => leave?.();
  const home = () => enter("home");
  const settings = <>
      {connected ? <><section aria-label="Firm settings">
        <h2>Firm settings</h2>
        <p className="pp-muted">{leave ? "Owner account · Peter Test" : "Firm member · Peter Test only. Sign out below to use a different account."}</p>
        <button className="pp-link" onClick={() => enter("setup")}><Building24 size={19} />Firm setup<ChevronRight11 size={18} /></button>
        {leave && <RestartSetup onRestart={() => {
    requireSetup(true);
    enter("setup");
  }} />}
        {leave && <button className="pp-link" onClick={leave}><Building24 size={19} />Switch firm<ChevronRight11 size={18} /></button>}
        {manageTools}
        <p className="pp-muted">Peter Test uses fictional clients and credits. Reclassification requests notify the owner. Client messages and payments are off.</p>
      </section><ReminderSettings canPreview={false} /></> : <section aria-label="Test workspace">
        <h2>Peter Test</h2>
        <p className="pp-muted">
          {synced ? "Changes sync with your private test portal." : "Fictional consultations and credits stay on this device."}{" "}
          No messages or payments.
        </p>
        <button className="pp-link" onClick={() => enter("setup")}>
          <Building24 size={19} />
          Firm setup
          <ChevronRight11 size={18} />
        </button>
        {false}
      </section>}
      {owner && <section aria-label="Owner access">
          {false}
          <h2>Peter Test tools</h2>
          <PackInbox query={query} test />
          <ReviewInbox load={() => api("review-inbox")} />
          <button className="pp-link pp-owner" onClick={() => enter("preview")}>
            <Eye size={19} />
            View as firm
            <ChevronRight11 size={18} />
          </button>
          <p className="pp-muted">
            Preview the fictional Peter Test workspace.
          </p>
        </section>}
    </>;
  return <QueryClientProvider2 client={cache}>
      <Toaster2
    position="bottom-center"
    mobileOffset={{ bottom: "calc(76px + env(safe-area-inset-bottom, 0px))", left: 16, right: 16 }}
    offset={{ bottom: 80 }}
    duration={2400}
    visibleToasts={1}
  />
      {setup2 ? <Setup
    close={home}
    exit={required ? leave || signOut : home}
    exitLabel={required ? leave ? "Switch firm" : "Sign out" : void 0}
  /> : name ? <FirmPortalView
    key={mode}
    firmName={name}
    firmId={PILOT_FIRM}
    accountId={connected ? "firm-member" : owner ? "trial-owner" : "practice-user"}
    pendingRequests={preview ? 0 : count}
    leavePreview={preview ? home : void 0}
    switchFirm={connected ? leave : void 0}
    ownerTools={preview ? void 0 : settings}
    settingsFooter={preview ? void 0 : <div className="flp-support">
              <button onClick={() => bridge("help")}>Get help</button>
              <button onClick={() => bridge("privacy")}>Privacy</button>
            </div>}
    mobileHeader={connected || preview ? void 0 : (selected, onBooked, remaining) => <Add
      selected={selected}
      onBooked={onBooked}
      remaining={remaining}
    />}
    cancelTrial={connected || preview ? void 0 : async (appointmentId, expected) => {
      await api("cancel", { appointmentId, expected });
      refresh();
    }}
    onSignOut={signOut}
  /> : <div className="flp-load" role="status">
          {error ? <>
              <p>
                Couldn’t open this calendar. Your saved details haven’t been
                reset.
              </p>
              <button onClick={home}>Retry</button>
              <button onClick={signOut}>All firms</button>
            </> : "Loading consultations…"}
        </div>}
    </QueryClientProvider2>;
}
function FirmEntry({ directory, desk, workspace, access, resume }) {
  const staff = directory.role === "owner";
  const [mode, setMode] = useState24(staff ? resume ? "returning" : "choose" : "firm");
  const [busy, wait] = useState24(false);
  const [issue, report] = useState24("");
  const [title2, setTitle] = useState24("");
  const [search, find] = useState24("");
  const { enter, leave: choose, selection } = useOwnerSelection(access, desk, workspace, staff, setMode, cache, report, wait);
  const remember = (value) => false;
  const leave = async () => {
    await choose();
    await bridge("directory");
  };
  useEffect15(() => {
    window.leaveFirmWorkspace = leave;
    return () => { delete window.leaveFirmWorkspace; };
  });
  useEffect15(() => {
    if (!staff || true) return;
    if (mode === "firm") remember("yes");
    if (mode === "live") remember("no");
  }, [staff, mode]);
  useEffect15(() => {
    if (resume && staff) void enter(PILOT_FIRM, "firm");
  }, []);
  if (mode === "returning" || busy && resume && mode === "choose") return <div className="flp-load" role="status">Opening firm…</div>;
  if (staff && mode === "live" && selection) return <SelectedFirm ReminderSettings={ReminderSettings} Setup={Setup} key={selection.handle} selection={selection} leave={leave} change={enter} bridge={bridge} />;
  if (!staff || mode === "firm") return <App
    workspace={workspace}
    synced
    connected
    leave={staff ? leave : void 0}
    manageTools={staff && <>
      <button className="pp-link" onClick={() => setMode("assign")}>Assign clients &amp; review requests<ChevronRight11 size={18} /></button>
      <button className="pp-link" onClick={() => setMode("audit")}>Owner activity<ChevronRight11 size={18} /></button>
    </>}
  />;
  return <QueryClientProvider2 client={cache}>
  <Toaster2 position="bottom-center" />
  <main className="flp-directory">

   {mode === "choose" ? <>
    <DesktopFirm access={access} enter={enter} busy={busy} issue={issue} />
   </> : mode === "audit" ? <Audit access={access} back={leave} /> : <>
    <h1>Peter Test</h1>
    <p>Add a fictional booking to Peter Test. Only your test phone gets booking alerts. No client messages or payments.</p>
    <section className="partner-phone">
      <Add suggest selected={scheduleDate()} onBooked={(date) => setTitle("Test appointment saved for " + (/* @__PURE__ */ new Date(date + "T12:00:00")).toLocaleDateString("en-AU", { day: "numeric", month: "long" }))} />
      {title2 && <p role="status">{title2}</p>}
      <PackInbox query={query} test />
      <ReviewInbox load={() => api("review-inbox")} decide={async (row, decision) => {
    await api("review-decision", { appointmentId: row.appointment_id, submitted: row.created_at, decision });
    refresh();
  }} />
      <button className="flp-enter" onClick={() => {
    cache.clear();
    window.scrollTo(0, 0);
    setMode("firm");
  }}>Act as firm <ChevronRight11 size={20} /></button>
    </section>
    <button onClick={leave}>Back to firms</button>
   </>}
   {issue && <p role="alert">{issue}</p>}
  </main>
 </QueryClientProvider2>;
}
async function start2(transport, checkedDirectory) {
  if (transport) bridge = transport;
  const role = await bridge("role");
  if (role === "desk") {
    const desk = firmDesk(bridge, () => window.dispatchEvent(new Event("firm-ended")));
    const directory = await desk.directory(checkedDirectory);
    const resume = false;
    const access = ownerPortals(bridge, () => window.dispatchEvent(new Event("firm-ended")));
    const workspace = withHistoryLabels(desk.workspace);
    useWorkspace(workspace, false);
    createRoot(document.getElementById("root")).render(
      <WorkspaceBoundary><FirmEntry resume={resume} access={access} directory={directory} desk={desk} workspace={workspace} /></WorkspaceBoundary>
    );
    return;
  }
  throw Error("Owner access required.");
}

const MemberAction = React9.createContext(false);
// Never create or acquire an owner grant for a member. This transport has no
// owner-list, switch, test clients, notice previews or approval operations.
let memberGeneration = 0;
function createMemberDesk(transport, directory) {
  const invalid = () => { throw Error("Please sign in to your firm again."); };
  const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const row = directory?.firms?.[0];
  if (directory?.channel !== "portal" || directory?.role !== "member" ||
      !Array.isArray(directory.firms) || directory.firms.length !== 1 ||
      !id.test(directory.principal) || !id.test(row?.id) || row.id === PILOT_FIRM || typeof row.name !== "string" ||
      !row.name.trim()) invalid();
  const firm = row.id;
  const generation = ++memberGeneration;
  disconnectPilotInbox();
  async function request(op, fields = {}) {
    const raw = await transport("desk", JSON.stringify({...fields, firm, op: "member-"+op}));
    const result = JSON.parse(raw);
    if (!result || result.ended || generation !== memberGeneration ||
        (result.inboxOwner != null && result.inboxOwner !== directory.principal)) invalid();
    if (op === "notice-open") {
      if (result.firm !== firm || result.inboxOwner !== directory.principal || result.opened !== true) invalid();
      return result;
    }
    if (result.changed) {
      if (op === "setup") throw Error("Setup save conflict");
      throw Error("This booking or calendar changed. Reopen it before saving.");
    }
    if (op === "history") {
      if (result.firm !== firm || !Array.isArray(result.entries)) invalid();
      return result;
    }
    const s = result.schedule;
    if (s?.firm_id !== firm || !s.version || !result.setup ||
        ![s.appointments,s.blocks,result.credits,result.offices].every(list =>
          Array.isArray(list) && list.every(item => item?.firm_id === firm))) invalid();
    if (result.setup.completed === true && result.inboxOwner === directory.principal) {
      updatePilotInbox(firm, result.openedNotices, async fingerprint => {
        if (generation !== memberGeneration) invalid();
        await request("notice-open", {fingerprint});
      });
    } else disconnectPilotInbox();
    return result;
  }
  async function run(op, d={}) {
    if (!d || d.firmId != null && d.firmId !== firm) invalid();
    if (op === "snapshot") return request("read");
    if (op === "history") return request("history", {before:d.before, date:d.date});
    if (op === "schedule") {
      if (!d.version || !d.command || d.command.apply_to_existing) invalid();
      const {apply_to_existing,...command}=d.command;
      return (await request("calendar",{version:d.version,command})).schedule;
    }
    if (!["setup","alert","slots","move","noshow","review","show","conflict","pack-request"].includes(op)) invalid();
    const current = await request("read");
    const s = current.schedule;
    const version = s.version;
    if (op === "setup") {
      const state = {...current,history:[]};
      const result = setup(state,d);
      if (!result.changed) return result.data;
      const calendar = state.setup.completed ? {
        command:setupCommand(s,state.schedule,state.setup.draft.profile),
        offices:officesForSetup(state.setup.draft,firm,current.offices),
        alerts:state.alerts,threshold:state.threshold,
      } : {};
      const saved=await request("setup",{version,setup:state.setup,...calendar});
      return {...saved.setup,calendar:saved.schedule.version};
    }
    if (current.setup?.completed !== true) throw Error("Finish firm setup first.");
    if (op === "pack-request") {
      if (d.firmId !== firm || !validPackSize(d.quantity) || !id.test(d.requestId)) invalid();
      const saved=await request(op,{version,quantity:d.quantity,requestId:d.requestId});
      if (saved.packExists) throw Error("PACK_PENDING");
      if (!id.test(saved.receipt?.id) || saved.receipt?.quantity!==d.quantity ||
          saved.receipt.status!=="pending") throw Error("Could not confirm the request.");
      return saved.receipt;
    }
    if (op === "alert") {
      await request("alert",{version,key:d.key,value:d.value});
      return {ok:true};
    }
    const visit = op === "slots" ? d.ignoreAppointmentId : d.appointmentId;
    const a = s.appointments.find(item => item.id === visit);
    if (!id.test(visit) || a?.status !== "booked" || (op !== "review" && a.outcome))
      throw Error("This booking changed. Open it again.");
    if (op === "review") {
      const saved=await request("review",{version,visit,reason:d.reason,acknowledged:d.acknowledged});
      return saved.receipt ?? null;
    }
    if (op !== "slots" && appointmentStamp(a) !== d.expected)
      throw Error("This booking changed. Open it again.");
    if (op === "conflict") {
      const reason = String(d.reason ?? "").trim();
      if (bookingHasStarted(a) || a.conflict_status !== "pending" || reason.length<5 || reason.length>2000)
        throw Error("Choose an upcoming booking and describe the conflict in 5 to 2,000 characters.");
      await request(op,{version,visit,reason});
      return {ok:true};
    }
    if (op === "noshow" || op === "show") {
      if (!outcomeDue(a)) throw Error("Record attendance after the consultation ends.");
      await request(op,{version,visit,summary:d.summary,signed:op==="show" && d.signed===true});
      return {ok:true};
    }
    const times = validDate(d.date) && d.date<=addDays(scheduleDate(),365) && (!bookingHasStarted(a)||outcomeDue(a))
      ? futureScheduleSlots({...s,appointments:s.appointments.filter(r=>r.id!==visit)},d.date,new Date(),a.consultation_duration_minutes)
      : [];
    if (op === "slots") return times;
    if (!times.some(t=>t.available && t.time===d.time)) throw Error("That time is no longer available.");
    await request("move",{version,visit,date:d.date,time:d.time,locationId:d.locationId});
    return {ok:true};
  }
  let pending=Promise.resolve();
  const workspace=(op,d)=>{
    const job=pending.then(()=>run(op,d));
    pending=job.catch(()=>{});
    return job;
  };
  return {firm,principal:directory.principal,name:row.name,workspace};
}

// An invited user opens their own firm directly. No owner controls and no
// practice fixtures. Populate the screen only after a checked initial read.
function MemberFirm({desk, setupRequired, cache, transport, Setup, presented}) {
  const [required, setRequired] = useState24(setupRequired);
  useEffect15(() => { presented(); return () => cache.clear(); }, [cache,presented]);
  const signOut=()=>transport("signOut");
  return <QueryClientProvider2 client={cache}>
    <Toaster2 position="bottom-center"/>
    {required ? <Setup target={desk.firm} exit={signOut} exitLabel="Sign out" close={()=>setRequired(false)}/> :
      <MemberAction.Provider value={true}><FirmPortalView firmId={desk.firm} firmName={desk.name}
        accountId={"member-"+desk.principal+"-"+desk.firm} isAdmin={false} onSignOut={signOut}
        settingsFooter={<div className="flp-support">
          <button onClick={()=>transport("help")}>Get help</button>
          <button onClick={()=>transport("privacy")}>Privacy</button>
        </div>}/></MemberAction.Provider>}
  </QueryClientProvider2>;
}

const memberPresented=()=>{void bridge("ready")};
window.openMemberWorkspace=async(transport,directory)=>{
  if(opened||window===window.parent||directory?.role!=="member"||directory?.channel!=="portal")throw Error("Check access");
  opened=true;
  bridge=transport;
  window.desktopSection="Consults";
  window.desktopProfile=false;
  window.isInvitedMember=true;
  const member=createMemberDesk(transport,directory);
  const initial=await member.workspace("snapshot",{firmId:member.firm});
  useWorkspace(withHistoryLabels(member.workspace),false,member.firm);
  createRoot(document.getElementById("root")).render(
    <WorkspaceBoundary><MemberFirm desk={member} setupRequired={initial.setup.completed!==true}
      cache={cache} transport={bridge} Setup={Setup} presented={memberPresented}/></WorkspaceBoundary>);
};

// mobile/ios/AppStore/Partner/embedded.jsx
var opened = false;
window.openFirmWorkspace = async (transport, directory, initialFirm, section, showProfile) => {
  window.prepareFirmDraft = section === "Prepare";
  window.desktopSection = window.prepareFirmDraft ? "Settings" : section;
  window.desktopProfile = !!showProfile;
  if (opened || directory?.role !== "owner" || window === window.parent) throw Error("Choose a firm again.");
  opened = true;
  if (initialFirm) window.initialOwnerFirm = initialFirm;
  await start2(transport, directory);
};

// Manage → Access uses the same isolated adapter and defaults as the calendar.
// Only the profile preference crosses back to the dashboard. No saved answers,
// appointments or workspace handle are retained by the invitation form.
window.prepareFirmInvitation = async (transport, directory, target, preference) => {
  if (opened || directory?.role !== "owner" || window === window.parent) return fail2();
  opened = true;
  const desk = firmDesk(transport, fail2);
  await desk.directory(directory);
  const access = ownerPortals(transport, fail2);
  const row = (await access.firms()).find(f => f.id === target);
  if (!row) return fail2();
  const pilot = target === PILOT_FIRM;
  const topics = firmTopics.map((_, i) => ({ id:firstTopic+i, name:stages_default[firstTopic+i] }));
  try {
    let workspace;
    if (pilot) {
      await desk.open(target);
      workspace = desk.workspace;
    } else {
      const view = await access.open(target);
      const grant = await access.open(target, true, view.handle);
      workspace = grant.workspace;
    }
    const read = () => workspace("setup", {firmId:target, operation:"read"});
    const describe = data => {
      const supplied = data?.draft?.suppliedTopics ?? [];
      if (!Number.isSafeInteger(data?.revision) || data.revision < 0 || !data.calendar ||
          !Array.isArray(supplied) || !supplied.every(id => topics.some(t => t.id === id))) return fail2();
      return {firm:target, revision:data.revision, completed:!!data.completed, topics,
        supplied:topics.filter(t => supplied.includes(t.id)).map(t => t.id)};
    };
    const latest = await read();
    const choice = describe(latest);
    if (!preference) return choice;
    if (preference.firm !== target || preference.revision !== choice.revision ||
        preference.completed !== choice.completed || !Array.isArray(preference.supplied)) return fail2();
    const matches = next => JSON.stringify(next.supplied) === JSON.stringify(preference.supplied);
    if (matches(choice)) return choice;
    if (choice.completed) return fail2();
    const saved = describe(await workspace("setup", {
      firmId:target, operation:"invite", revision:choice.revision,
      calendar:latest.calendar, supplied:preference.supplied
    }));
    if (saved.completed || saved.revision !== choice.revision + 1 || !matches(saved)) return fail2();
    return saved;
  } finally {
    if (pilot) await desk.close();
    else await access.close();
  }
};
