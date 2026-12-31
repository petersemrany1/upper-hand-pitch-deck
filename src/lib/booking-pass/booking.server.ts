import { legalLive } from "@/legal/runtime/hooks";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizeSmsPhone } from "@/utils/sms-phone";
import { timezoneForState } from "@/legal/lib/cold-calling/calling-window";
import {
  localClock,
  minutes,
} from "../../../supabase/functions/_shared/appointment-confirmation";
import { clean, clock, printDate } from "./render.server";

export type Service = "hair" | "legal";
export function enabled(service: Service) {
  return service === "hair"
    ? process.env.BOOKING_PASS_HAIR !== "off"
    : process.env.BOOKING_PASS_LEGAL !== "off" && legalLive();
}
export const instruction =
  "Your booking pass is attached. Please show it at reception when you arrive.";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const changed =
  "The appointment or payment changed. Reopen the confirmation and check the booking.";
export type Booking = {
  service: Service;
  id: string;
  leadId: string;
  revision: string;
  phone: string;
  name: string;
  date: string;
  time: string;
  venue: string;
  siteId: string;
  address: string;
  provider: string;
  zone: string;
  paidAt: string;
  sandbox?: true;
};
export const fingerprint = (booking: Booking) =>
  digest(JSON.stringify(booking));

type Lead = {
  id: string;
  booking_date: string | null;
  booking_time: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  deposit_paid_at: string | null;
  deposit_amount: number | null;
  stripe_payment_intent_id: string | null;
  stripe_checkout_session_id: string | null;
};
type Active = {
  id: string;
  lead_id: string | null;
  appointment_date: string | null;
  appointment_time: string | null;
  outcome: string | null;
  disqualified_at: string | null;
  refund_status: string | null;
  refund_processed_at: string | null;
  stripe_refund_id: string | null;
};
export function validated(
  lead: Lead,
  a: Active,
  snapshot: {
    service: Service;
    phone: string | null;
    name: string | null;
    siteId: string;
    venue: string;
    address: string;
    provider: string;
    revision: string;
    zone: string | null;
    payment: string | null;
    sandbox?: boolean;
  },
  now = new Date(),
): Booking {
  const { service, siteId, provider, address, zone, revision, payment } =
    snapshot;
  const paidAt = lead.deposit_paid_at;
  if (a.refund_status || a.refund_processed_at || a.stripe_refund_id) {
    throw Error(
      "This appointment has a refund record. Check the payment before sending a pass.",
    );
  }
  if (
    !paidAt ||
    !(Date.parse(paidAt) <= now.valueOf()) ||
    !(Number(lead.deposit_amount) > 0)
  ) {
    throw Error(
      "No paid deposit is recorded for this booking. Confirm the payment first.",
    );
  }
  if (snapshot.sandbox) {
    if (Number(lead.deposit_amount) !== 75)
      throw Error("Check the test deposit amount.");
  } else if (
    !payment?.trim() ||
    /(^|_)(test|sim|fake|sandbox)(_|$)/i.test(payment) ||
    lead.stripe_checkout_session_id?.startsWith("cs_test_")
  ) {
    throw Error(
      "Payment marked paid, but the transaction could not be verified. Check the payment record.",
    );
  }
  const date = a.appointment_date;
  if (
    !a.id ||
    !a.lead_id ||
    lead.id !== a.lead_id ||
    !siteId ||
    !revision ||
    a.outcome ||
    a.disqualified_at ||
    !date ||
    !a.appointment_time ||
    !lead.booking_time ||
    date !== lead.booking_date ||
    !zone ||
    !zone.startsWith("Australia/")
  )
    throw Error(changed);
  printDate(date);
  const time = clock(a.appointment_time).value;
  const local = localClock(now, zone);
  if (
    time !== clock(lead.booking_time).value ||
    date < local.date ||
    (date === local.date && minutes(time) <= local.minute)
  )
    throw Error(changed);
  const name = clean(snapshot.name ?? "");
  const phone = normalizeSmsPhone(snapshot.phone);
  if (
    !phone ||
    !/^\+614\d{8}$/.test(phone) ||
    phone !== normalizeSmsPhone(lead.phone) ||
    !lead.first_name?.trim() ||
    name !== clean([lead.first_name, lead.last_name].filter(Boolean).join(" "))
  ) {
    throw Error(
      "The name or mobile does not match the appointment. Check the client before sending.",
    );
  }
  const venue = clean(snapshot.venue);
  if (/family\s*law|divorce/i.test(venue) || !/\p{L}/u.test(name))
    throw Error("Please check the name and office for this pass.");
  return {
    service,
    id: a.id,
    leadId: lead.id,
    revision,
    phone,
    name,
    date,
    time,
    venue,
    siteId,
    address,
    provider,
    zone,
    paidAt,
    ...(snapshot.sandbox ? { sandbox: true as const } : {}),
  };
}

