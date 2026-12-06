import { legalEnv } from "@/legal/runtime/env";
import { videoSettings } from "./firm-final-video.server";

// Both pinned source masters have a measured frame rate of 30 fps.
const framesPerSecond = 30;

export async function estimateNameEditForPeter(actor: string, seconds: number) {
  const profile = await videoSettings();
  if (!actor || profile.reviewer !== actor) throw Error("Only Peter can request a price.");
  const key = legalEnv["SYNC_TEST_API_KEY"] || legalEnv["SYNC_API_KEY"];
  if (!key) throw Error("The Sync pricing connection is unavailable.");
  const frames = Math.ceil(seconds * framesPerSecond);
  const duration = frames / framesPerSecond;
  const r = await fetch("https://api.sync.so/v2/generations/estimate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({ model: "sync-3", duration, fps: framesPerSecond }),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error("Sync could not quote that duration (HTTP " + r.status + ").");
  const q = await r.json() as { estimatedGenerationCost?: unknown; durationCheck?: { allowed?: boolean } };
  const usd = q.estimatedGenerationCost;
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd < 0)
    throw Error("Sync did not return a USD estimate.");
  return { usd, frames, duration, fps: framesPerSecond, allowed: q.durationCheck?.allowed ?? null };
}
