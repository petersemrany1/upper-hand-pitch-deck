// Portal-owned. The rules behind the law-firm "Today" list, the firm panel's
// "needs you" line and the after-call outcome. Pure functions so they are tested.
import { SYDNEY, crmInstant, wallTime } from "./firm-deal";
import type { FirmApplication } from "./firm-applications";

// ---------- Stages ----------

/** Pipeline order. Outcomes only ever move a firm forward (except "Not interested"). */
export const STAGE_ORDER = [
  "new",
  "no_answer",
  "follow_up",
  "calendly_booked",
  "zoom_booked",
  "proposal_sent",
  "signed",
] as const;

export function isOpenStage(stage: string) {
  return stage !== "signed" && stage !== "dead";
}

/** The stage to move to, or null to leave it where it is. Never moves a firm backwards. */
export function forwardStage(current: string, target: string): string | null {
  if (target === "dead") return current === "dead" ? null : "dead";
  const from = STAGE_ORDER.indexOf(current as (typeof STAGE_ORDER)[number]);
  const to = STAGE_ORDER.indexOf(target as (typeof STAGE_ORDER)[number]);
  if (to < 0) return null;
  // A lost firm that picks up again comes back to life.
  if (current === "dead") return target;
  return from < 0 || to > from ? target : null;
}

// ---------- Website ----------

const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.com.au", "hotmail.com", "hotmail.com.au",
  "live.com", "live.com.au", "yahoo.com", "yahoo.com.au", "icloud.com", "me.com", "mac.com",
  "bigpond.com", "bigpond.net.au", "optusnet.com.au", "aol.com", "proton.me", "protonmail.com",
  "msn.com", "y7mail.com", "iinet.net.au", "tpg.com.au",
]);

/** A firm's likely website from its email address, e.g. sm@molloyfamilylaw.com.au → molloyfamilylaw.com.au */
export function websiteFromEmail(email: string | null | undefined): string | null {
  const domain = email?.trim().toLowerCase().split("@")[1];
  if (!domain || !domain.includes(".") || FREE_MAIL.has(domain)) return null;
  return domain.replace(/^mail\./, "");
}

// ---------- Who is waiting on us ----------

export type ConversationEvent = {
  application_id: string;
  direction: "inbound" | "outbound";
  at: string;
  kind: "text" | "whatsapp" | "call" | "missed" | "voicemail";
  preview: string;
  /** Inbound only: someone on the team has already seen it. */
  seen?: boolean;
};

export type WaitingOnUs = {
  application_id: string;
  at: string;
  kind: ConversationEvent["kind"];
  preview: string;
  /** How many times they reached out since we last did. */
  count: number;
  /** How many of those nobody has looked at yet (drives the Inbox number). */
  unseen: number;
};

/** Read-but-unanswered replies stop nagging after 14 days; unseen ones after 30. */
export const STALE_WAITING_DAYS = 14;

const OPT_OUT = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|opt\s*out)$/i;

/**
 * Firms whose last word was theirs: they texted, WhatsApped or rang after our
 * last text or call. Opt-outs don't count. Newest first.
 */
