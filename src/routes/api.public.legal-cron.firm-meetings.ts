import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Rung every minute by Lovable's scheduler: reads each connected Google
// Calendar for firm Google Meets (new, moved, cancelled), then sends any firm
// meeting reminder texts that are due, plus the Calendly setter-call texts.
export const Route = createFileRoute("/api/public/legal-cron/firm-meetings")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const { syncAllCalendars, sendDueReminders } = await import("@/legal/lib/firm-meetings.server");
        const minute = new Date().getUTCMinutes();
        // Calendars every 5 minutes; reminders every run (the 10-minute text must be on time).
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { sendMeetingEmails } = await import("@/legal/lib/firm-meeting-email.server");
        const emails = await sendMeetingEmails(supabaseAdmin).catch(() => ({ error: "Email queue unavailable" }));
        const calendars = minute % 5 === 0 ? await syncAllCalendars() : "skipped";
        const reminders = await sendDueReminders();
        // Calendly setter calls: the 5-minute "book a time" text + email and the reminder texts.
        const { runSetterTexts } = await import("@/legal/lib/firm-setter-texts.server");
        const setter = await runSetterTexts().catch((e) => {
          console.error("[firm-setter-texts] run failed", e);
          return { error: (e as Error).message };
        });
        return Response.json({ calendars, reminders, emails, setter });
      },
    },
  },
});
