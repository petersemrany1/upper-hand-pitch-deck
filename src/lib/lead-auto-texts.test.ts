import { describe, expect, test } from "bun:test";
import {
  DEFAULT_SETTINGS,
  cleanFirstName,
  contactCard,
  contactCardPath,
  countMissedCalls,
  decideAutoText,
  defaultSettingsFor,
  fillTemplate,
  isAutoTextOptOut,
  isWithinSendingHours,
  nextSendingTime,
  nudgeCountFrom,
  zonedDayStart,
  type AutoTextCall,
  type AutoTextContext,
} from "./lead-auto-texts";

const ON = { ...DEFAULT_SETTINGS, enabled: true };
const utc = (s: string) => new Date(`${s}Z`);

describe("sending hours (Sydney)", () => {
  test("inside 8:00–20:00 sends now", () => {
    const now = utc("2026-11-29T02:00:00"); // 13:00 AEDT
    expect(isWithinSendingHours(now, ON)).toBe(true);
    expect(nextSendingTime(now, ON)).toEqual(now);
  });
  test("before 8:00 waits for 8:00 the same day", () => {
    expect(nextSendingTime(utc("2026-11-28T19:00:00"), ON).toISOString()).toBe("2026-11-28T21:00:00.000Z"); // 06:00 → 08:00 AEDT
  });
  test("from 20:00 waits for 8:00 next morning", () => {
    const eight = utc("2026-11-29T09:00:00"); // 20:00 AEDT exactly
    expect(isWithinSendingHours(eight, ON)).toBe(false);
    expect(nextSendingTime(eight, ON).toISOString()).toBe("2026-11-29T21:00:00.000Z");
    expect(isWithinSendingHours(utc("2026-11-29T08:59:00"), ON)).toBe(true); // 19:59
  });
  test("winter (AEST, UTC+10)", () => {
    expect(nextSendingTime(utc("2026-07-01T11:00:00"), ON).toISOString()).toBe("2026-07-01T22:00:00.000Z"); // 21:00 → 08:00 AEST
  });
  test("overnight into DST start (Sun 4 Oct 2026) and DST end (Sun 5 Apr 2026)", () => {
    expect(nextSendingTime(utc("2026-10-03T12:00:00"), ON).toISOString()).toBe("2026-10-03T21:00:00.000Z"); // 22:00 AEST → 08:00 AEDT
    expect(nextSendingTime(utc("2026-04-04T11:00:00"), ON).toISOString()).toBe("2026-04-04T22:00:00.000Z"); // 22:00 AEDT → 08:00 AEST
    // 02:30 on the morning clocks go forward
    expect(nextSendingTime(utc("2026-10-03T16:30:00"), ON).toISOString()).toBe("2026-10-03T21:00:00.000Z");
  });
  test("day start follows the zone", () => {
    expect(zonedDayStart(utc("2026-11-29T02:00:00"), "Australia/Sydney").toISOString()).toBe("2026-11-28T13:00:00.000Z");
    expect(zonedDayStart(utc("2026-07-01T02:00:00"), "Australia/Sydney").toISOString()).toBe("2026-06-30T14:00:00.000Z");
  });
});

describe("templates", () => {
  test("fills the first name", () => {
    expect(fillTemplate(DEFAULT_SETTINGS.intro_body, "sam")).toStartWith("Hi Sam, it's Hair Transplant Group.");
    expect(fillTemplate("Hey {first_name}!", "MARIA LOUISE")).toBe("Hey Maria!");
    expect(fillTemplate("Hey {first_name}!", "McKenzie")).toBe("Hey McKenzie!");
  });
  test("missing or junk first name reads 'there'", () => {
    for (const n of [null, undefined, "", "  ", "j", "test", "0412345678", "a@b.com"]) {
      expect(fillTemplate(DEFAULT_SETTINGS.intro_body, n)).toStartWith("Hi there, it's Hair Transplant Group.");
    }
    expect(fillTemplate(DEFAULT_SETTINGS.nudge_body, null)).toStartWith("Hey there, it's");
    expect(fillTemplate(DEFAULT_SETTINGS.no_rep_reply_body, null)).toBe("No worries, I'll get one of the team to give you a call shortly.");
    expect(cleanFirstName("Zoë")).toBe("Zoë");
  });
  test("defaults: no STOP line on Text 1, NO line on Text 2", () => {
    expect(DEFAULT_SETTINGS.intro_body.toLowerCase()).not.toContain("stop");
    expect(DEFAULT_SETTINGS.nudge_body).toContain("Just reply NO.");
    expect(DEFAULT_SETTINGS.enabled).toBe(false);
    expect(DEFAULT_SETTINGS.nudge_after_missed).toBe(4);
    expect(DEFAULT_SETTINGS.vcard_enabled).toBe(false);
  });
  test("contact card", () => {
    expect(contactCard("+61485000001")).toContain("TEL;TYPE=CELL,VOICE:+61485000001");
    expect(contactCard("+61485000001")).toContain("FN:Hair Transplant Group");
    expect(contactCardPath("+61485000001")).toBe("/api/public/contact-card/61485000001.vcf");
  });
});

