import { supabase } from "@/legal/integrations/supabase/client";
import { memberRollout } from "@/legal/components/firm-portal/availability";

// Only the dedicated firm-invite flow uses this check. Neither an existing
// browser login nor a valid invitation for a different firm is sufficient.
export function firmInvitation(search: string, hash: string) {
  const params = new URLSearchParams(hash.slice(1));
  if (!new URLSearchParams(search).has("firm-invite") && !params.has("invite")) return null;
  let token = params.get("invite");
  const firm = params.get("firm");
  const user = params.get("account");
  let verified = false;
  let pending = false;
  const available = memberRollout && !!token && !!firm && !!user;
  return {
    available,
    async authorise() {
      if (!available || pending) return false;
      pending = true;
      try {
        if (!verified) {
          if (!token) return false;
          const result = await supabase.auth.verifyOtp({type:"recovery",token_hash:token});
          token = null;
          if (result.error || !result.data.session?.access_token || result.data.session.user.id !== user) return false;
          verified = true;
        }
        const rpc = supabase as unknown as {rpc: (fn: string, params: object) =>
          Promise<{error:unknown; data:{principal?:string; role?:string; channel?:string; firms?:{id:string}[]} | null}>};
        const {data,error} = await rpc.rpc("prominent_member_portal", {p_request:{op:"directory"}});
        if (error || data?.role !== "member" || data.channel !== "portal" || data.principal !== user ||
            data.firms?.length !== 1 || data.firms[0]?.id !== firm) return false;
        const current = await supabase.auth.getSession();
        return !current.error && current.data.session?.user.id === user;
      } catch {
        return false;
      } finally {
        pending = false;
      }
    },
  };
}
