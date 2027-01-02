import { addDay, type Biz } from "./model";
import type { DeskRow } from "./desk.server";
import { APP_TIMEZONE } from "@/lib/timezone";

// A reaction, "y", "yep" or "yes, but..." never marks someone green.
export const exactYes = (body: string | null) => /^yes[.!]*$/i.test(body?.trim() ?? "");
const stamp = (at: number) =>
  new Date(at).toLocaleString("en-AU", {
    timeZone: APP_TIMEZONE,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
export const CALENDAR_AHEAD = 14;
export const REPLY_WINDOW = 60 * 60_000;
export type Request = { sent: number; status: "delivered" | "unknown" | "failed"; at: number };
export type Confidence = { who: string; at: number };
export const REVIEW_GREEN = "Attendance review · confident";
export const REVIEW_CLEAR = "Attendance review · confidence removed";
export const isReview = (kind: string, detail: unknown) =>
  kind === "outcome" && (detail === REVIEW_GREEN || detail === REVIEW_CLEAR);

export function asksYes(body?: string | null) {
  return /\b(?:reply|respond|text|send)(?:\s+(?:back|with|a|us))*\s+["'‘“*]*yes\b/i.test(body ?? "");
}

export function request(sent: number, status: string | null, receipt = 0): Request {
  const delivered = status === "delivered" || status === "read";
  return {
    sent,
    at: delivered ? Math.max(receipt, sent) : sent,
    status: delivered
      ? "delivered"
      : /^(failed|undelivered|cancelled|canceled)/i.test(status ?? "")
        ? "failed"
        : "unknown",
  };
}

export function unanswered(r: Request | undefined, reply: number | null, now: number) {
  return r?.status === "delivered" && now >= r.at + REPLY_WINDOW && (!reply || reply < r.sent);
}

type Mark = { text: string; tone: "good" | "warn" | "bad" | ""; note: string };
export function readiness(r: DeskRow): Mark {
  const flag = (text: string, note: string, tone: Mark["tone"] = "") => ({ text, note, tone });
  if (r.wrongNumber) return flag("Wrong number", "Ask the booking rep for the correct number.", "warn");
  if (r.call.reason === "callback")
    return flag(
      r.call.callNow ? "Call now" : "Scheduled call",
      r.callbackAt ? stamp(r.callbackAt) + " Sydney" : "Requested a call",
      "warn",
    );
  if (r.call.reason === "rang_back") return flag("Call back", "Missed a call from them.", "warn");
  if (r.confidence) return flag("Confident", "Marked by " + r.confidence.who, "good");
  if (r.call.reason === "replied")
    return flag("Check reply", r.textedYes ? "Check whether they meant yes." : "Read their latest message.", "warn");
  if (r.issue) return flag("Check booking", r.issue, "warn");
  if (r.clearReply) return flag("Texted YES", "Confirmed by text.", "good");
  if (r.said === "yes_phone")
    return flag(
      "Phone yes",
      r.yes?.how === "ruby" ? "Confirmed with Ruby. Check confidence." : "Check confidence after the call.",
      "warn",
    );
  const q = r.request;
  if (q?.status === "failed") return flag("Text failed", "Check their number and the delivery record.", "warn");
  if (q?.status === "unknown") return flag("Check delivery", "YES text sent. Delivery is unverified.", "warn");
  if (r.answeredRequest || r.said === "yes_text")
    return flag("No clear YES", "They replied. Review the conversation.", "warn");
  if (r.urgent)
    return r.call.callNow
      ? flag("Call now", "No reply to the YES text.", "bad")
      : flag(r.call.reason === "waiting" ? "Urgent · 2pm" : "Tried today", r.call.note, r.call.reason === "waiting" ? "bad" : "warn");
  if (q) return flag("Waiting for YES", "Delivered " + stamp(q.at) + " Sydney.", "");
  if (r.said === "text_only") return flag("No clear YES", "No YES request recorded yet.", "warn");
  return flag(
    "No YES text yet",
    r.picked ? "They chose a new time. No YES request recorded yet." : "No YES request recorded for this time.",
  );
}

export function calendarDays(rows: DeskRow[], today: string, business: Biz | "all") {
  const upcoming = rows.filter((r) => r.state === "upcoming" && (business === "all" || r.business === business));
  return Array.from({ length: CALENDAR_AHEAD + 1 }, (_, i) => {
    const date = addDay(today, i);
    const visits = upcoming.filter((r) => r.date === date).sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    const green = visits.filter((r) => readiness(r).tone === "good").length;
    const calls = visits.filter((r) => r.call.callNow && r.call.reason !== "replied").length;
    return { date, visits, green, calls };
  });
}
