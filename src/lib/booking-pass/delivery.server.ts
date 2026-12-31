import { createHmac, createHash, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  instruction,
  digest,
  changed,
  enabled,
  fingerprint,
  readBooking,
  type Service,
  type Booking,
} from "./booking.server";
import { renderBookingPass } from "./render.server";

type Db = SupabaseClient<Database>;
type Auth = { accountSid: string; authToken: string };
type Dispatch = {
  serial_no: number;
  service: Service;
  lead_id: string;
  appointment_id: string;
  revision: string;
  media_hash: string | null;
  image_hash: string | null;
  message_sid: string | null;
  snapshot_hash: string;
  expires_at: string;
};
// This new table is server-only. Regenerate database types after the migration is released.
const records = (db: Db) =>
  (db as SupabaseClient).from("booking_pass_dispatches");

export function reference(n: number) {
  if (!Number.isInteger(n) || n < 0 || n >= 6760000)
    throw Error("Invalid booking reference.");
  return (
    String.fromCharCode(
      65 + Math.floor(n / 260000),
      65 + (Math.floor(n / 10000) % 26),
    ) +
    "-" +
    String(n % 10000).padStart(4, "0")
  );
}

async function checkLine(from: string, auth: Auth, request: typeof fetch) {
  if (!/^\+614\d{8}$/.test(from))
    throw Error("Check the active Australian sending number.");
  const url = new URL(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      auth.accountSid +
      "/IncomingPhoneNumbers.json",
  );
  url.searchParams.set("PhoneNumber", from);
  // Workers support manual redirects. Never forward credentials or MMS data to another URL.
  const response = await request(url, {
    headers: {
      Authorization:
        "Basic " +
        Buffer.from(auth.accountSid + ":" + auth.authToken).toString("base64"),
    },
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  }).catch(() => {
    throw Error(
      "Could not check the sending number. No pass was sent. Reopen the pass and try again.",
    );
  });
  const lines = response.ok
    ? (
        (await response.json()) as {
          incoming_phone_numbers?: {
            phone_number: string;
            capabilities?: { mms?: boolean; MMS?: boolean };
          }[];
        }
      ).incoming_phone_numbers
    : null;
  if (
    !lines?.some(
      (line) =>
        line.phone_number === from &&
        (line.capabilities?.mms ?? line.capabilities?.MMS) === true,
    )
  ) {
    throw Error(
      "This line could not be verified for picture messages. Check the sender before confirming.",
    );
  }
}

export const uncertain =
  "Check the message in BOLD before retrying. Delivery could not be verified.";
export type Context = {
  service: Service;
  leadId: string;
  actor: string;
  // Recheck the outbound confirmation and any opt-out against the latest booking.
  confirmation: (booking: Booking) => Promise<string>;
};
export type Review = {
  phone: string;
  number: string;
  image: string;
  body: string;
  proof: string;
  sent: boolean;
  sandbox: boolean;
};
type Result = {
  ok: boolean;
  sid?: string;
  from?: string;
  error?: string;
  uncertain?: boolean;
};
const unavailable = "The pass could not be checked. Reopen the booking.";
const duplicate =
  "This pass was already submitted or is being sent. Check the inbox.";
const imageHash = (png: Buffer) =>
  createHash("sha256").update(png).digest("hex");
function sign(
  actor: string,
  stamp: string,
  number: string,
  image: string,
  receipt: string,
  expires: number,
) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !actor) throw Error(unavailable);
  return (
    expires +
    "." +
    createHmac("sha256", key)
      .update(
        JSON.stringify([
          "booking-pass-v1",
          actor,
          stamp,
          number,
          image,
          receipt,
          instruction,
          expires,
        ]),
      )
      .digest("hex")
  );
}

// A new simulated payment after resetting a sandbox session starts a separate rehearsal.
const revisionFor = (b: Booking) =>
  b.sandbox ? b.revision + ":test:" + digest(b.paidAt) : b.revision;

type Reservation = Pick<
  Dispatch,
  | "serial_no"
  | "lead_id"
  | "media_hash"
  | "message_sid"
  | "snapshot_hash"
  | "image_hash"
>;

async function find(db: Db, b: Booking): Promise<Reservation | null> {
  const { data, error } = await records(db)
    .select("serial_no,lead_id,media_hash,message_sid,snapshot_hash,image_hash")
    .eq("service", b.service)
    .eq("appointment_id", b.id)
    .eq("revision", revisionFor(b))
    .maybeSingle();
  if (error || (data && data.lead_id !== b.leadId)) throw Error(unavailable);
  return data;
}

export async function reviewPass(db: Db, input: Context): Promise<Review> {
  if (!enabled(input.service)) throw Error(unavailable);
  const b = await readBooking(db, input.service, input.leadId);
  const receipt = await input.confirmation(b);
  const stamp = fingerprint(b);
  let row = await find(db, b);
  if (!row) {
    const { error } = await records(db).insert({
      service: b.service,
      lead_id: b.leadId,
      appointment_id: b.id,
      revision: revisionFor(b),
      snapshot_hash: stamp,
    });
    if (error && error.code !== "23505") throw Error(unavailable);
    row = await find(db, b);
  }
  if (!row) throw Error(unavailable);
  if (row.media_hash && !row.message_sid) throw Error(uncertain);
  const number = reference(row.serial_no);
  const png = renderBookingPass({ ...b, number });
  const hash = imageHash(png);
  if (
    row.message_sid &&
    (stamp !== row.snapshot_hash || hash !== row.image_hash)
  )
    throw Error("This booking changed after a pass was sent. Check the inbox.");
  return {
    phone: b.phone,
    number,
    image: "data:image/png;base64," + png.toString("base64"),
    body: instruction,
    proof: row.message_sid
      ? ""
      : sign(input.actor, stamp, number, hash, receipt, Date.now() + 600000),
    sent: !!row.message_sid,
    sandbox: !!b.sandbox,
  };
}

