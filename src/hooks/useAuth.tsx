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

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Resolve user type whenever the session changes.
  useEffect(() => {
    const uid = session?.user?.id ?? null;
    const email = session?.user?.email ?? null;
    if (!uid || !email) {
      setRole("rep");
      setUserType("unknown");
      setClinicId(null);
      setAllowedTabs([]);
      return;
    }
    let cancelled = false;
    (async () => {
      // Check sales_reps first (admin/rep)
      const { data: rep } = await supabase
        .from("sales_reps")
        .select("role, allowed_tabs")
        .eq("is_active", true)
        .ilike("email", email)
        .maybeSingle();
      if (cancelled) return;
      if (rep) {
        const r: Role = rep.role === "admin" ? "admin" : ["caller", "clinic_setter"].includes(rep.role) ? "caller" : "rep";
        setRole(r);
        setUserType(r);
        setClinicId(null);
        const override = (rep as { allowed_tabs?: string[] | null }).allowed_tabs ?? null;
        setAllowedTabs(resolveAllowedTabs(r as RoleKey, override));
        return;
      }
      // Then check clinic_portal_users
      const { data: clinic } = await supabase
        .from("clinic_portal_users")
        .select("clinic_id")
        .eq("id", uid)
        .maybeSingle();
      if (cancelled) return;
      if (clinic) {
        setRole("rep");
        setUserType("clinic");
        setClinicId(clinic.clinic_id);
        setAllowedTabs([]);
        return;
      }
      setRole("rep");
      setUserType("unknown");
      setClinicId(null);
      setAllowedTabs([]);
    })();
    return () => { cancelled = true; };
  }, [session?.user?.id, session?.user?.email]);

  const value: AuthState = {
    session,
    user: session?.user ?? null,
    role,
    userType,
    clinicId,
    allowedTabs,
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