describe("opt-out replies", () => {
  test("Twilio's own STOP flag", () => {
    expect(isAutoTextOptOut("anything", "STOP")).toBe(true);
    expect(isAutoTextOptOut("Yes", "START")).toBe(false);
  });
  test("short no / stop / unsubscribe answers", () => {
    for (const m of ["NO", "no.", "No thanks", "nope", "Nah mate", "STOP", "stop please", "Unsubscribe", "Not interested",
      "No thank you, not interested", "Please remove me", "Don't text me", "opt out", "End", "stop texting me", "No!!", "no 👎"]) {
      expect([m, isAutoTextOptOut(m)]).toEqual([m, true]);
    }
  });
  test("real replies are not opt-outs", () => {
    for (const m of ["Yes", "yes please", "No worries, call me at 3", "Call me now", "I'm at work, after 5?", "no answer from me earlier sorry, call now",
      "Who is this?", "ok", "Not today, tomorrow arvo", "", "   "]) {
      expect([m, isAutoTextOptOut(m)]).toEqual([m, false]);
    }
  });
});

const call = (o: Partial<AutoTextCall> & { called_at: string }): AutoTextCall =>
  ({ direction: "outbound", status: "no-answer", duration: 0, ...o });

describe("missed-call counting", () => {
  test("by default only counts calls from 29 Nov 2026 (Sydney): no backfill", () => {
    const now = utc("2026-11-30T05:00:00");
    const old = [1, 2, 3, 4, 5].map((d) => call({ called_at: `2026-11-2${d}T01:00:00Z` }));
    expect(countMissedCalls(old, now)).toBe(0);
    expect(countMissedCalls([...old, call({ called_at: "2026-11-28T13:30:00Z" }), call({ called_at: "2026-11-29T01:00:00Z" })], now)).toBe(2);
  });
  const now = utc("2026-11-29T05:00:00");
  test("counts settled unanswered outbound dials", () => {
    const calls = [
      call({ called_at: "2026-11-27T01:00:00Z" }),
      call({ called_at: "2026-11-27T01:01:00Z", status: "completed", duration: 15 }), // voicemail hang-up
      call({ called_at: "2026-11-28T01:00:00Z", status: "busy" }),
      call({ called_at: "2026-11-28T02:00:00Z", status: "blocked" }), // never placed
      call({ called_at: "2026-11-28T03:00:00Z", direction: "inbound", status: "no-answer" }), // they rang us
      call({ called_at: "2026-11-29T04:59:00Z", status: "ringing" }), // still ringing
    ];
    expect(countMissedCalls(calls, now, new Date(0))).toBe(3);
  });
  test("a conversation resets the count; a stale 'ringing' row counts", () => {
    const calls = [
      call({ called_at: "2026-11-27T01:00:00Z" }),
      call({ called_at: "2026-11-27T02:00:00Z", status: "completed", duration: 240 }),
      call({ called_at: "2026-11-28T01:00:00Z" }),
      call({ called_at: "2026-11-28T02:00:00Z", status: "ringing" }),
    ];
    expect(countMissedCalls(calls, now, new Date(0))).toBe(2);
    expect(countMissedCalls([call({ called_at: "2026-11-28T02:00:00Z", direction: "inbound", status: "completed", duration: 90 }),
      call({ called_at: "2026-11-28T03:00:00Z" })], now, new Date(0))).toBe(1);
  });
});

