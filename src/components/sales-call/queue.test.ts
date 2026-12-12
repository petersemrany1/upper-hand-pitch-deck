import { describe, expect, test } from "bun:test";
import {
  buildHistory,
  buildQueue,
  callbackWindow,
  dueCallbackIds,
  hasUnansweredTextReply,
  isDueToday,
  isExcluded,
  isMissedCallback,
  isYoungLead,
  type CallHistory,
  type QueueLead,
} from "./queue";
import { normaliseStatus, requiresManualDial } from "./status";

// All times local. Tests pin "now" so the AM/PM logic is deterministic.
const at = (day: string, hm: string) => new Date(`${day}T${hm}:00`);
const iso = (day: string, hm: string) => at(day, hm).toISOString();
const TODAY = "2026-09-07";
const MORNING = at(TODAY, "09:30");
const AFTERNOON = at(TODAY, "14:00");

const lead = (o: Partial<QueueLead> & { id: string }): QueueLead => ({
  status: null,
  created_at: iso("2026-09-06", "10:00"),
  callback_scheduled_at: null,
  ...o,
});
const hist = (o: Partial<CallHistory> = {}): CallHistory => ({
  attempts: 0, firstCallAt: null, lastAttemptAt: null, todayAttempts: 0, todayFirstAttemptAt: null, todayLastAttemptAt: null, ...o,
});

describe("normaliseStatus", () => {
  test("maps raw values", () => {
    expect(normaliseStatus("Callback Scheduled")).toBe("callback_scheduled");
    expect(normaliseStatus("booked_deposit_paid")).toBe("booked_deposit_paid");
    expect(normaliseStatus("Booked — No Deposit")).toBe("booked_no_deposit");
    expect(normaliseStatus("contacted")).toBe("no_answer");
    expect(normaliseStatus("")).toBe("new");
    expect(normaliseStatus(null)).toBe("new");
  });
});

describe("exclusions", () => {
  test("booked (either kind), not interested, no sale, dropped, cancelled, no-show never queue", () => {
    for (const s of ["booked_no_deposit", "booked_deposit_paid", "not_interested", "had_convo_no_sale", "dropped", "cancelled", "no_show"]) {
      expect(isExcluded(lead({ id: s, status: s }))).toBe(true);
    }
    expect(isExcluded(lead({ id: "n", status: "new" }))).toBe(false);
    expect(isExcluded(lead({ id: "c", status: "had_convo_chase_up" }))).toBe(false);
  });
  test("an upcoming diary booking locks the lead out whatever the status says", () => {
    expect(isExcluded(lead({ id: "b", status: "new", booking_date: "2026-09-10" }), MORNING)).toBe(true);
    expect(isExcluded(lead({ id: "b2", status: "no_answer", booking_date: TODAY }), MORNING)).toBe(true);
    expect(isExcluded(lead({ id: "past", status: "new", booking_date: "2026-08-01" }), MORNING)).toBe(false);
  });
  test("an old record replaced by a newer enquiry never queues; the newer one does", () => {
    expect(isExcluded(lead({ id: "old", status: "no_answer", superseded_by_lead_id: "new" }))).toBe(true);
    expect(isExcluded(lead({ id: "new", status: "new", lead_class: "returning" }))).toBe(false);
  });
  test("post-consult leads never queue; a re-enquiry that never booked does", () => {
    expect(isExcluded(lead({ id: "p", status: "no_answer", lead_class: "post_consult" }))).toBe(true);
    expect(isExcluded(lead({ id: "r", status: "new", lead_class: "returning" }))).toBe(false);
    expect(isExcluded(lead({ id: "b", status: "new", lead_class: "booked_active" }))).toBe(true);
    expect(isExcluded(lead({ id: "f", status: "new", lead_class: "new" }))).toBe(false);
  });
});

