import {
  FirmDealHistory,
  NoteTime,
  type FirmHistoryProps,
} from "./FirmDealHistory";
import { noteAuthor } from "@/legal/lib/firm-history";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  CheckSquare,
  FileText,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { FirmApplication, FirmNote } from "@/legal/lib/firm-applications";
import { stageLabel } from "@/legal/lib/firm-applications";
import type { FirmMessage } from "@/legal/lib/firm-conversations";
import {
  CRM_ZONES,
  SYDNEY,
  crmInstant,
  dealMeeting,
  dealTime,
  meetingLabel,
  wallTime,
  type MeetingState,
} from "@/legal/lib/firm-deal";
import {
  fetchDealTasks,
  fetchDealTeam,
  saveDealNote,
  saveDealTask,
  updateDeal,
  type DealTask,
  type TeamMember,
} from "@/legal/lib/firm-deal-store";

type Panel = "owner" | "meeting" | "notes" | "tasks";
type Props = { app: FirmApplication; notes: FirmNote[]; editable?: boolean };
function OwnerSelect({
  value,
  change,
  team,
}: {
  value: string;
  change: (v: string) => void;
  team: TeamMember[];
}) {
  return (
    <select value={value} onChange={(e) => change(e.target.value)}>
      <option value="">Unassigned</option>
      {team
        .filter((r) => r.is_active || r.id === value)
        .map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
    </select>
  );
}
export function FirmDealOverview({
  children,
  stageControl,
  ...history
}: FirmHistoryProps & { children?: ReactNode; stageControl?: ReactNode }) {
  const { app, notes, editable = false } = history;
  const [editor, setEditor] = useState<{
    panel: Panel;
    app: FirmApplication;
  } | null>(null);
  const m = dealMeeting(app);
  const dueAtMeeting = !!(
    app.crm_task_due &&
    m?.state === "scheduled" &&
    Date.parse(app.crm_task_due) === Date.parse(m.at)
  );
  const open = (panel: Panel) => setEditor({ panel, app });
  return (
    <section className="deal-overview" aria-label="Deal overview">
      <div className="deal-overview-heading">
        <div className="deal-stage">
          <small>Stage</small>
          {stageControl ?? <strong>{stageLabel(app.stage)}</strong>}
        </div>
        {app.crm_ready && (
          <button onClick={() => open("owner")} disabled={!editable}>
            <UserRound size={13} />
            {app.crm_owner_name
              ? "Owner · " + app.crm_owner_name
              : "Assign owner"}
          </button>
        )}
      </div>
      {app.crm_ready && (
        <div className="deal-schedule">
          <button
            className="deal-next-step"
            type="button"
            onClick={() => open("tasks")}
          >
            <CheckSquare size={16} />
            <span>
              <small>
                {app.crm_task_due && Date.parse(app.crm_task_due) < Date.now()
                  ? "Next step · overdue"
                  : "Next step"}
              </small>
              <strong>
                {app.crm_task_title ||
                  (editable ? "Set next step" : "No next step recorded")}
              </strong>
              {app.crm_task_due &&
                (!dueAtMeeting ||
                  app.crm_task_owner !== app.crm_owner_name) && (
                  <small>
                    {dueAtMeeting
                      ? "Due at meeting"
                      : "Due " + dealTime(app.crm_task_due)}
                    {app.crm_task_owner && " · " + app.crm_task_owner}
                  </small>
                )}
            </span>
          </button>
          <button
            type="button"
            onClick={() => open("meeting")}
            disabled={!editable}
          >
            <CalendarDays size={16} />
            <span>
              <small>{m ? meetingLabel(m) : "Appointment"}</small>
              <strong>{m ? dealTime(m.at, m.zone) : "Set meeting time"}</strong>
              {m && m.zone !== SYDNEY && (
                <small>{dealTime(m.at, SYDNEY, false)}</small>
              )}
            </span>
          </button>
        </div>
      )}
      <FirmDealHistory {...history}>
        {app.crm_ready && notes.length > 0 && (
          <button
            type="button"
            className="deal-manage"
            onClick={() => open("notes")}
          >
            {editable ? "Manage pinned notes" : "View saved notes"}
          </button>
        )}
        {children}
      </FirmDealHistory>
      {editor && (
        <DealEditor
          key={editor.panel}
          panel={editor.panel}
          app={editor.app}
          notes={notes}
          editable={editable}
          onClose={() => setEditor(null)}
        />
      )}
    </section>
  );
}
export function DealEditor({
  panel,
  app,
  notes,
  editable,
  onClose,
}: Props & { panel: Panel; onClose: () => void }) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const initialMeeting = dealMeeting(app);
  const [owner, setOwner] = useState(app.crm_owner_id ?? "");
  const [zone, setZone] = useState(initialMeeting?.zone ?? SYDNEY);
  const [state, setState] = useState<MeetingState>(
    initialMeeting?.state ?? "scheduled",
  );
  const [text, setText] = useState("");
  const [pin, setPin] = useState(!app.crm_pin_id);
  const [noteKey, setNoteKey] = useState(() => crypto.randomUUID());
  const [taskKey, setTaskKey] = useState(() => crypto.randomUUID());
  const [editing, setEditing] = useState<DealTask>();
  const [taskTitle, setTaskTitle] = useState("");
  const [assignee, setAssignee] = useState(app.crm_owner_id ?? "");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const busy = useRef(false);
  const team = useQuery({
    queryKey: ["firm-deal-team"],
    queryFn: fetchDealTeam,
    enabled: panel === "tasks" || panel === "owner",
  });
  const tasks = useQuery({
    queryKey: ["firm-deal-tasks", app.id],
    queryFn: () => fetchDealTasks(app.id),
    enabled: panel === "tasks",
  });
  const title = {
    notes: "Deal notes",
    tasks: "Follow-up tasks",
    owner: "Deal owner",
    meeting: "CRM appointment",
  }[panel];
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  const refresh = () =>
    Promise.all(
      [
        ["firm-applications"],
        ["firm-application-notes", app.id],
        ["firm-note-summaries"],
        ["firm-deal-tasks", app.id],
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  const run = async (work: () => Promise<void>, after: () => void) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailure("");
    try {
      await work();
      await refresh();
      after();
      toast.success("Saved");
    } catch (e) {
      setFailure((e as Error).message || "Could not save this change.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const resetTask = () => {
    setEditing(undefined);
    setTaskKey(crypto.randomUUID());
    setTaskTitle("");
    setAssignee(app.crm_owner_id ?? "");
  };
  const editTask = (t: DealTask) => {
    setEditing(t);
    setTaskTitle(t.title);
    setAssignee(t.assignee_id ?? "");
  };
  const save = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const localTime = String(
      new FormData(ev.currentTarget).get("localTime") ?? "",
    );
    if (panel === "owner")
      void run(() => updateDeal(app, { crm_owner_id: owner || null }), onClose);
    if (panel === "meeting")
      void run(
        () =>
          updateDeal(app, {
            crm_meeting_at: crmInstant(localTime, zone),
            crm_meeting_zone: zone,
            crm_meeting_state: state,
          }),
        onClose,
      );
    if (panel === "notes")
      void run(() => saveDealNote(app, noteKey, text.trim(), pin), onClose);
    if (panel === "tasks")
      void run(
        () =>
          saveDealTask(
            {
              id: editing?.id ?? taskKey,
              application_id: app.id,
              title: taskTitle.trim(),
              due_at: crmInstant(localTime, SYDNEY),
              assignee_id: assignee || null,
              completed_at: editing?.completed_at ?? null,
            },
            editing,
          ),
        resetTask,
      );
  };
  const useLatest = () => {
    const messages =
      client.getQueryData<{ messages: FirmMessage[] }>([
        "firm-conversation",
        app.id,
      ])?.messages ?? [];
    const msg = messages
      .filter((m) => m.direction === "inbound")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const last = notes.find((n) => n.kind === "user");
    const draft = [
      msg && "Last reply · " + dealTime(msg.created_at) + "\n" + msg.body,
      last && "Previous note · " + dealTime(last.created_at) + "\n" + last.body,
    ]
      .filter(Boolean)
      .join("\n\n");
    if (draft) {
      setText(draft.slice(0, 12000));
      setNoteKey(crypto.randomUUID());
    } else setFailure("There is no saved reply or staff note to use yet.");
  };
  return (
    <dialog
      ref={dialog}
      className="deal-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy.current) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          aria-label="Close editor"
        >
          <X size={18} />
        </button>
      </header>
      <div className="deal-dialog-body">
        {failure && (
          <p className="deal-error" role="alert">
            {failure}
          </p>
        )}
        {team.isError && (
          <p role="alert">
            Could not load the team.{" "}
            <button onClick={() => void team.refetch()}>Retry</button>
          </p>
        )}
        {panel === "tasks" && (
          <section aria-label="Task list">
            {tasks.isLoading && <p>Loading tasks…</p>}
            {tasks.isError && (
              <button onClick={() => void tasks.refetch()}>
                Could not load tasks · Retry
              </button>
            )}
            {tasks.data?.length === 0 && <p>No tasks yet.</p>}
            {[...(tasks.data ?? [])]
              .sort(
                (a, b) => Number(!!a.completed_at) - Number(!!b.completed_at),
              )
              .map((t) => (
                <article className="deal-item" key={t.id}>
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.completed_at
                        ? "Completed"
                        : Date.parse(t.due_at) < Date.now()
                          ? "Overdue"
                          : "Due"}{" "}
                      · {dealTime(t.due_at)} ·{" "}
                      {team.data?.find((r) => r.id === t.assignee_id)?.name ??
                        "Unassigned"}
                    </small>
                  </div>
                  {editable && (
                    <div className="deal-links">
                      {!t.completed_at && (
                        <button disabled={saving} onClick={() => editTask(t)}>
                          Edit
                        </button>
                      )}
                      <button
                        disabled={saving}
                        onClick={() =>
                          void run(
                            () =>
                              saveDealTask(
                                {
                                  ...t,
                                  completed_at: t.completed_at
                                    ? null
                                    : new Date().toISOString(),
                                },
                                t,
                              ),
                            resetTask,
                          )
                        }
                      >
                        {t.completed_at ? "Reopen" : "Complete"}
                      </button>
                    </div>
                  )}
                </article>
              ))}
          </section>
        )}
        {editable && (
          <form onSubmit={save}>
            {panel === "owner" && (
              <label>
                Assigned to
                <OwnerSelect
                  team={team.data ?? []}
                  value={owner}
                  change={setOwner}
                />
              </label>
            )}
            {panel === "meeting" && (
              <>
                <label>
                  Date and time
                  <input
                    required
                    type="datetime-local"
                    name="localTime"
                    defaultValue={
                      initialMeeting
                        ? wallTime(initialMeeting.at, initialMeeting.zone)
                        : ""
                    }
                  />
                </label>
                <label>
                  Meeting time zone
                  <select
                    value={zone}
                    onChange={(e) => setZone(e.target.value)}
                  >
                    {Object.entries(CRM_ZONES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Meeting status
                  <select
                    value={state}
                    onChange={(e) => setState(e.target.value as MeetingState)}
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </label>
                <small>
                  Saves the agreed time in this CRM. Calendar invitations are
                  managed separately.
                </small>
              </>
            )}
            {panel === "notes" && (
              <>
                <label>
                  Internal note
                  <textarea
                    autoFocus
                    rows={5}
                    required
                    maxLength={12000}
                    placeholder="What happened, what matters, and what happens next?"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
                <div className="deal-links">
                  <label className="deal-check">
                    <input
                      type="checkbox"
                      checked={pin}
                      onChange={(e) => setPin(e.target.checked)}
                    />
                    Pin to overview
                  </label>
                  {!text && (
                    <button type="button" onClick={useLatest}>
                      Use recent activity
                    </button>
                  )}
                </div>
              </>
            )}
            {panel === "tasks" && (
              <>
                <label>
                  {editing ? "Edit task" : "New task"}
                  <input
                    maxLength={200}
                    required
                    placeholder="What needs to happen?"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                  />
                </label>
                <div className="deal-form-row">
                  <label>
                    Assigned to
                    <OwnerSelect
                      team={team.data ?? []}
                      value={assignee}
                      change={setAssignee}
                    />
                  </label>
                  <label>
                    Due · Sydney time
                    <input
                      required
                      type="datetime-local"
                      key={editing?.id ?? taskKey}
                      name="localTime"
                      defaultValue={
                        editing ? wallTime(editing.due_at, SYDNEY) : ""
                      }
                    />
                  </label>
                </div>
              </>
            )}
            <div className="deal-links">
              <button
                className="deal-primary"
                disabled={
                  saving ||
                  ((panel === "tasks" || panel === "owner") &&
                    !team.isSuccess) ||
                  (panel === "notes" && !text.trim()) ||
                  (panel === "tasks" && !taskTitle.trim())
                }
              >
                {saving
                  ? "Saving…"
                  : panel === "notes"
                    ? "Save note"
                    : panel === "tasks"
                      ? editing
                        ? "Save task"
                        : "Add task"
                      : "Save changes"}
              </button>
              {editing && (
                <button type="button" disabled={saving} onClick={resetTask}>
                  Cancel edit
                </button>
              )}
            </div>
          </form>
        )}
        {panel === "notes" && (
          <section aria-label="Saved notes">
            <h3>
              <FileText size={15} /> Notes & activity
            </h3>
            {notes.length === 0 && <p>No notes recorded yet.</p>}
            {[...notes]
              .sort(
                (a, b) =>
                  Number(b.id === app.crm_pin_id) -
                  Number(a.id === app.crm_pin_id),
              )
              .map((n) => (
                <article className="deal-item deal-note" key={n.id}>
                  <small>
                    {n.id === app.crm_pin_id ? "Pinned · " : ""}
                    {n.kind === "system" ? "Activity" : "Note"} ·{" "}
                    {noteAuthor(n) && noteAuthor(n) + " · "}
                    <NoteTime at={n.created_at} />
                  </small>
                  <p>{n.body}</p>
                  {editable && (
                    <div className="deal-links">
                      <button
                        disabled={saving}
                        onClick={() =>
                          void run(
                            () =>
                              updateDeal(app, {
                                crm_pin_id:
                                  n.id === app.crm_pin_id ? null : n.id,
                              }),
                            onClose,
                          )
                        }
                      >
                        {n.id === app.crm_pin_id ? "Unpin" : "Pin this note"}
                      </button>
                      {n.id === app.crm_pin_id && (
                        <button
                          disabled={saving}
                          onClick={() => {
                            setText(n.body);
                            setPin(true);
                            setNoteKey(crypto.randomUUID());
                            dialog.current?.querySelector("textarea")?.focus();
                          }}
                        >
                          Edit pinned note
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
          </section>
        )}
      </div>
    </dialog>
  );
}
