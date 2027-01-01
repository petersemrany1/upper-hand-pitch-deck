import { getSmsSender } from "./sms-sender.server";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { logError } from "./error-logger.functions";

// Twilio outbound number pool. Rotates across numbers in `phone_numbers` so
// outbound traffic isn't concentrated on one DID (helps reduce spam flagging).

const requireNumberAdmin = async (db: typeof supabaseAdmin) => {
  const [admin, sales] = await Promise.all([
    db.rpc("is_admin_user"), db.rpc("has_sales_role", { _roles: ["admin"] }),
  ]);
  return (!admin.error && admin.data === true) || (!sales.error && sales.data === true);
};

type Bought = { ok: true; phoneNumber: string; sid: string; friendly: string | null } | { ok: false; error: string };

/** Search, then buy one AU mobile (voice + SMS + MMS) on the approved bundle. */
async function buyAuMobile(friendlyName: string, label: string): Promise<Bought> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!accountSid || !authToken) {
    return { ok: false as const, error: "Twilio credentials not configured" };
  }
  const authHeader = "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64");

  // Step 1: search for an available AU mobile number (MMS-capable only)
  const searchUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/AvailablePhoneNumbers/AU/Mobile.json?SmsEnabled=true&VoiceEnabled=true&MmsEnabled=true&Limit=5`;
  const searchRes = await fetch(searchUrl, {
    method: "GET",
    headers: { Authorization: authHeader },
  });
  const searchData = await searchRes.json();
  if (!searchRes.ok) {
    await logError(label, searchData.message || "Twilio search failed", { rawResponse: searchData });
    return { ok: false as const, error: searchData.message || "Failed to search for numbers" };
  }
  const available = searchData.available_phone_numbers ?? [];
  if (available.length === 0) {
    return { ok: false as const, error: "No AU mobile numbers available in Twilio inventory" };
  }
  const mmsCapable = available.find((n: { capabilities?: { mms?: boolean } }) => n.capabilities?.mms === true);
  if (!mmsCapable) {
    return { ok: false as const, error: "No MMS-capable AU mobile numbers available right now — try again later." };
  }
  const phoneNumber: string = mmsCapable.phone_number;

  // AU mobile numbers require an approved regulatory bundle on purchase.
  const bundlesUrl = "https://numbers.twilio.com/v2/RegulatoryCompliance/Bundles?" + new URLSearchParams({
    IsoCountry: "AU",
    NumberType: "mobile",
    Status: "twilio-approved",
    PageSize: "20",
  }).toString();
  const bundlesRes = await fetch(bundlesUrl, {
    method: "GET",
    headers: { Authorization: authHeader },
  });
  const bundlesData = await bundlesRes.json();
  if (!bundlesRes.ok) {
    await logError(label, bundlesData.message || "Twilio bundle lookup failed", { rawResponse: bundlesData });
    return { ok: false as const, error: bundlesData.message || "Failed to find AU mobile regulatory bundle" };
  }
  const bundleSid: string | undefined = (bundlesData.results ?? []).find(
    (bundle: { sid?: string; status?: string }) => bundle.sid && bundle.status === "twilio-approved"
  )?.sid;
  if (!bundleSid) {
    return { ok: false as const, error: "No approved AU mobile regulatory bundle found in Twilio" };
  }

  // Twilio requires the purchase AddressSid to be the exact address attached to
  // the approved bundle. Pull it from the bundle's supporting document instead
  // of guessing from the account-wide address list.
  const assignmentsUrl = `https://numbers.twilio.com/v2/RegulatoryCompliance/Bundles/${bundleSid}/ItemAssignments?PageSize=50`;
  const assignmentsRes = await fetch(assignmentsUrl, {
    method: "GET",
    headers: { Authorization: authHeader },
  });
  const assignmentsData = await assignmentsRes.json();
  if (!assignmentsRes.ok) {
    await logError(label, assignmentsData.message || "Twilio bundle item lookup failed", { rawResponse: assignmentsData, bundleSid });
    return { ok: false as const, error: assignmentsData.message || "Failed to inspect AU mobile regulatory bundle" };
  }

  let addressSid: string | undefined;
  const supportingDocumentSids = (assignmentsData.results ?? [])
    .map((assignment: { object_sid?: string }) => assignment.object_sid)
    .filter((objectSid: string | undefined): objectSid is string => Boolean(objectSid?.startsWith("RD")));

  for (const supportingDocumentSid of supportingDocumentSids) {
    const documentRes = await fetch(`https://numbers.twilio.com/v2/RegulatoryCompliance/SupportingDocuments/${supportingDocumentSid}`, {
      method: "GET",
      headers: { Authorization: authHeader },
    });
    const documentData = await documentRes.json();
    if (!documentRes.ok) {
      await logError(label, documentData.message || "Twilio supporting document lookup failed", { rawResponse: documentData, bundleSid, supportingDocumentSid });
      continue;
    }
    const addressSids = documentData.attributes?.address_sids;
    if (Array.isArray(addressSids) && typeof addressSids[0] === "string") {
      addressSid = addressSids[0];
      break;
    }
  }

  if (!addressSid) {
    return { ok: false as const, error: "Approved AU mobile bundle has no linked address. Add an address to the approved Twilio bundle, then try again." };
  }

  // Step 2: purchase it
  const purchaseUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json`;
  const purchaseRes = await fetch(purchaseUrl, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      PhoneNumber: phoneNumber,
      BundleSid: bundleSid,
      AddressSid: addressSid,
      FriendlyName: friendlyName,
      VoiceUrl: `${supabaseUrl}/functions/v1/voice-inbound`,
      VoiceMethod: "POST",
      SmsUrl: `${supabaseUrl}/functions/v1/sms-inbound`,
      SmsMethod: "POST",
    }),
  });
  const result = await purchaseRes.json();
  if (!purchaseRes.ok) {
    await logError(label, result.message || "Twilio purchase failed", { rawResponse: result });
    return { ok: false as const, error: result.message || "Failed to provision number" };
  }

  return { ok: true as const, phoneNumber, sid: result.sid as string, friendly: (result.friendly_name as string | null) ?? null };
}

async function releaseBoughtNumber(sid: string) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) return false;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers/${sid}.json`, {
    method: "DELETE",
    headers: { Authorization: "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64") },
  });
  return res.ok;
}

