// Ported from the Legal app (family-law-floater/src/lib/handover-check.functions.ts). Re-run the port script to refresh.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";

const input = z.object({
  long: z.boolean(),
  progress: z.object({
    draft: z.string().max(30000).optional(),
    factualDraft: z.string().max(30000).optional(),
    reviews: z
      .record(z.string().regex(/^[a-f0-9]{64}$/), z.string().max(100000))
      .refine((v) => Object.keys(v).length <= 100),
    splitReviews: z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .max(100)
      .optional(),
  }),
});
export const runHandoverCheckFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => input.parse(data))
  .handler(async ({ data, context }) => {
    const admin = await context.supabase.rpc("is_admin_user");
    if (admin.error || admin.data !== true) throw new Error("Admins only");
    const { runHandoverCheck } = await import("./handover-check.server");
    const { handoverIntelResponse } = await import("./handover-stream");
    return handoverIntelResponse(() =>
      runHandoverCheck(data.long, {
        reviews: data.progress.reviews,
        ...(data.progress.draft !== undefined ? { draft: data.progress.draft } : {}),
        ...(data.progress.factualDraft !== undefined
          ? { factualDraft: data.progress.factualDraft }
          : {}),
        ...(data.progress.splitReviews !== undefined
          ? { splitReviews: data.progress.splitReviews }
          : {}),
      }),
    );
  });


// Fixed recipients and fictional content only. This check never reads a booking.
export const checkHandoverDeliveryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.enum(["legal-owner", "hair-owner"]))
  .handler(async ({ data, context }) => {
    const admin = await context.supabase.rpc("is_admin_user");
    if (admin.error || admin.data !== true) throw new Error("Admins only");
    const { HANDOVER_OWNER_EMAIL } = await import("./handover-recipients.server");
    const business = data === "hair-owner" ? "Hair Transplant" : "Legal";
    const subject = `[Internal test] ${business} handover — Taylor Sample`;
    const text = "Fictional booking for Taylor Sample. This is an email delivery check. No action is required.";
    const html = `<p>${text}</p>`;
    if (data === "hair-owner") {
      const { sendViaHandoverMailer } = await import("@/utils/booking-handover-mailer.server");
      const result = await sendViaHandoverMailer(HANDOVER_OWNER_EMAIL, [], subject, text, html);
      return result.success ? { ok: true } : { ok: false, error: result.error };
    }
    const { sendFirmHandover } = await import("./email.server");
    return sendFirmHandover({
      to: [HANDOVER_OWNER_EMAIL],
      subject, html, text,
    });
  });
