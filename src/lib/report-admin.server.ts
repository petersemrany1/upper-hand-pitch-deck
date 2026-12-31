import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { bookingActor } from "@/utils/booking-access.server";

// Require exactly one active, non-clinic staff actor from the signed session.
// Revalidate by immutable IDs and compare literal emails, never a pattern.
export async function assertReportAdmin(context: { userId: string; supabase: typeof supabaseAdmin }) {
  const actor = await bookingActor(context.supabase);
  if (!actor.id || actor.role !== "admin" || !context.userId) throw new Error("Forbidden");
  const [account, profile] = await Promise.all([
    supabaseAdmin.auth.admin.getUserById(context.userId),
    supabaseAdmin.from("sales_reps").select("id,email")
      .eq("id", actor.id).eq("role", "admin").eq("is_active", true).maybeSingle(),
  ]);
  const user = account.data?.user;
  const rep = profile.data;
  if (account.error || profile.error || !user?.email || user.id !== context.userId || !user.email_confirmed_at
    || user.is_anonymous || (user.banned_until && Date.parse(user.banned_until) > Date.now())
    || !rep?.email || rep.id !== actor.id || rep.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new Error("Forbidden");
  }
  return supabaseAdmin;
}
