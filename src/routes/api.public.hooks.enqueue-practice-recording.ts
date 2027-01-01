// Authenticated backup when a practice call's tab is hidden. Only the server
// may supply the caller and sales rep IDs on the durable queue row.
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { canPractise, practiceRecordingInput } from "@/lib/practice-access";

const backupInput = practiceRecordingInput.strict();

export const Route = createFileRoute("/api/public/hooks/enqueue-practice-recording")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!token) return new Response("Unauthorized", { status: 401 });
        const url = process.env.SUPABASE_URL;
        const key = process.env.SUPABASE_PUBLISHABLE_KEY;
        if (!url || !key) return new Response("Server configuration error", { status: 500 });
        const db = createClient<Database>(url, key, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const auth = await db.auth.getClaims(token).catch(() => null);
        const uid = auth?.data?.claims?.sub;
        if (auth?.error || !uid) return new Response("Unauthorized", { status: 401 });

        if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
          return new Response("JSON required", { status: 415 });
        }
        if (Number(request.headers.get("content-length")) > 2048) {
          return new Response("Payload too large", { status: 413 });
        }
        const body = backupInput.safeParse(await request.json().catch(() => null));
        if (!body.success) return new Response("Bad request", { status: 400 });

        try {
          if (!(await canPractise(db, uid))) return new Response("Forbidden", { status: 403 });
          const rep = await db.rpc("current_sales_rep_id");
          if (rep.error || !rep.data) return new Response("Forbidden", { status: 403 });

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await supabaseAdmin.from("practice_call_save_queue").upsert({
            conversation_id: body.data.conversationId,
            rep_id: rep.data,
            auth_user_id: uid,
            duration_seconds: body.data.durationSeconds ?? null,
            status: "pending",
          }, { onConflict: "conversation_id", ignoreDuplicates: true });
          if (!error) return new Response("ok");
        } catch {
          // Never return provider details, database errors, or identifiers.
        }
        return new Response("Recording backup unavailable", { status: 503 });
      },
    },
  },
});