export const provisionNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
  if (!await requireNumberAdmin(context.supabase)) return { success: false as const, error: "Administrator required" };
  try {
    const bought = await buyAuMobile(`UpperHand-Pool-${Date.now()}`, "provisionNumber");
    if (!bought.ok) return { success: false as const, error: bought.error };
    const { phoneNumber, sid, friendly } = bought;
  const { error } = await supabaseAdmin.from("phone_numbers").insert({
    number: phoneNumber,
    twilio_sid: sid,
    friendly_name: friendly,
    status: "active",
    mms_enabled: true,
  });
  if (error) {
    await logError("provisionNumber", error.message, { phoneNumber, sid });
    return { success: false as const, error: error.message };
  }
    return { success: true as const, number: phoneNumber };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await logError("provisionNumber", `Unhandled: ${msg}`, {});
    return { success: false as const, error: msg || "Failed to provision number" };
  }
});


// ───────────── Direct numbers (Peter, 2026-12-02) ─────────────
// Each person's own number. Used for every call outside the Sales Call
// (claim_outbound_call p_sales_call=false) and for their manual texts. Never
// part of the rotating pool.

export const listDirectLines = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!await requireNumberAdmin(context.supabase)) return { success: false as const, error: "Administrator required" };
    const [reps, lines] = await Promise.all([
      supabaseAdmin.from("sales_reps").select("id, name, email").eq("is_active", true).order("name"),
      supabaseAdmin.from("personal_phone_lines").select("rep_id, number, enabled"),
    ]);
    if (reps.error) return { success: false as const, error: reps.error.message };
    if (lines.error) return { success: false as const, error: lines.error.message };
    const byRep = new Map((lines.data ?? []).map((l) => [l.rep_id, l]));
    return {
      success: true as const,
      people: (reps.data ?? []).map((r) => ({
        repId: r.id,
        name: r.name,
        email: r.email,
        number: byRep.get(r.id)?.number ?? null,
        enabled: byRep.get(r.id)?.enabled ?? null,
      })),
    };
  });

async function loginForRep(rep: { id: string; email: string | null }): Promise<string | null> {
  const direct = await supabaseAdmin.auth.admin.getUserById(rep.id);
  if (!direct.error && direct.data.user) return direct.data.user.id;
  const email = rep.email?.trim().toLowerCase();
  if (!email) return null;
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match.id;
    if (data.users.length < 1000) break;
  }
  return null;
}