describe("already-booked repeat enquiries", () => {
  test("a stale new status is displayed as already booked without inventing a paid sale", () => {
    for (const status of ["new", "no_answer", "dropped", "callback_scheduled", null]) {
      expect(normaliseStatus(status, { status, lead_class: "booked_active" })).toBe("already_booked");
    }
    expect(normaliseStatus("new", { status: "new", lead_class: "returning" })).toBe("new");
    expect(normaliseStatus("booked_deposit_paid")).toBe("booked_deposit_paid");
  });
  test("duplicates cannot enter either the general queue or a due callback queue", () => {
    const duplicate = lead({ id: "duplicate", status: "new", lead_class: "booked_active" });
    const fresh = lead({ id: "fresh", status: "new" });
    expect(buildQueue({ leads: [duplicate, fresh], history: {}, now: MORNING }).order).toEqual(["fresh"]);
    expect(dueCallbackIds([{ ...duplicate, callback_scheduled_at: iso(TODAY, "09:00") }], {}, MORNING)).toEqual([]);
  });
});

describe("once a day, up to five rounds for young leads", () => {
  test("never called today → due", () => {
    expect(isDueToday(hist(), MORNING)).toBe(true);
  });
  test("new lead called at 9 → due again from 11, not before", () => {
    const h = hist({ attempts: 1, firstCallAt: iso(TODAY, "09:00"), todayAttempts: 1, todayFirstAttemptAt: iso(TODAY, "09:00") });
    expect(isDueToday(h, at(TODAY, "10:59"))).toBe(false);
    expect(isDueToday(h, at(TODAY, "11:00"))).toBe(true);
    expect(isDueToday(h, AFTERNOON)).toBe(true);
  });
  test("a double dial is one round", () => {
    const h = hist({ attempts: 2, firstCallAt: iso(TODAY, "09:00"), todayAttempts: 2, todayRounds: 1,
      todayFirstAttemptAt: iso(TODAY, "09:00"), todayLastAttemptAt: iso(TODAY, "09:01") });
    expect(isDueToday(h, AFTERNOON)).toBe(true);
  });
  test("four rounds done → a fifth after the gap; five rounds → finished for the day", () => {
    const four = hist({ attempts: 8, firstCallAt: iso(TODAY, "09:00"), todayAttempts: 8, todayRounds: 4,
      todayFirstAttemptAt: iso(TODAY, "09:00"), todayLastAttemptAt: iso(TODAY, "15:01") });
    expect(isDueToday(four, at(TODAY, "16:30"))).toBe(false);
    expect(isDueToday(four, at(TODAY, "17:01"))).toBe(true);
    const five = { ...four, attempts: 10, todayAttempts: 10, todayRounds: 5, todayLastAttemptAt: iso(TODAY, "17:05") };
    expect(isDueToday(five, at(TODAY, "19:30"))).toBe(false);
  });
  test("without a round count, dials are paired into rounds", () => {
    const h = hist({ attempts: 9, firstCallAt: iso(TODAY, "09:00"), todayAttempts: 9,
      todayFirstAttemptAt: iso(TODAY, "09:00"), todayLastAttemptAt: iso(TODAY, "13:00") });
    expect(isDueToday(h, at(TODAY, "16:00"))).toBe(false);
  });
  test("old lead (first called 3 weeks ago) only once a day", () => {
    const h = hist({ attempts: 9, firstCallAt: iso("2026-08-15", "09:00"), todayAttempts: 1, todayFirstAttemptAt: iso(TODAY, "09:00") });
    expect(isYoungLead(h, AFTERNOON)).toBe(false);
    expect(isDueToday(h, AFTERNOON)).toBe(false);
  });
  test("day 3 is still a new lead, day 4 is a no-answer", () => {
    expect(isYoungLead(hist({ firstCallAt: iso("2026-09-05", "09:00") }), MORNING)).toBe(true);
    expect(isYoungLead(hist({ firstCallAt: iso("2026-09-04", "09:00") }), MORNING)).toBe(false);
  });
});

