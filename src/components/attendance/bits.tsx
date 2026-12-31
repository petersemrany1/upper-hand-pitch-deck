import { Scale, Waves } from "lucide-react";
import { dayWords, timeWords } from "@/lib/attendance/messages";
import { daysBetween, visitInstant, type Biz } from "@/lib/attendance/model";
import { APP_TIMEZONE } from "@/lib/timezone";

export const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong. Please try again.");
export const phoneWords = (phone: string | null) => {
  const d = (phone ?? "").replace(/\D/g, "").replace(/^61/, "0");
  return d.length === 10 ? `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}` : phone || "No phone number";
};
/** Melbourne and Sydney share a clock, so only a city whose clock differs that day needs naming. */
const otherClock = (v: { date: string; time: string; zone: string }) => v.zone !== APP_TIMEZONE && visitInstant(v.date, v.time, v.zone) !== visitInstant(v.date, v.time, APP_TIMEZONE);
/** "Tomorrow 2:30pm", with the city when its clock differs from Sydney's. */
export function whenWords(v: { date: string; time: string; zone: string }, today: string) {
  const days = daysBetween(today, v.date);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : dayWords(v.date).replace(/^(\w{3})\w*/, "$1");
  return `${day} ${timeWords(v.time)}${!otherClock(v) ? "" : ` ${v.zone.split("/").at(-1)!.replace("_", " ")} time`}`;
}
export const stamp = (at: string) => new Date(at).toLocaleString("en-AU", { timeZone: APP_TIMEZONE, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
type BizProps = { business: Biz; full?: boolean };

export function BizLabel({ business, full }: BizProps) {
  const Icon = business === "hair" ? Waves : Scale;
  const label = business === "hair" ? (full ? "Hair transplant" : "Hair") : (full ? "Family Law" : "Legal");
  return <><Icon size={16} strokeWidth={2.3} aria-hidden="true" />{label}</>;
}

export function BizChip(props: BizProps) {
  return <span className="at-chip" data-at-business={props.business}><BizLabel {...props} /></span>;
}
export const last9 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);
export const percent = (n: number | null) => (n === null ? "—" : `${Math.floor(n * 10) / 10}%`);
