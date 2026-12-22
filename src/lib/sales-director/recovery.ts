import { endAt, reached, type Call, type Story } from "./evidence";
import type { Line, Readout } from "./script";

const when = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const duration = (s: number) =>
  s > 0
    ? s < 60
      ? s + "s"
      : Math.floor(s / 60) + "m " + (s % 60) + "s"
    : "duration unknown";

// These are practice prompts for the point where this call paused.
// Extract only the scheduling cues we need from the redacted exchange.
export function interruption(read: Readout | null, lines: Line[] = []) {
  if (read?.practice?.bucket !== "timing") return;
  const reason = read.decision;
  const tail = lines
    .slice(-45)
    .map((l) => l.text)
    .join(" ");
  const caller = lines
    .slice(-45)
    .filter((l) => l.who === "caller")
    .map((l) => l.text)
    .join(" ");
  const driving = /driving|on the road|behind the wheel|in traffic/i.test(
    reason,
  );
  const meeting = /meeting|conference call/i.test(reason);
  const deposit =
    /deposit link|payment link|link unfinished|pay the deposit|finish the payment/i.test(
      reason,
    );
  const calendar =
    /appointment search|calendar|booking search|check(?:ing)? (?:some |consult )?(?:times|availability)|looking (?:at|for) (?:dates|times|appointments)/i.test(
      reason + " " + read.practice.observation,
    ) ||
    /spots.{0,20}calendar|specific days.{0,30}good or bad|days (?:would |that )?suit you/i.test(
      tail,
    );
  const home = /call from home|family call/i.test(reason);
  const requestsText =
    /text me|text (?:the|some) (?:times|options)|asked for a text/i.test(
      caller + " " + read.practice.observation,
    );
  const days = caller.match(
    /\b((?:mon|tues|wednes|thurs|fri|satur|sun)day) (?:and|or) ((?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i,
  );
  const daysHint =
    days && /work from home|easier|more easy|prefer/i.test(caller)
      ? days[1] + " or " + days[2]
      : "";
  const late = tail.match(
    /(?:first week of |early )?(January|February|March|April|May|June|July|August|September|October|November|December)\??[.\s]+No,? I.m (?:going to be )?back at the end\b/i,
  );
  const preference = late ? "late " + late[1] : "";
  const detail =
    /(?:information|details).{0,30}(?:read|later)|asked for (?:more )?information|send me (?:some )?(?:information|details)/i.test(
      reason + " " + caller,
    );
  if (deposit)
    return {
      rank: 0,
      title: driving ? "Driving · Deposit link" : "Deposit link unfinished",
      move: driving
        ? "Pause payment until parked. Agree a safe time to recheck the slot."
        : "Check the link and the time still suit before taking a deposit.",
      say: driving
        ? "Leave the link until you’re safely parked. Would you like a call then to check the time still works?"
        : "Was it the link itself or something about the deposit you wanted to check?",
      resume:
        (driving ? "Once they’re parked, recheck" : "Recheck") +
        " availability, explain the deposit and confirm both the booking and payment.",
    };
  if (driving)
    return {
      rank: detail ? 3 : 2,
      title: detail ? "Driving · Information requested" : "Driving",
      move: detail
        ? "Send only what they asked for. Let them choose a time once parked."
        : "Stop the pitch and leave the next conversation for when they’re parked.",
      say: detail
        ? "I’ll send those details. Once you’re parked, would you like to reply with a good time to talk?"
        : "Let’s stop here. Would you like to get back in touch once you’re parked?",
      resume: detail
        ? "Once they’re free, ask what they wanted to check in the information before offering a consult."
        : "When it’s safe, pick up at their last question.",
    };
  if (meeting && requestsText)
    return {
      rank: 1,
      title: "Meeting · Text requested",
      move:
        "Check " +
        (daysHint || "their preferred days") +
        ". Text two available times and agree who calls back.",
      say:
        "I’ll check " +
        (daysHint || "those times") +
        ". Could I text you two options? When should we finish the last few questions?",
      resume:
        "Verify which options were sent and who agreed to call. Finish the remaining questions before confirming a time.",
    };
  if (calendar)
    return {
      rank: 1,
      title: home
        ? "Call from home · Choosing a time"
        : "Interrupted while choosing a time",
      move:
        "Check " +
        (preference || "their preferred dates") +
        ". Ask to text two options if they can’t ring back.",
      say:
        (home ? "Take that call. " : "") +
        "If we miss each other, may I text you two " +
        (preference ? preference + " " : "") +
        "options?",
      resume:
        "Recheck " +
        (preference || "their preferred dates") +
        " availability. With permission, offer two real times and explain how to secure one.",
    };
  return {
    rank: 4,
    title: meeting ? "Work meeting" : home ? "Call from home" : "Interrupted",
    move: "Pause. Agree who will call, at what time and what you’ll finish.",
    say: "Would you like to pick this up later? What time would suit you?",
    resume: "Agree who will call and restart at the last unanswered question.",
  };
}
export type Pause = NonNullable<ReturnType<typeof interruption>>;
export type MessageFlag = {
  at: number;
  kind: "promise" | "generic" | "link" | "details";
  time?: string;
};
// Retain no message body, link, contact detail or inbound customer text.
export function messageFlag(m: {
  status: string | null;
  body: string | null;
  auto_text_kind: string | null;
  created_at: string;
  sent_at: string | null;
}): MessageFlag | undefined {
  if (m.status !== "delivered" || !m.body) return;
  const at = Date.parse(m.sent_at || m.created_at);
  if (!Number.isFinite(at)) return;
  const promise = m.body.match(
    /we.ll give you a call today around (\d{1,2}(?::\d\d)?[ap]m)\.?$/i,
  );
  if (m.auto_text_kind && promise)
    return { at, kind: "promise", time: promise[1] };
  if (m.auto_text_kind && /a consultant is free right now/i.test(m.body))
    return { at, kind: "generic" };
  if (/refundable consultation deposit here/i.test(m.body))
    return { at, kind: "link" };
  if (/consultation with:.{0,80}hair transplant specialist/is.test(m.body))
    return { at, kind: "details" };
}
export function followThrough(
  row: Story,
  call: Call,
  now: number,
  texts: MessageFlag[] = [],
) {
  const next = row.all.filter(
    (x) => x.id !== call.id && x.at >= endAt(call) && x.at <= now,
  );
  const out = next.filter((x) => x.outbound);
  const talk = next.find((x) => reached(x) && x.secs > 120);
  const due = row.l.due && row.l.due > call.at ? row.l.due : null;
  const first = due && out.find((x) => x.at >= due);
  const best = next.filter(reached).sort((a, b) => b.secs - a.secs)[0];
  const latest = out.at(-1);
  const msg = texts.filter(
    (m) => m.at >= call.at && m.at <= now && (!talk || m.at < talk.at),
  );
  const promise = msg.find(
    (m) => m.kind === "promise" && due && m.at <= due && due - m.at < 86400000,
  );
  const nudge = msg.some((m) => m.kind === "generic");
  const evidence = [];
  if (msg.some((m) => m.kind === "link"))
    evidence.push("Deposit link delivered.");
  if (msg.some((m) => m.kind === "details"))
    evidence.push("Clinic details delivered.");
  if (promise)
    evidence.push(
      "Automatic text promised a call around " + promise.time + " that day.",
    );
  if (nudge) evidence.push("A generic availability text was delivered.");
  const count =
    out.length + (out.length === 1 ? " return dial" : " return dials");
  const scheduled = due && due > now;
  const schedule = due ? "CRM callback " + when.format(due) + "." : "";
  const dial = first
    ? "First dial from then " + when.format(first.at) + "."
    : "";
  const outcome = talk
    ? "Later call over 2 min · " + when.format(talk.at)
    : best
      ? "Later call " + duration(best.secs) + " · Outcome unverified"
      : next.length
        ? (out.length ? count : "Later call") + " · Contact unconfirmed"
        : "No later call logged";
  const after = scheduled
    ? schedule
    : promise && first
      ? "Text offered ~" +
        promise.time +
        " on " +
        when.format(due).split(",")[0] +
        " · Dialled " +
        when.format(first.at)
      : talk
        ? outcome
        : nudge && !best
          ? count + " · Contact unconfirmed · Generic text"
          : !best && msg.some((m) => m.kind === "details")
            ? "Clinic details delivered · " + outcome
            : outcome;
  return {
    after,
    outcome,
    talk: !!talk,
    scheduled: !!scheduled,
    evidence: [
      schedule,
      dial,
      latest &&
        "Last dial " +
          when.format(latest.at) +
          " (" +
          duration(latest.secs) +
          ").",
      ...evidence,
    ]
      .filter(Boolean)
      .join(" "),
    generic: nudge,
    promise: !!promise,
  };
}
export type FollowThrough = ReturnType<typeof followThrough>;

export function scenario(
  gap: number,
  questions: number,
  interrupted: number,
  fromQuestions: number,
) {
  const wins = Math.max(0, Math.min(gap, questions, fromQuestions));
  const need = Math.max(0, gap - wins);
  const fromInterruptions = Math.min(need, interrupted);
  const short = need - fromInterruptions;
  return { wins, need, fromInterruptions, short };
}

// Attach a success only to a previously analysed interruption. Require both
// events and the original rep's booking credit. Never reuse it as an open lead.
export function recoveredPause(
  row: Story,
  call: Call,
  pause: Pause | undefined,
) {
  const { booked, paid } = row.l;
  if (
    !pause ||
    !row.paid ||
    !booked ||
    !paid ||
    Math.max(booked, paid) <= endAt(call)
  )
    return;
  const at = Math.max(booked, paid);
  const returned = row.all
    .filter(
      (x) =>
        x.rep === call.rep &&
        x.outbound &&
        reached(x) &&
        x.secs > 120 &&
        x.at >= endAt(call) &&
        x.at <= at,
    )
    .at(-1);
  return {
    title: pause.title,
    paidAt: at,
    returned: returned
      ? { id: returned.id, at: returned.at, recorded: returned.recorded }
      : null,
  };
}
export type Recovered = NonNullable<ReturnType<typeof recoveredPause>>;