describe("callbacks", () => {
  test("live from its time until the end of that day, then expired", () => {
    const l = lead({ id: "cb", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "14:00") });
    expect(callbackWindow(l, at(TODAY, "13:59"))).toBe("future");
    expect(callbackWindow(l, at(TODAY, "14:00"))).toBe("live");
    expect(callbackWindow(l, at(TODAY, "15:01"))).toBe("live");
    expect(callbackWindow(l, at(TODAY, "19:30"))).toBe("live");
    expect(callbackWindow(l, at("2026-09-08", "08:00"))).toBe("expired");
  });
  test("a late-night callback still gets its hour", () => {
    const l = lead({ id: "cb", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "23:30") });
    expect(callbackWindow(l, at("2026-09-08", "00:15"))).toBe("live");
    expect(callbackWindow(l, at("2026-09-08", "00:31"))).toBe("expired");
  });
  test("dueCallbackIds: live ones, earliest first, skipping ones already dialled since their time", () => {
    const leads = [
      lead({ id: "b", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "14:15") }),
      lead({ id: "a", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "14:00") }),
      lead({ id: "done", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "14:00") }),
      lead({ id: "later", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "16:00") }),
      lead({ id: "booked", status: "booked_no_deposit", callback_scheduled_at: iso(TODAY, "14:00") }),
    ];
    const history = { done: hist({ attempts: 1, lastAttemptAt: iso(TODAY, "14:05") }) };
    expect(dueCallbackIds(leads, history, at(TODAY, "14:30"))).toEqual(["a", "b"]);
  });
  test("future and live callbacks stay out of the general queue; a missed one is owed a call", () => {
    const leads = [
      lead({ id: "future", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "16:00") }),
      lead({ id: "live", status: "callback_scheduled", callback_scheduled_at: iso(TODAY, "09:00") }),
      lead({ id: "expired", status: "callback_scheduled", callback_scheduled_at: iso("2026-09-06", "15:00") }),
    ];
    const q = buildQueue({ leads, history: {}, now: AFTERNOON });
    expect(q.order).toEqual(["expired"]);
    expect(q.group.expired).toBe("callback");
  });
});

