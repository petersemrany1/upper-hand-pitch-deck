import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  MAX_CLIP_BYTES,
  VIDEO_BUCKET,
  videoTemplate,
  type QueueRow,
  type Clip,
  type ReviewAction,
  type Template,
} from "./firm-videos";
import { twilioEnv, toAuE164 } from "./twilio.server";

const db = supabaseAdmin as unknown as SupabaseClient;
const clipFields =
  "id,first_name,pronunciation,template,state,feedback,reviewed_at,reusable,storage_path";
type ClipRow = Omit<Clip, "url"> & { storage_path: string };
type Edit = {
  applicationId: string;
  revision: number;
  action: ReviewAction | "attach" | "provider_received";
  clipId?: string;
  value?: string;
  firstName?: string;
  template?: Template;
  reusable?: boolean;
};
function checked<T>(r: { data: T; error: { message: string } | null }) {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
export async function listVideoQueue() {
  const result: QueueRow[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = checked(
      await db
        .from("legal_firm_video_queue")
        .select("*")
        .order("application_id")
        .range(offset, offset + 499),
    ) as QueueRow[];
    result.push(...page);
    if (page.length < 500) return result;
  }
}
async function queueRow(id: string) {
  return checked(
    await db.from("legal_firm_video_queue").select("*").eq("application_id", id).maybeSingle(),
  ) as QueueRow | null;
}
async function preview(row: ClipRow): Promise<Clip> {
  const { storage_path, ...clip } = row;
  const signed = checked(await db.storage.from(VIDEO_BUCKET).createSignedUrl(storage_path, 900));
  if (!signed) throw new Error("Could not open the video preview.");
  return { ...clip, url: signed.signedUrl };
}
const accepted =
  /^Twilio accepted the WhatsApp walkthrough\. Message ID ((?:SM|MM)[a-f0-9]{32})\.$/i;
const receiptNotes = (id: string) =>
  db
    .from("legal_firm_application_notes")
    .select("id,body,created_at")
    .eq("application_id", id)
    .eq("kind", "system")
    .or("body.ilike.*WhatsApp walkthrough*,body.ilike.Video follow-up ·*")
    .order("created_at", { ascending: false });
export async function videoDetails(id: string) {
  const [row, notes, texts] = await Promise.all([
    queueRow(id),
    receiptNotes(id).limit(80),
    db
      .from("legal_firm_application_messages")
      .select("id,body,status,created_at")
      .eq("application_id", id)
      .eq("direction", "outbound")
      .ilike("body", "%http%")
      .or("body.ilike.*video*,body.ilike.*walkthrough*")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  const log = checked(notes) ?? [];
  const messages = checked(texts) ?? [];
  const history = [
    ...log.map((n) => ({
      id: n.id as string,
      label: String(n.body)
        .replace(accepted, "WhatsApp walkthrough · accepted by Twilio")
        .replace(/^Video follow-up · /, ""),
      at: n.created_at as string,
    })),
    ...messages.map((m) => ({
      id: m.id as string,
      label: "SMS video link · " + m.status,
      at: m.created_at as string,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const template = row && videoTemplate(row.walkthrough_status);
  let clip: Clip | null = null;
  let matches: Clip[] = [];
  if (row?.clip_id) {
    const rec = checked(
      await db.from("legal_firm_greeting_clips").select(clipFields).eq("id", row.clip_id).single(),
    ) as ClipRow;
    clip = await preview(rec);
  }
  if (row?.first_name?.trim() && template) {
    const name = row.first_name.trim();
    const recs = checked(
      await db
        .from("legal_firm_greeting_clips")
        .select(clipFields)
        .eq("template", template)
        .eq("reusable", true)
        .eq("state", "approved")
        .ilike("first_name", name.replace(/[\\%_]/g, "\\$&"))
        .order("reviewed_at", { ascending: false })
        .limit(10),
    ) as ClipRow[];
    matches = await Promise.all(recs.filter((c) => c.id !== row.clip_id).map(preview));
  }
  return {
    row,
    clip,
    matches,
    history,
    hasWhatsAppReceipt: log.some((n) => accepted.test(n.body)),
  };
}
export async function saveVideoEdit(edit: Edit, actor: string|null) {
  const { error } = await db.rpc("legal_review_firm_video", {
    p_app: edit.applicationId,
    p_rev: edit.revision,
    p_action: edit.action,
    p_actor: actor,
    p_clip: edit.clipId ?? null,
    p_value: edit.value ?? "",
    p_name: edit.firstName ?? "",
    p_template: edit.template ?? "",
    p_reuse: edit.reusable ?? false,
  });
  if (error) throw new Error(error.message);
}
export async function videoUploadSlot(id: string, revision: number) {
  const row = await queueRow(id);
  if (
    !row ||
    row.revision !== revision ||
    !row.first_name?.trim() ||
    !videoTemplate(row.walkthrough_status) ||
    !["await_calls", "benefits", "walkthrough"].includes(row.next_step)
  )
    throw new Error("Refresh the applicant and check the walkthrough status first.");
  const clipId = randomUUID(),
    path = id + "/" + clipId + ".mp4";
  const signed = checked(await db.storage.from(VIDEO_BUCKET).createSignedUploadUrl(path));
  if (!signed) throw new Error("Could not start the upload.");
  return {
    clipId,
    path,
    token: signed.token,
    firstName: row.first_name.trim(),
    template: videoTemplate(row.walkthrough_status)!,
  };
}
export async function finishVideoUpload(edit: Edit, actor: string) {
  const file = checked(
    await db.storage.from(VIDEO_BUCKET).info(edit.applicationId + "/" + edit.clipId + ".mp4"),
  );
  const size = Number(file?.size ?? file?.metadata?.size);
  if (
    !file ||
    (file.contentType ?? file.metadata?.mimetype) !== "video/mp4" ||
    !Number.isFinite(size) ||
    size <= 0 ||
    size > MAX_CLIP_BYTES
  )
    throw new Error("Upload a playable MP4 up to 50 MB.");
  await saveVideoEdit(edit, actor);
}
export async function verifyWalkthrough(id: string, revision: number, actor: string|null) {
  const notes =
    checked(
      await receiptNotes(id).like("body", "Twilio accepted the WhatsApp walkthrough.%").limit(1),
    ) ?? [];
  const sid = notes.length && accepted.exec(notes[0].body)?.[1];
  if (!sid) throw new Error("No WhatsApp provider receipt is recorded.");
  const app = checked(
    await db.from("legal_firm_applications").select("phone").eq("id", id).single(),
  );
  const { accountSid, authToken } = twilioEnv();
  const res = await fetch(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      encodeURIComponent(accountSid) +
      "/Messages/" +
      sid +
      ".json",
    {
      headers: {
        Authorization: "Basic " + Buffer.from(accountSid + ":" + authToken).toString("base64"),
      },
      signal: AbortSignal.timeout(12000),
      // A redirect is a failed lookup. Never forward the account header.
      redirect: "manual",
    },
  );
  if (!res.ok) throw new Error("Twilio could not confirm this receipt. Try again later.");
  const msg = (await res.json()) as { sid: string; to: string; from: string; status: string };
  const phone = toAuE164(app?.phone);
  if (
    !phone ||
    msg.sid !== sid ||
    msg.to !== "whatsapp:" + phone ||
    msg.from !== "whatsapp:+61495051956"
  )
    throw new Error("The receipt does not match this applicant’s WhatsApp number.");
  if (["read", "delivered"].includes(msg.status)) {
    const row = await queueRow(id);
    if (row && row.next_step !== "completed")
      await saveVideoEdit(
        { applicationId: id, revision, action: "provider_received", value: "received" },
        actor,
      );
  }
  return msg.status;
}

export async function listVoiceChecks() {
  const rows =
    checked(
      await db
        .from("legal_firm_voice_checks")
        .select("id,title,storage_path,created_at,decision,reviewed_at")
        .order("created_at", { ascending: false })
        .limit(15),
    ) ?? [];
  return Promise.all(
    rows.map(async (r) => {
      const signed = checked(
        await db.storage.from(VIDEO_BUCKET).createSignedUrl(r.storage_path, 900),
      );
      return {
        id: String(r.id),
        title: String(r.title),
        createdAt: String(r.created_at),
        decision: r.decision as "approved" | "keep_testing" | null,
        url: signed?.signedUrl ?? "",
      };
    }),
  );
}
export async function openVoiceCheckUpload(actor: string) {
  const id = randomUUID(),
    path = "voice-checks/" + actor + "/" + id + ".mp4";
  const slot = checked(await db.storage.from(VIDEO_BUCKET).createSignedUploadUrl(path));
  if (!slot) throw new Error("Could not open an upload slot.");
  return { id, path, token: slot.token };
}
export async function attachVoiceCheck(id: string, title: string, actor: string) {
  const path = "voice-checks/" + actor + "/" + id + ".mp4";
  const file = checked(await db.storage.from(VIDEO_BUCKET).info(path));
  if (
    !file ||
    (file.contentType ?? file.metadata?.mimetype) !== "video/mp4" ||
    !(Number(file.size ?? file.metadata?.size) > 0) ||
    Number(file.size ?? file.metadata?.size) > MAX_CLIP_BYTES
  )
    throw new Error("The private MP4 upload is incomplete.");
  const r = await db
    .from("legal_firm_voice_checks")
    .insert({ id, title, storage_path: path, created_by: actor });
  if (r.error && r.error.code !== "23505") throw new Error(r.error.message);
}
export async function decideVoiceCheck(
  id: string,
  decision: "approved" | "keep_testing",
  actor: string,
) {
  const r = await db
    .from("legal_firm_voice_checks")
    .update({ decision, reviewed_by: actor, reviewed_at: new Date().toISOString() })
    .eq("id", id)
    .is("decision", null)
    .select("id")
    .maybeSingle();
  if (r.error || !r.data)
    throw new Error(r.error?.message ?? "This voice check has already been reviewed.");
}