export const provisionDirectLine = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { repId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(data?.repId ?? "")) throw new Error("Invalid person");
    return data;
  })
  .handler(async ({ context, data }) => {
    if (!await requireNumberAdmin(context.supabase)) return { success: false as const, error: "Administrator required" };
    try {
      const { data: rep, error: repError } = await supabaseAdmin
        .from("sales_reps").select("id, name, email, is_active").eq("id", data.repId).maybeSingle();
      if (repError) return { success: false as const, error: repError.message };
      if (!rep?.is_active) return { success: false as const, error: "This person is not an active staff member." };
      const { data: existing } = await supabaseAdmin
        .from("personal_phone_lines").select("number").eq("rep_id", rep.id).maybeSingle();
      if (existing) return { success: false as const, error: `${rep.name} already has ${existing.number}.` };
      const userId = await loginForRep(rep);
      if (!userId) return { success: false as const, error: `${rep.name} has no portal login yet. Invite them first.` };

      const bought = await buyAuMobile(`UpperHand-Direct-${rep.name}`.slice(0, 64), "provisionDirectLine");
      if (!bought.ok) return { success: false as const, error: bought.error };
      const { error } = await supabaseAdmin.from("personal_phone_lines").insert({
        user_id: userId,
        rep_id: rep.id,
        number: bought.phoneNumber,
        twilio_sid: bought.sid,
      });
      if (error) {
        // Never leave a paid number sitting unassigned.
        const released = await releaseBoughtNumber(bought.sid);
        await logError("provisionDirectLine", error.message, { number: bought.phoneNumber, sid: bought.sid, released });
        return { success: false as const, error: released ? `Could not assign the number, so it was released: ${error.message}` : `Bought ${bought.phoneNumber} but could not assign it (${error.message}). Release it in Twilio.` };
      }
      return { success: true as const, number: bought.phoneNumber };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await logError("provisionDirectLine", `Unhandled: ${msg}`, {});
      return { success: false as const, error: msg || "Failed to set up the direct number" };
    }
  });

// Voice caller-ID rotation: pick least-recently-used ACTIVE number across
// the WHOLE pool. Do NOT filter by mms_enabled here — caller-ID rotation is
// for voice, not SMS/MMS. Filtering by MMS concentrates all voice traffic
// on the single MMS-enabled DID, which gets it spam-flagged fast.
export const getNextNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireStaffPage } = await import("./staff-page.server");
    await requireStaffPage(context, "phone");
    const { data, error } = await supabaseAdmin
      .from("phone_numbers")
      .select("id, number, call_count")
      .eq("status", "active")
      .order("last_used_at", { ascending: true, nullsFirst: true })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      throw new Error("No active outbound number is available");
    }

    await supabaseAdmin
      .from("phone_numbers")
      .update({ last_used_at: new Date().toISOString(), call_count: (data.call_count ?? 0) + 1 })
      .eq("id", data.id);

    return { number: data.number };
  });

// SMS/MMS sender selection: needs MMS capability (e.g. patient confirmation
// SMS that may include media). Only active owned numbers are eligible.
export const getNextMmsNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireStaffPage } = await import("./staff-page.server");
    await requireStaffPage(context, "phone");
    return { number: await getSmsSender(process.env.TWILIO_FROM_NUMBER ?? null, true) };
  });

export const listPhoneNumbers = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({context}) => {
  if (!await requireNumberAdmin(context.supabase)) return { success: false as const, error: "Administrator required", numbers: [] };
  const { data, error } = await supabaseAdmin
    .from("phone_numbers")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return { success: false as const, error: error.message, numbers: [] };
  return { success: true as const, numbers: data ?? [] };
});

export const retireNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; release?: boolean }) => data)
  .handler(async ({ data, context }) => {
    if (!await requireNumberAdmin(context.supabase)) return { success: false as const, error: "Administrator required" };
    const { data: row, error: fetchErr } = await supabaseAdmin
      .from("phone_numbers")
      .select("id, twilio_sid")
      .eq("id", data.id)
      .maybeSingle();
    if (fetchErr || !row) {
      return { success: false as const, error: fetchErr?.message || "Number not found" };
    }

    // Retired leases are released by the authenticated worker after 60 days.
    // Old clients must not bypass the retention period with release:true.
    if (data.release) return { success: false as const, error: "Numbers are released automatically 60 days after retirement." };

    // Soft retire: keep the number in Twilio, just stop using it in rotation.
    const { error } = await supabaseAdmin
      .from("phone_numbers")
      .update({ status: "retired" })
      .eq("id", data.id);
    if (error) return { success: false as const, error: error.message };
    return { success: true as const, released: false };
  });
