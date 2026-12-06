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
  segments: { words: { id: string; text: string; startMs: number }[] }[];
};
type Job = {
  id: string;
  status: string;
  transcript?: Transcript;
  speakerCount?: number;
  outputUrl?: string;
};
async function sync(
  path: string,
  key: string,
  body?: unknown,
  id?: string,
): Promise<Job> {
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
  if (!r.ok) throw Error("Sync returned HTTP " + r.status + ".");
  return (await r.json()) as Job;
}
export async function advanceRender(f: FinalVideo) {
  const s = await videoSettings(),
    key = legalEnv["SYNC_API_KEY"],
    source =
      f.template === "benefits-v1" ? s.benefits_source : s.walkthrough_source;
  const next = (minutes: number) =>
    new Date(Date.now() + minutes * 60000).toISOString();
  const claim = result(
    await finals()
      .update({ next_check_at: next(3) })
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
        .eq("state", f.state),
    );
  if (!key || !source) {
    await update({
      last_error: !key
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
      job = await sync(
        "transcriptions",
        key,
        { sourceVideoUrl: source, endMs: 5000 },
        f.render_key + "/transcription",
      );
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
          job = await sync(
            "dialogue-edits",
            key,
            {
              sourceVideoUrl: source,
              transcriptionJobId: job.id,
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
            f.render_key + "/dialogue",
          );
          phase = "dialogue";
        } else if (phase === "dialogue") {
          job = await sync(
            "generate",
            key,
            {
              model: "sync-3",
              input: [{ type: "video", url: source }],
              dialogueEdit: { id: job.id },
            },
            f.render_key + "/generation",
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
          const signed = result(
            await videoDb.storage
              .from(VIDEO_BUCKET)
              .createSignedUrl(path, 3600),
          );
          if (!signed?.signedUrl)
            throw Error("Cannot verify the finished greeting.");
          job = await sync(
            "transcriptions",
            key,
            { sourceVideoUrl: signed.signedUrl, endMs: 5000 },
            f.render_key + "/verify-greeting",
          );
          phase = "verify_greeting";
        }
      }
    }
    if (!job.id) throw Error("Sync did not return a job reference.");
    await update({
      state: "rendering",
      render_phase: phase,
      render_job: job.id,
      last_error: null,
      next_check_at: next(1),
    });
  } catch (e) {
    await update({
      state: "blocked",
      last_error:
        e instanceof Error ? e.message : "The render needs attention.",
    });
  }
}