export async function sendPass(
  db: Db,
  input: Context & {
    proof: string;
    from: string;
    callback: string;
    auth: Auth;
  },
  request: typeof fetch = fetch,
): Promise<Result> {
  const { service, leadId, from, callback, auth, actor, proof } = input;
  if (!enabled(service)) return { ok: false, error: changed };
  let serial: number | undefined;
  let submitted = false;
  const token = randomUUID() + randomUUID();
  try {
    const booking = await readBooking(db, service, leadId);
    const to = booking.phone,
      body = instruction;
    const stamp = fingerprint(booking);
    const row = await find(db, booking);
    if (!row) throw Error(changed);
    if (row.media_hash || row.message_sid) throw Error(duplicate);
    const id = row.serial_no,
      number = reference(id);
    const hash = imageHash(renderBookingPass({ ...booking, number }));
    const expires = Number(proof.split(".")[0]);
    const receipt = await input.confirmation(booking);
    if (
      !receipt ||
      !(expires > Date.now()) ||
      proof !== sign(actor, stamp, number, hash, receipt, expires)
    )
      throw Error(
        "The preview expired or details changed. Review the pass again.",
      );
    await checkLine(from, auth, request);
    const { data, error } = await records(db)
      .update({
        snapshot_hash: stamp,
        media_hash: digest(token),
        image_hash: hash,
        sent_by: actor,
        expires_at: new Date(Date.now() + 1800000).toISOString(),
      })
      .eq("serial_no", id)
      .is("media_hash", null)
      .is("message_sid", null)
      .select("serial_no")
      .maybeSingle();
    if (error) throw Error(unavailable);
    if (!data) throw Error(duplicate);
    serial = id;
    const latest = await readBooking(db, service, leadId);
    if (
      fingerprint(latest) !== stamp ||
      receipt !== (await input.confirmation(latest)) ||
      !enabled(service) ||
      Date.now() >= expires
    )
      throw Error(changed);
    const params = new URLSearchParams({
      To: to,
      From: from,
      Body: body,
      StatusCallback: callback,
      MediaUrl:
        "https://theboldportal.com/api/public/booking-pass?key=" + token,
    });
    submitted = true;
    const response = await request(
      "https://api.twilio.com/2010-04-01/Accounts/" +
        auth.accountSid +
        "/Messages.json",
      {
        method: "POST",
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(auth.accountSid + ":" + auth.authToken).toString(
              "base64",
            ),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params,
        signal: AbortSignal.timeout(12000),
        redirect: "manual",
      },
    );
    if (!response.ok) {
      // An explicit rejection permits a corrected retry. Timeouts/5xx are ambiguous: retain the claim.
      if (
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408
      )
        submitted = false;
      throw Error(
        "The picture message was rejected. Check the sending line and recipient.",
      );
    }
    const result = (await response.json()) as {
      sid?: string;
      to?: string;
      from?: string;
      num_media?: string;
    };
    if (
      !result.sid ||
      result.to !== to ||
      result.from !== from ||
      (result.num_media != null && Number(result.num_media) !== 1)
    )
      throw Error(uncertain);
    const saved = await records(db)
      .update({ message_sid: result.sid })
      .eq("serial_no", id);
    if (saved.error)
      console.error(
        "Booking pass accepted, dispatch receipt requires reconciliation",
        id,
      );
    return { ok: true, sid: result.sid, from };
  } catch (e) {
    if (submitted) return { ok: false, error: uncertain, uncertain: true };
    if (serial !== undefined)
      await records(db)
        .update({
          media_hash: null,
          image_hash: null,
          sent_by: null,
          expires_at: null,
        })
        .eq("serial_no", serial)
        .eq("media_hash", digest(token))
        .is("message_sid", null);
    return {
      ok: false,
      error:
        e instanceof Error &&
        e.message.length < 140 &&
        !e.message.includes("http")
          ? e.message
          : "Could not verify the pass. No pass sent.",
    };
  }
}

// Only the short-lived provider URL can retrieve the image. No stored photos or permanent public URLs.
export async function serveMedia(request: Request, db: Db, now = Date.now()) {
  const missing = () =>
    new Response(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!/^[a-f0-9-]{72}$/.test(key) || (!enabled("hair") && !enabled("legal")))
    return missing();
  try {
    const { data, error } = await records(db)
      .select(
        "serial_no,service,lead_id,appointment_id,revision,snapshot_hash,image_hash,expires_at",
      )
      .eq("media_hash", digest(key))
      .maybeSingle();
    const row = data as Dispatch | null;
    if (
      error ||
      !row ||
      !enabled(row.service) ||
      !(Date.parse(row.expires_at) > now)
    )
      return missing();
    const booking: Booking = await readBooking(db, row.service, row.lead_id);
    if (
      row.appointment_id !== booking.id ||
      row.revision !== revisionFor(booking) ||
      row.snapshot_hash !== fingerprint(booking)
    )
      return missing();
    const png = renderBookingPass({
      ...booking,
      number: reference(row.serial_no),
    });
    if (imageHash(png) !== row.image_hash) return missing();
    return new Response(
      request.method === "HEAD" ? null : new Uint8Array(png),
      {
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(png.length),
          "Content-Disposition": 'inline; filename="pass.png"',
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "X-Robots-Tag": "noindex, noarchive",
        },
      },
    );
  } catch {
    return missing();
  }
}
