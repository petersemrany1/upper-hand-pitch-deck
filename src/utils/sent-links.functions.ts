import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bookingActor } from "./booking-access.server";

// Sent Links is an admin ledger. Keep database permissions in force, even on server calls.
export const recordSentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      kind: "payment_link" | "contract";
      clinicName: string;
      contactName: string;
      email: string | null;
      phone: string | null;
      packageName: string;
      shows: number;
      perShowFee: number;
      totalExcGst: number;
      gst: number;
      totalIncGst: number;
      stripeUrl: string | null;
      sendMethod: "email" | "sms" | "both";
    }) => data
  )
  .handler(async ({ data, context: { supabase } }) => {
    if ((await bookingActor(supabase)).role !== "admin") throw new Error("Admin access required");
    const { data: row, error } = await supabase
      .from("sent_links")
      .insert({
        kind: data.kind,
        clinic_name: data.clinicName,
        contact_name: data.contactName,
        email: data.email,
        phone: data.phone,
        package_name: data.packageName,
        shows: data.shows,
        per_show_fee: data.perShowFee,
        total_exc_gst: data.totalExcGst,
        gst: data.gst,
        total_inc_gst: data.totalIncGst,
        stripe_url: data.stripeUrl,
        send_method: data.sendMethod,
      })
      .select("id")
      .single();

    if (error) {
      console.error("recordSentLink error:", error);
      return { success: false as const, error: error.message };
    }
    return { success: true as const, id: row.id as string };
  });

export const updateSentLinkMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; method: "email" | "sms" | "both" }) => data)
  .handler(async ({ data, context: { supabase } }) => {
    if ((await bookingActor(supabase)).role !== "admin") throw new Error("Admin access required");
    const { error } = await supabase
      .from("sent_links")
      .update({ send_method: data.method })
      .eq("id", data.id).select("id").single();
    if (error) return { success: false as const, error: error.message };
    return { success: true as const };
  });

export const deleteSentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context: { supabase } }) => {
    if ((await bookingActor(supabase)).role !== "admin") throw new Error("Admin access required");
    const { error } = await supabase.from("sent_links").delete().eq("id", data.id).select("id").single();
    if (error) return { success: false as const, error: error.message };
    return { success: true as const };
  });

export const updateSentLinkNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; notes: string }) => data)
  .handler(async ({ data, context: { supabase } }) => {
    if ((await bookingActor(supabase)).role !== "admin") throw new Error("Admin access required");
    const { error } = await supabase
      .from("sent_links")
      .update({ notes: data.notes })
      .eq("id", data.id).select("id").single();
    if (error) return { success: false as const, error: error.message };
    return { success: true as const };
  });