export function waitingOnUs(events: ConversationEvent[], now = Date.now()): WaitingOnUs[] {
  const byFirm = new Map<string, ConversationEvent[]>();
  for (const e of events) {
    const list = byFirm.get(e.application_id) ?? [];
    list.push(e);
    byFirm.set(e.application_id, list);
  }
  const out: WaitingOnUs[] = [];
  for (const [id, list] of byFirm) {
    list.sort((a, b) => b.at.localeCompare(a.at));
    const lastOut = list.find((e) => e.direction === "outbound");
    const since = list.filter(
      (e) => e.direction === "inbound" && (!lastOut || e.at > lastOut.at) && !OPT_OUT.test(e.preview.trim()),
    );
    if (!since.length) continue;
    // Prefer showing words over a bare missed call when they did both.
    const lead = since.find((e) => e.kind === "text" || e.kind === "whatsapp" || e.kind === "voicemail") ?? since[0];
    const unseen = since.filter((e) => !e.seen).length;
    const age = now - Date.parse(since[0].at);
    if (age > (unseen ? 30 : STALE_WAITING_DAYS) * 86_400_000) continue;
    out.push({ application_id: id, at: since[0].at, kind: lead.kind, preview: lead.preview, count: since.length, unseen });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export function waitingLabel(w: Pick<WaitingOnUs, "kind" | "count">): string {
  if (w.kind === "missed") return w.count > 1 ? `Rang you ${w.count} times` : "Rang you";
  if (w.kind === "voicemail") return "Left a voicemail";
  if (w.kind === "call") return "Called you";
  if (w.kind === "whatsapp") return "Replied on WhatsApp";
  return "Replied";
}

// ---------- Time helpers (Sydney) ----------

export function sydneyDay(at: number | string = Date.now()): string {
  return wallTime(new Date(at).toISOString(), SYDNEY).slice(0, 10);
}

function addDays(day: string, n: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekday(day: string) {
  return new Date(day + "T12:00:00Z").getUTCDay(); // 0 Sun … 6 Sat
}

function workday(day: string) {
  let d = day;
  while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, 1);
  return d;
}

export type DuePreset = "later" | "tomorrow" | "3days" | "nextweek";

export const DUE_PRESETS: { key: DuePreset; label: string }[] = [
  { key: "later", label: "Later today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "3days", label: "In 3 days" },
  { key: "nextweek", label: "Next week" },
];

/** When a preset lands, as an ISO instant. Mornings are 9:30am Sydney; weekends roll to Monday. */
export function presetDue(preset: DuePreset, now = Date.now()): string {
  const today = sydneyDay(now);
  const morning = (day: string) => crmInstant(`${day}T09:30`, SYDNEY);
  if (preset === "later") {
    const at = now + 3 * 3_600_000;
    const local = wallTime(new Date(at).toISOString(), SYDNEY);
    // After 5pm, "later" means first thing tomorrow.
    if (local.slice(0, 10) !== today || local.slice(11) > "17:00") return morning(workday(addDays(today, 1)));
    return new Date(Math.ceil(at / 900_000) * 900_000).toISOString();
  }
  if (preset === "tomorrow") return morning(workday(addDays(today, 1)));
  if (preset === "3days") return morning(workday(addDays(today, 3)));
  let d = addDays(today, 1);
  while (weekday(d) !== 1) d = addDays(d, 1);
  return morning(d);
}

/** "Today 2:15pm", "Tomorrow 9:30am", "Mon 14 Dec 9:30am" in Sydney time. */
export function friendlyDue(iso: string, now = Date.now()): string {
  const day = sydneyDay(iso);
  const time = new Intl.DateTimeFormat("en-AU", { timeZone: SYDNEY, hour: "numeric", minute: "2-digit" })
    .format(new Date(iso))
    .replace(" ", "")
    .toLowerCase();
  const today = sydneyDay(now);
  if (day === today) return "Today " + time;
  if (day === addDays(today, 1)) return "Tomorrow " + time;
  if (day === addDays(today, -1)) return "Yesterday " + time;
  const date = new Intl.DateTimeFormat("en-AU", { timeZone: SYDNEY, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso)).replace(",", "");
  return date + " " + time;
}

/** "2 days overdue", "overdue" (earlier today) or null when not overdue. */
export function overdueLabel(iso: string, now = Date.now()): string | null {
  if (Date.parse(iso) >= now) return null;
  const days = Math.round((Date.parse(sydneyDay(now) + "T00:00:00Z") - Date.parse(sydneyDay(iso) + "T00:00:00Z")) / 86_400_000);
  if (days <= 0) return "overdue";
  return days === 1 ? "1 day overdue" : `${days} days overdue`;
}

/** "just now", "2h ago", "yesterday", "3 days ago" */
export function ago(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round((Date.parse(sydneyDay(now) + "T00:00:00Z") - Date.parse(sydneyDay(iso) + "T00:00:00Z")) / 86_400_000);
  if (days <= 1) return "yesterday";
  return `${days} days ago`;
}

// ---------- After a call ----------

export type CallOutcome = "no_answer" | "call_back" | "follow_up" | "meeting" | "not_interested";

export const CALL_OUTCOMES: {
  key: CallOutcome;
  label: string;
  /** Stage to move forward to. */
  stage: string;
  /** Next step title, or null when the outcome needs none. */
  next: string | null;
  due: DuePreset | null;
}[] = [
  { key: "no_answer", label: "No answer", stage: "no_answer", next: "Call again", due: "tomorrow" },
  { key: "call_back", label: "Call back later", stage: "follow_up", next: "Call back", due: "tomorrow" },
  { key: "follow_up", label: "Spoke · follow up", stage: "follow_up", next: "Follow up", due: "3days" },
  { key: "meeting", label: "Closer call booked", stage: "zoom_booked", next: null, due: null },
  { key: "not_interested", label: "Not interested", stage: "dead", next: null, due: null },
];

// ---------- Today ----------

export type MeetingSummary = Record<
  string,
  {
    next?: { at: string; zone: string; confirmed: boolean; needsCall: boolean };
    last?: { at: string; zone: string; outcome: "showed" | "no_show" | null };
  }
>;

export type TodayItem = {
  app: FirmApplication;
  /** Short reason, e.g. "Replied yesterday". */
  reason: string;
  /** Optional quote or detail under the reason. */
  detail?: string;
  tone: "red" | "amber" | "blue" | "green" | "grey";
  at?: string;
};

export type TodaySection = { key: string; title: string; hint: string; items: TodayItem[] };

const WAITING_CHECK = new Set(["WhatsApp waiting for a check", "Ready for Peter’s approval", "Check WhatsApp history"]);

/** The rep's to-do list for today, most urgent section first. Each firm appears once. */
export function buildToday(
  apps: FirmApplication[],
  waiting: WaitingOnUs[],
  meetings: MeetingSummary,
  now = Date.now(),
): { sections: TodaySection[]; noNextStep: FirmApplication[] } {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const used = new Set<string>();
  const take = (app: FirmApplication | undefined) => {
    if (!app || used.has(app.id)) return false;
    used.add(app.id);
    return true;
  };
  const today = sydneyDay(now);

  const replies: TodayItem[] = [];
  for (const w of waiting) {
    const app = byId.get(w.application_id);
    if (!app || !take(app)) continue;
    replies.push({
      app,
      // A lost firm getting back in touch is a second chance — show it, but say so.
      reason: `${waitingLabel(w)} · ${ago(w.at, now)}${app.stage === "dead" ? " · was Lost" : ""}`,
      detail: w.kind === "text" || w.kind === "whatsapp" ? w.preview : undefined,
      tone: "blue",
      at: w.at,
    });
  }

  const meetingItems: TodayItem[] = [];
  for (const app of apps) {
    const m = meetings[app.id];
    if (!m) continue;
    if (m.next && sydneyDay(m.next.at) <= sydneyDay(now + 86_400_000) && take(app)) {
      const isToday = sydneyDay(m.next.at) === today;
      meetingItems.push({
        app,
        reason: `Closer call ${friendlyDue(m.next.at, now)}`,
        detail: m.next.needsCall ? "Not confirmed · give them a call" : m.next.confirmed ? "Confirmed" : "Waiting for them to confirm",
        tone: m.next.needsCall ? "amber" : isToday ? "green" : "grey",
        at: m.next.at,
      });
    } else if (!m.next && m.last && m.last.outcome == null && now - Date.parse(m.last.at) < 14 * 86_400_000 && isOpenStage(app.stage) && take(app)) {
      meetingItems.push({ app, reason: `Did they show up? · ${friendlyDue(m.last.at, now)}`, tone: "amber", at: m.last.at });
    }
  }
  meetingItems.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));

  const due: TodayItem[] = [];
  for (const app of apps) {
    if (!app.crm_task_due || !isOpenStage(app.stage)) continue;
    if (sydneyDay(app.crm_task_due) > today || !take(app)) continue;
    const late = overdueLabel(app.crm_task_due, now);
    due.push({
      app,
      reason: (app.crm_task_title || "Follow up") + " · " + (late && late !== "overdue" ? late : friendlyDue(app.crm_task_due, now)),
      tone: late && late !== "overdue" ? "red" : "amber",
      at: app.crm_task_due,
    });
  }
  due.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));

  const fresh: TodayItem[] = [];
  for (const app of apps) {
    if (app.stage !== "new" || app.crm_task_due || !take(app)) continue;
    fresh.push({ app, reason: `New · applied ${ago(app.created_at, now)}`, tone: "grey", at: app.created_at });
  }
  fresh.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));

  const checks: TodayItem[] = [];
  for (const app of apps) {
    if (app.crm_countersign && take(app)) checks.push({ app, reason: "Signed the contract · your turn to countersign", tone: "amber" });
    else if (app.crm_money === "payment_failed" && take(app)) checks.push({ app, reason: "Their payment failed · give them a call", tone: "red" });
    else if (app.crm_money === "bank_connected" && take(app)) checks.push({ app, reason: "GoCardless set up · charge them when you're ready", tone: "green" });
    else if (app.crm_money === "payment_link_opened" && take(app)) checks.push({ app, reason: "Opened the payment link but didn't finish · give them a call", tone: "amber" });
  }
  for (const app of apps) {
    if (!app.crm_video_next || !WAITING_CHECK.has(app.crm_video_next) || !take(app)) continue;
    checks.push({ app, reason: app.crm_video_next.replace("WhatsApp waiting for a check", "Automatic video is waiting on you"), tone: "amber" });
  }

  const noNextStep = apps.filter(
    (a) => isOpenStage(a.stage) && a.stage !== "new" && !a.crm_task_due && !used.has(a.id) && !meetings[a.id]?.next,
  );

  const sections: TodaySection[] = [
    { key: "replies", title: "Waiting on you", hint: "They replied or rang since you last got in touch", items: replies },
    { key: "meetings", title: "Closer calls", hint: "Today and tomorrow, plus any you haven't marked", items: meetingItems },
    { key: "due", title: "Follow-ups due", hint: "Next steps due today or overdue", items: due },
    { key: "new", title: "New leads to call", hint: "Not contacted yet", items: fresh },
    { key: "checks", title: "Needs you", hint: "Contracts to countersign and automatic messages to check", items: checks },
  ];
  return { sections: sections.filter((s) => s.items.length), noNextStep };
}

