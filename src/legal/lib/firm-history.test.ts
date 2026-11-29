import { expect, test } from "bun:test";
import type { FirmNote } from "./firm-applications";
import type { FirmMessage } from "./firm-conversations";
import { firmHistory, noteAuthor } from "./firm-history";

const note: FirmNote = {
  id: "n",
  application_id: "f",
  kind: "user",
  body: "Call after lunch",
  created_at: "2026-11-29T15:05:00.123456+11:00",
};
test("keeps the recorded writer and timestamp and leaves legacy notes unattributed", () => {
  const [entry] = firmHistory([{ ...note, author_name: "Sam" }], [], []);
  expect(entry.by).toBe("Sam");
  expect(entry.at).toBe(note.created_at);
  expect(noteAuthor(note)).toBe("Author not recorded");
  expect(noteAuthor({ ...note, kind: "system" })).toBeUndefined();
  expect(noteAuthor({ ...note, kind: "system", firm_call_id: "c" })).toBe(
    "Automatic call notes",
  );
});
test("merges notes and communications by instant, preserving sub-millisecond order", () => {
  const message: FirmMessage = {
    id: "m",
    application_id: "f",
    direction: "inbound",
    phone: "",
    local_number: null,
    status: "received",
    error_code: null,
    body: "Yes",
    reviewed_at: null,
    created_at: "2026-11-29T04:05:00.123457Z",
  };
  const activity = {
    ...note,
    id: "s",
    kind: "system" as const,
    created_at: "2026-11-28T00:00:00Z",
  };
  const rows = firmHistory([activity, note], [], [message]);
  expect(rows.map((r) => r.type)).toEqual(["text", "note", "activity"]);
  expect(rows[0].label).toBe("Incoming text");
});