describe("skip rules", () => {
  const now = utc("2026-11-29T02:00:00"); // 13:00 Sydney
  const base = (o: Partial<AutoTextContext> = {}): AutoTextContext => ({
    kind: "intro", now, dueAt: now, settings: ON,
    lead: { id: "l1", status: "new", created_at: now.toISOString(), callback_scheduled_at: null, first_name: "Sam", phone: "0412 345 678" },
    isTestLead: false, doNotContact: false, autoTextOptedOut: false, smsOptedOut: false,
    recentIntroToPhone: false, autoTextsSentToday: 0, calls: [], repFree: true, ...o,
  });
  const reason = (c: AutoTextContext) => { const d = decideAutoText(c); return d.action === "send" ? "send" : d.reason; };
  const four = Array.from({ length: 4 }, (_, i) => call({ called_at: `2026-11-28T1${4 + i}:00:00Z` }));
  const noAnswer = { id: "l1", status: "no_answer", created_at: now.toISOString(), callback_scheduled_at: null, first_name: "Sam", phone: "0412 345 678" };

  test("sends a fresh intro", () => expect(reason(base())).toBe("send"));
  test("intro: only a conversation since this enquiry counts as already spoken", () => {
    const talk = (at: string) => call({ called_at: at, status: "completed", duration: 240 });
    expect(reason(base({ calls: [talk("2026-08-01T01:00:00Z")] }))).toBe("send");
    expect(reason(base({ calls: [talk(new Date(now.getTime() + 1000).toISOString())], now: new Date(now.getTime() + 60_000) }))).toBe("already_spoke");
  });
  test("master and per-text switches", () => {
    expect(reason(base({ settings: { ...ON, enabled: false } }))).toBe("switched_off");
    expect(reason(base({ settings: { ...ON, intro_enabled: false } }))).toBe("switched_off");
    expect(reason(base({ kind: "nudge", calls: four, settings: { ...ON, nudge_enabled: false } }))).toBe("switched_off");
  });
  test("test, do-not-contact, opted-out, landline and repeat leads", () => {
    expect(reason(base({ isTestLead: true }))).toBe("test_lead");
    expect(reason(base({ doNotContact: true }))).toBe("do_not_contact");
    expect(reason(base({ autoTextOptedOut: true }))).toBe("opted_out");
    expect(reason(base({ smsOptedOut: true }))).toBe("sms_opted_out");
    expect(reason(base({ recentIntroToPhone: true }))).toBe("repeat_enquiry");
    expect(reason(base({ lead: { ...base().lead!, phone: "02 9000 0000" } }))).toBe("not_a_mobile");
    expect(reason(base({ lead: null }))).toBe("lead_missing");
  });
  test("intro: only while new / no answer and nobody has spoken to them", () => {
    expect(reason(base({ lead: { ...base().lead!, status: "no_answer" } }))).toBe("send");
    expect(reason(base({ lead: { ...base().lead!, status: "had_convo_chase_up" } }))).toBe("status_changed");
    expect(reason(base({ lead: { ...base().lead!, status: "booked_deposit_paid" } }))).toBe("not_in_queue");
    expect(reason(base({ lead: { ...base().lead!, created_at: "2026-11-29T00:30:00Z" }, calls: [call({ called_at: "2026-11-29T01:00:00Z", status: "completed", duration: 120 })] }))).toBe("already_spoke");
    expect(reason(base({ dueAt: new Date(now.getTime() - 4 * 3600_000) }))).toBe("too_late");
  });
  test("quiet hours defer to 8:00; one auto text per day; not mid-call", () => {
    const night = utc("2026-11-29T11:00:00"); // 22:00
    const d = decideAutoText(base({ now: night, dueAt: night }));
    expect(d).toEqual({ action: "defer", until: utc("2026-11-29T21:00:00"), reason: "outside_hours" });
    const capped = decideAutoText(base({ kind: "nudge", calls: four, lead: noAnswer, autoTextsSentToday: 1 }));
    expect(capped).toEqual({ action: "defer", until: utc("2026-11-29T21:00:00"), reason: "daily_cap" });
    expect(reason(base({ calls: [call({ called_at: "2026-11-29T01:59:00Z", status: "in-progress" })] }))).toBe("on_a_call");
  });
  test("nudge: after N missed calls, only while a rep is free, skips closed statuses", () => {
    expect(reason(base({ kind: "nudge", calls: four, lead: noAnswer }))).toBe("send");
    expect(reason(base({ kind: "nudge", calls: four.slice(1), lead: noAnswer }))).toBe("answered_since");
    expect(reason(base({ kind: "nudge", calls: four.slice(1), lead: noAnswer, settings: { ...ON, nudge_after_missed: 3 } }))).toBe("send");
    expect(reason(base({ kind: "nudge", calls: four, lead: noAnswer, repFree: false }))).toBe("no_rep_free");
    // Legal: no "free now" text when every firm for their city is out of shows.
    expect(reason(base({ kind: "nudge", calls: four, lead: noAnswer, showsAvailable: false }))).toBe("no_shows_left");
    expect(reason(base({ kind: "nudge", calls: four, lead: noAnswer, showsAvailable: true }))).toBe("send");
    for (const status of ["not_interested", "had_convo_no_sale", "booked_no_deposit", "on_hold", "dropped", "cancelled"]) {
      expect(reason(base({ kind: "nudge", calls: four, lead: { ...noAnswer, status } }))).toBe("not_in_queue");
    }
    expect(reason(base({ kind: "nudge", calls: four, lead: { ...noAnswer, status: "had_convo_chase_up" } }))).toBe("status_changed");
    expect(reason(base({ kind: "nudge", calls: four, lead: { ...noAnswer, status: "new" } }))).toBe("status_changed");
    // Missed calls from before 29 Nov never count: no backfill of old leads.
    const old = four.map((c, i) => ({ ...c, called_at: `2026-11-2${i + 1}T01:00:00Z` }));
    expect(reason(base({ kind: "nudge", calls: old, lead: noAnswer }))).toBe("answered_since");
    expect(reason(base({ kind: "nudge", calls: four, lead: { ...noAnswer, callback_scheduled_at: "2026-11-30T00:00:00Z" } }))).toBe("callback_booked");
    expect(reason(base({ kind: "nudge", calls: four, lead: noAnswer, dueAt: new Date(now.getTime() - 4 * 86400000) }))).toBe("no_rep_free_in_time");
  });
  test("reply answer ignores hours and the daily cap but never texts an opt-out", () => {
    const night = utc("2026-11-29T11:00:00");
    expect(reason(base({ kind: "reply_ack", now: night, autoTextsSentToday: 2, repFree: false }))).toBe("send");
    expect(reason(base({ kind: "reply_ack", autoTextOptedOut: true }))).toBe("opted_out");
  });
});

