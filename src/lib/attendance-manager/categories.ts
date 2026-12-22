import type { History } from "../ad-doctor/visit-messages.server";
import type { inspect } from "./model";

export const textCategories = {
  replied: "Replied to the text",
  silent: "No text reply recorded",
  missing: "No text logged",
  failed: "All texts failed",
  unknown: "Text records unavailable",
} as const;
export const rubyCategories = {
  confirmed: "Answered Ruby · said they’d show up",
  rescheduled: "Answered Ruby · moved and confirmed",
  unanswered: "Didn’t answer Ruby",
  cancel: "Asked Ruby to cancel",
  callback: "Asked Ruby to call back",
  person: "Asked Ruby for a team member",
  answered: "Answered Ruby · no attendance confirmation",
  wrong_number: "Ruby reached a wrong number",
  not_called: "No Ruby call logged",
  failed: "Ruby call failed",
  unknown: "Ruby outcome unavailable",
  not_used: "Ruby not used for Legal",
} as const;
export type TextCategory = keyof typeof textCategories;
export type RubyCategory = keyof typeof rubyCategories;
export type RubyCall = {
  id: string;
  appointment_id: string | null;
  revision: string;
  created_at: string;
  ended_at: string | null;
  updated_at: string;
  answered: boolean | null;
  outcome: string | null;
  status: string;
  disconnection_reason: string | null;
};
export function textCategory(
  v: Pick<ReturnType<typeof inspect>, "delivery" | "replies">,
): TextCategory {
  if (v.delivery === "unknown") return "unknown";
  if (v.replies) return "replied";
  return v.delivery === "missing" || v.delivery === "failed"
    ? v.delivery
    : "silent";
}
const outcomes: Record<string, RubyCategory> = {
  confirmed: "confirmed",
  rescheduled: "rescheduled",
  cancel_request: "cancel",
  callback: "callback",
  wants_person: "person",
  wrong_number: "wrong_number",
  follow_up: "answered",
  unreached: "unanswered",
};
const failures = new Set([
  "dial_failed",
  "invalid_destination",
  "telephony_provider_permission_denied",
  "telephony_provider_unavailable",
  "sip_routing_error",
  "no_valid_payment",
  "concurrency_limit_reached",
  "error_no_audio_received",
]);
export function rubyCategory(
  hair: boolean,
  calls: RubyCall[] | undefined,
  history: History | undefined,
  visit: number | null,
  now: number,
) {
  const events: { at: string; category: RubyCategory }[] = [];
  if (!hair) return { category: "not_used" as RubyCategory, events };
  if (!calls || !history || visit == null)
    return { category: "unknown" as RubyCategory, events };
  const limit = Math.min(visit, now + 1);
  const valid = (at: string | null | undefined) =>
    !!at && Date.parse(at) >= history.start && Date.parse(at) < limit;
  if (!history.confirmation?.revision && calls.some((c) => valid(c.created_at)))
    return { category: "unknown" as RubyCategory, events };
  const current = calls.filter(
    (c) => c.revision === history.confirmation?.revision && valid(c.created_at),
  );
  for (const c of current) {
    // A call still running at the appointment time cannot establish its earlier outcome.
    const at = c.ended_at ?? c.updated_at;
    const completed = valid(at);
    const category: RubyCategory = !completed
      ? "unknown"
      : c.outcome && outcomes[c.outcome]
        ? outcomes[c.outcome]
        : c.status === "failed" || failures.has(c.disconnection_reason ?? "")
          ? "failed"
          : c.answered === true
            ? "answered"
            : c.answered === false
              ? "unanswered"
              : "unknown";
    events.push({ at: completed ? at : c.created_at, category });
  }
  // A Ruby reschedule creates a new booking revision. Its confirmation belongs
  // to that new time even though the call began under the old revision.
  const c = history.confirmation;
  const summary = c?.call?.startsWith("ai_")
    ? outcomes[c.call.slice(3)]
    : undefined;
  if (summary && valid(c?.calledAt))
    events.push({ at: c!.calledAt!, category: summary });
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // A later unanswered attempt must not erase an actual conversation.
  const conversations = events.filter(
    (e) => !["unanswered", "failed", "unknown"].includes(e.category),
  );
  const category =
    conversations.at(-1)?.category ?? events.at(-1)?.category ?? "not_called";
  return { category, events };
}
