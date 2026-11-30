import { useId, useRef } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/legal/components/ui/button";
import { Input } from "@/legal/components/ui/input";

export function HandoverCcFields({
  emails,
  onChange,
  disabled = false,
}: {
  emails: string[];
  onChange: (emails: string[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const rows = emails.length ? emails : [""];
  const focusRow = (index: number) =>
    requestAnimationFrame(() => inputs.current[index]?.focus());
  const addRow = () => {
    const empty = rows.findIndex((email) => !email.trim());
    if (empty >= 0) return focusRow(empty);
    onChange([...rows, ""]);
    focusRow(rows.length);
  };
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">CC recipients</legend>
      {rows.map((email, i) => (
        <div key={i} className="flex min-w-0 items-center gap-1">
          <label htmlFor={`${id}-${i}`} className="sr-only">
            CC email {i + 1}
          </label>
          <Input
            id={`${id}-${i}`}
            ref={(el) => {
              inputs.current[i] = el;
            }}
            type="text"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="min-w-0 flex-1"
            placeholder="Email address"
            value={email}
            onChange={(event) =>
              onChange(
                rows.map((value, j) => (j === i ? event.target.value : value)),
              )
            }
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text");
              if (!/[,;\r\n]/.test(pasted)) return;
              event.preventDefault();
              const input = event.currentTarget;
              const text =
                email.slice(0, input.selectionStart ?? 0) +
                pasted +
                email.slice(input.selectionEnd ?? email.length);
              const addresses = text
                .split(/[,;\r\n]+/)
                .map((value) => value.trim())
                .filter(Boolean);
              onChange([
                ...rows.slice(0, i),
                ...addresses,
                ...rows.slice(i + 1),
              ]);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                addRow();
              }
            }}
          />
          {(rows.length > 1 || email) && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove CC email ${i + 1}`}
              onClick={() => {
                onChange(rows.filter((_, j) => j !== i));
                focusRow(Math.max(0, Math.min(i, rows.length - 2)));
              }}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={addRow}>
        <Plus aria-hidden="true" /> Add another person
      </Button>
    </fieldset>
  );
}
