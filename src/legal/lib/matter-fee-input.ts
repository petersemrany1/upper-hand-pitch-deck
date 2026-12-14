import type { ChangeEvent } from "react";

import { formatMatterFeeInput } from "@/legal/lib/firm-matter-value";

/**
 * Re-format a fee field with thousands separators as the user types, keeping the
 * caret where it was. Shared by the discovery-call and pitch-deck calculators.
 */
export function updateFeeInput(
  event: ChangeEvent<HTMLInputElement>,
  setValue: (value: string) => void,
) {
  const input = event.currentTarget;
  const raw = input.value;
  const formatted = formatMatterFeeInput(raw);
  if (formatted !== raw) {
    const position = (offset: number) => {
      let remaining = raw.slice(0, offset).replace(/,/g, "").length;
      let index = 0;
      while (index < formatted.length && remaining > 0) {
        if (formatted[index] !== ",") remaining--;
        index++;
      }
      if (
        (event.nativeEvent as InputEvent).inputType === "deleteContentForward" &&
        formatted[index] === ","
      )
        index++;
      return index;
    };
    const start = position(input.selectionStart ?? raw.length);
    const end = position(input.selectionEnd ?? raw.length);
    const direction = input.selectionDirection ?? "none";
    // Apply both together so adding commas doesn't move the cursor to the end.
    input.value = formatted;
    input.setSelectionRange(start, end, direction);
  }
  setValue(formatted);
}
