import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { FirmApplication, FirmNote } from "@/legal/lib/firm-applications";
import type { FirmCall } from "@/legal/lib/firm-calling";
import { saveDealNote } from "@/legal/lib/firm-deal-store";
import { firmHistory } from "@/legal/lib/firm-history";
import type { useFirmConversationHistory } from "./FirmConversation";

export type FirmHistoryProps = {
  app: FirmApplication;
  notes: FirmNote[];
  editable?: boolean;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onDraftChange?: (dirty: boolean) => void;
  calls?: FirmCall[];
  callHistory?: ReactNode;
  conversation?: ReturnType<typeof useFirmConversationHistory>;
};

const PAGE = 4;
const historyDate = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

export function NoteTime({ at }: { at: string }) {
  return <time dateTime={at}>{historyDate.format(new Date(at))}</time>;
}

export function FirmDealHistory({
  app,
  notes,
  editable,
  loading,
  error,
  onRetry,
  onDraftChange,
  calls,
  callHistory,
  conversation,
  pinnedNote,
}: FirmHistoryProps & { pinnedNote?: ReactNode }) {
  const client = useQueryClient();
  const [filter, setFilter] = useState("All");
  const [visible, setVisible] = useState(PAGE);
  const [draft, setDraft] = useState("");
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const attempt = useRef<{ id: string; body: string } | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    onDraftChange?.(saving || !!draft.trim());
  }, [draft, saving, onDraftChange]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailure("");
    if (attempt.current?.body !== body)
      attempt.current = { id: crypto.randomUUID(), body };
    try {
      await saveDealNote(app, attempt.current.id, body, false);
      setDraft("");
      attempt.current = null;
      setFilter("All");
      setVisible(PAGE);
      await Promise.all(
        [
          ["firm-application-notes", app.id],
          ["firm-note-summaries"],
          ["firm-applications"],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
      toast.success("Note added");
    } catch (err) {
      setFailure(
        err instanceof Error
          ? err.message
          : "Could not save. Your note is still here.",
      );
    } finally {
      setSaving(false);
      busy.current = false;
    }
  };

  const rows = firmHistory(
    notes,
    calls ?? [],
    conversation?.messages ?? [],
  ).filter(
    (row) =>
      filter === "All" ||
      (filter === "Notes" ? row.type === "note" : row.type === "text"),
  );
  const filters = [
    "All",
    "Notes",
    ...(conversation ? ["Texts"] : []),
    ...(callHistory ? ["Calls"] : []),
  ];
  const textsVisible =
    !!conversation && (filter === "All" || filter === "Texts");
  const notesVisible = filter === "All" || filter === "Notes";
  const pending =
    (notesVisible && loading) || (textsVisible && conversation.query.isLoading);
  const failed =
    (notesVisible && error) || (textsVisible && conversation.query.error);
  return (
    <section className="deal-history" aria-label="Notes & history">
      <h4>Notes &amp; history</h4>
      {editable && (
        <form className="deal-note-form" onSubmit={save}>
          <textarea
            aria-label="Internal note"
            placeholder="Write an internal note…"
            rows={2}
            maxLength={12000}
            value={draft}
            readOnly={saving}
            onChange={(e) => {
              setDraft(e.target.value);
              setFailure("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button
            type="submit"
            className="deal-primary"
            disabled={saving || !draft.trim()}
          >
            {saving ? "Adding…" : "Add note"}
          </button>
          {failure && (
            <p role="alert" className="deal-error">
              {failure}
            </p>
          )}
        </form>
      )}
      {pinnedNote}
      <div
        className="deal-history-filters"
        role="group"
        aria-label="Filter history"
      >
        {filters.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === filter}
            onClick={() => {
              setFilter(name);
              setVisible(PAGE);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {filter === "Calls" ? (
        callHistory
      ) : (
        <>
          {pending && <p role="status">Loading history…</p>}
          {notesVisible && error && (
            <p role="alert">
              Could not load notes. <button onClick={onRetry}>Retry</button>
            </p>
          )}
          {textsVisible && conversation.query.error && (
            <p role="alert">
              Could not load texts.{" "}
              <button onClick={() => void conversation.query.refetch()}>
                Retry
              </button>
            </p>
          )}
          {!pending && !failed && !rows.length && (
            <p className="deal-empty">
              {filter === "Notes"
                ? "No notes yet."
                : filter === "Texts"
                  ? "No texts yet."
                  : "No history yet."}
            </p>
          )}
          <ol className="deal-events">
            {rows.slice(0, visible).map((row) => (
              <li key={row.id}>
                <article>
                  <header>
                    <strong>{row.label}</strong>
                    {row.by && <span> · {row.by}</span>}
                  </header>
                  <NoteTime at={row.at} />
                  {row.body.length > 230 || row.body.split("\n").length > 4 ? (
                    <details>
                      <summary>
                        <span>
                          {row.body.replace(/\s+/g, " ").slice(0, 150)}…
                        </span>{" "}
                        <b className="when-closed">Read full entry</b><b className="when-open">Show less</b>
                      </summary>
                      <p>{row.body}</p>
                    </details>
                  ) : (
                    <p>{row.body}</p>
                  )}
                </article>
              </li>
            ))}
          </ol>
          {rows.length > visible && (
            <button
              className="deal-history-more"
              onClick={() => setVisible((n) => n + PAGE)}
            >
              Show older entries
            </button>
          )}
          {textsVisible &&
            conversation.query.data?.hasMore &&
            conversation.more && (
              <button
                className="deal-history-more"
                disabled={conversation.loadingOlder}
                onClick={() => void conversation.loadOlder()}
              >
                Load earlier texts
              </button>
            )}
        </>
      )}
    </section>
  );
}