describe("buildQueue order", () => {
  test("new → new leads' next rounds → newest no answers → rest, regardless of lifetime attempts", () => {
    const leads = [
      lead({ id: "new-old", status: "new", created_at: iso("2026-09-01", "09:00") }),
      lead({ id: "new-fresh", status: "new", created_at: iso(TODAY, "08:00") }),
      lead({ id: "na-3", status: "no_answer", created_at: iso(TODAY, "07:00") }),
      lead({ id: "na-1", status: "no_answer", created_at: iso("2026-06-20", "07:00") }),
      lead({ id: "chase", status: "had_convo_chase_up" }),
      lead({ id: "bnd", status: "booked_no_deposit" }),
      lead({ id: "uncategorised-called", status: "new" }), // called but never given an outcome
    ];
    const history = {
      "na-3": hist({ attempts: 3, firstCallAt: iso("2026-09-01", "09:00"), lastAttemptAt: iso("2026-09-05", "09:00") }),
      "na-1": hist({ attempts: 1, firstCallAt: iso("2026-09-05", "09:00"), lastAttemptAt: iso("2026-09-05", "09:00") }),
      "uncategorised-called": hist({ attempts: 2, firstCallAt: iso("2026-09-03", "09:00"), lastAttemptAt: iso("2026-09-04", "09:00") }),
    };
    const q = buildQueue({ leads, history, now: MORNING });
    // na-1 was first called 2 days ago (still a new lead); na-3 and
    // uncategorised-called are past day 3, so they are no-answers, newest first.
    expect(q.order).toEqual(["new-fresh", "new-old", "na-1", "chase", "na-3", "uncategorised-called"]);
    expect(q.group["uncategorised-called"]).toBe("no_answer");
  });

  test("a new lead's 2-hourly round beats a 5-day-old no-answer's first call today", () => {
    const leads = [
      lead({ id: "five-days", status: "no_answer", created_at: iso("2026-09-02", "08:00") }),
      lead({ id: "today", status: "no_answer", created_at: iso(TODAY, "07:00") }),
    ];
    const history = {
      "five-days": hist({ attempts: 12, firstCallAt: iso("2026-09-02", "09:00"), lastAttemptAt: iso("2026-09-06", "15:00") }),
      today: hist({ attempts: 2, firstCallAt: iso(TODAY, "08:00"), lastAttemptAt: iso(TODAY, "08:01"), todayAttempts: 2, todayRounds: 1,
        todayFirstAttemptAt: iso(TODAY, "08:00"), todayLastAttemptAt: iso(TODAY, "08:01") }),
    };
    expect(buildQueue({ leads, history, now: at(TODAY, "09:30") }).order).toEqual(["five-days"]);
    expect(buildQueue({ leads, history, now: at(TODAY, "10:05") }).order).toEqual(["today", "five-days"]);
  });

  test("recency beats time-of-day rotation and city priority", () => {
    const leads = [
      lead({ id: "tried-pm", status: "no_answer", created_at: iso("2026-09-05", "08:00") }),
      lead({ id: "tried-am", status: "no_answer", created_at: iso("2026-06-01", "08:00") }),
    ];
    const history = {
      "tried-pm": hist({ attempts: 2, firstCallAt: iso("2026-09-03", "15:00"), lastAttemptAt: iso("2026-09-05", "15:00") }),
      "tried-am": hist({ attempts: 2, firstCallAt: iso("2026-09-03", "09:00"), lastAttemptAt: iso("2026-09-05", "09:00") }),
    };
    expect(buildQueue({ leads, history, now: AFTERNOON, isPriority: l => l.id === "tried-am" }).order).toEqual(["tried-pm", "tried-am"]);
    expect(buildQueue({ leads, history, now: MORNING }).order).toEqual(["tried-pm", "tried-am"]);
  });

  test("leads already served today are left out until the gap passes; old leads once a day", () => {
    const leads = [lead({ id: "young", status: "no_answer" }), lead({ id: "old", status: "no_answer" })];
    const history = {
      young: hist({ attempts: 1, firstCallAt: iso(TODAY, "09:00"), lastAttemptAt: iso(TODAY, "09:00"), todayAttempts: 1, todayFirstAttemptAt: iso(TODAY, "09:00"), todayLastAttemptAt: iso(TODAY, "09:00") }),
      old: hist({ attempts: 6, firstCallAt: iso("2026-08-01", "09:00"), lastAttemptAt: iso(TODAY, "09:10"), todayAttempts: 1, todayFirstAttemptAt: iso(TODAY, "09:10"), todayLastAttemptAt: iso(TODAY, "09:10") }),
    };
    expect(buildQueue({ leads, history, now: at(TODAY, "10:00") }).order).toEqual([]);
    expect(buildQueue({ leads, history, now: AFTERNOON }).order).toEqual(["young"]);
  });

  test("paused cities are skipped and priority only breaks recency ties within a group", () => {
    const leads = [
      lead({ id: "new-syd", status: "new" }),
      lead({ id: "na-byron", status: "no_answer" }),
      lead({ id: "new-byron", status: "new" }),
      lead({ id: "new-perth", status: "new" }),
    ];
    const history = { "na-byron": hist({ attempts: 1, firstCallAt: iso("2026-09-05", "09:00"), lastAttemptAt: iso("2026-09-05", "09:00") }) };
    const q = buildQueue({
      leads, history, now: MORNING,
      isPaused: (l) => l.id.endsWith("perth"),
      isPriority: (l) => l.id.endsWith("byron"),
    });
    expect(q.order).toEqual(["new-byron", "new-syd", "na-byron"]);
  });

  test("a fresh lead's next round beats old leads; fresh first rounds still go first", () => {
    const leads = [
      lead({ id: "repeat", status: "no_answer", created_at: iso("2026-09-06", "08:00") }),
      lead({ id: "may", status: "no_answer", created_at: iso("2026-05-01", "08:00") }),
      lead({ id: "may-chase", status: "had_convo_chase_up", created_at: iso("2026-05-02", "08:00") }),
      lead({ id: "recent", status: "no_answer", created_at: iso("2026-09-05", "08:00") }),
      lead({ id: "fresh", status: "new" }),
    ];
    const history = {
      repeat: hist({ attempts: 2, firstCallAt: iso(TODAY, "09:00"), todayAttempts: 2, todayRounds: 1,
        todayFirstAttemptAt: iso(TODAY, "09:00"), todayLastAttemptAt: iso(TODAY, "09:01") }),
      recent: hist({ attempts: 2, firstCallAt: iso("2026-09-05", "09:00"), lastAttemptAt: iso("2026-09-05", "09:01") }),
      may: hist({ attempts: 8, firstCallAt: iso("2026-05-01", "09:00"), lastAttemptAt: iso("2026-09-01", "09:00") }),
      "may-chase": hist({ attempts: 3, firstCallAt: iso("2026-05-02", "09:00"), lastAttemptAt: iso("2026-08-01", "09:00") }),
    };
    expect(buildQueue({ leads, history, now: AFTERNOON }).order)
      .toEqual(["fresh", "recent", "repeat", "may", "may-chase"]);
  });

  test("the four untouched enquiries precede recent no-answers and morning retries", () => {
    const leads = [
      lead({ id: "Edson", status: "new", created_at: "2026-10-15T02:25:06Z" }),
      lead({ id: "George", status: "new", created_at: "2026-10-14T13:48:01Z" }),
      lead({ id: "Omar", status: "new", created_at: "2026-10-14T07:52:24Z" }),
      lead({ id: "Costa", status: "new", created_at: "2026-10-14T05:49:28Z" }),
      lead({ id: "no-answer", status: "no_answer", created_at: "2026-10-15T03:00:00Z" }),
    ];
    const history = Object.fromEntries(leads.map(l => [l.id, hist()]));
    expect(buildQueue({ leads, history, now: at("2026-10-15", "14:00"), requireHistory: true }).order)
      .toEqual(["Edson", "George", "Omar", "Costa", "no-answer"]);
  });
});

