import { createFileRoute } from "@tanstack/react-router";

// Sends the evening Ruby call report as a text to the owner's mobile — only ever
// that one number. Authorised with the Retell API key, like the test-call hook.
const OWNER_MOBILE = "0418214953";

export const Route = createFileRoute("/api/public/hooks/ruby-owner-text")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env.RETELL_API_KEY;
        const given = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!key || !given || given.length !== key.length) return new Response("Unauthorized", { status: 401 });
        let diff = 0;
        for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
        if (diff) return new Response("Unauthorized", { status: 401 });
        const { text } = await request.json().catch(() => ({ text: "" }));
        const body = String(text ?? "").trim().slice(0, 640);
        if (!body) return Response.json({ error: "Empty text" }, { status: 400 });
        const account = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
        if (!account || !token) return Response.json({ error: "Twilio not configured" }, { status: 500 });
        const { sendSms } = await import("../../supabase/functions/send-appointment-reminders/twilio");
        const { formatAUPhone } = await import("../../supabase/functions/send-appointment-reminders/reminders");
        const { getSmsSender } = await import("@/utils/sms-sender.server");
        const { PATIENT_SMS_FROM } = await import("@/lib/booking-confirmation-sms");
        const result = await sendSms(account, token, formatAUPhone(OWNER_MOBILE)!, body, await getSmsSender(PATIENT_SMS_FROM)).catch(e => ({ ok: false as const, error: (e as Error).message }));
        return Response.json({ ok: result.ok });
      },
    },
  },
});
