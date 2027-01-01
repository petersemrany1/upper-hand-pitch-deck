import { useState } from "react";
import {
  choices,
  dateLabel,
  selectedDates,
  validSpan,
  type Choice,
  type Span,
} from "@/lib/sales-manager/period";

export type Selection = { label: Exclude<Choice, "Custom dates"> } | { label: "Custom dates"; dates: Span };
export const datesFor = (choice: Selection, today: string) =>
  choice.label === "Custom dates" ? choice.dates : selectedDates(choice.label, today);

export function BusinessDates({
  today,
  choice,
  change,
}: {
  today: string;
  choice: Selection;
  change: (value: Selection) => void;
}) {
  const active = datesFor(choice, today);
  const [draft, setDraft] = useState<Span | null>(null);
  const valid = draft && validSpan(draft, today);
  return (
    <div className="oh-dates">
      <h2>Sales &amp; marketing</h2>
      <span>{dateLabel(active)}</span>
      <select
        aria-label="Sales and marketing period"
        value={draft ? "Custom dates" : choice.label}
        onChange={(e) => {
          const label = e.target.value as Choice;
          if (label === "Custom dates") return setDraft(active);
          setDraft(null);
          change({ label });
        }}
      >
        {choices.map((label) => (
          <option key={label}>{label}</option>
        ))}
      </select>
      {choice.label === "Custom dates" && !draft && (
        <button type="button" onClick={() => setDraft(active)}>
          Edit dates
        </button>
      )}
      {draft && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            change({ label: "Custom dates", dates: draft });
            setDraft(null);
          }}
        >
          <label>
            From{" "}
            <input
              type="date"
              max={today}
              required
              value={draft.from}
              onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            />
          </label>
          <label>
            To{" "}
            <input
              type="date"
              max={today}
              required
              value={draft.through}
              onChange={(e) => setDraft({ ...draft, through: e.target.value })}
            />
          </label>
          <button type="button" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button type="submit" disabled={!valid}>
            Apply
          </button>
          {!valid && <span role="alert">Choose up to 366 days ending today or earlier.</span>}
        </form>
      )}
    </div>
  );
}
