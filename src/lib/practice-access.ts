import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// The route check is for navigation. Recheck on every actual call and recording request.
export async function canPractise(db: SupabaseClient<Database>, uid: string): Promise<boolean> {
  const { data: role, error } = await db.rpc("training_staff_role" as never);
  if (error || !uid) return false;
  if (role === "admin") return true;
  if (role !== "rep") return false;
  const grade = await db.from("rep_quiz_progress").select("passed").eq("user_id", uid).maybeSingle();
  return !grade.error && grade.data?.passed === true;
}

export const practiceRecordingInput = z.object({
  conversationId: z.string().min(1).max(200).regex(/^[a-zA-Z0-9_-]+$/),
  durationSeconds: z.number().int().min(0).max(60 * 60).optional(),
});
