import { legalDb } from "@/lib/legal/client";
import { collectPages } from "./collect-pages";
import type { FirmApplication } from "./firm-applications";
import type { MeetingState } from "./firm-deal";

export type TeamMember = { id: string; name: string; is_active: boolean };
export type DealTask = {
  id: string;
  application_id: string;
  title: string;
  due_at: string;
  assignee_id: string | null;
  completed_at: string | null;
};
export function fetchDealApplications() {
  return collectPages<FirmApplication>((from, to) =>
    legalDb()
      .from("legal_crm_firm_overview")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}
export async function fetchDealTeam(): Promise<TeamMember[]> {
  const { data, error } = await legalDb().rpc("legal_crm_firm_team");
  if (error) throw error;
  return data ?? [];
}
export function fetchDealTasks(id: string) {
  return collectPages<DealTask>((from, to) =>
    legalDb()
      .from("legal_crm_firm_tasks")
      .select("id,application_id,title,due_at,assignee_id,completed_at")
      .eq("application_id", id)
      .order("due_at")
      .order("id")
      .range(from, to),
  );
}
export async function saveDealNote(
  app: FirmApplication,
  id: string,
  body: string,
  pin: boolean,
) {
  if (!app.crm_ready) {
    const { error } = await legalDb().from("firm_application_notes").upsert(
      { id, application_id: app.id, body, kind: "user" }, { onConflict: "id", ignoreDuplicates: true }
    );
    if (error) throw error;
    return;
  }
  const { error } = await legalDb().rpc("legal_crm_save_firm_note", {
    p_firm: app.id,
    p_id: id,
    p_body: body,
    p_pin: pin,
    p_previous: app.crm_pin_id ?? null,
  });
  if (error) throw error;
}
type DealPatch = {
  crm_owner_id?: string | null;
  crm_pin_id?: string | null;
  crm_meeting_at?: string;
  crm_meeting_state?: MeetingState;
  crm_meeting_zone?: string;
};
export async function updateDeal(app: FirmApplication, patch: DealPatch) {
  let q = legalDb().from("firm_applications").update(patch).eq("id", app.id);
  for (const key of Object.keys(patch) as (keyof DealPatch)[]) {
    const value = app[key];
    q = value == null ? q.is(key, null) : q.eq(key, value);
  }
  if ("crm_meeting_at" in patch)
    q = app.calendly_start_at
      ? q.eq("calendly_start_at", app.calendly_start_at)
      : q.is("calendly_start_at", null);
  const { data, error } = await q.select("id").maybeSingle();
  if (error) throw error;
  if (!data)
    throw new Error(
      "This deal changed. Reopen the editor to see the latest details.",
    );
}
export async function saveDealTask(task: DealTask, original?: DealTask) {
  const db = legalDb().from("legal_crm_firm_tasks");
  if (!original) {
    const { error } = await db.upsert(task, {
      onConflict: "id",
      ignoreDuplicates: true,
    });
    if (error) throw error;
    return;
  }
  let q = db
    .update({
      title: task.title,
      assignee_id: task.assignee_id,
      due_at: task.due_at,
      completed_at: task.completed_at,
    })
    .eq("id", original.id)
    .eq("application_id", original.application_id)
    .eq("title", original.title)
    .eq("due_at", original.due_at);
  for (const k of ["assignee_id", "completed_at"] as const)
    q = original[k] ? q.eq(k, original[k]) : q.is(k, null);
  const { error, data } = await q.select("id").maybeSingle();
  if (error) throw error;
  if (!data)
    throw new Error("This task changed. Reopen it to see the latest version.");
}
