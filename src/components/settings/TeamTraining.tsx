import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listRepTrainingProgress } from "@/lib/training-progress-admin.functions";
import { TRAINING_MODULES as hairModules } from "@/lib/training-modules";
import { TRAINING_MODULES as legalModules } from "@/legal/lib/training/registry";
import { loadTeamProgress } from "@/legal/components/settings/training-card";
import { formatSydney } from "@/legal/lib/timezone";
import { peopleByLogin } from "@/lib/settings-people";

type Course = {
  id: string;
  name: string;
  email: string | null;
  completed: string[];
  quiz: string;
  lastActivity?: string | null;
  dates?: Record<string, string | null>;
};
async function hairTraining(): Promise<Course[]> {
  const r = await listRepTrainingProgress();
  if (!r.success) throw new Error(r.error);
  return r.rows
    .filter((p) => p.email && p.is_active)
    .map((p) => ({
      id: p.rep_id,
      name: p.name,
      email: p.email,
      completed: p.completed_modules,
      quiz:
        p.quiz_attempts || p.quiz_passed
          ? (p.quiz_passed ? "Passed" : "Best score") +
            " · " +
            p.quiz_best_score +
            "%"
          : "Not started",
    }));
}
async function legalTraining(): Promise<Course[]> {
  return (await loadTeamProgress()).map((p) => ({
    id: p.userId,
    name: p.name,
    email: p.email,
    completed: Object.keys(p.done),
    dates: p.done,
    lastActivity: p.lastActivity,
    quiz:
      p.quiz && (p.quiz.attempts || p.quiz.passed)
        ? (p.quiz.passed ? "Passed" : "Best score") +
          " · " +
          p.quiz.best +
          "/" +
          p.quiz.total +
          " · " +
          p.quiz.attempts +
          " attempts"
        : "Not started",
  }));
}
type Module = { slug: string; title: string };
function progress(
  course: Course | undefined,
  modules: readonly Module[],
  status: string,
) {
  if (status === "error") return "Unavailable";
  if (status === "pending") return "Loading…";
  if (!course) return "No training record";
  const done = modules.filter((m) => course.completed.includes(m.slug)).length;
  if (done === modules.length)
    return "Complete · " + done + "/" + modules.length;
  return done ? done + "/" + modules.length + " complete" : "Not started";
}
function Modules({
  course,
  modules,
  business,
}: {
  course: Course;
  modules: readonly Module[];
  business: string;
}) {
  return (
    <div className="settings-access">
      <h4>{business}</h4>
      <p>Quiz · {course.quiz}</p>
      {course.lastActivity && (
        <p>Last activity · {formatSydney(course.lastActivity)}</p>
      )}
      <ul>
        {modules.map((m) => (
          <li key={m.slug}>
            {course.completed.includes(m.slug) ? "✓" : "○"} {m.title}
            {course.dates?.[m.slug] &&
              " · " +
                formatSydney(course.dates[m.slug]!, { dateStyle: "medium" })}
          </li>
        ))}
      </ul>
    </div>
  );
}
export function TeamTraining({
  hair,
  legal,
}: {
  hair: boolean;
  legal: boolean;
}) {
  const h = useQuery({
    queryKey: ["settings-hair-training"],
    queryFn: hairTraining,
    enabled: hair,
  });
  const l = useQuery({
    queryKey: ["settings-legal-training"],
    queryFn: legalTraining,
    enabled: legal,
  });
  const [open, setOpen] = useState("");
  const rows = peopleByLogin(
    hair ? (h.data ?? []) : [],
    legal ? (l.data ?? []) : [],
  );
  return (
    <section className="settings-card">
      <h3>Training progress</h3>
      {hair && h.isError && (
        <p role="alert">
          Hair Transplants training could not load.{" "}
          <button onClick={() => h.refetch()}>Retry</button>
        </p>
      )}
      {legal && l.isError && (
        <p role="alert">
          Legal training could not load.{" "}
          <button onClick={() => l.refetch()}>Retry</button>
        </p>
      )}
      {((hair && h.isPending) || (legal && l.isPending)) && (
        <p role="status">Loading training…</p>
      )}
      <div className="settings-table">
        <table>
          <thead>
            <tr>
              <th>Team member</th>
              {hair && <th>Hair Transplants</th>}
              {legal && <th>Legal</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <Fragment key={p.key}>
                <tr>
                  <th scope="row">
                    <button
                      className="settings-link"
                      aria-expanded={open === p.key}
                      onClick={() => setOpen(open === p.key ? "" : p.key)}
                    >
                      {p.name}
                    </button>
                  </th>
                  {hair && <td>{progress(p.hair, hairModules, h.status)}</td>}
                  {legal && (
                    <td>{progress(p.legal, legalModules, l.status)}</td>
                  )}
                </tr>
                {open === p.key && (
                  <tr>
                    <td colSpan={1 + Number(hair) + Number(legal)}>
                      <div className="settings-access-grid">
                        {p.hair && (
                          <Modules
                            business="Hair Transplants"
                            course={p.hair}
                            modules={hairModules}
                          />
                        )}
                        {p.legal && (
                          <Modules
                            business="Legal"
                            course={p.legal}
                            modules={legalModules}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (!hair || h.isSuccess) && (!legal || l.isSuccess) && (
        <p>No active team members with training records.</p>
      )}
    </section>
  );
}
