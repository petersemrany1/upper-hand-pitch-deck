import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BOLD_STANDARD_FEE, BOLD_STANDARD_PACKS, boldTotals } from "@/lib/bold-contract-terms";
import { resolveAllowedTabs } from "@/lib/tab-access";
import { bookingActor } from "./booking-access.server";
import { normalizeSmsPhone } from "./sms-phone";
import { logError } from "./error-logger.functions";

type PitchContext = { userId: string; supabase: SupabaseClient<Database> };

export async function pitchActor(context: PitchContext) {
  const actor = await bookingActor(context.supabase);
  if (!actor.id || !context.userId || (actor.role !== "admin" && actor.role !== "rep")) {
    throw new Error("Sales access required");
  }
  const [account, profile] = await Promise.all([
    supabaseAdmin.auth.admin.getUserById(context.userId),
    supabaseAdmin.from("sales_reps").select("id,email,allowed_tabs")
      .eq("id", actor.id).eq("role", actor.role).eq("is_active", true).maybeSingle(),
  ]);
  const user = account.data?.user;
  const rep = profile.data;
  if (account.error || profile.error || !user?.email || user.id !== context.userId || !user.email_confirmed_at ||
      user.is_anonymous || (user.banned_until && Date.parse(user.banned_until) > Date.now()) ||
      !rep?.email || rep.id !== actor.id || rep.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new Error("Sales access required");
  }
  if (actor.role === "rep" && !resolveAllowedTabs("rep", rep.allowed_tabs).includes("pitch_deck")) {
    throw new Error("Access to this page is required");
  }
  return actor;
}

export function ordinaryOffer(name: string) {
  const pack = BOLD_STANDARD_PACKS.find(p => p.name === name);
  if (!pack) return null;
  return { ...pack, ...boldTotals(pack.shows, BOLD_STANDARD_FEE) };
}

type Payment = {
  stripeLink: string;
  phone: string;
  email?: string;
  clinicName?: string;
  contactName?: string;
  packageName?: string;
  amount?: string;
  firstName?: string;
};

// Validate the exact account checkout, sales identity and signed-in actor before sending.
// The admin's existing resend form continues to support stored Stripe payment links.
export async function verifiedPayment(context: PitchContext, request: Payment, method: "email" | "sms") {
  const actor = await pitchActor(context);
  const checkout = new URL(request.stripeLink);
  if (!["https://checkout.stripe.com", "https://buy.stripe.com"].includes(checkout.origin) ||
      checkout.username || checkout.password || checkout.href !== request.stripeLink) throw new Error("Invalid url");
  if (actor.role === "admin") return null;
  const phone = normalizeSmsPhone(request.phone);
  const sessionId = /^\/c\/pay\/(cs_(?:live|test)_[a-zA-Z0-9]+)$/.exec(checkout.pathname)?.[1];
  const key = process.env.STRIPE_SECRET_KEY;
  const fail = "Reopen the offer and create a payment link with the standard terms.";
  if (!sessionId || !phone || !key || checkout.origin !== "https://checkout.stripe.com") throw new Error(fail);
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions/" + encodeURIComponent(sessionId), {
    headers: { Authorization: "Bearer " + key }, redirect: "manual", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(fail);
  const session = await response.json() as {
    id?: string; status?: string; mode?: string; amount_total?: number; currency?: string;
    customer_email?: string; url?: string; metadata?: Record<string,string>;
  };
  const meta = session.metadata;
  const pack = ordinaryOffer(meta?.package_name ?? "");
  const email = session.customer_email;
  if (!meta || !pack || !email || !meta.clinic_name?.trim() || !meta.contact_name?.trim() ||
      session.url !== request.stripeLink || session.id !== sessionId || session.status !== "open" ||
      session.mode !== "payment" || session.currency !== "aud" || meta.pitch_actor !== actor.id ||
      session.amount_total !== pack.totalIncGst * 100 || meta.total_inc_gst !== String(pack.totalIncGst)) {
    throw new Error(fail);
  }
  if (method === "email") {
    if (request.email?.trim().toLowerCase() !== email.trim().toLowerCase() || request.clinicName !== meta.clinic_name ||
        request.contactName !== meta.contact_name || request.packageName !== pack.name ||
        !/^\$[0-9,.\s]+$/.test(request.amount ?? "") ||
        request.amount?.replace(/\D/g, "") !== String(pack.totalIncGst)) throw new Error(fail);
  } else if (request.firstName !== meta.contact_name.trim().split(/\s/)[0]) throw new Error(fail);

  // Only the same recipient can receive the other channel for a previously sent checkout.
  const {data: prior, error} = await supabaseAdmin.from("sent_links").select("id,phone,email,send_method")
    .eq("stripe_url", request.stripeLink).eq("kind", "payment_link").order("created_at", {ascending:false}).limit(1).maybeSingle();
  if (error || (prior && (prior.email !== email || normalizeSmsPhone(prior.phone) !== phone))) throw new Error(fail);
  const log = async () => {
    try { await logError("Pitch payment", "Verify payment link delivery and Sent Links before retrying.", {staffId: actor.id}); }
    catch { /* A log failure must not repeat a payment link send. */ }
  };
  return async function recordConfirmedPayment(receipt: unknown) {
    if (typeof receipt !== "string" || !receipt.trim()) return log();
    try {
      if (prior && prior.send_method !== "both" && prior.send_method !== method) {
        const saved = await supabaseAdmin.from("sent_links").update({send_method:"both"})
          .eq("id", prior.id).eq("kind","payment_link").eq("stripe_url",request.stripeLink)
          .eq("email", email).eq("phone",prior.phone!).eq("send_method",prior.send_method).select("id").maybeSingle();
        if (saved.error || !saved.data) return log();
        return;
      }
      const saved = await supabaseAdmin.from("sent_links").insert({
        kind: "payment_link", clinic_name: meta!.clinic_name, contact_name: meta!.contact_name,
        email, phone: request.phone, package_name: pack!.name, shows: pack!.shows,
        per_show_fee: BOLD_STANDARD_FEE, total_exc_gst: pack!.totalExGst, gst: pack!.gstAmount,
        total_inc_gst: pack!.totalIncGst, stripe_url: request.stripeLink, send_method: method,
      });
      if (saved.error) return log();
    } catch { await log(); }
  };
}

