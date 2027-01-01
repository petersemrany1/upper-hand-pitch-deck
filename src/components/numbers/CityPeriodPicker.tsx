import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
} from "lucide-react";
import type { CityPeriod } from "@/lib/city-periods";
import "./city-period-picker.css";

const fmt = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const date = (day: string) => fmt.format(new Date(day + "T12:00Z"));
function dates(from: string | undefined, to: string) {
  if (!from) return "Through " + date(to);
  return from === to ? date(to) : date(from) + " – " + date(to);
}

export function CityPeriodPicker({
  today,
  options,
  from,
  to,
  selected,
  onPick,
}: {
  today: string;
  options: CityPeriod[];
  from?: string;
  to: string;
  selected?: string;
  onPick: (period: CityPeriod) => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const current = options.find((p) =>
    selected ? selected === p.key : p.start === from && p.end === to,
  );
  const title = current?.label ?? "Custom dates";
  const apply = (p: CityPeriod) => {
    setOpen(false);
    onPick(p);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (value) setEditing(false);
        setOpen(value);
      }}
    >
      <Popover.Trigger
        className="cc-period"
        aria-label={"Date range, " + title + ", " + dates(from, to)}
      >
        <CalendarDays size={17} />
        <span>
          {title}
          <small>{dates(from, to)}</small>
        </span>
        <ChevronDown size={15} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          collisionPadding={10}
          sideOffset={7}
          className="cc-picker"
          aria-label="Date range"
        >
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (start && start <= end && end <= today)
                  apply({ key: "custom", label: "Custom dates", start, end });
              }}
            >
              <button
                type="button"
                className="cc-back"
                onClick={() => setEditing(false)}
              >
                <ArrowLeft size={15} /> Date ranges
              </button>
              <label>
                Start date
                <input
                  type="date"
                  value={start}
                  min="2000-01-01"
                  max={today}
                  onChange={(e) => setStart(e.target.value)}
                  required
                />
              </label>
              <label>
                End date
                <input
                  type="date"
                  value={end}
                  min={start || "2000-01-01"}
                  max={today}
                  onChange={(e) => setEnd(e.target.value)}
                  required
                />
              </label>
              <button
                type="submit"
                disabled={!start || !end || start > end || end > today}
              >
                Apply dates
              </button>
            </form>
          ) : (
            <>
              <div className="cc-picker-heading">
                Date range<span>Sydney time</span>
              </div>
              <div
                className="cc-options"
                onKeyDown={(e) => {
                  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key))
                    return;
                  const list = Array.from(
                    e.currentTarget.querySelectorAll("button"),
                  );
                  const i = list.indexOf(e.target as HTMLButtonElement);
                  e.preventDefault();
                  list[
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? list.length - 1
                        : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) %
                          list.length
                  ]?.focus();
                }}
              >
                {options.map((p) => (
                  <button
                    type="button"
                    key={p.key}
                    aria-pressed={current?.key === p.key}
                    className={
                      p.key === "today" || p.key === "all"
                        ? "cc-separate"
                        : undefined
                    }
                    onClick={() => apply(p)}
                  >
                    {p.label}
                    {current?.key === p.key && <Check size={16} />}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={!current}
                  onClick={() => {
                    setStart(from ?? today.slice(0, 7) + "-01");
                    setEnd(to);
                    setEditing(true);
                  }}
                >
                  Custom dates
                  <ChevronRight size={15} />
                </button>
              </div>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
