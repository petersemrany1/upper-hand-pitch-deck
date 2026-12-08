import { describe, expect, test } from "bun:test";
import {
  buildToday,
  cardStatus,
  forwardStage,
  friendlyDue,
  overdueLabel,
  presetDue,
  waitingOnUs,
  websiteFromEmail,
  type ConversationEvent,
} from "./firm-today";
import type { FirmApplication } from "./firm-applications";

// Wed 9 Dec 2026, 10:00am Sydney (AEDT, UTC+11)
const NOW = Date.parse("2026-12-08T23:00:00Z");

const app = (id: string, extra: Partial<FirmApplication> = {}): FirmApplication => ({
  id,
  first_name: "Sam",
  last_name: null,
  email: null,
  phone: "+61400000000",
  firm_name: "Firm " + id,
  city: null,
  stage: "follow_up",
  ad_name: null,
  adset_name: null,
  campaign_name: null,
  lead_id: null,
  created_at: "2026-11-01T00:00:00Z",
  ...extra,
});

const ev = (id: string, direction: "inbound" | "outbound", at: string, kind: ConversationEvent["kind"] = "text", preview = "hi"): ConversationEvent => ({
  application_id: id,
  direction,
  at,
  kind,
  preview,
});

describe("waiting on us", () => {
  test("their last word after ours counts; ours after theirs clears it", () => {
    const rows = waitingOnUs([
      ev("a", "outbound", "2026-12-07T01:00:00Z"),
      ev("a", "inbound", "2026-12-08T02:00:00Z", "text", "Thanks Peter"),
      ev("b", "inbound", "2026-12-07T01:00:00Z"),
      ev("b", "outbound", "2026-12-08T01:00:00Z"),
    ], NOW);
    expect(rows.map((r) => r.application_id)).toEqual(["a"]);
    expect(rows[0].preview).toBe("Thanks Peter");
  });
  test("repeated missed calls are counted, and STOP never counts", () => {
    const rows = waitingOnUs([
      ev("h", "inbound", "2026-12-03T05:00:00Z", "missed", "Missed call"),
      ev("h", "inbound", "2026-12-03T06:00:00Z", "missed", "Missed call"),
      ev("s", "inbound", "2026-12-03T06:00:00Z", "text", "STOP"),
    ], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(2);
    expect(rows[0].kind).toBe("missed");
  });
});

describe("stages only move forward", () => {
  test("no answer never drags a booked firm back", () => {
    expect(forwardStage("zoom_booked", "no_answer")).toBeNull();
    expect(forwardStage("new", "no_answer")).toBe("no_answer");
    expect(forwardStage("proposal_sent", "dead")).toBe("dead");
    expect(forwardStage("dead", "follow_up")).toBe("follow_up");
  });
});

describe("dates", () => {
  test("presets land on Sydney mornings and skip weekends", () => {
    expect(presetDue("tomorrow", NOW)).toBe("2026-12-09T22:30:00.000Z"); // Thu 9:30am
    expect(presetDue("3days", NOW)).toBe("2026-12-13T22:30:00.000Z"); // Sat → Mon 14 Dec 9:30am
    expect(presetDue("nextweek", NOW)).toBe("2026-12-13T22:30:00.000Z");
    // 6pm: later today becomes tomorrow morning
    expect(presetDue("later", Date.parse("2026-12-09T07:00:00Z"))).toBe("2026-12-09T22:30:00.000Z");
  });
  test("friendly due and overdue", () => {
    expect(friendlyDue("2026-12-09T22:30:00Z", NOW)).toBe("Tomorrow 9:30am");
    expect(overdueLabel("2026-11-30T00:00:00Z", NOW)).toBe("9 days overdue");
    expect(overdueLabel("2026-12-10T00:00:00Z", NOW)).toBeNull();
  });
});

describe("today list", () => {
  test("each firm once, replies first, then meetings, due, new", () => {
    const apps = [
      app("reply", { crm_task_due: "2026-12-01T00:00:00Z", crm_task_title: "Call" }),
      app("meet"),
      app("late", { crm_task_due: "2026-11-30T00:00:00Z", crm_task_title: "Discuss cost" }),
      app("fresh", { stage: "new", created_at: "2026-12-08T22:00:00Z" }),
      app("idle"),
      app("lost", { stage: "dead" }),
    ];
    const { sections, noNextStep } = buildToday(
      apps,
      waitingOnUs([ev("reply", "inbound", "2026-12-08T02:00:00Z")], NOW),
      { meet: { next: { at: "2026-12-09T01:00:00Z", zone: "Australia/Sydney", confirmed: true, needsCall: false } } },
      NOW,
    );
    expect(sections.map((s) => s.key)).toEqual(["replies", "meetings", "due", "new"]);
    expect(sections[2].items[0].reason).toBe("Discuss cost · 9 days overdue");
    expect(noNextStep.map((a) => a.id)).toEqual(["idle"]);
  });
  test("a lost firm that gets back in touch shows up, flagged", () => {
    const { sections } = buildToday(
      [app("lost", { stage: "dead" })],
      waitingOnUs([ev("lost", "inbound", "2026-12-08T02:00:00Z")], NOW),
      {},
      NOW,
    );
    expect(sections[0].items[0].reason).toBe("Replied · 21h ago · was Lost");
  });
  test("read replies stop nagging after two weeks, unseen ones after a month", () => {
    const old = "2026-11-20T00:00:00Z"; // 19 days before NOW
    expect(waitingOnUs([{ ...ev("a", "inbound", old), seen: true }], NOW)).toEqual([]);
    expect(waitingOnUs([ev("a", "inbound", old)], NOW)[0].unseen).toBe(1);
    expect(waitingOnUs([ev("a", "inbound", "2026-10-20T00:00:00Z")], NOW)).toEqual([]);
    expect(waitingOnUs([{ ...ev("a", "inbound", "2026-12-08T02:00:00Z"), seen: true }], NOW)[0].unseen).toBe(0);
  });
  test("card status prefers a reply, then the meeting, then the next step", () => {
    const a = app("x", { crm_task_due: "2026-12-12T22:30:00Z", crm_task_title: "Call back" });
    expect(cardStatus(a, undefined, undefined, NOW)?.text).toBe("Call back · Sun 13 Dec 9:30am");
    expect(cardStatus(a, { application_id: "x", at: "2026-12-08T02:00:00Z", kind: "text", preview: "", count: 1, unseen: 1 }, undefined, NOW)?.text).toBe("Replied · 21h ago");
  });
});

test("website from a firm email, never from free mail", () => {
  expect(websiteFromEmail("sm@molloyfamilylaw.com.au")).toBe("molloyfamilylaw.com.au");
  expect(websiteFromEmail("lyba@gmail.com")).toBeNull();
  expect(websiteFromEmail(null)).toBeNull();
});
