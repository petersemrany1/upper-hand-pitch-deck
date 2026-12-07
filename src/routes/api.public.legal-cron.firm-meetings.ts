import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Rung every minute by Lovable's scheduler: reads each connected Google
// Calendar for firm Google Meets (new, moved, cancelled), then sends any firm
// meeting reminder texts that are due.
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
        return Response.json({ calendars, reminders, emails });
      },
    },
  },
});
