import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logError } from "./error-logger.functions";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { bookingActor } from "./booking-access.server";
import { resolveAllowedTabs } from "@/lib/tab-access";
import { BOLD_STANDARD_FEE, BOLD_STANDARD_PACKS, boldTotals } from "@/lib/bold-contract-terms";

const RESEND_API_KEY = process.env.RESEND_API_KEY ?? "";
const DOCUSEAL_API_KEY = process.env.DOCUSEAL_API_KEY ?? "";
const BOLD_TEMPLATE_ID = 3486637;
const BOLD_BLUE = "#2020E8";

const line = z.string().trim().min(1).max(250).regex(/^[^\u0000-\u001f<>]+$/);
const whole = z.number().int().nonnegative().refine(Number.isSafeInteger);
const contractInput = z.object({
  clinicId: z.string().uuid(),
  to: z.string().trim().email().max(254),
  clinicName: line,
  clinicAddress: z.string().trim().max(500).regex(/^[^\u0000-\u001f<>]*$/),
  contactName: line,
  packName: line,
  shows: whole.refine(n => n > 0),
  perShowFee: whole.refine(n => n > 0),
  totalExGst: whole,
  gstAmount: whole,
  totalIncGst: whole,
  agreementDate: z.string().regex(/^\d{1,2}\/\d{1,2}\/\d{4}$/).refine(value => {
    const [day, month, year] = value.split("/").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }),
});

function fmtDollar(n: number) {
  return "$" + Math.round(n).toLocaleString();
}