describe("buildHistory", () => {
  test("counts attempts, first/last, and today's attempts", () => {
    const rows = [
      { lead_id: "a", called_at: iso("2026-09-01", "09:00") },
      { lead_id: "a", called_at: iso(TODAY, "09:05") },
      { lead_id: "a", called_at: iso(TODAY, "08:50") },
      { lead_id: null, called_at: iso(TODAY, "08:50") },
      { lead_id: "b", called_at: null },
    ];
    const h = buildHistory(rows, AFTERNOON);
    expect(h.a).toEqual({
      attempts: 3,
      firstCallAt: iso("2026-09-01", "09:00"),
      lastAttemptAt: iso(TODAY, "09:05"),
      todayAttempts: 2,
      todayFirstAttemptAt: iso(TODAY, "08:50"),
      todayLastAttemptAt: iso(TODAY, "09:05"),
      todayRounds: 1,
    });
    expect(h.b).toBeUndefined();
  });

  test("a double dial is one round; a later dial starts the next", () => {
    const rows = [
      { lead_id: "a", called_at: iso(TODAY, "13:00") },
      { lead_id: "a", called_at: iso(TODAY, "09:00") },
      { lead_id: "a", called_at: iso(TODAY, "09:01") },
      { lead_id: "a", called_at: iso(TODAY, "13:02") },
      { lead_id: "a", called_at: iso(TODAY, "13:10"), direction: "inbound" },
    ];
    expect(buildHistory(rows, AFTERNOON).a?.todayRounds).toBe(2);
  });

  test("inbound calls are not dial attempts (ring-back must stay callable)", () => {
    const rows = [
      { lead_id: "a", called_at: iso(TODAY, "09:00"), direction: "outbound" },
      { lead_id: "a", called_at: iso(TODAY, "09:02"), direction: "inbound" },
    ];
    const h = buildHistory(rows, AFTERNOON);
    expect(h.a?.attempts).toBe(1);
    expect(h.a?.todayAttempts).toBe(1);
    expect(h.a?.lastAttemptAt).toBe(iso(TODAY, "09:00"));
    expect(h.a?.todayLastAttemptAt).toBe(iso(TODAY, "09:00"));
  });

  test("an inbound-only lead still gets a first-contact timestamp", () => {
    const h = buildHistory([{ lead_id: "a", called_at: iso(TODAY, "09:02"), direction: "inbound" }], AFTERNOON);
    expect(h.a?.attempts).toBe(0);
    expect(h.a?.firstCallAt).toBe(iso(TODAY, "09:02"));
    expect(h.a?.lastAttemptAt).toBeNull();
  });
});

