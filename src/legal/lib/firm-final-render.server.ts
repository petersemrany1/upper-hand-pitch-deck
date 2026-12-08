import { approvedSourceVoice, readRenderSource } from "./firm-render-source";
import { createHash } from "node:crypto";
import { greetsApplicant } from "./firm-final-video-media";
import { legalEnv } from "@/legal/runtime/env";
import { VIDEO_BUCKET } from "./firm-videos";
import {
  finals,
  finishFinal,
  result,
  videoDb,
  videoSettings,
  type FinalVideo,
} from "./firm-final-video.server";
type Transcript = {
  speakerCount?: number;
  segments: { words: { id: string; text: string; startMs: number; endMs?: number }[] }[];
};
type Job = {
  id: string;
  status: string;
  transcript?: Transcript;
  speakerCount?: number;
  outputUrl?: string;
  segmentLipsyncEnabled?: boolean;
  sectionExpansionEnabled?: boolean;
  previewAudioUrl?: string;
  previewDurationMs?: number;
  resultSlots?: import("./firm-manual-video").EditSlot[];
  voiceId?: string;
  sourceVideoUrl?: string;
  resultTranscript?: Transcript;
};
class SyncRetry extends Error {
  constructor(readonly waitMinutes: number) {
    super("Sync is busy. The same job will resume.");
  }
}
export async function sync<T = Job>(
  path: string,
  key: string,
  body?: unknown,
  id?: string,
): Promise<T> {
  const r = await fetch("https://api.sync.so/v2/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "x-api-key": key,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(id ? { "Idempotency-Key": id } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) {
    const detail = (await r.json().catch(() => ({}))) as { errorCode?: string };
    if (
      [408, 429, 500, 502, 503, 504].includes(r.status) ||
      detail.errorCode === "IDEMPOTENCY_IN_PROGRESS"
    ) {
      const seconds = Number(r.headers.get("Retry-After")) || 60;
      throw new SyncRetry(Math.max(1, Math.ceil(seconds / 60)));
    }
    throw Error(
      "Sync returned HTTP " +
        r.status +
        (detail.errorCode ? " (" + detail.errorCode + ")" : "") +
        ".",
    );
  }
  return (await r.json()) as T;
}
export async function hostedVideo(blob: Blob, key: string) {
  const hash = createHash("sha256")
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest("hex");
  const lookup = await sync<{ asset: { url: string } | null }>(
    "assets/uploaded?type=VIDEO&contentSha256=" + hash,
    key,
  );
  if (lookup.asset?.url) return lookup.asset.url;
  const slot = await sync<{ uploadUrl: string; url: string }>(
    "assets/upload",
    key,
    { fileName: hash + ".mp4", contentType: "video/mp4", size: blob.size },
  );
  if (new URL(slot.uploadUrl).protocol !== "https:")
    throw Error("Sync could not prepare video storage.");
  const upload = await fetch(slot.uploadUrl, {
    method: "PUT",
    body: blob,
    headers: { "Content-Type": "video/mp4" },
    redirect: "manual",
    signal: AbortSignal.timeout(60000),
  });
  if (!upload.ok) throw new SyncRetry(2);
  const asset = await sync<{ id: string; url: string }>("assets", key, {
    url: slot.url,
    type: "VIDEO",
    name: "BOLD video",
    contentSha256: hash,
  });
  if (!asset.id || !asset.url) throw Error("Sync did not register the video.");
  return asset.url;
}
export async function approvedVoiceForSource(template: FinalVideo["template"], source: string) {
  const prior = result(
    await finals().select("render_input")
      .eq("template", template).eq("render_phase", "opening_approved")
      .neq("state", "replaced").not("render_input", "is", null)
      .order("updated_at", { ascending: false }).limit(50),
  ) ?? [];
  return approvedSourceVoice(prior, source);
}
export async function advanceRender(f: FinalVideo) {
  const s = await videoSettings(),
    // A private Studio test has already been generated. Only read that result.
    key =
      f.application_id === legalEnv["SYNC_TEST_APPLICATION_ID"]
        ? undefined
        : legalEnv["SYNC_API_KEY"],
    configured =
      f.template === "benefits-v1" ? s.benefits_source : s.walkthrough_source;
  const pinned = readRenderSource(f.render_input);
  let source: string | null = pinned?.url || configured;
  let voiceId = pinned?.voiceId ?? null;
  const next = (minutes: number) =>
    new Date(Date.now() + minutes * 60000).toISOString();
  const lease = next(4);
  const claim = result(
    await finals()
      .update({ next_check_at: lease })
      .eq("id", f.id)
      .eq("state", f.state)
      .or("next_check_at.is.null,next_check_at.lte." + next(0))
      .select("id")
      .maybeSingle(),
  );
  if (!claim) return;
  const update = async (values: Record<string, unknown>) =>
    result(
      await finals()
        .update({ ...values, updated_at: next(0) })
        .eq("id", f.id)
        .eq("state", f.state)
        .eq("next_check_at", lease),
    );
  // Each revision has a new render_key. An approval to send cannot authorise spending.
  if (f.application_id !== legalEnv["SYNC_TEST_APPLICATION_ID"] && f.authorised_render_key !== f.render_key) {
    await update({ last_error: "Paid edit is waiting for Peter’s price approval. You can also attach a finished MP4.", next_check_at: next(15) });
    return;
  }
  if (!key || !source) {
    await update({
      last_error:
        f.application_id === legalEnv["SYNC_TEST_APPLICATION_ID"]
          ? "Private test only. Open the existing Sync result on this record."
          : !key
            ? "Connect Sync to create this video automatically. A finished MP4 can be attached here."
            : "Connect the source for this video, or attach a finished MP4.",
      next_check_at: next(15),
    });
    return;
  }
  const q = result(
    await videoDb
      .from("legal_firm_video_queue")
      .select("next_step,first_name,walkthrough_status")
      .eq("application_id", f.application_id)
      .single(),
  );
  if (
    !q ||
    !["walkthrough", "benefits", "await_calls"].includes(q.next_step) ||
    q.first_name?.trim() !== f.first_name ||
    q.walkthrough_status !==
      (f.template === "benefits-v1" ? "received" : "not_received")
  )
    return;
  try {
    let phase = f.render_phase ?? "transcription";
    let job: Job;
    if (!f.render_job) {
      if (!f.render_input && source.startsWith("storage:")) {
        const master = result(await videoDb.storage.from(VIDEO_BUCKET).download(source.slice(8)));
        if (!master) throw Error("The private video master is unavailable.");
        source = await hostedVideo(master, key);
      } else if (!f.render_input && !new URL(source).hostname.endsWith(".sync.so")) {
        const media = await fetch(source, {
          redirect: "manual",
          signal: AbortSignal.timeout(40000),
        });
        if (!media.ok)
          throw Error("The configured template could not be opened.");
        source = await hostedVideo(await media.blob(), key);
      }
      voiceId = await approvedVoiceForSource(f.template, source);
      job = await sync("transcriptions", key, { sourceVideoUrl: source });
    } else {
      const route =
        phase === "transcription" || phase === "verify_greeting"
          ? "transcriptions"
          : phase === "dialogue"
            ? "dialogue-edits"
            : "generate";
      job = await sync(route + "/" + encodeURIComponent(f.render_job), key);
      if (
        [
          "FAILED",
          "REJECTED",
          "CANCELED",
          "CANCELLED",
          "COMPLETED_PARTIAL",
          "NO_OP",
        ].includes(job.status)
      )
        throw Error("Sync could not finish this take (" + job.status + ").");
      if (job.status === "COMPLETED") {
        if (phase === "transcription") {
          const t = job.transcript,
            words = t?.segments.flatMap((s) => s.words) || [],
            old = f.template === "benefits-v1" ? "john" : "justin";
          const clean = (s: string) =>
            s.toLowerCase().replace(/[^\p{L}]/gu, "");
          if (
            !t ||
            (job.speakerCount ?? t.speakerCount) !== 1 ||
            !words[1] ||
            !["hi", "hey", "hello"].includes(clean(words[0].text)) ||
            clean(words[1].text) !== old ||
            words[1].startMs > 2200
          )
            throw Error(
              "Check the opening and original name in the source video.",
            );
          source = job.sourceVideoUrl ?? source;
          job = await sync(
            "dialogue-edits",
            key,
            {
              sourceVideoUrl: source,
              transcriptionJobId: job.id,
              ...(voiceId ? { voiceId } : {}),
              transcript: t,
              edits: [
                {
                  kind: "change",
                  wordId: words[1].id,
                  replacement:
                    f.first_name +
                    (words[1].text.match(/[,!.?]+$/u)?.[0] ?? ""),
                },
              ],
            },
            f.render_key + ".dialogue",
          );
          phase = "dialogue";
        } else if (phase === "dialogue") {
          if (voiceId && job.voiceId !== voiceId)
            throw Error(
              "Sync could not use the previously approved voice. Check the take before making a new video.",
            );
          voiceId = job.voiceId ?? null;
          if (
            !job.previewAudioUrl ||
            job.segmentLipsyncEnabled !== true ||
            job.sectionExpansionEnabled !== true
          )
            throw Error(
              "The dialogue preview could not lip-sync this take. Prepare a new opening.",
            );
          job = await sync(
            "generate",
            key,
            {
              model: "sync-3",
              input: [{ type: "video", url: source }],
              dialogueEdit: { id: job.id },
            },
            f.render_key + ".generation",
          );
          phase = "generation";
        } else if (phase === "verify_greeting") {
          const words =
            job.transcript?.segments.flatMap((segment) => segment.words) ?? [];
          if (!greetsApplicant(words, f.first_name))
            throw Error(
              "The finished video did not confirm the applicant’s name in the opening greeting. Review the take before sending it to Peter.",
            );
          await finishFinal(f.application_id, f.id, f.render_key, f.first_name);
          return;
        } else {
          if (!job.outputUrl || new URL(job.outputUrl).protocol !== "https:")
            throw Error("Sync did not return a finished MP4.");
          const out = await fetch(job.outputUrl, {
            signal: AbortSignal.timeout(40000),
            redirect: "manual",
          });
          if (!out.ok || !out.body)
            throw Error("The completed render could not be retrieved.");
          const reader = out.body.getReader(),
            chunks: Uint8Array<ArrayBuffer>[] = [];
          let size = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > 16_000_000) {
              await reader.cancel();
              throw Error(
                "Attach a compressed copy of the finished render (under 16 MB).",
              );
            }
            chunks.push(new Uint8Array(value));
          }
          const path =
            "finished/" +
            f.application_id +
            "/" +
            f.id +
            "/" +
            f.render_key +
            ".mp4";
          const up = await videoDb.storage
            .from(VIDEO_BUCKET)
            .upload(path, new Blob(chunks, { type: "video/mp4" }), {
              contentType: "video/mp4",
              upsert: false,
            });
          if (up.error && !/exist|duplicate/i.test(up.error.message))
            throw Error("The finished render could not be stored.");
          // Verify the bytes stored for this exact version, including a resumed upload.
          const stored = result(
            await videoDb.storage.from(VIDEO_BUCKET).download(path),
          );
          if (!stored) throw Error("The finished video cannot be verified.");
          const verifySource = await hostedVideo(stored, key);
          job = await sync("transcriptions", key, {
            sourceVideoUrl: verifySource,
            endMs: 5000,
          });
          phase = "verify_greeting";
        }
      }
    }
    if (!job.id) throw Error("Sync did not return a job reference.");
    await update({
      state: "rendering",
      render_phase: phase,
      render_input: JSON.stringify({ url: source, voiceId }),
      render_job: job.id,
      last_error: null,
      next_check_at: next(1),
    });
  } catch (e) {
    if (
      e instanceof SyncRetry ||
      e instanceof TypeError ||
      (e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name))
    ) {
      await update({
        next_check_at: next(e instanceof SyncRetry ? e.waitMinutes : 2),
        last_error: "Sync will resume this take automatically.",
      });
      return;
    }
    await update({
      state: "blocked",
      last_error:
        e instanceof Error ? e.message : "The render needs attention.",
    });
  }
}
