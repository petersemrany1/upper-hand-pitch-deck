import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  LISTEN_MODULE_SLUG,
  MODEL_REP_ID,
  listenedCount,
  pickModelCalls,
  type BookedLead,
  type ModelCall,
  type RecordedCall,
} from "@/lib/learn-calls";

export type LearnProgress = { name: string; listened: number; total: number; lastAt: string | null };

async function loadModelCalls(): Promise<ModelCall[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: leads, error } = await supabaseAdmin
    .from("meta_leads")
    .select("id, first_name, deposit_paid_at")
    .eq("status", "booked_deposit_paid")
    .not("deposit_paid_at", "is", null)
    .order("deposit_paid_at", { ascending: false })
    .limit(80);
  if (error) throw new Error("Could not load bookings");
  const ids = (leads ?? []).map((l) => l.id);
  if (!ids.length) return [];
  const { data: calls, error: callErr } = await supabaseAdmin
    .from("call_records")
    .select("id, lead_id, rep_id, called_at, duration_seconds, recording_url")
    .in("lead_id", ids)
    .eq("direction", "outbound")
    .not("recording_url", "is", null)
    .limit(2000);
  if (callErr) throw new Error("Could not load recordings");
  return pickModelCalls((leads ?? []) as BookedLead[], (calls ?? []) as RecordedCall[]);
}

/** Nina's latest booking calls, what this person has listened to, and (admins) everyone's progress. */
export const listModelCalls = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = (context.claims?.email as string | undefined)?.toLowerCase() ?? "";
    const { data: me } = await supabaseAdmin
      .from("sales_reps").select("id, role, is_active").ilike("email", email).maybeSingle();
    if (!me?.is_active) throw new Error("Sales team only");

    const calls = await loadModelCalls();
    const ids = calls.map((c) => c.id);
    const { data: mine } = await supabaseAdmin
      .from("rep_module_progress").select("seen_beats")
      .eq("user_id", context.userId).eq("module_slug", LISTEN_MODULE_SLUG).maybeSingle();
    const listened = Array.isArray(mine?.seen_beats) ? (mine!.seen_beats as unknown[]).filter((x): x is string => typeof x === "string") : [];

    let progress: LearnProgress[] | null = null;
    if (me.role === "admin") {
      const { data: rows } = await supabaseAdmin
        .from("rep_module_progress").select("user_id, seen_beats, updated_at").eq("module_slug", LISTEN_MODULE_SLUG);
      const { data: reps } = await supabaseAdmin
        .from("sales_reps").select("id, name, email, role").eq("is_active", true);
      // Progress rows are keyed by login; reps by email.
      const byEmail = new Map<string, { seen_beats: unknown; updated_at: string }>();
      for (const p of rows ?? []) {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(p.user_id as string);
        const e = u?.user?.email?.toLowerCase();
        if (e) byEmail.set(e, { seen_beats: p.seen_beats, updated_at: p.updated_at as string });
      }
      progress = [];
      for (const r of reps ?? []) {
        if (r.id === MODEL_REP_ID || r.role === "admin" || !r.email) continue;
        const row = byEmail.get(r.email.toLowerCase());
        progress.push({ name: r.name, listened: listenedCount(ids, row?.seen_beats), total: ids.length, lastAt: row?.updated_at ?? null });
      }
    }
    return { calls, listened, progress };
  });

/** Records that the signed-in person listened to one of the model calls. */
export const markModelCallListened = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ callId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("rep_module_progress").select("seen_beats")
      .eq("user_id", context.userId).eq("module_slug", LISTEN_MODULE_SLUG).maybeSingle();
    const seen = new Set(Array.isArray(row?.seen_beats) ? (row!.seen_beats as unknown[]).filter((x): x is string => typeof x === "string") : []);
    seen.add(data.callId);
    const { error } = await supabaseAdmin.from("rep_module_progress").upsert(
      { user_id: context.userId, module_slug: LISTEN_MODULE_SLUG, seen_beats: Array.from(seen), updated_at: new Date().toISOString() },
      { onConflict: "user_id,module_slug" },
    );
    if (error) throw new Error("Could not save");
    return { listened: Array.from(seen) };
  });