// --- manual-dial leads (no auto-dial countdown) ----------------------------
test("chase-ups and scheduled callbacks are dialled manually", () => {
  expect(requiresManualDial({ status: "had_convo_chase_up" })).toBe(true);
  expect(requiresManualDial({ status: "Callback Scheduled" })).toBe(true);
  expect(requiresManualDial({ status: null, callback_scheduled_at: "2026-09-11T10:00:00Z" })).toBe(true);
  expect(requiresManualDial({ status: "new" })).toBe(false);
  expect(requiresManualDial({ status: "no_answer" })).toBe(false);
  expect(requiresManualDial({ status: null })).toBe(false);
});


describe("on hold", () => {
  test("normalises the saved status and display label before callback fallback", () => {
    for (const status of ["on_hold", "On hold", " On Hold "]) {
      expect(normaliseStatus(status, { status, callback_scheduled_at: iso(TODAY, "09:00") })).toBe("on_hold");
    }
  });

  test("held leads never enter a calling queue, including due and expired callbacks", () => {
    const held = [
      lead({ id: "held", status: "on_hold" }),
      lead({ id: "held-callback", status: "On hold", callback_scheduled_at: iso(TODAY, "09:00") }),
      lead({ id: "held-expired", status: "on_hold", callback_scheduled_at: iso(TODAY, "07:00") }),
    ];
    for (const item of held) expect(isExcluded(item, MORNING)).toBe(true);
    expect(buildQueue({ leads: held, history: {}, now: MORNING }).order).toEqual([]);
    expect(dueCallbackIds(held, {}, MORNING)).toEqual([]);
  });

  test("returning a held lead to new makes it eligible again", () => {
    const restored = lead({ id: "restored", status: "new" });
    expect(buildQueue({ leads: [restored], history: {}, now: MORNING }).order).toEqual(["restored"]);
  });
});


