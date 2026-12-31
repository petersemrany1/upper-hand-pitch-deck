import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, Phone, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { setPhoneConfidence } from "@/lib/attendance/desk.functions";
import { daysBetween, type Biz } from "@/lib/attendance/model";
import { calendarDays, readiness } from "@/lib/attendance/readiness";
import { BizChip, BizLabel, errorText, whenWords } from "./bits";

export function PhoneMark({ row }: { row: DeskRow }) {
  const save = useServerFn(setPhoneConfidence);
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (row.state !== "upcoming" || row.wrongNumber || (!row.confidence && readiness(row).tone === "good")) return null;
  const label = row.confidence ? "Undo green mark" : "Spoke by phone · Mark green";
  const change = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await save({
        data: { business: row.business, id: row.appointmentId, date: row.date, time: row.time, green: !row.confidence },
      });
      await queries.invalidateQueries({ queryKey: ["attendance"] });
      toast.success(row.confidence ? "Green mark removed" : "Marked green after a phone call");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className="at-flag"
      aria-label={label + " for " + row.name}
      disabled={busy}
      onClick={() => void change()}
    >
      {row.confidence ? <Undo2 size={15} /> : <Phone size={15} />}
      {busy ? "Saving…" : label}
    </button>
  );
}

const dateLabel = (day: string, weekday = false) =>
  new Date(day + "T12:00:00Z")
    .toLocaleDateString("en-AU", {
      weekday: weekday ? "short" : undefined,
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
    .replace(",", "");

export function Calendar({ desk, onOpen, onBusiness }: {
  desk: Desk;
  onOpen(key: string): void;
  onBusiness?(business: Biz): void;
}) {
  const [start, setStart] = useState("");
  const [business, setBusiness] = useState<Biz | "all">("all");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (business !== "all") onBusiness?.(business);
  }, [business, onBusiness]);
  const days = calendarDays(desk.rows, desk.today, business);
  const offset = start && start > desk.today ? Math.min(daysBetween(desk.today, start), days.length - 3) : 0;
  const visible = days.slice(offset, offset + 3);
  const next = days.slice(offset + 3).find((d) => d.visits.some((r) => !pending || readiness(r).tone !== "good"));
  return (
    <section className="at-calendar" aria-label="Upcoming appointments">
      <div className="at-cal-top">
        <div className="at-cal-nav">
          <button type="button" onClick={() => setStart("")} disabled={!offset}>
            Today
          </button>
          <button
            type="button"
            aria-label="Previous three days"
            disabled={!offset}
            onClick={() => setStart(days[Math.max(0, offset - 3)]!.date)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong aria-live="polite">
            {dateLabel(visible[0]!.date)} – {dateLabel(visible[2]!.date)}
          </strong>
          <button
            type="button"
            aria-label="Next three days"
            disabled={offset + 3 >= days.length}
            onClick={() => setStart(days[offset + 3]!.date)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="at-cal-filters">
          <div className="at-tabs small" role="group" aria-label="Business">
            {(["all", "hair", "legal"] as const).map((b) => (
              <button type="button" key={b} data-at-business={b === "all" ? undefined : b} aria-pressed={b === business} onClick={() => setBusiness(b)}>
                {b === "all" ? "All" : <BizLabel business={b} />}
              </button>
            ))}
          </div>
          <label>
            <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} /> Hide green
          </label>
        </div>
      </div>
      <div className="at-days">
        {visible.map(({ date, visits, green, calls }) => {
          const shown = visits.filter((r) => !pending || readiness(r).tone !== "good");
          const title =
            date === desk.today
              ? "Today"
              : date === days[1]!.date
                ? "Tomorrow"
                : new Date(date + "T12:00:00Z").toLocaleDateString("en-AU", { weekday: "long", timeZone: "UTC" });
          return (
            <section className="at-day" key={date} aria-label={title + " " + dateLabel(date)}>
              <header>
                <h2>
                  {title}
                  <time dateTime={date}>{dateLabel(date, date <= days[1]!.date)}</time>
                </h2>
                {visits.length > 0 && (
                  <p>
                    <span>
                      {green} of {visits.length} green
                    </span>
                    {calls > 0 && <b>{calls} to call</b>}
                  </p>
                )}
              </header>
              {shown.length === 0 && (
                <p className="at-empty">{visits.length ? "Everyone is green." : "No upcoming appointments."}</p>
              )}
              {shown.map((r) => {
                const m = readiness(r);
                return (
                  <article key={r.key} data-at-business={r.business} data-tone={m.tone}>
                    <button type="button" className="at-visit" onClick={() => onOpen(r.key)}>
                      <span>
                        <time>{whenWords(r, r.date).replace("Today ", "")}</time>
                        <BizChip business={r.business} />
                      </span>
                      <strong>{r.name}</strong>
                      <small>{r.place}</small>
                      <b>
                        {m.tone === "good" && <Check size={15} />}
                        {m.text}
                      </b>
                      {(m.tone === "warn" ||
                        m.tone === "bad" ||
                        r.confidence ||
                        (r.request?.status === "delivered" && !r.clearReply)) && <small>{m.note}</small>}
                    </button>
                    <PhoneMark row={r} />
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
      {next && (
        <button type="button" className="at-link at-next-day" onClick={() => setStart(next.date)}>
          Next bookings · {dateLabel(next.date, true)} <ChevronRight size={15} />
        </button>
      )}
    </section>
  );
}
