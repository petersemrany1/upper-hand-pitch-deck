// Ported from the Legal app (family-law-floater/src/routes/api/public/hooks/twilio-sms-inbound.ts). Re-run the port script to refresh.
import { legalHookOff } from "@/legal/runtime/hooks";
import { createFileRoute } from "@tanstack/react-router";

const PATH = "/api/public/hooks/twilio-sms-inbound";

export const Route = createFileRoute("/api/public/hooks/twilio-sms-inbound")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const legalOff = legalHookOff();
        if (legalOff) return legalOff;
        const {
          readTwilioWebhook,
          twimlResponse,
          findLeadByPhone,
          ensureThread,
        } = await import("@/legal/lib/twilio.server");
        const { params, valid } = await readTwilioWebhook(request, PATH);
        if (!valid) return new Response("Invalid signature", { status: 403 });

        const from = params["From"] ?? "";
        const body = params["Body"] ?? "";
        const sid = params["MessageSid"] ?? params["SmsMessageSid"] ?? "";
        if (!from) return twimlResponse("<Response/>");

        const lead = await findLeadByPhone(from);
        const threadId = await ensureThread(lead?.id ?? null, from);

        const { storeReminderInbound } =
          await import("@/legal/lib/appointment-reminders.server");
        const appointmentReply = await storeReminderInbound({
          sid,
          threadId,
          leadId: lead?.id ?? null,
          from,
          to: params["To"] ?? "",
          body,
          optOut: params["OptOutType"] ?? "",
        });

        // Law firm threads: remember which of our numbers they texted (the Bold
        // number or the setter line), so the reply box answers from that same number.
        try {
          const { toAuE164 } = await import("@/legal/lib/twilio.server");
          const to = toAuE164(params["To"] ?? "");
          if (to && sid) {
            const { supabaseAdmin: portalAdmin } = await import("@/integrations/supabase/client.server");
            const { error: tagError } = await (portalAdmin as unknown as import("@supabase/supabase-js").SupabaseClient)
              .from("legal_firm_application_messages")
              .update({ local_number: to })
              .eq("twilio_sid", sid)
              .eq("direction", "inbound")
              .is("local_number", null);
            if (tagError) console.error("[sms-inbound] firm number tag failed", tagError.message);
          }
        } catch (err) {
          console.error("[sms-inbound] firm number tag failed", err);
        }

        // A reply to an automatic lead text: "call now" at the top of the Legal
        // queue, or never text again on NO/STOP. Idempotent per MessageSid;
        // a failure never blocks the stored message.
        try {
          const { isAutoTextOptOut } =
            await import("../../supabase/functions/_shared/auto-text-replies");
          const stop = isAutoTextOptOut(body, params["OptOutType"] ?? null);
          // An attendance YES must never also trigger the enquiry workflow's “we will call” text.
          // Explicit provider opt-outs are shared; a client asking to change a booking goes to staff.
          const unsubscribe =
            params["OptOutType"]?.toUpperCase() === "STOP" ||
            /^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|REVOKE|OPTOUT)$/i.test(
              body.trim(),
            );
          if (!appointmentReply || unsubscribe) {
            const { supabaseAdmin: portalAdmin } =
              await import("@/integrations/supabase/client.server");
            const { error: replyError } = await (
              portalAdmin.rpc as unknown as (
                fn: string,
                args: Record<string, unknown>,
              ) => Promise<{ error: { message: string } | null }>
            )("record_lead_auto_text_reply", {
              p_sid: sid,
              p_from: from,
              p_to: params["To"] ?? "",
              p_body: body,
              p_opt_out: stop,
            });
            if (replyError)
              console.error(
                "[sms-inbound] automatic text reply failed",
                replyError.message,
              );
          }
        } catch (err) {
          console.error("[sms-inbound] automatic text reply failed", err);
        }

        // A law firm texting a cold-call number back: top of its setter's queue, text on the firm card.
        try {
          const { recordProspectCallback } =
            await import("@/legal/lib/cold-calling/cold-calling.server");
          await recordProspectCallback({
            from,
            to: params["To"] ?? "",
            kind: "sms",
            body,
          });
        } catch (err) {
          console.error("[sms-inbound] firm callback check failed", err);
        }

        return twimlResponse("<Response/>");
      },
    },
  },
});