describe("Legal", () => {
  const now = utc("2026-12-01T02:00:00"); // 13:00 Sydney
  const LEGAL = { ...defaultSettingsFor("legal"), enabled: true };
  const lead = (status: string) => ({ id: "c1", status, created_at: now.toISOString(), callback_scheduled_at: null, first_name: "Jo", phone: "0412 345 678" });
  const base = (o: Partial<AutoTextContext> = {}): AutoTextContext => ({
    kind: "intro", now, dueAt: now, settings: LEGAL, lead: lead("new") as AutoTextContext["lead"],
    isTestLead: false, doNotContact: false, autoTextOptedOut: false, smsOptedOut: false,
    recentIntroToPhone: false, autoTextsSentToday: 0, calls: [], repFree: true,
    leadState: { status: "new", excluded: false, callbackBooked: false }, ...o,
  });
  const reason = (c: AutoTextContext) => { const d = decideAutoText(c); return d.action === "send" ? "send" : d.reason; };
  const missed = (at: string) => call({ called_at: at });

  test("wording never names family law and fits one text", () => {
    for (const body of [LEGAL.intro_body, LEGAL.nudge_body, LEGAL.no_rep_reply_body]) {
      expect(body).not.toMatch(/family|divorce|separat|law|lawyer|settlement|custody/i);
      expect(fillTemplate(body, "Alexandrina").length).toBeLessThanOrEqual(160);
    }
    expect(LEGAL.nudge_body).toMatch(/reply NO/);
    expect(LEGAL.intro_body).not.toMatch(/STOP/);
  });
  test("intro sends for a new client; the database's queue view decides closed and callbacks", () => {
    expect(reason(base())).toBe("send");
    expect(reason(base({ leadState: { status: "dropped", excluded: true, callbackBooked: false } }))).toBe("not_in_queue");
    expect(reason(base({ leadState: { status: "callback_scheduled", excluded: false, callbackBooked: true } }))).toBe("callback_booked");
    expect(reason(base({ leadState: { status: "had_convo_chase_up", excluded: false, callbackBooked: false } }))).toBe("status_changed");
  });
  test("nudge: no_answer clients only, counting calls from 30 Nov 2026 Sydney", () => {
    const nudge = (calls: AutoTextCall[], status = "no_answer") =>
      reason(base({ kind: "nudge", calls, leadState: { status, excluded: false, callbackBooked: false } }));
    const four = ["2026-11-30T01:00:00Z", "2026-11-30T03:00:00Z", "2026-11-30T05:00:00Z", "2026-11-30T23:00:00Z"].map(missed);
    expect(nudge(four)).toBe("send");
    expect(nudge(four, "new")).toBe("status_changed");
    // Calls on 29 Nov (before Legal's start) don't count.
    const old = ["2026-11-29T01:00:00Z", "2026-11-29T02:00:00Z", "2026-11-29T03:00:00Z", "2026-11-30T01:00:00Z"].map(missed);
    expect(nudge(old)).toBe("answered_since");
    expect(nudgeCountFrom("legal").toISOString()).toBe("2026-11-29T13:00:00.000Z");
    expect(nudgeCountFrom("hair").toISOString()).toBe("2026-11-28T13:00:00.000Z");
  });
  test("a missing client is treated as closed", () => {
    expect(reason(base({ leadState: { status: null, excluded: true, callbackBooked: false } }))).toBe("not_in_queue");
  });
});
