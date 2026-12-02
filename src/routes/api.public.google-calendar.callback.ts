import { createFileRoute } from "@tanstack/react-router";

// Google sends staff back here after they allow calendar access (firm meetings).
export const Route = createFileRoute("/api/public/google-calendar/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const { readState, exchangeCode } = await import("@/legal/lib/google-calendar.server");
        const state = readState(url.searchParams.get("state"));
        const back = (to: string, status: string) => {
          const target = new URL(to, url.origin);
          target.searchParams.set("google", status);
          return Response.redirect(target.toString(), 302);
        };
        if (!state) return back("/", "expired");
        const code = url.searchParams.get("code");
        if (!code) return back(state.returnTo, "declined");
        try {
          const tokens = await exchangeCode(code);
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await (supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient)
            .from("legal_google_calendar_connections")
            .upsert({ user_id: state.userId, ...tokens, connected_at: new Date().toISOString(), last_error: null }, { onConflict: "user_id" });
          if (error) throw new Error(error.message);
          const { getConnection } = await import("@/legal/lib/google-calendar.server");
          const { syncCalendar } = await import("@/legal/lib/firm-meetings.server");
          const conn = await getConnection(state.userId);
          if (conn) await syncCalendar(conn).catch(() => undefined);
          return back(state.returnTo, "connected");
        } catch (e) {
          console.error("[google-calendar] connect failed", (e as Error).message);
          return back(state.returnTo, "failed");
        }
      },
    },
  },
});