describe("replied to an automatic text", () => {
  const replied = (o: Partial<QueueLead> & { id: string }) => lead({ status: "no_answer", auto_text_replied_at: iso(TODAY, "09:00"), ...o });

  test("goes ahead of everything, even after today's turn and with a future callback", () => {
    const leads = [
      lead({ id: "fresh", created_at: iso(TODAY, "09:20") }),
      lead({ id: "retry-free", status: "no_answer" }),
      replied({ id: "texted", callback_scheduled_at: iso(TODAY, "16:00") }),
      replied({ id: "texted-earlier", auto_text_replied_at: iso(TODAY, "08:30") }),
    ];
    const history = {
      "retry-free": hist({ attempts: 1, todayAttempts: 0 }),
      texted: hist({ attempts: 4, todayAttempts: 3, lastAttemptAt: iso(TODAY, "08:45"), todayLastAttemptAt: iso(TODAY, "08:45") }),
      "texted-earlier": hist({ attempts: 4, lastAttemptAt: iso("2026-09-06", "15:00") }),
    };
    const q = buildQueue({ leads, history, now: MORNING });
    expect(q.order).toEqual(["texted-earlier", "texted", "fresh", "retry-free"]);
    expect(q.group.texted).toBe("replied");
  });

  test("drops back to normal once dialled after the reply", () => {
    const l = replied({ id: "x" });
    const dialled = hist({ attempts: 5, todayAttempts: 3, lastAttemptAt: iso(TODAY, "09:05"), todayLastAttemptAt: iso(TODAY, "09:05") });
    expect(hasUnansweredTextReply(l, dialled)).toBe(false);
    expect(buildQueue({ leads: [l], history: { x: dialled }, now: MORNING }).order).toEqual([]);
  });
  test("a reply never jumps the queue while a callback is booked for later", () => {
    const l = lead({ id: "cb", status: "callback_scheduled", callback_scheduled_at: iso("2027-01-31", "16:00"),
      auto_text_replied_at: iso(TODAY, "09:00") });
    const h = hist({ attempts: 3, lastAttemptAt: iso("2026-09-06", "10:00") });
    expect(hasUnansweredTextReply(l, h, AFTERNOON)).toBe(false);
    expect(buildQueue({ leads: [l], history: { cb: h }, now: AFTERNOON }).order).toEqual([]);
  });

  test("still respects booked, closed, held, do-not-call and paused leads", () => {
    const leads = [
      replied({ id: "booked", status: "booked_deposit_paid" }),
      replied({ id: "diary", booking_date: "2026-09-10" }),
      replied({ id: "no-sale", status: "had_convo_no_sale" }),
      replied({ id: "held", status: "on_hold" }),
      replied({ id: "dnc", status: "do_not_call" }),
      replied({ id: "paused" }),
    ];
    const q = buildQueue({ leads, history: {}, now: MORNING, isPaused: (l) => l.id === "paused" });
    // A do-not-call status keeps its existing handling (the dial is blocked
    // server-side) but never earns the "replied" priority.
    expect(q.order).toEqual(["dnc"]);
    expect(q.group.dnc).not.toBe("replied");
  });

  test("unknown history is still not served when history is required", () => {
    expect(buildQueue({ leads: [replied({ id: "x" })], history: {}, now: MORNING, requireHistory: true }).order).toEqual([]);
  });
});

