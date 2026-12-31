// The words and choices for each person. The date and place sit above these, so they are never repeated here.
import { localInstant } from "@/legal/lib/appointment-reminders";
import { APP_TIMEZONE } from "@/lib/timezone";
import type { DeskRow } from "./desk.server";
import { readiness } from "./readiness";
import { dayWords, timeWords } from "./messages";
import { addDay, dayIn, daysBetween, type Biz } from "./model";

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || "them";

/** "Today 3:00pm" in the desk's own Sydney time. */
export function callTime(at: number, now: number): string {
  const day = dayIn(APP_TIMEZONE, at), days = daysBetween(dayIn(APP_TIMEZONE, now), day);
  const time = new Date(at).toLocaleTimeString("en-GB", { timeZone: APP_TIMEZONE, hour: "2-digit", minute: "2-digit" });
  return `${days === 0 ? "Today" : days === 1 ? "Tomorrow" : dayWords(day).split(" ")[0]!} ${timeWords(time)}`;
}

/** How we know they're coming, in one line. */
export function yesWords(r: Pick<DeskRow, "name" | "yes">, now: number): string {
  const f = firstName(r.name), y = r.yes;
  if (!y) return "";
  const on = y.at ? `, ${dayIn(APP_TIMEZONE, y.at) === dayIn(APP_TIMEZONE, now) ? "today" : dayWords(dayIn(APP_TIMEZONE, y.at))}` : "";
  if (y.how === "text") return `${f} texted yes${on}.`;
  if (y.how === "ruby") return `${f} told Ruby yes on the phone${on}.`;
  return `Marked as a yes${y.who ? ` by ${y.who}` : " by the team"}${on}.`;
}

export type Brief = { kind: "call" | "yes" | "idle" | "unmarked"; title: string; why: string; quote: string | null };
/** What to do with this person right now, and why. */
export function brief(r: DeskRow, now = Date.now()): Brief {
  const f = firstName(r.name), side = r.business === "hair" ? "clinic" : "firm", quote = r.call.reason === "replied" ? r.lastReply : null;
  const call = (why: string): Brief => ({ kind: "call", title: `Call ${r.name}`, why, quote });
  const idle = (title: string, why: string): Brief => ({ kind: "idle", title, why, quote: null });
  if (r.list === "unmarked") return { kind: "unmarked", title: `Did ${f} show up?`, why: `Only the ${side} can mark it, so ring and ask them to.`, quote: null };
  if (r.wrongNumber) return idle("Wrong number", `Ask ${r.rep ?? "the sales team"} for ${f}'s right number.`);
  if (r.list === "coming") {
    const m = readiness(r);
    if (r.clearReply) return idle("Texted YES", "No call needed.");
    if (r.confidence) return idle("Confident after a call", m.note + ".");
    if (r.said === "yes_phone") return idle("Phone yes", yesWords(r, now) + " Only mark green after speaking with them yourself.");
    return idle(m.text, m.note);
  }
  if (!r.call.callNow) return idle("Nothing to do right now", {
    callback: `${f} asked for a call ${r.callbackAt ? callTime(r.callbackAt, now).toLowerCase() : "later"}.`,
    waiting: `You just tried ${f}. Try again this afternoon.`,
  }[r.call.reason as string] ?? `You've tried ${f} enough for today.`);
  if (r.textedYes) return { kind: "yes", title: `Did ${f} say yes?`, why: "They sent you this text.", quote: r.lastReply };
  if (r.call.reason === "rang_back") return call(`${f} rang you and you missed it.`);
  if (r.call.reason === "callback") return call(`${f} asked you to call now.`);
  if (r.list === "wrote_back") return call(`${f} cancelled, then got in touch again.`);
  if (r.list === "noshow") return r.at !== null && r.call.note.includes("before the day")
    ? call(`The ${side} says ${f} isn't coming. See if they want a new time.`)
    : call(`${f} missed their visit. See if they want a new time.`);
  if (r.call.reason === "replied") return call(`${f} sent you a text.`);
  if (r.urgent && r.request) return call("No reply to the YES text delivered " + callTime(r.request.at, now).toLowerCase() + " Sydney time. Check they can still make it.");
  if (r.call.reason === "today") return call("Last chance. It's today and they haven't said yes.");
  if (r.picked) return call(`${f} picked this time when they moved, but hasn't said yes yet. Check they're coming.`);
  return call("They haven't said yes yet. Check they're coming.");
}

export type CallFacts = { depositPaid: boolean; provider: "doctor" | "lawyer" | "consultant" | null };

