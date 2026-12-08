import { createHmac, timingSafeEqual } from "node:crypto";
import { legalEnv } from "@/legal/runtime/env";
import { videoDb, videoSettings, result } from "./firm-final-video.server";
import { checkGreetingAudio } from "./firm-greeting-audio";
import {
  sync,
  hostedVideo,
  approvedVoiceForSource,
} from "./firm-final-render.server";
import {
  manualMasters,
  greetingSegment,
  inspectOpening,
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
  checkId?: string;
  previewName?: string;
  heardWords?: string;
  notice?: string;
  transcription?: string;
  lastEdit?: string;
  requestedVoice?: string;
  usedVoice?: string;
  takeNumber?: number;
  autoRetries?: number;
  retryReason?: string;
  checkedJob?: string;
  output?: string;
  segment?: { audio: string; videoSeconds: number; audioSeconds: number };
};
type Reply = {
  connected?: boolean;
  connectionError?: string;
  reviewer?: boolean;
  source?: string;
  watchUrl?: string;
  savedClip?: string;
  approvedVoice?: string;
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
      pronunciation: t.pronunciation,
      master: t.master,
      sentence: t.sentence,
      heardWords: t.heardWords,
      notice: t.notice,
      takeNumber: t.takeNumber ?? 1,
      retryReason: t.retryReason,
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
function voiceReceipt(t: Ticket, key: string) {
  if (!t.usedVoice) return undefined;
  const payload = Buffer.from(
    JSON.stringify([t.actor, t.master, t.source, t.usedVoice]),
  ).toString("base64url");
  return payload + "." + sign("approved-voice:" + payload, key);
}
function readApprovedVoice(
  receipt: string | undefined,
  actor: string,
  master: Master,
  source: string,
  key: string,
) {
  if (!receipt) return;
  const [payload, signature] = receipt.split(".");
  if (
    !/^[0-9a-f]{64}$/.test(signature || "") ||
    !timingSafeEqual(
      Buffer.from(sign("approved-voice:" + payload, key)),
      Buffer.from(signature),
    )
  )
    return;
  const [owner, recording, url, voice] = JSON.parse(
    Buffer.from(payload, "base64url").toString(),
  );
  if (
    actor === owner &&
    master === recording &&
    source === url &&
    typeof voice === "string"
  )
    return voice;
}
const maxAutoRetries = 2;
async function newGreeting(
  t: Ticket,
  key: string,
  attempt: string,
  autoRetries: number,
  reason?: string,
) {
  // Never feed an earlier synthetic video or audio back into the next take.
  const transcription =
    t.transcription ||
    (await sync("transcriptions", key, { sourceVideoUrl: t.source })).id;
  if (!transcription)
    throw Error("Couldn’t retrieve the original transcript. Try again.");
  return pack(
    {
      app: t.app,
      actor: t.actor,
      master: t.master,
      source: t.source,
      name: t.name,
      pronunciation: t.pronunciation,
      attempt,
      created: Date.now(),
      issued: Date.now(),
      transcription,
      job: transcription,
      stage: "transcribing",
      lastEdit: t.lastEdit,
      takeNumber: (t.takeNumber ?? 1) + 1,
      autoRetries,
      retryReason: reason,
    },
    key,
  );
}
function retryAudioOrBlock(t: Ticket, key: string, reason: string) {
  if ((t.autoRetries ?? 0) >= maxAutoRetries)
    return pack(
      { ...t, stage: "blocked", notice: reason, retryReason: undefined },
      key,
    );
  return newGreeting(t, key, t.attempt, (t.autoRetries ?? 0) + 1, reason);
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
async function checkVideoOpening(url: string, key: string) {
  // Generation result links may be download endpoints, while transcription
  // accepts Sync-hosted assets. Register the actual output if needed.
  try {
    const check = await sync("transcriptions", key, {
      sourceVideoUrl: url,
      endMs: 5000,
    });
    return { check, output: url };
  } catch (e) {
    if (!(e instanceof Error) || !/HTTP (400|422)\b/.test(e.message)) throw e;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok)
    throw Error("Couldn’t read the finished video. Check again.");
  const output = await hostedVideo(await response.blob(), key);
  const check = await sync("transcriptions", key, {
    sourceVideoUrl: output,
    endMs: 5000,
  });
  return { check, output };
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
  if (data.action === "message") {
    const file = result(
      await bucket().info("manual/" + data.app + "/" + data.clip + ".mp4"),
    );
    if (!file) throw Error("Save and review this firm's video first.");
    const { watchLink } = await import("./firm-watch.server");
    return {
      watchUrl: await watchLink(
        data.app,
        "/api/public/firm-video/manual-" + data.clip + ".mp4",
        "Personalised video",
      ),
    };
  }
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
    const preferred =
      readApprovedVoice(data.approvedVoice, actor, data.master, source, key) ??
      (await approvedVoiceForSource(
        data.master === "benefits" ? "benefits-v1" : "walkthrough-v1",
        source,
      ));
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
        transcription: job.id,
        requestedVoice: preferred || undefined,
        takeNumber: 1,
        issued: Date.now(),
      },
      key,
    );
  }
  const t = unpack(data.ticket, key, data.app, actor);
  if (data.action === "redo") {
    if (!["preview", "finished", "blocked"].includes(t.stage))
      throw Error("Wait for the current take to finish.");
    return newGreeting(t, key, data.attempt, 0);
  }
  if (data.action === "save-render") {
    if (
      t.stage !== "finished" ||
      t.checkedJob !== t.job ||
      !available(t.output)
    )
      throw Error("Finish and review the video first.");
    const path = "manual/" + data.app + "/" + t.attempt + ".mp4";
    if (!(await bucket().info(path)).data) {
      const response = await fetch(t.output, {
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok || !response.body)
        throw Error("Could not retrieve the finished video. Try again.");
      if (Number(response.headers.get("content-length")) > 50 * 1024 * 1024)
        throw Error(
          "This MP4 exceeds the 50 MB firm-card limit. Open the MP4 to download it.",
        );
      const upload = await bucket().upload(path, response.body, {
        contentType: "video/mp4",
        upsert: false,
        duplex: "half",
      });
      if (upload.error && !(await bucket().info(path)).data)
        throw Error(
          "Could not save the finished MP4. You can retry or download it.",
        );
    }
    return { savedClip: t.attempt, approvedVoice: voiceReceipt(t, key) };
  }
  // A finished or pending render can be reopened. Quotes can only be accepted during
  // their short lifetime, well inside the provider's idempotency retention window.
  if (data.action === "generate") {
    if (
      t.stage !== "preview" ||
      !t.previewName ||
      data.soundsLikeMe !== true ||
      (t.notice && data.confirmedName !== t.name) ||
      !t.segment ||
      t.price !== data.price ||
      Date.now() - t.issued > 30 * 60_000 ||
      Date.now() - t.created > 23 * 60 * 60_000
    )
      throw Error("Refresh the audio preview and approve the current price.");
    const job = await sync(
      "generate",
      key,
      {
        model: "sync-3",
        input: [
          { type: "video", url: t.source },
          { type: "audio", url: t.segment.audio, refId: "greeting" },
        ],
        outputAudio: { refId: "greeting" },
        segments: [
          {
            startTime: 0,
            endTime: t.segment.videoSeconds,
            audioInput: {
              refId: "greeting",
              startTime: 0,
              endTime: t.segment.audioSeconds,
            },
          },
        ],
        options: { sync_mode: "remap" },
      },
      t.job + ".manual-generation",
    );
    if (!job.id)
      throw Error("Sync didn’t confirm the render. Retry this same preview.");
    return pack(
      {
        ...t,
        stage: "rendering",
        job: job.id,
        heardWords: undefined,
        notice: undefined,
      },
      key,
    );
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
        ...(t.requestedVoice ? { voiceId: t.requestedVoice } : {}),
        ...(t.lastEdit ? { rerunOfJobId: t.lastEdit } : {}),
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
      t.attempt +
        ".manual-preview" +
        (t.autoRetries ? "." + t.autoRetries : ""),
    );
    if (!edit.id) throw Error("Sync didn’t return an audio preview.");
    return pack(
      {
        ...t,
        job: edit.id,
        transcription: job.id,
        stage: "previewing",
        sentence,
      },
      key,
    );
  }
  if (t.stage === "blocked") return pack(t, key);
  if (t.stage === "checking-preview" || t.stage === "checking-video") {
    const isPreview = t.stage === "checking-preview";
    if (!t.checkId) throw Error("The greeting check is unavailable.");
    const check = await sync(
      "transcriptions/" + encodeURIComponent(t.checkId),
      key,
    );
    jobOk(check.status);
    if (check.status !== "COMPLETED") return pack(t, key);
    const read = inspectOpening(
      check.transcript?.segments.flatMap((s) => s.words) ?? [],
      t.sentence || "",
      t.name,
      manualMasters[t.master].oldName,
      t.pronunciation,
    );
    t.checkId = undefined;
    t.heardWords = read.heardWords;
    const matchesApprovedPreview =
      !!t.previewName && read.heardName === t.previewName;
    if (
      read.originalHeard ||
      !read.heardName ||
      (!isPreview && !read.matches && !matchesApprovedPreview)
    ) {
      const notice = read.originalHeard
        ? "The " +
          (isPreview ? "preview" : "finished video") +
          " still says “" +
          manualMasters[t.master].oldName +
          "”."
        : "The spoken greeting in the " +
          (isPreview ? "preview" : "finished video") +
          " couldn’t be confirmed for " +
          t.name +
          ".";
      if (isPreview) return retryAudioOrBlock(t, key, notice);
      return pack({ ...t, stage: "blocked", notice }, key);
    }
    if (!isPreview) {
      return pack(
        { ...t, stage: "finished", checkedJob: t.job, notice: undefined },
        key,
        { url: t.output },
      );
    }
    if (!read.matches && !t.autoRetries) {
      return retryAudioOrBlock(
        t,
        key,
        "Speech recognition heard a different name.",
      );
    }
    t.stage = "preview";
    t.previewName = read.heardName;
    t.notice = read.matches
      ? undefined
      : "Speech recognition heard a different spelling. Listen and confirm the name before approving.";
  }
  if (t.stage === "previewing" || t.stage === "preview") {
    const edit = await sync("dialogue-edits/" + encodeURIComponent(t.job), key);
    if (edit.status === "COMPLETED_PARTIAL") {
      t.lastEdit = t.job;
      return retryAudioOrBlock(
        t,
        key,
        "Sync could only partially rebuild the greeting audio.",
      );
    }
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
    const {
      videoSeconds,
      audioSeconds,
      quotedSeconds: seconds,
    } = greetingSegment(edit.resultSlots, edit.previewDurationMs);
    t.usedVoice = edit.voiceId || undefined;
    t.lastEdit = t.job;
    if (!t.previewName) {
      const issue = await checkGreetingAudio(
        edit.previewAudioUrl,
        edit.resultSlots![0],
      );
      if (issue) return retryAudioOrBlock(t, key, issue);
      const check = await sync("transcriptions", key, {
        sourceAudioUrl: edit.previewAudioUrl,
        endMs: 5000,
      });
      if (!check.id) throw Error("Couldn’t start the preview’s name check.");
      return pack({ ...t, stage: "checking-preview", checkId: check.id }, key);
    }
    const quote = await sync<{
      estimatedGenerationCost: number;
      durationCheck?: { allowed?: boolean };
    }>("generations/estimate", key, {
      model: "sync-3",
      duration: seconds,
      fps: 30,
    });
    if (
      quote.durationCheck?.allowed === false ||
      !Number.isFinite(quote.estimatedGenerationCost) ||
      quote.estimatedGenerationCost < 0
    )
      throw Error(
        "Sync couldn’t price this render. Check the estimate in Studio.",
      );
    const roundedPrice =
      Math.ceil(quote.estimatedGenerationCost * 100 - 1e-9) / 100;
    const endWord = edit.resultTranscript?.segments
      .flatMap((s) => s.words)
      .find(
        (w, i) =>
          i >= 2 &&
          /[.!?][”"’]?$/.test(w.text) &&
          (w.endMs ?? 0) > audioSeconds * 1000,
      );
    return pack(
      {
        ...t,
        stage: "preview",
        price: roundedPrice,
        segment: { audio: edit.previewAudioUrl, videoSeconds, audioSeconds },
        issued: Date.now(),
      },
      key,
      {
        audio: edit.previewAudioUrl,
        greetingPrice: roundedPrice,
        previewExpires: t.created + 23 * 60 * 60_000,
        openingEnd: endWord?.endMs ? (endWord.endMs + 120) / 1000 : 8,
        quoteExpires: Math.min(
          Date.now() + 30 * 60_000,
          t.created + 23 * 60 * 60_000,
        ),
        seconds,
      },
    );
  }
  if (t.stage === "finished" && t.checkedJob === t.job && available(t.output))
    return pack(t, key, { url: t.output });
  const job = await sync("generate/" + encodeURIComponent(t.job), key);
  jobOk(job.status);
  if (job.status !== "COMPLETED") return pack(t, key);
  if (!available(job.outputUrl))
    throw Error("Sync has not returned the finished video.");
  const { check, output } = await checkVideoOpening(job.outputUrl, key);
  if (!check.id) throw Error("Couldn’t start the finished video’s name check.");
  return pack(
    {
      ...t,
      stage: "checking-video",
      checkId: check.id,
      output,
      heardWords: undefined,
      notice: undefined,
    },
    key,
  );
}
