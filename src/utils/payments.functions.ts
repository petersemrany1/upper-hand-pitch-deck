import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  type StripeEnv,
  createStripeClient,
  getStripeErrorMessage,
} from "@/lib/stripe.server";

export type DepositCheckoutResult =
  | { clientSecret: string; patientName: string | null; amount: number }
  | { error: string };

/**
 * Creates an embedded Checkout session for the $75 refundable consultation
 * booking fee. Public on purpose — patients open it from an SMS link and are
 * not logged in. The only input is the lead id; everything else (name, clinic,
 * doctor) is resolved server-side so nothing can be tampered with.
 */
export const createDepositCheckout = createServerFn({ method: "POST" })
  .inputValidator((data: {
    leadId: string;
    returnUrl: string;
    environment: StripeEnv;
    assisted?: boolean;
  }) => {
    if (!/^[0-9a-fA-F-]{36}$/.test(data.leadId)) throw new Error("Invalid leadId");
    return data;
  })
  .handler(async ({ data }): Promise<DepositCheckoutResult> => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: lead } = await supabaseAdmin
        .from("meta_leads")
        .select("id, first_name, last_name, email, clinic_id")
        .eq("id", data.leadId)
        .maybeSingle();

      if (!lead) return { error: "We couldn't find your booking. Please contact your consultant." };

      const patientName =
        [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim() || null;

      let clinicName: string | null = null;
      let doctorName: string | null = null;
      if (lead.clinic_id) {
        const { data: clinicRow } = await supabaseAdmin
          .from("clinics")
          .select("clinic_name, doctor_name")
          .eq("id", lead.clinic_id)
          .maybeSingle();
        if (clinicRow) {
          clinicName = clinicRow.clinic_name?.trim() || null;
          doctorName = clinicRow.doctor_name?.trim() || null;
        } else {
          const { data: partnerRow } = await supabaseAdmin
            .from("partner_clinics")
            .select("clinic_name")
            .eq("id", lead.clinic_id)
            .maybeSingle();
          clinicName = partnerRow?.clinic_name?.trim() || null;
        }
      }

      const stripe = createStripeClient(data.environment);

      const prices = await stripe.prices.list({ lookup_keys: ["patient_booking_fee_75"] });
      if (!prices.data.length) return { error: "Booking fee price not found" };
      const stripePrice = prices.data[0];

      const productId =
        typeof stripePrice.product === "string" ? stripePrice.product : stripePrice.product.id;
      const product = await stripe.products.retrieve(productId);

      // Staff-assisted phone payments: pre-create the Customer with the details
      // we already hold so Checkout does not ask the rep for name or email.
      let assistedCustomerId: string | undefined;
      if (data.assisted) {
        const existing = lead.email
          ? await stripe.customers.list({ email: lead.email, limit: 1 })
          : { data: [] as { id: string }[] };
        if (existing.data.length) {
          assistedCustomerId = existing.data[0].id;
          await stripe.customers.update(assistedCustomerId, {
            ...(patientName ? { name: patientName } : {}),
            metadata: { lead_id: lead.id },
          });
        } else {
          assistedCustomerId = (
            await stripe.customers.create({
              ...(lead.email ? { email: lead.email } : {}),
              ...(patientName ? { name: patientName } : {}),
              metadata: { lead_id: lead.id },
            })
          ).id;
        }
      }

      const descriptionParts = [
        doctorName ? `Consultation with ${doctorName}` : null,
        clinicName,
        "Fully refunded when you attend",
      ].filter(Boolean);

      const session = await stripe.checkout.sessions.create({
        line_items: [{ price: stripePrice.id, quantity: 1 }],
        mode: "payment",
        ui_mode: "embedded_page",
        return_url: data.returnUrl,
        // In the live sales-call modal, a top-page redirect triggers Twilio's
        // close protection prompt; if the rep accepts it, the active call ends.
        // Assisted card payments should complete inside the embedded frame only.
        ...(data.assisted ? { redirect_on_completion: "never" as const } : {}),
        // Staff-assisted phone payments must always present blank card fields and
        // must not ask the rep for name/email — we attach a Customer instead.
        ...(data.assisted
          ? {
              payment_method_types: ["card"] as ["card"],
              wallet_options: { link: { display: "never" as const } },
              ...(assistedCustomerId
                ? {
                    customer: assistedCustomerId,
                  }
                : {}),
            }
          : lead.email
            ? { customer_email: lead.email }
            : {}),
        // Automatic tax requires Checkout to collect the payer's location.
        // Keep it on patient-facing links, but do not require billing details
        // when a staff member is taking the refundable fee over the phone.
        ...(!data.assisted ? { automatic_tax: { enabled: true } } : {}),
        payment_intent_data: {
          description: `${product.name}${patientName ? ` — ${patientName}` : ""}`,
          statement_descriptor_suffix: "HTG DEPOSIT",
          metadata: {
            lead_id: lead.id,
            source: "htg_deposit_embedded",
            deposit_amount: "75",
          },
        },
        metadata: {
          lead_id: lead.id,
          deposit_amount: "75",
          managed_payments: "false",
          ...(patientName ? { patient_name: patientName } : {}),
          ...(clinicName ? { clinic_name: clinicName } : {}),
          ...(doctorName ? { doctor_name: doctorName } : {}),
        },
      });

      return {
        clientSecret: session.client_secret ?? "",
        patientName,
        amount: (stripePrice.unit_amount ?? 7500) / 100,
        // Kept for UI copy only.
        ...(descriptionParts.length ? {} : {}),
      };
    } catch (error) {
      return { error: getStripeErrorMessage(error) };
    }
  });

/**
 * Manual deposit override for the Book Appointment screen.
 * Used when Stripe checkout is unavailable (e.g. account verification pending)
 * and the rep takes the booking fee another way. Marks the lead's deposit as
 * paid so the booking can be locked in. Does NOT change the lead status —
 * that still happens through the normal Book Appointment flow.
 */
export const markDepositPaidManually = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { leadId: string; note?: string }) => {
    if (!/^[0-9a-fA-F-]{36}$/.test(data.leadId)) throw new Error("Invalid leadId");
    return data;
  })
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const actor = await supabase.rpc("booking_sales_actor");
    if (actor.error || actor.data?.length !== 1 || actor.data[0].role !== "admin") {
      return { success: false as const, error: "Ask an admin to confirm this payment." };
    }
    const { data: lead, error: readErr } = await supabase
      .from("meta_leads")
      .select("id, deposit_paid_at, call_notes")
      .eq("id", data.leadId)
      .maybeSingle();
    if (readErr) return { success: false as const, error: readErr.message };
    if (!lead) return { success: false as const, error: "Lead not found" };
    if (lead.deposit_paid_at) {
      return { success: true as const, depositPaidAt: lead.deposit_paid_at as string };
    }

    const paidAt = new Date().toISOString();
    const stamp = `Booking fee marked as paid manually (payment bypass)${data.note ? ` — ${data.note}` : ""} on ${paidAt}.`;
    const { error: updErr } = await supabase
      .from("meta_leads")
      .update({
        deposit_paid_at: paidAt,
        deposit_amount: 75,
        deposit_admin_confirmed: true,
        call_notes: lead.call_notes ? `${lead.call_notes}\n\n${stamp}` : stamp,
      })
      .eq("id", data.leadId).is("deposit_paid_at", null).select("id").single();
    if (updErr) return { success: false as const, error: updErr.message };

    return { success: true as const, depositPaidAt: paidAt };
  });