/** For the member of staff on the phone, after verifying the person who answered. */
export function script(r: DeskRow, me: string, facts?: CallFacts): string[] {
  const f = r.name && r.name !== "Name missing" ? firstName(r.name) : "there";
  const caller = !me.trim() || me === "Attendance" ? "[your name]" : firstName(me);
  const hair = r.business === "hair";
  const visit = hair ? "hair transplant consultation" : "consultation";
  const open = `Hi, is that ${f}?`;
  if (r.list === "wrote_back") return [open, `It's ${caller}. You got in touch about your ${visit} with ${r.place}. How can I help?`];
  if (r.state === "noshow") return [open, `It's ${caller}. Sorry we missed you for your ${visit} with ${r.place}. Would you like to book a new time?`];
  return bookingScript(r.business, f, caller, r.place, `${dayWords(r.date)} at ${timeWords(r.time)}`, facts);
}

/** Same wording as the personalised guide, without loading a booking or placing a call. */
export function scriptTemplate(business: Biz): string[] {
  return bookingScript(business, "[client name]", "[your name]", "[practice]", "[day] at [time]", {
    depositPaid: true, provider: business === "hair" ? "doctor" : "lawyer",
  });
}

function bookingScript(business: Biz, f: string, caller: string, place: string, when: string, facts?: CallFacts) {
  const hair = business === "hair";
  const fee = hair ? "$395" : "$695";
  const reminder = facts?.depositPaid
    ? "Make sure you have it because you paid a $75 deposit and we don’t want you to lose that."
    : "Make sure you have your booking pass with you.";
  const who = facts?.provider;
  return [
    `Hi ${f}, it’s ${caller} calling in connection with your ${hair ? "hair transplant" : "family law"} consultation. How are you?`,
    "Good, thanks. I just wanted to make sure you received your booking pass.",
    `${reminder} Keep in mind you need to present it, otherwise you’ll have to pay ${fee}.`,
    who ? `I can see you’re booked in with our top senior ${who}, so you’re definitely in good hands.`
      : `I can see you’re booked in with ${place}, so you’re definitely in good hands.`,
    `I’ve got you down for ${when}. How does that fit in with the rest of your day?`,
    "Does that time work for you, or is there anything we need to sort out first?",
    `Thanks, we look forward to seeing you on ${when}.`,
  ];
}

export type AnswerId = "confirmed" | "move" | "cancel" | "callback" | "no_answer" | "declined" | "again";
export function answers(r: DeskRow): { id: AnswerId; label: string }[] {
  const tail: { id: AnswerId; label: string }[] = [{ id: "callback", label: "They want a call later" }, { id: "no_answer", label: "They didn't answer" }];
  if (r.list === "wrote_back") return [{ id: "again", label: "They want to book again" }, { id: "declined", label: "They don't want to book" }, ...tail];
  if (r.state === "noshow") return [{ id: "move", label: "Yes, book a new time" }, { id: "declined", label: "No, they don't want to" }, ...tail];
  return [{ id: "confirmed", label: "Yes, they're coming" }, { id: "move", label: "They need a new time" }, { id: "cancel", label: "They want to cancel" }, ...tail];
}

const sydney = (now: number) => {
  const [hour, minute] = new Date(now).toLocaleTimeString("en-GB", { timeZone: APP_TIMEZONE, hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return { day: dayIn(APP_TIMEZONE, now), hour: hour! + minute! / 60 };
};
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
/** Call back times inside the 9 to 5 Sydney day, and never after the visit. */
export function callbackChoices(now: number, before: number | null): { label: string; at: string }[] {
  const { day, hour } = sydney(now), out: { label: string; at: string }[] = [];
  const add = (label: string, at: number) => { if (at > now && (!before || at < before)) out.push({ label, at: new Date(at).toISOString() }); };
  if (!weekend(day) && hour >= 8 && hour < 16) add("In one hour", now + 3600_000);
  if (!weekend(day) && hour < 13.5) add("This afternoon at 3:00pm", localInstant(day, "15:00", APP_TIMEZONE).getTime());
  let next = addDay(day, 1);
  while (weekend(next)) next = addDay(next, 1);
  const name = daysBetween(day, next) === 1 ? "Tomorrow" : dayWords(next).split(" ")[0]!;
  add(`${name} at 9:30am`, localInstant(next, "09:30", APP_TIMEZONE).getTime());
  add(`${name} at 3:00pm`, localInstant(next, "15:00", APP_TIMEZONE).getTime());
  return out;
}