describe("missed callbacks (Peter, 2026-12-13)", () => {
  // Callback yesterday at 3pm; nobody rang. Last talk was the day before.
  const talked = iso("2026-09-05", "14:00");
  const missed = lead({ id: "missed", status: "callback_scheduled", created_at: iso("2026-08-20", "10:00"),
    callback_scheduled_at: iso("2026-09-06", "15:00") });
  const missedHist = hist({ attempts: 3, firstCallAt: iso("2026-08-20", "11:00"), lastAttemptAt: talked });

  test("a callback whose day passed with no dial after it is missed", () => {
    expect(isMissedCallback(missed, missedHist, MORNING)).toBe(true);
  });
  test("still live on its own day → not missed yet (the live callback watcher serves it)", () => {
    expect(isMissedCallback(missed, missedHist, at("2026-09-06", "20:00"))).toBe(false);
  });
  test("dialled at (or just before) the callback time → made, not missed", () => {
    expect(isMissedCallback(missed, hist({ ...missedHist, lastAttemptAt: iso("2026-09-06", "15:02") }), MORNING)).toBe(false);
    expect(isMissedCallback(missed, hist({ ...missedHist, lastAttemptAt: iso("2026-09-06", "14:50") }), MORNING)).toBe(false);
    expect(isMissedCallback(missed, hist({ ...missedHist, lastAttemptAt: iso("2026-09-06", "13:00") }), MORNING)).toBe(true);
  });
  test("booked / not interested / on hold leads are never chased as missed callbacks", () => {
    for (const status of ["booked_deposit_paid", "not_interested", "on_hold", "no_answer"]) {
      expect(isMissedCallback({ ...missed, status }, missedHist, MORNING)).toBe(false);
    }
  });
  test("a chase-up with a missed callback time counts", () => {
    expect(isMissedCallback({ ...missed, status: "had_convo_chase_up" }, missedHist, MORNING)).toBe(true);
  });

  test("goes to the top for whoever is online — ahead of brand-new leads and every no-answer", () => {
    const fresh = lead({ id: "fresh", status: "new", created_at: iso(TODAY, "08:00") });
    const oldNa = lead({ id: "old-na", status: "no_answer", created_at: iso("2026-08-01", "10:00") });
    const q = buildQueue({ leads: [oldNa, fresh, missed], now: MORNING, history: {
      missed: missedHist,
      "old-na": hist({ attempts: 9, firstCallAt: iso("2026-08-01", "11:00"), lastAttemptAt: iso("2026-09-05", "15:00") }),
    } });
    expect(q.order).toEqual(["missed", "fresh", "old-na"]);
    expect(q.group.missed).toBe("callback");
  });

  test("a text reply still comes first", () => {
    const replied = lead({ id: "replied", status: "no_answer", auto_text_replied_at: iso(TODAY, "09:00") });
    const q = buildQueue({ leads: [missed, replied], now: MORNING, history: { missed: missedHist,
      replied: hist({ attempts: 2, firstCallAt: iso("2026-09-06", "11:00"), lastAttemptAt: iso("2026-09-06", "11:01") }) } });
    expect(q.order).toEqual(["replied", "missed"]);
  });

  test("already dialled earlier today (before it was missed) does not hold it back", () => {
    const h = hist({ ...missedHist, todayAttempts: 0 });
    expect(buildQueue({ leads: [missed], history: { missed: h }, now: AFTERNOON }).order).toEqual(["missed"]);
  });

  test("once the callback is made it drops back to a normal chase-up", () => {
    const made = hist({ ...missedHist, attempts: 4, lastAttemptAt: iso(TODAY, "09:00"), todayAttempts: 1,
      todayFirstAttemptAt: iso(TODAY, "09:00"), todayLastAttemptAt: iso(TODAY, "09:00") });
    const q = buildQueue({ leads: [missed], history: { missed: made }, now: AFTERNOON });
    expect(q.group.missed).not.toBe("callback");
    expect(q.order).toEqual([]);
  });

  test("several recent misses: longest waiting first", () => {
    const a = { ...missed, id: "a", callback_scheduled_at: iso("2026-09-04", "15:00") };
    const b = { ...missed, id: "b", callback_scheduled_at: iso("2026-09-06", "13:00") };
    const early = hist({ ...missedHist, lastAttemptAt: iso("2026-09-03", "14:00") });
    expect(buildQueue({ leads: [b, a], history: { a: early, b: early }, now: MORNING }).order).toEqual(["a", "b"]);
  });

  test("the old backlog (missed over 2 weeks ago) comes after new leads' rounds but before old no-answers", () => {
    const backlog = { ...missed, id: "backlog", callback_scheduled_at: iso("2026-08-10", "15:00") };
    const fresh = lead({ id: "fresh", status: "new", created_at: iso(TODAY, "08:00") });
    const young = lead({ id: "young", status: "no_answer", created_at: iso("2026-09-06", "10:00") });
    const oldNa = lead({ id: "old-na", status: "no_answer", created_at: iso("2026-08-01", "10:00") });
    const q = buildQueue({ leads: [oldNa, backlog, young, fresh, missed], now: MORNING, history: {
      missed: missedHist,
      backlog: hist({ attempts: 3, firstCallAt: iso("2026-08-01", "11:00"), lastAttemptAt: iso("2026-08-09", "14:00") }),
      young: hist({ attempts: 2, firstCallAt: iso("2026-09-06", "11:00"), lastAttemptAt: iso("2026-09-06", "11:01") }),
      "old-na": hist({ attempts: 9, firstCallAt: iso("2026-08-01", "11:00"), lastAttemptAt: iso("2026-09-05", "15:00") }),
    } });
    expect(q.order).toEqual(["missed", "fresh", "young", "backlog", "old-na"]);
  });

  test("a city that is paused or full keeps the callback out", () => {
    expect(buildQueue({ leads: [missed], history: { missed: missedHist }, now: MORNING, isPaused: () => true }).order).toEqual([]);
  });
});
