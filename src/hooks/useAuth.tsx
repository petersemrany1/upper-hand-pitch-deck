import { reliableRead } from "@/lib/reliable-read";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { resolveAllowedTabs, type TabKey, type RoleKey } from "@/lib/tab-access";

// Lightweight auth context. Three user types share Supabase Auth:
//   - admin: row in sales_reps with role='admin'
//   - rep:   row in sales_reps with any other role
//   - clinic: row in clinic_portal_users (partner clinic login)
//
// `ready` is true once getSession() has resolved at least once. Consumers MUST
// gate Supabase queries on `ready` so we don't fire requests before the JWT
// is attached to the client.

export type Role = "admin" | "rep" | "caller";
export type UserType = "admin" | "rep" | "caller" | "clinic" | "unknown";

type AuthState = {
  session: Session | null;
  user: User | null;
  role: Role;
  userType: UserType;
  clinicId: string | null;
  allowedTabs: TabKey[];
  checkingAccess?: boolean;
  accessError?: boolean;
  retryAccess?: () => void;
  loading: boolean;
  ready: boolean;
  signIn: (usernameOrEmail: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
};

const usernameToInternalEmail = (value: string) => {
  const trimmed = value.toLowerCase().trim();
  if (trimmed.includes("@")) return trimmed;
  const safe = trimmed.replace(/[^a-z0-9._-]/g, "");
  return safe ? `${safe}@team.hairtransplantgroup.app` : trimmed;
};

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [role, setRole] = useState<Role>("rep");
  const [userType, setUserType] = useState<UserType>("unknown");
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [allowedTabs, setAllowedTabs] = useState<TabKey[]>([]);

  const [attempt, retry] = useState(0);
  const [accessError, setAccessError] = useState(false);
  const [resolvedId, setResolvedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let changed = false;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      changed = true;
      setSession(next);
      setReady(true);
      if(!next) setAccessError(false);
    });
    void reliableRead(async () => {
      const {data, error} = await supabase.auth.getSession();
      if(error) throw error;
      return data.session;
    }, 9000, () => active && !changed).then(next=>{
      if (active && !changed) {
        setSession(next);
        setReady(true);
      }
    }).catch(()=>{if(active && !changed) setAccessError(true)});
    return () => { active=false; sub.subscription.unsubscribe(); };
  }, [attempt]);

  const uid = session?.user?.id ?? null;
  const email = session?.user?.email ?? null;
  useEffect(() => {
    let cancelled = false;
    setResolvedId(null);
    setRole("rep");
    setUserType("unknown");
    setClinicId(null);
    setAllowedTabs([]);
    if (!uid || !email) return;
    void reliableRead(async () => {
      const { data: rep, error } = await supabase.from("sales_reps")
        .select("role, allowed_tabs").eq("is_active", true).ilike("email", email).maybeSingle();
      if (error) throw error;
      if (rep) return {rep, clinic:null};
      const {data:clinic,error:clinicError} = await supabase.from("clinic_portal_users")
        .select("clinic_id").eq("id",uid).maybeSingle();
      if(clinicError) throw clinicError;
      return {rep:null,clinic};
    }, 9000, ()=> !cancelled).then(({rep,clinic})=>{
      if(cancelled) return;
      if (rep) {
        const r: Role = rep.role === "admin" ? "admin" : ["caller", "clinic_setter"].includes(rep.role) ? "caller" : "rep";
        setRole(r);
        setUserType(r);
        setAllowedTabs(resolveAllowedTabs(r as RoleKey, (rep as {allowed_tabs?:string[]|null}).allowed_tabs ?? null));
      } else if (clinic) {
        setUserType("clinic");
        setClinicId(clinic.clinic_id);
      }
      setResolvedId(uid);
      setAccessError(false);
    }).catch(()=>{if(!cancelled) setAccessError(true)});
    return ()=>{cancelled=true};
  }, [uid,email,attempt]);

  const checking = !!uid && !!email && resolvedId !== uid;
  const value: AuthState = {
    session,
    user: session?.user ?? null,
    role: checking ? "rep" : role,
    userType: checking ? "unknown" : userType,
    clinicId: checking ? null : clinicId,
    allowedTabs: checking ? [] : allowedTabs,
    checkingAccess: checking,
    accessError,
    retryAccess: () => {setAccessError(false);retry(x=>x+1)},
    loading: !ready,
    ready,
    signIn: async (usernameOrEmail, password) => {
      const email = usernameToInternalEmail(usernameOrEmail);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message };
      // Block deactivated reps (clinic users have no sales_reps row and pass through).
      const { data: rep } = await supabase
        .from("sales_reps")
        .select("is_active")
        .ilike("email", email)
        .maybeSingle();
      if (rep && rep.is_active === false) {
        await supabase.auth.signOut();
        return { error: "Your account has been deactivated. Contact your admin." };
      }
      return { error: null };
    },
    signOut: async () => {
      await supabase.auth.signOut({ scope: "local" });
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Sandbox-only role override. Wrapping a subtree in <ViewAsRoleProvider role="rep">
// makes useAuth() report that role/userType, so an admin can see exactly what a
// rep sees in the test sandbox. The real Supabase session is untouched.
const ViewAsRoleContext = createContext<Role | null>(null);

export function ViewAsRoleProvider({ role, children }: { role: Role | null; children: ReactNode }) {
  return <ViewAsRoleContext.Provider value={role}>{children}</ViewAsRoleContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  const viewAs = useContext(ViewAsRoleContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  if (viewAs && viewAs !== ctx.role) {
    return {
      ...ctx,
      role: viewAs,
      userType: viewAs,
      allowedTabs: resolveAllowedTabs(viewAs as RoleKey, null),
    };
  }
  return ctx;
}

/** Static identity for the public, fictional training portal. No auth session is read. */
export function DemoAuthProvider({ children }: { children: ReactNode }) {
  return <AuthContext.Provider value={{ session: null, user: null, role: "rep", userType: "clinic", clinicId: "training-demo-clinic", allowedTabs: [], loading: false, ready: true, signIn: async () => ({ error: "Sign-in is unavailable in the demo." }), signOut: async () => {} }}>{children}</AuthContext.Provider>;
}