export const sendBoldContractEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof contractInput>) => contractInput.parse(input))
  .handler(async ({ data, context }) => {
    // No provider action (including the pre-signed side) until the current
    // account, permissions, saved recipient and financial terms are checked.
    const actor = await bookingActor(context.supabase);
    if (!actor.id || (actor.role !== "admin" && actor.role !== "rep")) throw new Error("Forbidden");
    const [account, profile] = await Promise.all([
      supabaseAdmin.auth.admin.getUserById(context.userId),
      supabaseAdmin.from("sales_reps").select("id,email,allowed_tabs")
        .eq("id", actor.id).eq("role", actor.role).eq("is_active", true).maybeSingle(),
    ]);
    const user = account.data?.user;
    const rep = profile.data;
    if (account.error || profile.error || !user?.email || user.id !== context.userId || !user.email_confirmed_at
      || user.is_anonymous || (user.banned_until && Date.parse(user.banned_until) > Date.now())
      || !rep?.email || rep.id !== actor.id || rep.email.toLowerCase() !== user.email.toLowerCase()
      || !resolveAllowedTabs(actor.role, rep.allowed_tabs).includes("clinics")) {
      throw new Error("Forbidden");
    }
    const { data: clinic, error } = await context.supabase.from("clinics")
      .select("id,clinic_name,owner_name,email,city,state").eq("id", data.clinicId).maybeSingle();
    if (error || !clinic || clinic.id !== data.clinicId) throw new Error("Clinic unavailable");
    const recipient = clinic.email?.trim();
    if (!recipient || recipient.toLowerCase() !== data.to.toLowerCase()) {
      return { success: false, error: "Check the saved clinic email and reopen the agreement." };
    }
    // Use the current saved destination, even for custom admin offers.
    data.to = recipient;
    if (actor.role !== "admin") {
      const preset = BOLD_STANDARD_PACKS.find(pack => pack.name === data.packName);
      if (!preset || data.shows !== preset.shows || data.perShowFee !== BOLD_STANDARD_FEE) {
        return { success: false, error: "Only an admin can send custom terms." };
      }
      if (data.clinicName !== clinic.clinic_name.trim() || data.contactName !== clinic.owner_name?.trim()
        || data.clinicAddress !== [clinic.city, clinic.state].filter(Boolean).join(", ").trim()) {
        return { success: false, error: "Refresh the clinic and check the saved contact before sending." };
      }
    }
    const totals = boldTotals(data.shows, data.perShowFee);
    if (!Number.isSafeInteger(totals.totalIncGst) || data.totalExGst !== totals.totalExGst
      || data.gstAmount !== totals.gstAmount || data.totalIncGst !== totals.totalIncGst) {
      return { success: false, error: "The contract totals have changed. Please check the offer." };
    }
    if (!DOCUSEAL_API_KEY || !RESEND_API_KEY) return { success: false, error: "Contract delivery is unavailable." };
    try {
      // Step 1 — Create DocuSeal submission
      const docusealResponse = await fetch("https://api.docuseal.com/submissions", {
        method: "POST",
        headers: {
          "X-Auth-Token": DOCUSEAL_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          template_id: BOLD_TEMPLATE_ID,
          send_email: false,
          submitters: [
            {
              role: "First Party",
              email: "admin@bold-patients.com",
              name: "Bold Patients",
              completed: true,
              values: {
                agreement_date: data.agreementDate,
                clinic_name: data.clinicName,
                clinic_address: data.clinicAddress || "",
                package_selected: data.packName,
                num_shows: String(data.shows),
                per_show_fee: fmtDollar(data.perShowFee),
                total_fee: fmtDollar(totals.totalExGst),
                gst_amount: fmtDollar(totals.gstAmount),
                total_inc_gst: fmtDollar(totals.totalIncGst),
                agency_date: data.agreementDate,
              },
            },
            {
              role: "client",
              email: data.to,
              name: data.contactName,
              values: {},
            },
          ],
        }),
      });

      const docusealResult = await docusealResponse.json();

      if (!docusealResponse.ok) {
        await logError("sendBoldContractEmail", "DocuSeal API returned error", {
          email: data.to,
          clinicName: data.clinicName,
          packName: data.packName,
          status: docusealResponse.status,
        });
        return { success: false, error: "Failed to prepare contract" };
      }

      // Step 2 — Extract client signing URL
      const submitters = Array.isArray(docusealResult) ? docusealResult : docusealResult?.submitters;
      const clients = Array.isArray(submitters)
        ? submitters.filter((s: { role?: string }) => s.role?.toLowerCase() === "client")
        : [];
      const client = clients.length === 1 ? clients[0] : null;
      const signingUrl = client?.slug && (!client.email || client.email.toLowerCase() === recipient.toLowerCase())
        ? "https://docuseal.com/s/" + encodeURIComponent(client.slug)
        : null;
      if (!signingUrl) {
        await logError("sendBoldContractEmail", "Could not extract signing URL", {
          email: data.to,
          clinicName: data.clinicName,
          status: docusealResponse.status,
        });
        return { success: false, error: "Could not get signing link — please try again." };
      }

      // Step 3 — Send branded Bold Patients email via Resend
      const firstName = data.contactName.trim().split(" ")[0] || "there";
      const html = [
        '<!DOCTYPE html><html><head><meta charset="utf-8" /></head>',
        '<body style="margin:0;padding:0;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;">',
        '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:40px 0;">',
        '<tr><td align="center">',
        '<table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">',

        // Header — Bold Patients branding
        '<tr><td style="background:#0f172a;padding:32px 40px;">',
        '<span style="color:#ffffff;font-weight:800;font-size:22px;letter-spacing:-0.02em;">BOLD</span><span style="color:' + BOLD_BLUE + ';font-weight:800;font-size:22px;letter-spacing:-0.02em;"> PATIENTS</span>',
        "</td></tr>",

        // Body
        '<tr><td style="padding:40px;">',
        '<p style="margin:0 0 20px;color:#0f172a;font-size:18px;font-weight:600;">Hi ' + firstName + ",</p>",
        '<p style="margin:0 0 16px;color:#374151;font-size:15px;line-height:1.6;">Thank you for choosing Bold Patients. Please find your Services Agreement ready for review and signature.</p>',
        '<p style="margin:0 0 32px;color:#374151;font-size:15px;line-height:1.6;">Please click the button below to review and sign your agreement. It only takes a few minutes.</p>',

        // CTA Button
        '<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">',
        '<a href="' + signingUrl + '" style="display:inline-block;background:' + BOLD_BLUE + ';color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:16px 48px;border-radius:8px;">Review &amp; Sign Agreement &rarr;</a>',
        "</td></tr></table>",

        '<p style="margin:32px 0 16px;color:#374151;font-size:15px;line-height:1.6;">Once signed we will be in touch to get everything underway.</p>',
        '<p style="margin:0 0 32px;color:#374151;font-size:15px;line-height:1.6;">If you have any questions please reply to this email or reach out directly.</p>',

        '<hr style="border:none;border-top:1px solid #e5e7eb;margin:0 0 24px;" />',

        // Signature
        '<p style="margin:0;color:#0f172a;font-size:14px;font-weight:700;">Bold Patients</p>',
        '<p style="margin:2px 0 0;font-size:13px;"><a href="mailto:admin@bold-patients.com" style="color:' + BOLD_BLUE + ';text-decoration:none;">admin@bold-patients.com</a></p>',

        "</td></tr></table></td></tr></table></body></html>",
      ].join("");

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + RESEND_API_KEY,
        },
        body: JSON.stringify({
          from: "Bold Patients <admin@bold-patients.com>",
          reply_to: "admin@bold-patients.com",
          to: [data.to],
          subject: "Your Bold Patients Services Agreement",
          html,
        }),
      });

      const resendResult = await response.json();

      if (!response.ok) {
        await logError("sendBoldContractEmail", resendResult.message || "Resend failed", {
          email: data.to,
          clinicName: data.clinicName,
          packName: data.packName,
          status: response.status,
        });
        return { success: false, error: resendResult.message || "Failed to send email" };
      }

      // Log successful contract send
      try {
        const { error: logError } = await supabaseAdmin.from("contract_logs").insert({
          clinic_name: data.clinicName,
          contact_name: data.contactName,
          email: data.to,
          package_name: data.packName,
          status: "sent",
          source: "bold_patients",
        });
        if (logError) throw logError;
      } catch (logErr) {
        console.error("Failed to log Bold contract:", logErr);
      }

      return { success: true, id: resendResult.id };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      await logError("sendBoldContractEmail", errMsg, {
        email: data.to,
        clinicName: data.clinicName,
        packName: data.packName,
      });
      return { success: false, error: "Request failed" };
    }
  });
