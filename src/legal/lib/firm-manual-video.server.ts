import { createHmac, timingSafeEqual } from "node:crypto";
import { legalEnv } from "@/legal/runtime/env";
import { videoDb, videoSettings, result } from "./firm-final-video.server";
import { sync, hostedVideo } from "./firm-final-render.server";
import {
  manualMasters,
  sourceGreeting,
  type Master,
  type ManualTake,
} from "./firm-manual-video";
import { VIDEO_BUCKET } from "./firm-videos";
import type { ManualAction } from "./firm-manual-video.functions";

type Ticket = {
  app: string;
  actor: string;
  name: string;
  pronunciation: string;
  master: Master;
  attempt: string;
  created: number;
  source: string;
  job: string;
  stage: ManualTake["stage"];
  sentence?: string;
  issued: number;
  price?: number;
};
type Reply = {
  connected?: boolean;
  connectionError?: string;
  reviewer?: boolean;
  source?: string;
  take?: ManualTake;
  saved?: { id: string; url: string; date: string | null }[];
  slot?: { path: string; token: string };
};
const bucket = () => videoDb.storage.from(VIDEO_BUCKET);
const sign = (value: string, key: string) =>
  createHmac("sha256", key)
    .update("firm-personal-video/v1:" + value)
    .digest("hex");
function pack(t: Ticket, key: string, extra: Partial<ManualTake> = {}): Reply {
  const value = Buffer.from(JSON.stringify(t)).toString("base64url");
  return {
    take: {
      stage: t.stage,
      name: t.name,
      master: t.master,
      sentence: t.sentence,
      ticket: value + "." + sign(value, key),
      ...extra,
    },
  };
}
function unpack(value: string, key: string, app: string, actor: string) {
  const [body, signature] = value.split(".");
  if (
    !/^[0-9a-f]{64}$/.test(signature || "") ||
    !timingSafeEqual(Buffer.from(sign(body, key)), Buffer.from(signature))
  )
    throw Error("This draft’s connection changed. Start a new preview.");
  const t: Ticket = JSON.parse(Buffer.from(body, "base64url").toString());
  if (t.app !== app || t.actor !== actor)
    throw Error("Open this draft on its original firm card.");
  return t;
}
function available(url?: string): url is string {
  return !!url && url.startsWith("https://");
}
function jobOk(status: string) {
  if (
    [
      "FAILED",
      "REJECTED",
      "CANCELED",
      "CANCELLED",
      "COMPLETED_PARTIAL",
      "NO_OP",
    ].includes(status)
  )
    throw Error(
      "Sync could not finish this take (" +
        status +
        "). Start a new preview or open Sync Studio.",
    );
}
let connection:
  | { fingerprint: string; until: number; error?: string }
  | undefined;