/** The one line a board card shows under the name. */
export function cardStatus(
  app: FirmApplication,
  waiting: WaitingOnUs | undefined,
  meeting: MeetingSummary[string] | undefined,
  now = Date.now(),
): { text: string; tone: TodayItem["tone"] } | null {
  if (waiting) return { text: `${waitingLabel(waiting)} · ${ago(waiting.at, now)}`, tone: "blue" };
  if (meeting?.next)
    return {
      text: `Closer call ${friendlyDue(meeting.next.at, now)}${meeting.next.needsCall ? " · call to confirm" : meeting.next.confirmed ? " · confirmed" : ""}`,
      tone: meeting.next.needsCall ? "amber" : "green",
    };
  if (app.stage === "calendly_booked" && app.calendly_start_at) {
    const at = Date.parse(app.calendly_start_at);
    if (at > now - 2 * 3_600_000) return { text: `Setter call ${friendlyDue(app.calendly_start_at, now)}`, tone: "green" };
    if (!app.crm_task_due) return { text: `Setter call was ${friendlyDue(app.calendly_start_at, now)} · how did it go?`, tone: "amber" };
  }
  if (meeting?.last && meeting.last.outcome == null && isOpenStage(app.stage) && now - Date.parse(meeting.last.at) < 14 * 86_400_000)
    return { text: "Did they show up to the meeting?", tone: "amber" };
  if (app.crm_task_due && isOpenStage(app.stage)) {
    const late = overdueLabel(app.crm_task_due, now);
    return {
      text: `${app.crm_task_title || "Next step"} · ${late && late !== "overdue" ? late : friendlyDue(app.crm_task_due, now)}`,
      tone: late ? "red" : "grey",
    };
  }
  if (app.crm_video_next && WAITING_CHECK.has(app.crm_video_next)) return { text: "Automatic video needs a check", tone: "amber" };
  if (meeting?.last?.outcome === "no_show" && isOpenStage(app.stage)) return { text: "No-show · rebook", tone: "amber" };
  return null;
}
