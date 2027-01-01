import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { resolveAllowedTabs } from "@/lib/tab-access";

type StaffContext = { userId: string; supabase: typeof supabaseAdmin };

// Use the signed-in session to select the staff ID. A current account, active
// matching profile and page entitlement are required before any privileged work.
export async function requireStaffPage(context: StaffContext, page: "phone" | "recordings") {
  const uid = context.userId;
  if (!uid) throw new Error("Staff access required");
  const actor = await context.supabase.rpc("current_sales_rep_id");
  if (actor.error || !actor.data) throw new Error("Staff access required");
  const [account, profile, clinic] = await Promise.all([
    supabaseAdmin.auth.admin.getUserById(uid),
    supabaseAdmin.from("sales_reps").select("id,email,role,allowed_tabs")
      .eq("id", actor.data).eq("is_active", true).maybeSingle(),
    supabaseAdmin.from("clinic_portal_users").select("id").eq("id", uid).maybeSingle(),
  ]);
  const user = account.data?.user;
  const rep = profile.data;
  if (account.error || profile.error || clinic.error || clinic.data ||
      !user?.email || user.id !== uid || user.is_anonymous || !user.email_confirmed_at ||
      (user.banned_until && Date.parse(user.banned_until) > Date.now()) ||
      !rep?.email || rep.id !== actor.data || rep.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new Error("Staff access required");
  }
  // The dashboard maps clinic setters to callers. Callers have a phone tab,
  // not access to the sales team's recording archive.
  const role = rep.role === "clinic_setter" ? "caller" : rep.role;
  if ((role !== "admin" && role !== "rep" && !(role === "caller" && page === "phone")) ||
      !resolveAllowedTabs(role, rep.allowed_tabs).includes(page)) {
    throw new Error("Access to this page is required");
  }
  return { id: rep.id, isAdmin: role === "admin" };
}