// Test deposits are restricted to a server-approved record AND its original mobile.
// Never infer test access from a name, a browser flag or a "paid" status.
async function approvedSandbox(
  db: SupabaseClient<Database>,
  service: Service,
  lead: Lead,
) {
  const phone = normalizeSmsPhone(lead.phone);
  if (!phone || !lead.deposit_paid_at || Number(lead.deposit_amount) !== 75)
    return false;
  const simulatedHair =
    service === "hair" &&
    /^pi_test_sim_\d+$/.test(lead.stripe_payment_intent_id ?? "") &&
    /^cs_test_sim_\d+$/.test(lead.stripe_checkout_session_id ?? "");
  const forcedLegal =
    service === "legal" &&
    !lead.stripe_payment_intent_id &&
    !lead.stripe_checkout_session_id;
  if (!simulatedHair && !forcedLegal) return false;
  const { data, error } = await (db as SupabaseClient)
    .from("booking_pass_test_recipients")
    .select("phone_hash")
    .eq("service", service)
    .eq("lead_id", lead.id)
    .maybeSingle();
  if (error || !data || data.phone_hash !== digest(phone))
    throw Error(
      "Test payments are limited to approved test records and mobiles. Check the payment or test account.",
    );
  return true;
}

// Only called after the normal sales authorisation, or for a time-limited, server-issued media token.
// Never accept the name, number, mobile, time, or location from the browser.
export async function readBooking(
  db: SupabaseClient<Database>,
  service: Service,
  leadId: string,
): Promise<Booking> {
  const leadFields =
    "id,first_name,last_name,phone,deposit_paid_at,deposit_amount,stripe_payment_intent_id,stripe_checkout_session_id,booking_date,booking_time" as const;
  const common =
    "id,lead_id,appointment_date,appointment_time,outcome,disqualified_at,refund_status,refund_processed_at,stripe_refund_id" as const;
  if (service === "hair") {
    const [lead, appt] = await Promise.all([
      db
        .from("meta_leads")
        .select(
          `${leadFields},square_payment_id,clinic_id,superseded_by_lead_id`,
        )
        .eq("id", leadId)
        .single(),
      db
        .from("clinic_appointments")
        .select(
          `${common},patient_phone,patient_name,clinic_id,doctor_name,stripe_payment_intent_id,square_payment_id,square_refund_id`,
        )
        .eq("lead_id", leadId)
        .single(),
    ]);
    const l = lead.data,
      a = appt.data;
    if (
      !l ||
      !a ||
      l.superseded_by_lead_id ||
      a.clinic_id !== l.clinic_id ||
      a.square_refund_id ||
      !a.doctor_name?.trim() ||
      (l.square_payment_id
        ? a.square_payment_id !== l.square_payment_id
        : a.stripe_payment_intent_id !== l.stripe_payment_intent_id)
    )
      throw Error(changed);
    const [clinic, settings, reminder] = await Promise.all([
      db
        .from("partner_clinics")
        .select("clinic_name,address,city,state")
        .eq("id", a.clinic_id)
        .single(),
      db
        .from("clinic_reminder_settings")
        .select("timezone")
        .eq("clinic_id", a.clinic_id)
        .maybeSingle(),
      db
        .from("appointment_reminders")
        .select(
          "status,confirmation_revision,patient_phone,booking_date,booking_time",
        )
        .eq("appointment_id", a.id)
        .single(),
    ]);
    const c = clinic.data,
      r = reminder.data;
    if (
      !c ||
      settings.error ||
      !r ||
      r.status !== "confirmed" ||
      r.booking_date !== a.appointment_date ||
      !r.booking_time ||
      clock(r.booking_time).value !== clock(a.appointment_time).value ||
      normalizeSmsPhone(r.patient_phone) !== normalizeSmsPhone(a.patient_phone)
    )
      throw Error(changed);
    return validated(l, a, {
      service,
      phone: a.patient_phone,
      name: a.patient_name,
      siteId: a.clinic_id,
      venue: c.clinic_name,
      address: [c.address, c.city, c.state].filter(Boolean).join(", "),
      provider: a.doctor_name,
      revision: r.confirmation_revision,
      zone: settings.data?.timezone ?? timezoneForState(c.state),
      payment: l.square_payment_id ?? l.stripe_payment_intent_id,
      sandbox: await approvedSandbox(db, service, l),
    });
  }
  const lead = await db
    .from("legal_client_leads")
    .select(`${leadFields},firm_id,lawyer_id`)
    .eq("id", leadId)
    .single();
  if (!lead.data?.booking_date) throw Error(changed);
  const appt = await db
    .from("legal_firm_appointments")
    .select(
      `${common},client_phone,client_name,firm_id,lawyer_id,consult_mode,status,conflict_status,location_id,location_name,location_address,rebooked_from`,
    )
    .eq("lead_id", leadId)
    .eq("appointment_date", lead.data.booking_date)
    .eq("status", "booked")
    .is("outcome", null)
    .single();
  const l = lead.data,
    a = appt.data;
  if (
    !l ||
    !a ||
    a.status !== "booked" ||
    !a.firm_id ||
    a.firm_id !== l.firm_id ||
    a.lawyer_id !== l.lawyer_id ||
    a.consult_mode !== "in_person" ||
    !["pending", "clear", "cleared"].includes(a.conflict_status)
  )
    throw Error(changed);
  const [firm, settings, status] = await Promise.all([
    db
      .from("legal_firms")
      .select("firm_name,state,address,city")
      .eq("id", a.firm_id)
      .single(),
    db
      .from("legal_firm_reminder_settings")
      .select("timezone")
      .eq("firm_id", a.firm_id)
      .maybeSingle(),
    db
      .from("legal_appointment_attendance")
      .select("booking_version")
      .eq("appointment_id", a.id)
      .single(),
  ]);
  const f = firm.data;
  if (
    !f ||
    !status.data ||
    settings.error ||
    !f.firm_name?.trim() ||
    (a.location_id && (!a.location_name?.trim() || !a.location_address?.trim()))
  )
    throw Error(changed);
  const address =
    a.location_id || a.location_name
      ? a.location_address
      : [f.address, f.city, f.state].filter(Boolean).join(", ");
  if (a.rebooked_from) {
    const previous = await db
      .from("legal_firm_appointments")
      .select("appointment_date,appointment_time")
      .eq("lead_id", leadId)
      .eq("id", a.rebooked_from)
      .single();
    const prior = previous.data,
      zone = settings.data?.timezone ?? timezoneForState(f.state);
    if (
      !prior?.appointment_date ||
      !prior.appointment_time ||
      !zone ||
      !l.deposit_paid_at ||
      !Number.isFinite(Date.parse(l.deposit_paid_at))
    )
      throw Error(changed);
    const paid = localClock(new Date(l.deposit_paid_at), zone);
    if (
      paid.date < prior.appointment_date ||
      (paid.date === prior.appointment_date &&
        paid.minute <= minutes(clock(prior.appointment_time).value))
    )
      throw Error("Verify a new deposit after the previous no-show.");
  }
  let venue = clean(f.firm_name);
  if (a.location_name && a.location_name !== venue)
    venue += " – " + clean(a.location_name);
  // Keep sensitive practice labels off the pass. Use only the booked office's address as a fallback.
  if (/family\s*law|divorce/i.test(venue)) venue = clean(address ?? "");
  return validated(l, a, {
    service,
    phone: a.client_phone,
    name: a.client_name,
    siteId: a.firm_id,
    venue,
    address: address ?? "",
    provider: a.lawyer_id ?? "",
    revision: status.data.booking_version,
    zone: settings.data?.timezone ?? timezoneForState(f.state),
    payment: l.stripe_payment_intent_id,
    sandbox: await approvedSandbox(db, service, l),
  });
}
