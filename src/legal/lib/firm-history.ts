import type { FirmNote } from "./firm-applications";
import type { FirmCall } from "./firm-calling";
import { firmEventTime, type FirmMessage } from "./firm-conversations";

export type HistoryEntry = {
  id: string;
  at: string;
  type: "note" | "activity" | "call" | "text";
  label: string;
  by?: string;
  body: string;
};

export function noteAuthor(note: FirmNote) {
  if (note.author_name) return note.author_name;
  if (note.firm_call_id) return "Automatic call notes";
  return note.kind === "user" ? "Author not recorded" : undefined;
}

export function firmHistory(
  notes: FirmNote[],
  calls: FirmCall[],
  messages: FirmMessage[],
) {
  const entries: HistoryEntry[] = [
    ...notes.map(
      (n): HistoryEntry => ({
        id: "note-" + n.id,
        at: n.created_at,
        type: n.kind === "user" || n.firm_call_id ? "note" : "activity",
        label: n.firm_call_id
          ? "Call note"
          : n.kind === "user"
            ? "Internal note"
            : "Activity",
        by: noteAuthor(n),
        body: n.body,
      }),
    ),
    ...calls.map(
      (c): HistoryEntry => ({
        id: "call-" + c.id,
        at: c.created_at,
        type: "call",
        label: c.direction === "inbound" ? "Incoming call" : "Outgoing call",
        body:
          c.status.replaceAll("-", " ") +
          (c.duration_seconds != null ? " · " + c.duration_seconds + "s" : ""),
      }),
    ),
    ...messages.map(
      (m): HistoryEntry => ({
        id: "text-" + m.id,
        at: m.created_at,
        type: "text",
        label: m.direction === "inbound" ? "Incoming text" : "Outgoing text",
        body: m.body,
      }),
    ),
  ];
  return entries.sort(
    (a, b) =>
      firmEventTime(b.at).localeCompare(firmEventTime(a.at)) ||
      a.id.localeCompare(b.id),
  );
}

// Quote an existing line or sentence. Prefer an explicitly labelled takeaway
// in a long note. The complete, original note stays available beside it.
export function firmNotePreview(body: string): string {
  const text = body.trim();
  if (text.length <= 155 && !text.includes("\n")) return text;
  const sentences = text
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9“"])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const takeaway =
    /\b(?:summary|key points?|takeaways?|main issues?|blockers?|concerns?|decision)\s*:\s*\S/i;
  const line =
    sentences.find((s) => takeaway.test(s)) ??
    sentences.find(
      (s) => !s.endsWith(":") && s !== "Call notes (AI-generated)",
    ) ??
    sentences[0] ??
    "";
  return line.length <= 175
    ? line
    : line.slice(0, 172).replace(/\s+\S*$/, "") + "…";
}