async function checkConnection(key: string) {
  const fingerprint = sign("connection", key);
  if (connection?.fingerprint === fingerprint && connection.until > Date.now())
    return connection.error;
  let error: string | undefined;
  try {
    await sync("generations/estimate", key, {
      model: "sync-3",
      duration: 1,
      fps: 30,
    });
  } catch (e) {
    error =
      e instanceof Error
        ? "The portal couldn’t verify its Sync connection. " + e.message
        : "The Sync connection is unavailable.";
  }
  connection = { fingerprint, until: Date.now() + 60000, error };
  return error;
}
export async function manualVideo(
  actor: string,
  data: ManualAction,
): Promise<Reply> {
  const settings = await videoSettings();
  const reviewer = !!actor && actor === settings.reviewer;
  // Never use the read-only private sample connection for a real recipient.
  const key = legalEnv["SYNC_API_KEY"];
  if (data.action === "info") {
    if (!reviewer) return { reviewer: false };
    const rows =
      result(
        await bucket().list("manual/" + data.app, {
          limit: 30,
          sortBy: { column: "created_at", order: "desc" },
        }),
      ) ?? [];
    const saved = await Promise.all(
      rows
        .filter((row) => /^[0-9a-f-]{36}\.mp4$/.test(row.name))
        .map(async (row) => {
          const url = result(
            await bucket().createSignedUrl(
              "manual/" + data.app + "/" + row.name,
              3600,
            ),
          );
          return { id: row.name, date: row.created_at, url: url!.signedUrl };
        }),
    );
    const connectionError = key ? await checkConnection(key) : undefined;
    return {
      reviewer,
      connected: !!key && !connectionError,
      connectionError,
      saved,
    };
  }
  if (!reviewer) throw Error("Only Peter can prepare a personalised video.");
  if (data.action === "upload" || data.action === "save") {
    const path = "manual-incoming/" + data.app + "/" + data.clip + ".mp4";
    if (data.action === "upload") {
      const slot = result(await bucket().createSignedUploadUrl(path));
      if (!slot) throw Error("Could not prepare the upload.");
      return { slot: { path, token: slot.token } };
    }
    const target = "manual/" + data.app + "/" + data.clip + ".mp4";
    const exists = await bucket().info(target);
    if (exists.data) return {};
    const file = result(await bucket().info(path));
    if (
      !file ||
      !(Number(file.size ?? file.metadata?.size) > 0) ||
      (file.contentType ?? file.metadata?.mimetype) !== "video/mp4"
    )
      throw Error("Choose a valid MP4.");
    result(await bucket().move(path, target));
    return {};
  }
  if (data.action === "source") {
    const file = manualMasters[data.master].file;
    const signed = result(
      await bucket().createSignedUrl(file, 600, { download: file }),
    );
    if (!signed) throw Error("The original recording is unavailable.");
    return { source: signed.signedUrl };
  }
  if (!key)
    throw Error("Connect the portal’s Sync API key, or use Sync Studio below.");
  if (data.action === "start") {
    const blob = result(
      await bucket().download(manualMasters[data.master].file),
    );
    if (!blob) throw Error("The original recording is unavailable.");
    const source = await hostedVideo(blob, key);
    const job = await sync("transcriptions", key, { sourceVideoUrl: source });
    if (!job.id) throw Error("Sync didn’t return a transcription.");
    return pack(
      {
        app: data.app,
        actor,
        name: data.name,
        pronunciation: data.pronunciation,
        master: data.master,
        attempt: data.attempt,
        created: Date.now(),
        source,
        job: job.id,
        stage: "transcribing",
        issued: Date.now(),
      },
      key,
    );
  }
  const t = unpack(data.ticket, key, data.app, actor);
  // A finished or pending render can be reopened. Quotes can only be accepted during
  // their short lifetime, well inside the provider's idempotency retention window.
  if (data.action === "generate") {
    if (
      t.stage !== "preview" ||
      t.price !== data.price ||
      Date.now() - t.issued > 30 * 60_000 ||
      Date.now() - t.created > 60 * 60_000
    )
      throw Error("Refresh the audio preview and approve the current price.");
    const job = await sync(
      "generate",
      key,
      {
        model: "sync-3",
        input: [{ type: "video", url: t.source }],
        dialogueEdit: { id: t.job },
      },
      t.job + ".manual-generation",
    );
    if (!job.id)
      throw Error("Sync didn’t confirm the render. Retry this same preview.");
    return pack({ ...t, stage: "rendering", job: job.id }, key);
  }
  if (t.stage === "transcribing") {
    const job = await sync("transcriptions/" + encodeURIComponent(t.job), key);
    jobOk(job.status);
    if (job.status !== "COMPLETED") return pack(t, key);
    if (
      !job.transcript ||
      (job.speakerCount ?? job.transcript.speakerCount) !== 1
    )
      throw Error("Sync could not confirm a single speaker in the original.");
    const { word, sentence } = sourceGreeting(
      job.transcript.segments.flatMap((s) => s.words),
      manualMasters[t.master].oldName,
    );
    const edit = await sync(
      "dialogue-edits",
      key,
      {
        sourceVideoUrl: t.source,
        transcriptionJobId: job.id,
        transcript: job.transcript,
        edits: [
          {
            kind: "change",
            wordId: word.id,
            replacement: t.name + (word.text.match(/[,!.?]+$/u)?.[0] ?? ""),
            ...(t.pronunciation ? { pronunciation: t.pronunciation } : {}),
          },
        ],
      },
      t.attempt + ".manual-preview",
    );
    if (!edit.id) throw Error("Sync didn’t return an audio preview.");
    return pack({ ...t, job: edit.id, stage: "previewing", sentence }, key);
  }
  if (t.stage === "previewing" || t.stage === "preview") {
    const edit = await sync("dialogue-edits/" + encodeURIComponent(t.job), key);
    jobOk(edit.status);
    if (edit.status !== "COMPLETED") return pack(t, key);
    if (
      !available(edit.previewAudioUrl) ||
      !edit.previewDurationMs ||
      !edit.segmentLipsyncEnabled ||
      !edit.sectionExpansionEnabled
    )
      throw Error(
        "Sync couldn’t prepare a usable lip-sync preview for this name.",
      );
    const seconds = Math.ceil((edit.previewDurationMs / 1000) * 30) / 30;
    // A word's duration is not the billable section. Quote the entire preview
    // to cover Sync's documented fallback to rendering the full length.
    const quote = await sync<{ estimatedGenerationCost: number }>(
      "generations/estimate",
      key,
      { model: "sync-3", duration: seconds, fps: 30 },
    );
    if (
      !Number.isFinite(quote.estimatedGenerationCost) ||
      quote.estimatedGenerationCost < 0
    )
      throw Error(
        "Sync couldn’t price this render. Check the estimate in Studio.",
      );
    return pack(
      {
        ...t,
        stage: "preview",
        price: quote.estimatedGenerationCost,
        issued: Date.now(),
      },
      key,
      {
        audio: edit.previewAudioUrl,
        fullPrice: quote.estimatedGenerationCost,
        seconds,
      },
    );
  }
  const job = await sync("generate/" + encodeURIComponent(t.job), key);
  jobOk(job.status);
  if (job.status !== "COMPLETED") return pack(t, key);
  if (!available(job.outputUrl))
    throw Error("Sync has not returned the finished video.");
  return pack({ ...t, stage: "finished" }, key, { url: job.outputUrl });
}
