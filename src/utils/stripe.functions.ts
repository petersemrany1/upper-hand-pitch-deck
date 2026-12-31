import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ordinaryOffer, pitchActor } from "./pitch-offer.server";
import { createServerFn } from "@tanstack/react-start";
import { logError } from "./error-logger.functions";

type StripeApiResponse = {
  id?: string;
  url?: string;
  amount?: number;
  status?: string;
  error?: { message?: string };
  last_payment_error?: { message?: string };
};

// Creates a fresh Stripe Checkout Session for the given package + amount.
// The amount is the TOTAL inc GST in AUD dollars (e.g. 8000 for $8,000).
// Returns the hosted Checkout URL the client can be sent to.
export const createStripeCheckoutSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      clinicName: string;
      contactName: string;
      email: string;
      packageName: string;
      totalIncGst: number;
    }) => data
  )
  .handler(async ({ data, context }) => {
    const actor = await pitchActor(context);
    if (actor.role === "rep") {
      const offer = ordinaryOffer(data.packageName);
      if (!offer || data.totalIncGst !== offer.totalIncGst) {
        return { success: false as const, error: "Only an admin can send custom terms." };
      }
      if (!data.clinicName?.trim() || !data.contactName?.trim() ||
          !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(data.email?.trim() ?? "") ||
          /[\u0000-\u001f<>]/.test(data.contactName + data.clinicName)) {
        return { success: false as const, error: "Check the new prospect's details." };
      }
    }
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (!stripeKey) {
      const msg = "STRIPE_SECRET_KEY is not configured";
      await logError("createStripeCheckoutSession", msg, {
        email: data.email,
        clinicName: data.clinicName,
        packageName: data.packageName,
      });
      return { success: false as const, error: msg };
    }

    const amountCents = Math.round(Number(data.totalIncGst) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 50) {
      return {
        success: false as const,
        error: "Invalid amount — must be at least $0.50 AUD.",
      };
    }

    const productName = "Bold Patients — " + data.packageName;

    const params = new URLSearchParams();
    params.append("mode", "payment");
    params.append("success_url", "https://bold-patients.com/thank-you");
    params.append("cancel_url", "https://bold-patients.com");
    if (data.email) params.append("customer_email", data.email.trim());
    if (actor.role === "rep") params.append("metadata[pitch_actor]", actor.id);
    params.append("line_items[0][quantity]", "1");
    params.append("line_items[0][price_data][currency]", "aud");
    params.append("line_items[0][price_data][unit_amount]", String(amountCents));
    params.append("line_items[0][price_data][product_data][name]", productName);
    params.append("metadata[clinic_name]", data.clinicName);
    params.append("metadata[contact_name]", data.contactName);
    params.append("metadata[package_name]", data.packageName);
    params.append("metadata[total_inc_gst]", String(data.totalIncGst));

    try {
      const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + stripeKey,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      });

      const result = (await response.json()) as StripeApiResponse;

      if (!response.ok) {
        const errMsg =
          (result && result.error && (result.error.message as string)) ||
          "Stripe API error";
        console.error("Stripe error:", JSON.stringify(result));
        await logError("createStripeCheckoutSession", errMsg, {
          email: data.email,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: result,
        });
        return { success: false as const, error: errMsg };
      }

      if (!result.url) {
        await logError("createStripeCheckoutSession", "No URL returned by Stripe", {
          email: data.email,
          clinicName: data.clinicName,
          packageName: data.packageName,
          rawResponse: result,
        });
        return { success: false as const, error: "Stripe did not return a checkout URL." };
      }

      return { success: true as const, url: result.url as string, id: result.id as string };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("Stripe request failed:", err);
      await logError("createStripeCheckoutSession", errMsg, {
        email: data.email,
        clinicName: data.clinicName,
        packageName: data.packageName,
      });
      return { success: false as const, error: "Request failed" };
    }
  });

// Compatibility wrapper for older callers. Never creates a session against the
// retired HTG Stripe account; patients are always sent to the managed checkout.
export const createHtgDepositSession = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      firstName: string;
      lastName: string;
      email: string;
      amount: number;
      leadId?: string;
      clinicId?: string;
      doctorName?: string;
    }) => data
  )
  .handler(async ({ data }) => {
    if (!data.leadId) {
      return { success: false as const, error: "A lead is required to create a deposit link." };
    }
    let url = `https://hairtransplantgroup.lovable.app/squarepayment?lead=${encodeURIComponent(data.leadId)}`;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: lead } = await supabaseAdmin
        .from("meta_leads")
        .select("deposit_token")
        .eq("id", data.leadId)
        .maybeSingle();
      if (lead?.deposit_token) {
        url = `https://hairtransplantgroup.lovable.app/squarepayment?t=${encodeURIComponent(lead.deposit_token)}`;
      }
    } catch (e) {
      console.warn("createHtgDepositSession: token lookup failed", e);
    }

    if (data.clinicId) url += `&c=${encodeURIComponent(data.clinicId)}`;

    return {
      success: true as const,
      url,
      id: `managed_${data.leadId}`,
    };
  });
