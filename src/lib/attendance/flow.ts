// The words and choices for each step of a call. One person, one step, one obvious thing to do.
import { localInstant } from "@/legal/lib/appointment-reminders";
import { APP_TIMEZONE } from "@/lib/timezone";
import type { DeskRow } from "./desk.server";
import { dayWords, timeWords } from "./messages";
import { addDay, dayIn, daysBetween } from "./model";

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || "them";

/** "tomorrow at 2:30pm", with the city when it isn't Sydney time. */
export function whenSentence(v: { date: string; time: string; zone: string }, today: string): string {
  const days = daysBetween(today, v.date);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : `on ${dayWords(v.date)}`;
  return `${day} at ${timeWords(v.time)}${v.zone === APP_TIMEZONE ? "" : ` ${v.zone.split("/").at(-1)!.replace("_", " ")} time`}`;
}

export type Brief = { kind: "call" | "yes" | "idle" | "unmarked"; title: string; why: string; quote: string | null };
/** What to do with this person right now, and why. */
export function brief(r: DeskRow, today: string): Brief {
  const f = firstName(r.name), when = whenSentence(r, today), quote = r.call.reason === "replied" ? r.lastReply : null;
  const call = (why: string): Brief => ({ kind: "call", title: `Call ${r.name}`, why, quote });
  const idle = (title: string, why: string): Brief => ({ kind: "idle", title, why, quote: null });
  if (r.list === "unmarked") return { kind: "unmarked", title: `Did ${f} show up?`, why: `Their visit was ${when}. Only ${r.business === "hair" ? "the clinic" : "the firm"} can mark it, so ring and ask them to.`, quote: null };
  if (r.wrongNumber) return idle("Wrong number", `Ask ${r.rep ?? "the sales team"} for ${f}'s right number.`);
  if (r.list === "coming") return r.said === "yes_text" || r.said === "yes_phone"
    ? idle(`${f} is coming`, `They said yes for ${when.replace(/^on /, "")}. Nothing to do.`)
    : idle("Too early to call", `${f}'s visit is ${when}. They'll come up two days before.`);
  if (!r.call.callNow) return idle("Nothing to do right now", {
    callback: `${f} asked for a call later. They'll come up at that time.`,
    waiting: `You just tried ${f}. They'll come up again this afternoon.`,
  }[r.call.reason as string] ?? `You've tried ${f} enough for today.`);
  if (r.textedYes) return { kind: "yes", title: `Did ${f} say yes?`, why: `Their visit is ${when}. They sent you this text.`, quote: r.lastReply };
  if (r.call.reason === "rang_back") return call(`${f} rang you and you missed it.`);
  if (r.call.reason === "callback") return call(`${f} asked you to call now.`);
  if (r.list === "wrote_back") return call(`${f} cancelled, then got in touch again.`);
  if (r.list === "noshow") return r.at !== null && r.call.note.includes("before the day")
    ? call(`${r.business === "hair" ? "The clinic" : "The firm"} says ${f} isn't coming ${when}. See if they want a new time.`)
    : call(`${f} missed their visit ${when}. See if they want a new time.`);
  if (r.call.reason === "replied") return call(`${f} sent you a text. Their visit is ${when}.`);
  if (r.call.reason === "today") return call(`Last chance. Their visit is ${when} and they haven't said yes.`);
  return call(`Their visit is ${when} and they haven't said yes.`);
}

/** Word for word, so nobody needs training. Never says what kind of law. */
export function script(r: DeskRow, me: string): string[] {
  const f = firstName(r.name), visit = r.business === "hair" ? "hair transplant consultation" : "consultation";
  const open = `Hi, is that ${f}?`, when = `${dayWords(r.date)} at ${timeWords(r.time)}`;
  if (r.list === "wrote_back") return [open, `It's ${firstName(me)}. You got in touch about your ${visit} with ${r.place}. How can I help?`];
  if (r.state === "noshow") return [open, `It's ${firstName(me)}. Sorry we missed you for your ${visit} with ${r.place}. Would you like to book a new time?`];
  return [open, `It's ${firstName(me)}. I'm calling about your ${visit} with ${r.place} on ${when}. Are you still right to come?`];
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
