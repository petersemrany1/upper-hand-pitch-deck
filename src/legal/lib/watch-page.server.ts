import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mainPath } from "./firm-outreach";
import { isPrivateMedia, watchAsset } from "./firm-watch";

const db = supabaseAdmin as unknown as SupabaseClient;
const id = z.string().uuid();
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Type": "text/html; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'none'; media-src 'self'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
export async function watchPage(token: string) {
  let path = mainPath;
  if (token !== "sample") {
    if (!id.safeParse(token).success)
      return new Response("Link unavailable", { status: 404, headers });
    const { data, error } = await db
      .from("legal_firm_watch_links")
      .select("media_path")
      .eq("token", token)
      .maybeSingle();
    if (error)
      return new Response("Please try opening the video again shortly.", {
        status: 503,
        headers,
      });
    if (
      !data ||
      !(watchAsset(data.media_path) || isPrivateMedia(data.media_path))
    )
      return new Response("Link unavailable", { status: 404, headers });
    path = data.media_path;
  }
  return new Response(
    `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Your video from Peter · BOLD</title><style>
  *{box-sizing:border-box}body{margin:0;background:#10151e;color:#f5f7fa;font:16px system-ui,sans-serif}
  main{max-width:920px;margin:0 auto;padding:clamp(20px,5vw,60px) 20px}
  header{font-size:22px;font-weight:850;letter-spacing:.04em}h1{margin:clamp(32px,7vw,72px) 0 18px;font-size:clamp(22px,4vw,36px);line-height:1.15}
  video{display:block;width:100%;max-height:72svh;min-height:160px;background:black;border-radius:12px}footer{margin-top:24px}a{color:#bfcadb}
  </style></head><body><main><header>BOLD</header><h1>Your video from Peter</h1><video controls playsinline preload="metadata" src="${path}"></video>
  <footer><a href="/privacy#walkthroughs">Privacy</a></footer></main>${token === "sample" ? "" : '<script src="/firm-watch-player.js" defer></script>'}</body></html>`,
    { headers },
  );
}
const ms = z.number().int().min(0).max(7200000);
const event = z.object({
  play: z.boolean(),
  duration: ms.nullable(),
  ranges: z.array(z.tuple([ms, ms])).max(128),
});
export async function recordPlayback(request: Request, token: string) {
  if (!id.safeParse(token).success) return new Response(null, { status: 404 });
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  const text = await request.text();
  if (text.length > 8192) return new Response(null, { status: 413 });
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = event.safeParse(value);
  if (!parsed.success) return new Response(null, { status: 400 });
  const { play, duration, ranges } = parsed.data;
  if ((play && !duration) || (!play && (duration !== null || ranges.length)))
    return new Response(null, { status: 400 });
  if (ranges.some(([a, b]) => a >= b || b > (duration ?? 0)))
    return new Response(null, { status: 400 });
  const { error } = await db.rpc("legal_record_firm_playback", {
    p_token: token,
    p_play: play,
    p_duration: duration,
    p_ranges: ranges,
  });
  return new Response(null, {
    status: error ? 503 : 204,
    headers: { "Cache-Control": "no-store" },
  });
}
