import { useEffect, useRef, useState } from "react";
import { ChevronDown, Folder, Search, X, ArrowUpRight } from "lucide-react";
import { APP_TIMEZONE } from "@/lib/timezone";
import {
  textCategories,
  rubyCategories,
} from "@/lib/attendance-manager/categories";
import {
  inbound,
  textStatus,
  deliveryLabels,
} from "@/lib/attendance-manager/model";
import type {
  AttendanceReport,
  Case,
} from "@/lib/attendance-manager/report.server";

type Outcome = "shown" | "missed";
type Visit = AttendanceReport["unmarked"][number];
type Selection = { title: string; rows: Visit[] };
const outcomeLabels = { shown: "Showed up", missed: "Didn’t show up" };
const stamp = (at: string | number, zone: string) =>
  new Date(at).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
  });
const day = (s: string) =>
  new Date(s + "T00:00:00Z").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const when = (v: Visit) =>
  v.at == null
    ? day(v.day) + " · Time unknown"
    : stamp(v.at, v.zone) +
      " · " +
      v.zone.split("/").at(-1) +
      (v.fallbackZone ? "*" : "");

function Person({ v, report }: { v: Visit; report: AttendanceReport }) {
  const detail = "ruby" in v ? (v as Case) : null;
  const outcome = report.shown.some((row) => row.id === v.id)
    ? "Showed up"
    : report.missed.some((row) => row.id === v.id)
      ? "Didn’t show up"
      : "Outcome not recorded / time unknown";
  return (
    <details className="am-person">
      <summary>
        <span>
          <strong>{v.name}</strong>
          <small>{when(v)}</small>
        </span>
        <span className="am-place">
          {v.place}
          <small>{v.rep}</small>
        </span>
        <ChevronDown size={16} aria-hidden />
      </summary>
      <div className="am-evidence">
        <p>
          <strong>{outcome}</strong>
          {detail && (
            <>
              {" "}
              · {textCategories[detail.textCategory]} ·{" "}
              {rubyCategories[detail.ruby.category]}
            </>
          )}
        </p>
        {detail && (
          <div className="am-evidence-columns">
            <section>
              <h4>Texts</h4>
              {detail.delivery === "unknown" ? (
                <p>Text history or appointment time unavailable.</p>
              ) : (
                <p>
                  Before the appointment: {detail.sent} sent ·{" "}
                  {detail.delivered} delivered · {detail.failed} failed ·{" "}
                  {detail.replies} replies.
                </p>
              )}
              <ol>
                {detail.items.map((m, i) => (
                  <li key={i}>
                    <strong>
                      {inbound(m)
                        ? "Text reply"
                        : m.kind === "ack"
                          ? "Acknowledgement"
                          : "Text · " + deliveryLabels[textStatus(m)]}
                    </strong>
                    <small>
                      {stamp(m.at, v.zone)}
                      {v.at == null
                        ? " · Appointment time unknown"
                        : Date.parse(m.at) >= v.at
                          ? " · After appointment time"
                          : " · Before appointment"}
                    </small>
                    {m.body && <p>{m.body}</p>}
                  </li>
                ))}
              </ol>
            </section>
            <section>
              <h4>Ruby calls</h4>
              {!detail.ruby.events.length && (
                <p>{rubyCategories[detail.ruby.category]}</p>
              )}
              <ol>
                {detail.ruby.events.map((event, i) => (
                  <li key={i}>
                    <strong>{rubyCategories[event.category]}</strong>
                    <small>
                      {stamp(event.at, v.zone)} · Before appointment
                    </small>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
        <div className="am-links">
          <a
            href={`/booked-appointments?biz=${report.business}&appointment=${encodeURIComponent(v.id)}`}
            target="_blank"
            rel="noreferrer"
          >
            Appointment <ArrowUpRight size={14} />
          </a>
          {v.lead && (
            <a
              href={`/sales-call?biz=${report.business}&${report.business === "hair" ? "leadId" : "lead"}=${encodeURIComponent(v.lead)}`}
              target="_blank"
              rel="noreferrer"
            >
              Enquiry <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      </div>
    </details>
  );
}

export function AttendanceBoard({ report: r }: { report: AttendanceReport }) {
  const [groupBy, setGroupBy] = useState<"text" | "ruby">("text");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const [selection, select] = useState<Selection | null>(null);
  const people = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!selection) return;
    people.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    people.current?.focus({ preventScroll: true });
  }, [selection]);
  const match = (v: Visit) =>
    [v.name, v.place, v.rep]
      .join(" ")
      .toLowerCase()
      .includes(term.trim().toLowerCase());
  const shown = r.shown.filter(match),
    missed = r.missed.filter(match);
  const unmarked = [...r.unmarked, ...r.uncertain].filter(match);
  const rubyOptions = Object.entries(rubyCategories).filter(([id]) =>
    r.business === "hair" ? id !== "not_used" : id === "not_used",
  );
  const primary =
    groupBy === "text" ? Object.entries(textCategories) : rubyOptions;
  const secondary =
    groupBy === "text" ? rubyOptions : Object.entries(textCategories);
  const group = (v: Case) =>
    groupBy === "text" ? v.textCategory : v.ruby.category;
  const subGroup = (v: Case) =>
    groupBy === "text" ? v.ruby.category : v.textCategory;
  function counts(title: string, rows: { shown: Case[]; missed: Case[] }) {
    return (["shown", "missed"] as const).map((outcome: Outcome) => (
      <button
        key={outcome}
        className={`am-count am-${outcome}`}
        disabled={!rows[outcome].length}
        aria-label={`${title}: ${rows[outcome].length} ${outcomeLabels[outcome].toLowerCase()}`}
        onClick={() =>
          select({
            title: outcomeLabels[outcome] + " · " + title,
            rows: rows[outcome],
          })
        }
      >
        {rows[outcome].length}
      </button>
    ));
  }
  return (
    <>
      <p className="am-range">
        Appointment dates · {day(r.from)} – {day(r.through)}
      </p>
      <div className="am-totals">
        <button
          className="am-shown"
          onClick={() => select({ title: "Showed up", rows: shown })}
        >
          <span>Showed up</span>
          <strong>{shown.length}</strong>
        </button>
        <button
          className="am-missed"
          onClick={() => select({ title: "Didn’t show up", rows: missed })}
        >
          <span>Didn’t show up</span>
          <strong>{missed.length}</strong>
        </button>
        <button
          onClick={() =>
            select({
              title: "Outcome not recorded / time unknown",
              rows: unmarked,
            })
          }
        >
          <span>Outcome not recorded / time unknown</span>
          <strong>{unmarked.length}</strong>
        </button>
      </div>
      <section className="am-panel" aria-label="Attendance categories">
        <div className="am-controls">
          <div>
            <h2>Attendance folders</h2>
            <p>
              Open a folder for every combination. Select a count to see the
              people and appointment times.
            </p>
          </div>
          <label className="am-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label="Search name, rep or location"
              placeholder="Name, rep or location"
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                select(null);
              }}
            />
          </label>
        </div>
        <div className="am-group-controls">
          <span>Group folders by</span>
          <div className="am-switch">
            {(["text", "ruby"] as const).map((value) => (
              <button
                key={value}
                aria-pressed={groupBy === value}
                onClick={() => {
                  setGroupBy(value);
                  setOpen([]);
                  select(null);
                }}
              >
                {value === "text" ? "Text replies" : "Ruby calls"}
              </button>
            ))}
          </div>
        </div>
        <div className="am-folder-heading">
          <span>Category</span>
          <span>Showed up</span>
          <span>Didn’t show up</span>
        </div>
        {primary.map(([id, title]) => {
          const rows = {
            shown: shown.filter((v) => group(v) === id),
            missed: missed.filter((v) => group(v) === id),
          };
          const expanded = open.includes(id);
          return (
            <div className="am-folder" key={id}>
              <div className="am-folder-row">
                <button
                  className="am-folder-name"
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpen(
                      expanded ? open.filter((k) => k !== id) : [...open, id],
                    )
                  }
                >
                  <ChevronDown
                    className={expanded ? "am-expanded" : ""}
                    size={16}
                    aria-hidden
                  />
                  <Folder size={18} aria-hidden />
                  <span>{title}</span>
                </button>
                {counts(title, rows)}
              </div>
              {expanded && (
                <div className="am-children">
                  {secondary.map(([child, label]) => (
                    <div className="am-folder-row am-child" key={child}>
                      <span>{label}</span>
                      {counts(title + " / " + label, {
                        shown: rows.shown.filter((v) => subGroup(v) === child),
                        missed: rows.missed.filter(
                          (v) => subGroup(v) === child,
                        ),
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <p className="am-note">
          Text replies and Ruby results are from before the appointment. No text
          reply recorded includes texts with unknown delivery. Ruby folders use
          the latest recorded conversation; a later unanswered call doesn’t
          erase it.
        </p>
      </section>
      {selection && (
        <section
          className="am-people"
          ref={people}
          tabIndex={-1}
          aria-label="People in selected folder"
          aria-live="polite"
        >
          <div className="am-people-heading">
            <div>
              <h2>{selection.title}</h2>
              <p>
                {selection.rows.length}{" "}
                {selection.rows.length === 1 ? "appointment" : "appointments"} ·
                Most recent first
              </p>
            </div>
            <button
              className="am-icon"
              aria-label="Close selected folder"
              onClick={() => select(null)}
            >
              <X size={17} />
            </button>
          </div>
          {[...selection.rows]
            .sort(
              (a, b) => b.day.localeCompare(a.day) || (b.at ?? 0) - (a.at ?? 0),
            )
            .map((v) => (
              <Person key={v.id} v={v} report={r} />
            ))}
          {!selection.rows.length && (
            <p className="am-empty">
              No appointments in this folder for the selected dates.
            </p>
          )}
        </section>
      )}
      <footer>
        Counts use recorded attendance outcomes. Upcoming appointments,
        cancellations and disqualifications are excluded. Each appointment
        appears once in each breakdown.
        {r.business === "legal" &&
          " Repeat no-shows for the same client and firm count once in this period; the latest miss is shown."}
        <br />
        Updated {stamp(r.asOf, APP_TIMEZONE)} Sydney. Appointment times are
        local; * means Sydney is used where no time zone is set.
      </footer>
    </>
  );
}
